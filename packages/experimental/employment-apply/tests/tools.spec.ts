/** The real Apply tools accept the operation envelope their declared schema sends. */
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import EmploymentActions from '@deepseek-ai/dsh-employment-actions'
import EmploymentNotifications from '@deepseek-ai/dsh-employment-notifications'
import ApplyStore from '@deepseek-ai/dsh-employment-apply/store'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import * as ApplyTools from '@deepseek-ai/dsh-employment-apply'
import * as Policy from '@deepseek-ai/dsh-employment-policy'
import type { ApplyAutomationSettings } from '@deepseek-ai/dsh-employment-automation/src/automation-settings.ts'
import type {} from '@deepseek-ai/dsh-employment-automation/policy'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { ApplyBrokerError } from '../src/native-client.ts'
import type { ApplyBrowserInterruption } from '../src/types.ts'
import { weekBucket } from '../src/budgets.ts'

/** Boot the real Apply store, tools and protected policy over an in-memory medium. */
async function harness(options: { policy?: ApplyAutomationSettings; guard?: boolean } = {}) {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(new MemoryMediaPool()))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(EmploymentNotifications, { inApp: true, desktop: false })
  await ctx.plugin(MemoryStore)
  await ctx.plugin(EmploymentActions)
  await ctx.plugin(ApplyStore)
  const policy = options.policy
  if (policy !== undefined) ctx.provide('applyPolicy', { current: () => policy })
  await ctx.applyStore.core.putAnswer({ id: 'answer-1', question: 'Fixture question?', answer: 'Fixture answer.', scope: 'global' })
  const agent = { session: { id: 'apply-tool-session' } } as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    await scoped.plugin(ApplyTools)
    if (options.guard !== false) await scoped.plugin(Policy, { preset: 'apply' })
  } })
  return { ctx, agent, memory: ctx.memoryStore.core }
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Install a fake Electron Main broker on the process channel used by ApplyNativeClient. */
function installNativeBroker(handler: (request: Record<string, unknown>) => unknown) {
  const sendDescriptor = Object.getOwnPropertyDescriptor(process, 'send')
  const connectedDescriptor = Object.getOwnPropertyDescriptor(process, 'connected')
  const requests: Record<string, unknown>[] = []
  const envelopes: Record<string, unknown>[] = []
  const reply = (message: Record<string, unknown>, value?: unknown, error?: string, interruption?: unknown): void => {
    if (typeof message.requestId !== 'string') return
    const payload: Record<string, unknown> = { type: 'employment-apply', requestId: message.requestId }
    if (error === undefined) payload.value = value
    else payload.error = error
    if (interruption !== undefined) payload.interruption = interruption
    EventEmitter.prototype.emit.call(process, 'message', payload)
  }
  Object.defineProperty(process, 'send', {
    configurable: true,
    writable: true,
    value: (message: unknown, callback?: (error: Error | null) => void): boolean => {
      if (isRecord(message) && message.type === 'employment-apply'
        && message.cancel !== true && isRecord(message.request)) {
        const request = message.request
        requests.push(request)
        envelopes.push(message)
        void Promise.resolve().then(() => handler(request)).then(
          (value) => { reply(message, value); callback?.(null) },
          (error: unknown) => {
            let errorCode: string
            if (error instanceof ApplyBrokerError) errorCode = error.code
            else if (error instanceof Error) errorCode = error.message
            else errorCode = String(error)
            reply(message, undefined, errorCode, error instanceof ApplyBrokerError ? error.interruption : undefined)
            callback?.(null)
          },
        )
      } else {
        callback?.(null)
      }
      return true
    },
  })
  Object.defineProperty(process, 'connected', { configurable: true, value: true })
  onTestFinished(() => {
    if (sendDescriptor === undefined) Reflect.deleteProperty(process, 'send')
    else Object.defineProperty(process, 'send', sendDescriptor)
    if (connectedDescriptor === undefined) Reflect.deleteProperty(process, 'connected')
    else Object.defineProperty(process, 'connected', connectedDescriptor)
  })
  return { requests, envelopes }
}

/** Seed one complete, current Apply submission fixture through the shared store. */
async function submissionFixture(ctx: Context, suffix: string) {
  const core = ctx.applyStore.core
  const memory = ctx.memoryStore.core
  const origin = `https://jobs-${suffix}.acme.test`
  const url = `${origin}/1`
  const jdSha256 = (suffix === '1' ? 'a' : 'd').repeat(64)
  const resumeSha256 = 'b'.repeat(64)
  const fact = (await memory.recordFact({
    category: 'experience', key: `python-${suffix}`, statement: 'Built Python pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })).fact
  const posting = await core.savePosting({
    company: 'Acme', role: `Engineer ${suffix}`, url, origin, requisition: `R-${suffix}`,
    jd: { url: `${origin}/jd/1`, sha256: jdSha256, text: 'Python and SQL data pipelines.' },
  })
  const role = await memory.saveRole({
    company: 'Acme', title: `Engineer ${suffix}`, url, origin, jdText: 'Python and SQL data pipelines.', source: 'fixture',
  })
  const account = await core.saveAccount({ origin, state: 'existing', credentialRef: `secret-${suffix}` })
  const fit = await core.saveFit({
    postingId: posting.posting.id, roleId: role.id, jdSha256, rubricVersion: 1,
    factRevisions: [{ factId: fact.id, version: fact.version }],
    criteria: [{ criterion: 'Python experience', verdict: 'meets', factIds: [fact.id], jdQuotes: [] }],
  })
  await core.recordUpload({
    postingId: posting.posting.id, roleId: role.id, jdSha256, artifactSha256: resumeSha256, parsedFields: 'Jordan Example',
    factRevisions: [{ factId: fact.id, version: fact.version }],
  })
  const draft = await core.saveDraft({
    postingId: posting.posting.id, roleId: role.id, accountId: account.id, origin, url, jdSha256,
    resumeArtifactId: 'resume-1', resumeSha256,
    factRevisions: [{ factId: fact.id, version: fact.version }], answerIds: ['answer-1'],
    fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: 'c'.repeat(64) }],
  })
  const application = await core.createApplication({
    company: 'Acme', role: `Engineer ${suffix}`, url, origin, requisition: `R-${suffix}`,
  })
  return { core, memory, origin, posting: posting.posting, role, account, fit, draft, application, fact }
}

const submissionPolicy: ApplyAutomationSettings = {
  mode: 'full-send', accountCreation: true, captcha: true, cadenceDays: 1,
  perRun: 2, weeklyCap: 6, captchaBudget: 0, captchaSolver: 'twocaptcha',
  captchaSpendCapUSD: 5, captchaAttemptPriceUSD: 0.01, captchaPriceSource: 'provider-list', captchaPriceVersion: '2026-12-17',
}

const submitCall = (fixture: Awaited<ReturnType<typeof submissionFixture>>, id: string): Record<string, unknown> => ({
  op: 'submit', lease: `tab-${id}`, selector: '#submit', receiptSelector: '#receipt', operationId: `op-${id}`,
  draftId: fixture.draft.id, fitId: fixture.fit.id, applicationId: fixture.application.id,
})

/** Prepare one manifest and put its action into a dispatched or failed ledger state. */
async function preparedSubmission(
  ctx: Context,
  fixture: Awaited<ReturnType<typeof submissionFixture>>,
  state: 'dispatched' | 'failed',
) {
  const actions = ctx.employmentActions.core
  const submission = await fixture.core.prepareSubmission({
    applicationId: fixture.application.id,
    draftId: fixture.draft.id,
    fitId: fixture.fit.id,
    postingId: fixture.posting.id,
    roleId: fixture.role.id,
    accountId: fixture.account.id,
    jdSha256: fixture.draft.jdSha256,
    resumeArtifactId: 'resume-1',
    resumeSha256: 'b'.repeat(64),
    answerIds: fixture.draft.answerIds,
    factRevisions: fixture.draft.factRevisions,
    formRevision: fixture.draft.formRevision,
    fieldsSha256: fixture.draft.fieldsSha256,
    idempotencyKey: `manual-submission:${fixture.draft.id}:${fixture.fit.id}`,
  })
  await actions.ensureBudget('manual-budget', null)
  const actionId = brandString<ActionId>(submission.id)
  const reserved = await actions.reserve({
    actionId,
    idempotencyKey: submission.idempotencyKey,
    kind: 'apply_submission',
    target: { roleId: fixture.role.id, accountId: fixture.account.id, origin: fixture.origin },
    budgetId: 'manual-budget',
    payloadSha256: submission.fieldsSha256,
    attachmentSha256s: [submission.resumeSha256],
  })
  if (reserved.kind !== 'reserved') throw new Error('manual submission reservation failed')
  const claim = await actions.claim({ actionId, owner: 'apply-submit', leaseMs: 60_000 })
  await fixture.core.markSubmissionDispatched(submission.id, submission.id)
  if (state === 'failed') {
    await actions.settle({
      actionId, owner: claim.intent.leaseOwner ?? 'apply-submit',
      fencingToken: claim.intent.fencingToken, outcome: 'failed', error: 'journal missing',
    })
  }
  return { submission, actionId, claim }
}

/** Build a portal receipt response for one accepted click. */
function receiptResponse(): Record<string, unknown> {
  const text = 'Thank you. Your application was submitted.'
  return {
    journalId: 'journal-1',
    evidence: {
      url: 'https://jobs-1.acme.test/thanks', title: 'Submitted', text,
      textSha256: createHash('sha256').update(text).digest('hex'),
      receiptText: 'Your application was submitted.', capturedAt: Date.now(),
    },
  }
}

/** Run one Apply tool and return its JSON result. */
async function call(
  ctx: Context,
  agent: Agent,
  name: string,
  operation: Record<string, unknown>,
  id: string,
): Promise<Record<string, unknown>> {
  const result = await executeToolFixture(ctx, {
    callId: ToolCallId(id),
    name,
    arguments: { operation },
    signal: new AbortController().signal,
    agent,
  })
  if (result.isError) throw new Error(`tool ${name} failed: ${JSON.stringify(result)}`)
  const value: unknown = result.value
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`tool ${name} returned a non-object result`)
  }
  const envelope = value as { readonly result?: unknown }
  const payload = envelope.result ?? value
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    throw new Error(`tool ${name} returned a non-object payload`)
  }
  return payload as Record<string, unknown>
}

it('runs the answer bank, sourcing ledger and application record through the protected guard', async () => {
  const { ctx, agent } = await harness()

  const saved = await call(ctx, agent, 'apply_answers', {
    op: 'put', question: 'Are you authorized to work here?', answer: 'Yes.', scope: 'global',
  }, 'answer-put')
  expect(saved.answer).toMatchObject({ question: 'Are you authorized to work here?', answer: 'Yes.' })
  const found = await call(ctx, agent, 'apply_answers', {
    op: 'find', question: 'Authorized to work?',
  }, 'answer-find')
  expect(found.answers).toEqual([expect.objectContaining({ answer: 'Yes.' })])

  const posting = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Staff Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'A-1', source: 'company site',
  }, 'posting-save')
  expect(posting.posting).toMatchObject({ requisition: 'A-1', status: 'sourced' })
  const postingId = (posting.posting as { id: string }).id

  const aliased = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Staff Engineer', url: 'https://jobs.acme.test/1/?utm_source=mail',
    origin: 'https://jobs.acme.test', requisition: 'A-1',
    jd: { url: 'https://jobs.acme.test/jd/1', sha256: 'a'.repeat(64), title: 'Staff Engineer' },
  }, 'posting-alias')
  expect(aliased).toMatchObject({ created: false, jdChanged: false, staleApplicationIds: [] })
  expect(aliased.posting).toMatchObject({ id: postingId })
  const snapshots = (aliased.posting as { jdSnapshots: unknown[] }).jdSnapshots
  expect(snapshots).toHaveLength(1)
  expect(snapshots[0]).toMatchObject({ sha256: 'a'.repeat(64) })

  const hashed = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Quant Analyst', url: 'https://jobs.acme.test/quant',
    origin: 'https://jobs.acme.test', requisition: 'Q-1',
    jd: { url: 'https://jobs.acme.test/jd/quant', text: 'Python and markets.' },
  }, 'posting-hashed')
  expect((hashed.posting as { jdSnapshots: { sha256: string }[] }).jdSnapshots[0]?.sha256)
    .toBe(createHash('sha256').update('Python and markets.').digest('hex'))

  const listed = await call(ctx, agent, 'apply_jobs', { op: 'list' }, 'posting-list')
  expect(listed.postings).toHaveLength(2)
  expect(listed.coverage).toMatchObject({ complete: false, reason: 'no sourcing pass recorded' })

  const discovery = await call(ctx, agent, 'apply_jobs', {
    op: 'discover', source: 'company site', query: 'staff engineer', outcome: 'incomplete', reason: 'listing page returned 403',
  }, 'posting-discover')
  expect(discovery.discovery).toMatchObject({ outcome: 'incomplete', postingIds: [] })
  const coverage = await call(ctx, agent, 'apply_jobs', { op: 'coverage' }, 'posting-coverage')
  expect(coverage.coverage).toMatchObject({ complete: false })
  expect((coverage.coverage as { reason?: string }).reason).toContain('403')

  const created = await call(ctx, agent, 'apply_record', {
    op: 'create', company: 'Acme', role: 'Staff Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'A-1',
  }, 'record-create')
  const application = created.application as { id: string; status: string }
  expect(application.status).toBe('draft')
  const read = await call(ctx, agent, 'apply_record', { op: 'get', id: application.id }, 'record-get')
  expect(read.application).toMatchObject({ id: application.id, requisition: 'A-1' })
})


it('binds role-fit evidence to the posting JD and exact fact versions', async () => {
  const { ctx, agent, memory } = await harness()
  const jdSha256 = 'a'.repeat(64)
  const saved = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'R-1',
    jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdSha256, text: 'Python and SQL data pipelines.' },
  }, 'fit-posting')
  const postingId = (saved.posting as { id: string }).id
  const fact = (await memory.recordFact({
    category: 'experience', key: 'python', statement: 'Built Python data pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })).fact
  const role = await memory.saveRole({
    company: 'Acme', title: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', jdText: 'Python and SQL', source: 'fixture',
  })
  const created = await call(ctx, agent, 'apply_fit', {
    op: 'save', postingId, roleId: role.id, jdSha256, rubricVersion: 1,
    factRevisions: [{ factId: fact.id, version: fact.version }],
    criteria: [{ criterion: 'Python experience', verdict: 'meets', factIds: [fact.id], jdQuotes: ['Python and SQL'] }],
  }, 'fit-save')
  const fitId = (created.fit as { id: string }).id
  expect(created).toMatchObject({ stale: false, reasons: [] })

  const unbound = await call(ctx, agent, 'apply_fit', {
    op: 'save', postingId, roleId: role.id, jdSha256, rubricVersion: 1,
    factRevisions: [{ factId: fact.id, version: fact.version }],
    criteria: [{ criterion: 'SQL experience', verdict: 'meets', factIds: ['fact-unbound'] }],
  }, 'fit-unbound').catch((error: unknown) => error)
  expect(String(unbound)).toContain('unbound fact')

  const fabricated = await call(ctx, agent, 'apply_fit', {
    op: 'save', postingId, roleId: role.id, jdSha256, rubricVersion: 1,
    factRevisions: [{ factId: fact.id, version: fact.version }],
    criteria: [{ criterion: 'Kubernetes experience', verdict: 'meets', jdQuotes: ['Kubernetes at scale'] }],
  }, 'fit-fabricated').catch((error: unknown) => error)
  expect(String(fabricated)).toContain('is not in the retained JD')

  await memory.recordFact({
    id: fact.id, category: 'experience', key: 'python', statement: 'Built corrected Python data pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })
  const corrected = await call(ctx, agent, 'apply_fit', { op: 'get', id: fitId }, 'fit-corrected')
  expect(corrected).toMatchObject({ stale: true })
  expect((corrected.reasons as string[]).join(' ')).toContain('moved from version')

  const staleUpload = await call(ctx, agent, 'apply_browser', {
    op: 'upload', postingId, roleId: role.id, jdSha256, parsedSelector: '#parsed', factRevisions: [{ factId: fact.id, version: 1 }],
    artifactPath: '/tmp/resume.pdf', sha256: 'c'.repeat(64),
  }, 'fit-upload').catch((error: unknown) => error)
  expect(String(staleUpload)).toContain('changed from version 1 to 2')

  await call(ctx, agent, 'apply_record', {
    op: 'create', company: 'Acme', role: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'R-1',
  }, 'fit-application')
  await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'R-1',
    jd: { url: 'https://jobs.acme.test/jd/2', sha256: 'b'.repeat(64) },
  }, 'fit-posting-changed')
  const jdChanged = await call(ctx, agent, 'apply_fit', { op: 'get', id: fitId }, 'fit-jd-changed')
  expect((jdChanged.reasons as string[]).filter(reason => reason.includes('JD moved'))).toHaveLength(1)

  const oldArtifact = await call(ctx, agent, 'apply_browser', {
    op: 'upload', postingId, roleId: role.id, jdSha256, parsedSelector: '#parsed',
    factRevisions: [{ factId: fact.id, version: 1 }],
    artifactPath: '/tmp/resume.pdf', sha256: 'c'.repeat(64),
  }, 'fit-old-artifact').catch((error: unknown) => error)
  expect(String(oldArtifact)).toContain('posting JD changed')

  const staleDraft = await call(ctx, agent, 'apply_browser', {
    op: 'upload', postingId, roleId: role.id, jdSha256: 'b'.repeat(64), parsedSelector: '#parsed',
    factRevisions: [{ factId: fact.id, version: 2 }],
    artifactPath: '/tmp/resume.pdf', sha256: 'c'.repeat(64),
  }, 'fit-stale-draft').catch((error: unknown) => error)
  expect(String(staleDraft)).toContain('draft is stale')
})


it('records tenant account state and a form draft bound to current facts', async () => {
  const { ctx, agent, memory } = await harness()
  const jdSha256 = 'a'.repeat(64)
  const saved = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'R-1',
    jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdSha256, text: 'Python and SQL data pipelines.' },
  }, 'draft-posting')
  const postingId = (saved.posting as { id: string }).id
  const fact = (await memory.recordFact({
    category: 'experience', key: 'python', statement: 'Built Python pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })).fact
  const account = await call(ctx, agent, 'apply_account', {
    op: 'save', origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-ref',
  }, 'draft-account')
  const accountId = (account.account as { id: string }).id
  const draft = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, accountId, origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1',
    jdSha256, factRevisions: [{ factId: fact.id, version: fact.version }],
    resumeArtifactId: 'resume-1', resumeSha256: 'b'.repeat(64),
    answerIds: ['answer-1'],
    fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: 'c'.repeat(64) }],
  }, 'draft-save')
  expect(draft).toMatchObject({ stale: false, draft: { status: 'draft', formRevision: 1 } })
  const draftId = (draft.draft as { id: string }).id
  const resumed = await call(ctx, agent, 'apply_draft', {
    op: 'resume', id: draftId, formRevision: 1, jdSha256, resumeSha256: 'b'.repeat(64),
  }, 'draft-resume')
  expect(resumed.draft).toMatchObject({ id: draftId })
  expect((resumed.draft as { fields: unknown[] }).fields).toHaveLength(1)

  await memory.recordFact({
    id: fact.id, category: 'experience', key: 'python', statement: 'Built corrected Python pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })
  const stale = await call(ctx, agent, 'apply_draft', { op: 'get', id: draftId }, 'draft-stale')
  expect(stale).toMatchObject({ stale: true })
  expect((stale.reasons as string[]).join(' ')).toContain('moved from version')
  const refused = await call(ctx, agent, 'apply_draft', {
    op: 'resume', id: draftId, formRevision: 1, jdSha256,
  }, 'draft-stale-resume').catch((error: unknown) => error)
  expect(String(refused)).toContain('draft is stale')
})

it('keys accounts by tenant and refuses drafts bound to missing facts, roles or another account', async () => {
  const { ctx, agent, memory } = await harness()
  const jdSha256 = 'a'.repeat(64)
  const saved = await call(ctx, agent, 'apply_jobs', {
    op: 'save', company: 'Acme', role: 'Data Engineer', url: 'https://jobs.acme.test/1',
    origin: 'https://jobs.acme.test', requisition: 'R-1',
    jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdSha256, text: 'Python and SQL data pipelines.' },
  }, 'bound-posting')
  const postingId = (saved.posting as { id: string }).id
  const fact = (await memory.recordFact({
    category: 'experience', key: 'python', statement: 'Built Python pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })).fact

  const first = await call(ctx, agent, 'apply_account', {
    op: 'save', origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-ref',
  }, 'bound-account')
  const accountId = (first.account as { id: string }).id
  const foreign = await call(ctx, agent, 'apply_account', {
    op: 'save', origin: 'https://other.test', state: 'created', credentialRef: 'foreign-secret',
  }, 'bound-foreign-account')

  const canonical = await call(ctx, agent, 'apply_account', {
    op: 'save', origin: 'https://JOBS.acme.test:443/', state: 'needs_user',
    reason: 'verification email required', verificationRef: 'message-1',
  }, 'bound-canonical-account')
  expect(canonical.account).toMatchObject({ id: accountId, state: 'needs_user', verificationRef: 'message-1' })
  const accounts = await call(ctx, agent, 'apply_account', { op: 'list' }, 'bound-account-list')
  expect(accounts.accounts).toHaveLength(2)
  const read = await call(ctx, agent, 'apply_account', { op: 'get', origin: 'https://jobs.acme.test' }, 'bound-account-get')
  expect(read.account).toMatchObject({ id: accountId, reason: 'verification email required' })

  const noReason = await call(ctx, agent, 'apply_account', {
    op: 'save', origin: 'https://third.test', state: 'needs_user',
  }, 'bound-account-no-reason').catch((error: unknown) => error)
  expect(String(noReason)).toContain('requires a reason')
  const absent = await call(ctx, agent, 'apply_account', {
    op: 'get', origin: 'https://absent.test',
  }, 'bound-account-absent').catch((error: unknown) => error)
  expect(String(absent)).toContain('unknown account')

  const draft = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, accountId, origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
    factRevisions: [{ factId: fact.id, version: fact.version }],
    fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: 'c'.repeat(64) }],
  }, 'bound-draft')
  expect(draft).toMatchObject({ stale: false, draft: { formRevision: 1, status: 'draft' } })
  const draftId = (draft.draft as { id: string }).id

  const foreignAccount = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, accountId: (foreign.account as { id: string }).id,
    origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
  }, 'bound-draft-foreign-account').catch((error: unknown) => error)
  expect(String(foreignAccount)).toContain('belongs to')

  const unknownFact = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
    factRevisions: [{ factId: 'fact-missing', version: 1 }],
  }, 'bound-draft-unknown-fact').catch((error: unknown) => error)
  expect(String(unknownFact)).toContain('unknown fact version')

  const futureFact = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
    factRevisions: [{ factId: fact.id, version: fact.version + 1 }],
  }, 'bound-draft-future-fact').catch((error: unknown) => error)
  expect(String(futureFact)).toContain('unknown fact version')

  const unknownRole = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, roleId: 'role-missing',
    origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
  }, 'bound-draft-unknown-role').catch((error: unknown) => error)
  expect(String(unknownRole)).toContain('unknown role')

  const blocked = await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId, origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', jdSha256,
    taskId: 'task-1', unanswered: ['What is your salary expectation?'], blocker: 'missing answer', unblockCondition: 'save the salary answer',
  }, 'bound-draft-blocked')
  expect(blocked.draft).toMatchObject({ status: 'blocked', formRevision: 2 })
  expect(ctx.employmentActions.core.getCheckpoint('task-1')).toMatchObject({
    phase: 'apply', state: 'blocked', blockedReason: 'missing answer', unblockCondition: 'save the salary answer',
  })
  expect(await ctx.employmentNotifications.list()).toEqual([expect.objectContaining({
    kind: 'draft_blocked',
    severity: 'warning',
    dedupeKey: `apply:draft-blocked:${draftId}:2`,
    deepLink: { sessionId: 'apply-tool-session', taskId: 'task-1', recordKind: 'draft', recordId: draftId },
  })])
  const refused = await call(ctx, agent, 'apply_draft', {
    op: 'resume', id: draftId, formRevision: 2, jdSha256,
  }, 'bound-draft-blocked-resume').catch((error: unknown) => error)
  expect(String(refused)).toContain('missing answer')

  const list = await call(ctx, agent, 'apply_draft', { op: 'list', postingId }, 'bound-draft-list')
  expect(list.drafts).toHaveLength(1)
  expect((list.drafts as { status: string; stale: boolean }[])[0]).toMatchObject({ status: 'blocked', stale: false })
  const absentDraft = await call(ctx, agent, 'apply_draft', { op: 'get', id: 'draft-missing' }, 'bound-draft-absent')
    .catch((error: unknown) => error)
  expect(String(absentDraft)).toContain('unknown draft')
})


it('routes submission reconciliation before any dispatch', async () => {
  const { ctx, agent } = await harness()
  const missing = await call(ctx, agent, 'apply_submit', {
    op: 'reconcile', id: 'submission-missing', lease: 'tab-1', receiptSelector: '#receipt',
  }, 'submit-reconcile-missing').catch((error: unknown) => error)
  expect(String(missing)).toContain('unknown submission')
})

it('refuses submission in review mode before reserving an action', async () => {
  const { ctx, agent } = await harness({ policy: { ...submissionPolicy, mode: 'review' } })
  const fixture = await submissionFixture(ctx, 'review')
  const broker = installNativeBroker(() => receiptResponse())
  const refused = await call(ctx, agent, 'apply_submit', submitCall(fixture, 'review-mode'), 'submit-review-mode')
    .catch((error: unknown) => error)
  expect(String(refused)).toContain('review mode')
  expect(broker.requests).toHaveLength(0)
})

it('refuses a concurrent submission past the per-run cap before any page action', async () => {
  const { ctx, agent } = await harness({ policy: { ...submissionPolicy, perRun: 1, weeklyCap: 2 } })
  const first = await submissionFixture(ctx, '1')
  const second = await submissionFixture(ctx, '2')
  const gate = Promise.withResolvers<undefined>()
  const broker = installNativeBroker(async (request) => {
    if (request.op !== 'click') throw new Error(`unexpected broker operation ${String(request.op)}`)
    await gate.promise
    return receiptResponse()
  })
  const firstOutcome = call(ctx, agent, 'apply_submit', submitCall(first, 'per-run-one'), 'submit-per-run-one')
    .then(value => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))
  while (broker.requests.length === 0) await new Promise(resolve => setTimeout(resolve, 1))
  const secondOutcome = await call(ctx, agent, 'apply_submit', submitCall(second, 'per-run-two'), 'submit-per-run-two')
    .then(value => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))
  expect(secondOutcome.ok).toBe(false)
  if (!secondOutcome.ok) expect(String(secondOutcome.error)).toContain('submission budget is exhausted')
  expect(broker.requests).toHaveLength(1)
  gate.resolve(undefined)
  const settled = await firstOutcome
  expect(settled.ok).toBe(true)
  if (settled.ok) expect(settled.value.submission).toMatchObject({ state: 'confirmed' })
  expect(ctx.employmentActions.core.getBudget('apply-submissions:run:apply-tool-session')).toMatchObject({
    limit: 1, attempted: 1, reserved: 0, confirmed: 1,
  })
})

it('refuses a concurrent submission past the weekly cap across accounts', async () => {
  const { ctx, agent } = await harness({ policy: { ...submissionPolicy, perRun: 2, weeklyCap: 1 } })
  const first = await submissionFixture(ctx, '1')
  const second = await submissionFixture(ctx, '2')
  const gate = Promise.withResolvers<undefined>()
  const broker = installNativeBroker(async (request) => {
    if (request.op !== 'click') throw new Error(`unexpected broker operation ${String(request.op)}`)
    await gate.promise
    return receiptResponse()
  })
  const firstOutcome = call(ctx, agent, 'apply_submit', submitCall(first, 'weekly-one'), 'submit-weekly-one')
    .then(value => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))
  while (broker.requests.length === 0) await new Promise(resolve => setTimeout(resolve, 1))
  const secondOutcome = await call(ctx, agent, 'apply_submit', submitCall(second, 'weekly-two'), 'submit-weekly-two')
    .then(value => ({ ok: true as const, value }), (error: unknown) => ({ ok: false as const, error }))
  expect(secondOutcome.ok).toBe(false)
  if (!secondOutcome.ok) expect(String(secondOutcome.error)).toContain('submission budget is exhausted')
  expect(broker.requests).toHaveLength(1)
  gate.resolve(undefined)
  const settled = await firstOutcome
  expect(settled.ok).toBe(true)
  if (settled.ok) expect(settled.value.submission).toMatchObject({ state: 'confirmed' })
  expect(ctx.employmentActions.core.getBudget(`apply-submissions:week:${weekBucket(Date.now())}`)).toMatchObject({
    limit: 1, attempted: 1, reserved: 0, confirmed: 1,
  })
})

it('directs model CAPTCHA solving through interactive browser tools instead of the token solver', async () => {
  const settings: ApplyAutomationSettings = { ...submissionPolicy, captchaSolver: 'model' }
  const { ctx, agent } = await harness({ policy: settings })
  const broker = installNativeBroker(() => ({ journalId: 'captcha-never' }))
  const interactive = await call(ctx, agent, 'apply_browser', {
    op: 'captcha', lease: 'tab-1', operationId: 'model-challenge', kind: 'recaptcha-v2', siteKey: 'site-key-1',
  }, 'captcha-model').catch((error: unknown) => error)
  expect(String(interactive)).toContain('interactive')
  expect(String(interactive)).toContain('browser_screenshot')
  expect(broker.requests).toHaveLength(0)
})

it('refuses CAPTCHA attempts over budget before any provider request', async () => {
  const settings: ApplyAutomationSettings = { ...submissionPolicy, captchaBudget: 0 }
  const { ctx, agent } = await harness({ policy: settings })
  const broker = installNativeBroker(() => ({ journalId: 'captcha-journal-1' }))
  const captcha = (operationId: string): Record<string, unknown> => ({
    op: 'captcha', lease: 'tab-1', operationId, kind: 'recaptcha-v2', siteKey: 'site-key-1', keyRef: 'solver-key-ref',
  })
  const refused = await call(ctx, agent, 'apply_browser', captcha('challenge-one'), 'captcha-zero')
    .catch((error: unknown) => error)
  expect(String(refused)).toContain('CAPTCHA budget is exhausted')
  expect(broker.requests).toHaveLength(0)

  settings.captchaBudget = 1
  const solved = await call(ctx, agent, 'apply_browser', captcha('challenge-two'), 'captcha-one')
  expect(solved).toMatchObject({ journalId: 'captcha-journal-1' })
  expect(broker.requests).toHaveLength(1)
  expect(broker.requests[0]).toMatchObject({ op: 'captcha', operationId: 'challenge-two' })
  const repeated = await call(ctx, agent, 'apply_browser', captcha('challenge-two'), 'captcha-repeat')
    .catch((error: unknown) => error)
  expect(String(repeated)).toContain('CAPTCHA action is confirmed')

  const exhausted = await call(ctx, agent, 'apply_browser', captcha('challenge-three'), 'captcha-two')
    .catch((error: unknown) => error)
  expect(String(exhausted)).toContain('CAPTCHA budget is exhausted')
  expect(broker.requests).toHaveLength(1)
  expect(ctx.employmentActions.core.getBudget(`apply-captcha:week:${weekBucket(Date.now())}`)).toMatchObject({
    attemptLimit: 1, attempted: 1, reserved: 0, confirmed: 1,
  })
  expect(await ctx.employmentNotifications.list()).toEqual([expect.objectContaining({
    kind: 'captcha_budget_exhausted',
    severity: 'warning',
    dedupeKey: `apply:captcha-budget-exhausted:apply-captcha:week:${weekBucket(Date.now())}`,
    deepLink: { sessionId: 'apply-tool-session' },
  })])
})

it('tracks CAPTCHA spend cap separately and forwards the configured solver', async () => {
  const settings: ApplyAutomationSettings = {
    ...submissionPolicy, captchaBudget: 10, captchaSolver: 'twocaptcha',
    captchaSpendCapUSD: 0.01, captchaAttemptPriceUSD: 0.01,
    captchaPriceSource: 'provider-list', captchaPriceVersion: '2026-12-17',
  }
  const { ctx, agent } = await harness({ policy: settings })
  const broker = installNativeBroker(() => ({ journalId: 'captcha-journal-spend' }))
  const captcha = (operationId: string): Record<string, unknown> => ({
    op: 'captcha', lease: 'tab-1', operationId, kind: 'recaptcha-v2', siteKey: 'site-key-1', keyRef: 'solver-key-ref',
  })
  const solved = await call(ctx, agent, 'apply_browser', captcha('spend-one'), 'captcha-spend-one')
  expect(solved).toMatchObject({ journalId: 'captcha-journal-spend' })
  expect(broker.requests[0]).toMatchObject({ op: 'captcha', solver: 'twocaptcha' })
  const exhausted = await call(ctx, agent, 'apply_browser', captcha('spend-two'), 'captcha-spend-two')
    .catch((error: unknown) => error)
  expect(String(exhausted)).toContain('CAPTCHA spend cap would be exceeded')
  expect(broker.requests).toHaveLength(1)
  expect(ctx.employmentActions.core.getBudget(`apply-captcha:week:${weekBucket(Date.now())}`)).toMatchObject({
    attemptLimit: 10, attempted: 1, reserved: 0, confirmed: 1,
    spendLimitMicros: 10_000, unitPriceMicros: 10_000, reservedMicros: 0, confirmedMicros: 10_000,
  })
  expect(await ctx.employmentNotifications.list()).toEqual([expect.objectContaining({
    kind: 'captcha_budget_exhausted',
    dedupeKey: `apply:captcha-spend-exhausted:apply-captcha:week:${weekBucket(Date.now())}`,
  })])

  settings.captchaSolver = 'local'
  settings.captchaSpendCapUSD = 1
  settings.captchaAttemptPriceUSD = 0
  settings.captchaPriceSource = 'local-endpoint'
  const localRequest = captcha('spend-local')
  delete localRequest.keyRef
  const local = await call(ctx, agent, 'apply_browser', localRequest, 'captcha-spend-local')
  expect(local).toMatchObject({ journalId: 'captcha-journal-spend' })
  expect(broker.requests[1]).toMatchObject({ op: 'captcha', solver: 'local' })

  settings.captchaSolver = 'none'
  const disabled = await call(ctx, agent, 'apply_browser', captcha('spend-disabled'), 'captcha-spend-disabled')
    .catch((error: unknown) => error)
  expect(String(disabled)).toContain('CAPTCHA solver is disabled')
  expect(broker.requests).toHaveLength(2)
})

it('refuses a submission whose prepared manifest is no longer current', async () => {
  const settings: ApplyAutomationSettings = { ...submissionPolicy, weeklyCap: 0 }
  const { ctx, agent } = await harness({ policy: settings })
  const fixture = await submissionFixture(ctx, '1')
  const broker = installNativeBroker(() => receiptResponse())
  const capped = await call(ctx, agent, 'apply_submit', submitCall(fixture, 'stale-one'), 'submit-capped')
    .catch((error: unknown) => error)
  expect(String(capped)).toContain('submission budget is exhausted')
  expect(broker.requests).toHaveLength(0)
  expect(fixture.core.submissions()).toHaveLength(1)

  settings.weeklyCap = 5
  await fixture.memory.recordFact({
    id: fixture.fact.id, category: 'experience', key: 'python-1', statement: 'Built corrected Python pipelines.',
    status: 'confirmed', source: { kind: 'user', quality: 'user_confirmed' },
  })
  const stale = await call(ctx, agent, 'apply_submit', submitCall(fixture, 'stale-two'), 'submit-stale')
    .catch((error: unknown) => error)
  expect(String(stale)).toContain('draft is stale')
  expect(broker.requests).toHaveLength(0)
})

it.each(['dispatched', 'failed'] as const)('reconciles a %s action from receipt evidence', async (state) => {
  const { ctx, agent } = await harness({ policy: submissionPolicy })
  const fixture = await submissionFixture(ctx, '1')
  const prepared = await preparedSubmission(ctx, fixture, state)
  const broker = installNativeBroker(async (request) => {
    if (request.op === 'evidence') return receiptResponse().evidence
    throw new Error(`unexpected broker operation ${String(request.op)}`)
  })
  const actions = ctx.employmentActions.core
  if (state === 'failed') {
    expect(actions.getBudget('manual-budget')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 0 })
  } else {
    expect(actions.getIntent(prepared.actionId)?.state).toBe('dispatched')
  }
  const reconciled = await call(ctx, agent, 'apply_submit', {
    op: 'reconcile', id: prepared.submission.id, lease: 'tab-1', receiptSelector: '#receipt',
  }, `reconcile-${state}`)
  expect(reconciled.submission).toMatchObject({ state: 'confirmed' })
  expect(reconciled.application).toMatchObject({ id: fixture.application.id, status: 'submitted' })
  expect(actions.getIntent(prepared.actionId)?.state).toBe('confirmed')
  expect(actions.getBudget('manual-budget')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 1 })
  expect(broker.requests.map(request => request.op)).toEqual(['evidence'])
})

it('keeps a click without receipt text uncertain and reconciles it from page evidence', async () => {
  const { ctx, agent } = await harness({ policy: submissionPolicy })
  const fixture = await submissionFixture(ctx, '1')
  const broker = installNativeBroker(async (request) => {
    if (request.op === 'click') return { journalId: 'journal-1' }
    if (request.op === 'evidence') return receiptResponse().evidence
    throw new Error(`unexpected broker operation ${String(request.op)}`)
  })
  const pending = await call(ctx, agent, 'apply_submit', submitCall(fixture, 'pending-one'), 'submit-pending')
  const pendingSubmission = pending.submission as { id: string; state: string }
  expect(pendingSubmission.state).toBe('dispatched')
  const actionId = brandString<ActionId>(pendingSubmission.id)
  expect(ctx.employmentActions.core.getIntent(actionId)?.state).toBe('unknown')
  expect(await ctx.employmentNotifications.list()).toEqual([expect.objectContaining({
    kind: 'apply_submission_unknown',
    severity: 'warning',
    dedupeKey: `apply:submission-pending:${pendingSubmission.id}:${pendingSubmission.id}`,
    deepLink: {
      sessionId: 'apply-tool-session', recordKind: 'submission', recordId: pendingSubmission.id,
    },
  })])
  expect(ctx.employmentActions.core.getBudget('apply-submissions:run:apply-tool-session')).toMatchObject({
    reserved: 1, confirmed: 0,
  })

  const reconciled = await call(ctx, agent, 'apply_submit', {
    op: 'reconcile', id: pendingSubmission.id, lease: 'tab-1', receiptSelector: '#receipt',
  }, 'submit-pending-reconcile')
  expect(reconciled.submission).toMatchObject({ state: 'confirmed' })
  expect(reconciled.application).toMatchObject({ id: fixture.application.id, status: 'submitted' })
  expect(ctx.employmentActions.core.getIntent(actionId)?.state).toBe('confirmed')
  expect(ctx.employmentActions.core.getBudget('apply-submissions:run:apply-tool-session')).toMatchObject({
    reserved: 0, confirmed: 1,
  })
  expect(broker.requests.map(request => request.op)).toEqual(['click', 'evidence'])
  expect(await ctx.employmentNotifications.list()).toHaveLength(1)
})

it('notifies once when a submission click fails without a receipt', async () => {
  const { ctx, agent } = await harness({ policy: submissionPolicy })
  const fixture = await submissionFixture(ctx, '1')
  installNativeBroker(async () => { throw new Error('browser disconnected') })
  const failed = await call(ctx, agent, 'apply_submit', submitCall(fixture, 'failed-one'), 'submit-failed')
    .catch((error: unknown) => error)
  expect(String(failed)).toContain('browser disconnected')
  const submission = fixture.core.submissions()[0]
  expect(submission?.state).toBe('unknown')
  const notifications = await ctx.employmentNotifications.list()
  expect(notifications).toEqual([expect.objectContaining({
    kind: 'apply_submission_unknown',
    deepLink: { sessionId: 'apply-tool-session', recordKind: 'submission', recordId: submission?.id },
  })])
})

it('recovers actions and reports blocked checkpoints through apply_submit', async () => {
  const { ctx, agent } = await harness({ policy: submissionPolicy })
  const core = ctx.employmentActions.core
  await core.saveCheckpoint({ taskId: 'task-blocked', phase: 'apply', state: 'blocked', blockedReason: 'missing salary answer' })
  const blocked = await call(ctx, agent, 'apply_submit', { op: 'checkpoints' }, 'submit-checkpoints')
  expect(blocked.checkpoints).toEqual([expect.objectContaining({ taskId: 'task-blocked', blockedReason: 'missing salary answer' })])

  const detach = ctx.employmentActions.attachJournal(async () => 'cancelled')
  await core.ensureBudget('recovery-budget', 1)
  const reserved = await core.reserve({
    actionId: brandString<ActionId>('recover-action'),
    idempotencyKey: 'recover-action-key', kind: 'apply_submission',
    target: { roleId: 'role-1', origin: 'https://jobs-1.acme.test' },
    budgetId: 'recovery-budget', payloadSha256: 'a'.repeat(64),
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  const claim = await core.claim({ actionId: reserved.intent.id, owner: 'fixture', leaseMs: 1_000 })
  await core.settle({
    actionId: reserved.intent.id, owner: 'fixture', fencingToken: claim.intent.fencingToken,
    outcome: 'unknown', error: 'reply lost',
  })
  const recovered = await call(ctx, agent, 'apply_submit', { op: 'recover' }, 'submit-recover')
  expect(recovered.outcomes).toEqual([expect.objectContaining({ resolution: 'failed' })])
  detach()
})


it('carries task/session/account context and probes credentials or correlates read-only verification mail', async () => {
  const { ctx, agent } = await harness()
  const origin = 'https://jobs.acme.test'
  const posting = await ctx.applyStore.core.savePosting({
    company: 'Acme', role: 'Engineer', url: `${origin}/1`, origin, requisition: 'R-1',
    jd: { url: `${origin}/jd/1`, sha256: 'a'.repeat(64) },
  })
  const account = await ctx.applyStore.core.saveAccount({ origin, state: 'unknown' })
  const broker = installNativeBroker((request) => {
    if (request.op === 'tabs') return [{ lease: 'lease-a', accountId: account.id, url: `${origin}/1`, title: 'Fixture' }]
    if (request.op === 'snapshot') return { targetId: 'lease-a', snapshot: 'main text', controls: [] }
    if (request.op === 'probe-account') return { origin, state: 'existing', credentialRef: 'secret-1', credentialRefs: ['secret-1'] }
    throw new Error(`unexpected ${String(request.op)}`)
  })
  ctx.tools.register(defineTool({
    name: 'mcp__gmail__search_emails', description: 'fake read-only Gmail search',
    parameters: { query: { type: 'string' } },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute() {
      return { messages: [{ messageId: 'msg-1', subject: 'Verify your email', from: 'no-reply@jobs.acme.test', receivedAt: '2026-12-16T12:00:00Z', body: 'secret verification body' }] }
    },
  }))
  await call(ctx, agent, 'apply_draft', {
    op: 'save', postingId: posting.posting.id, accountId: account.id, taskId: 'task-a',
    origin, url: `${origin}/1`, jdSha256: 'a'.repeat(64),
  }, 'context-draft')
  const tabs = await executeToolFixture(ctx, {
    callId: ToolCallId('context-tabs'), name: 'apply_browser', arguments: { operation: { op: 'tabs' } },
    signal: new AbortController().signal, agent,
  })
  expect(tabs.isError).toBe(false)
  expect((tabs.value as { result: unknown }).result).toEqual([expect.objectContaining({ lease: 'lease-a', accountId: account.id })])
  expect(broker.envelopes[0]).toMatchObject({ context: { taskId: 'task-a', sessionId: 'apply-tool-session' } })
  const snapshot = await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-a' }, 'context-snapshot')
  expect(snapshot).toMatchObject({ targetId: 'lease-a', snapshot: 'main text' })
  expect(broker.envelopes[1]).toMatchObject({ context: { taskId: 'task-a', sessionId: 'apply-tool-session', accountId: account.id } })

  const probed = await call(ctx, agent, 'apply_account', { op: 'probe', origin }, 'account-probe')
  expect(probed).toMatchObject({ probe: { origin, state: 'existing', credentialRef: 'secret-1', credentialRefs: ['secret-1'] },
    account: { origin, state: 'existing', credentialRef: 'secret-1' } })
  expect(JSON.stringify(probed)).not.toContain('password')

  const correlated = await call(ctx, agent, 'apply_account', { op: 'correlate', origin }, 'account-correlate')
  expect(correlated).toMatchObject({
    origin, matched: true,
    account: { origin, state: 'needs_user', verificationRef: 'gmail:msg-1' },
    messages: [{ connector: 'gmail', messageId: 'msg-1', verificationRef: 'gmail:msg-1' }],
  })
  expect(JSON.stringify(correlated)).not.toContain('secret verification body')
})

it('returns browser screenshots as image attachments and clicks viewport coordinates', async () => {
  const { ctx, agent } = await harness()
  const root = mkdtempSync(join(tmpdir(), 'apply-browser-shot-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const path = join(root, 'shot.png')
  writeFileSync(path, Buffer.from([1]))
  const broker = installNativeBroker((request) => {
    if (request.op === 'browser-screenshot') return { path, bytes: 1, width: 1, height: 1 }
    if (request.op === 'browser-click-at') return { clicked: true, ...request }
    throw new Error(`unexpected ${String(request.op)}`)
  })
  const shotCall = () => executeToolFixture(ctx, {
    callId: ToolCallId('browser-shot'), name: 'browser_screenshot', arguments: {},
    signal: new AbortController().signal, agent,
  })
  const missingStore = await shotCall()
  expect(missingStore).toMatchObject({ isError: true })
  ctx.provide('attachments', {
    saveImage: async ({ data }: { readonly data: Uint8Array }) => ({
      attachmentId: `sha256:${'a'.repeat(64)}`, mediaType: 'image/png', bytes: data.byteLength, width: 1, height: 1,
    }),
  } as never)
  const shot = await shotCall()
  expect(shot).toMatchObject({
    isError: false,
    content: [{ type: 'image', attachment: {
      attachmentId: `sha256:${'a'.repeat(64)}`, mediaType: 'image/png', bytes: 1, width: 1, height: 1,
    } }],
  })
  const clicked = await executeToolFixture(ctx, {
    callId: ToolCallId('browser-click-at'), name: 'browser_click_at',
    arguments: { x: 12, y: 34, targetId: 'lease-a' },
    signal: new AbortController().signal, agent,
  })
  expect(clicked).toMatchObject({ isError: false })
  expect(broker.requests).toContainEqual({ op: 'browser-click-at', x: 12, y: 34, targetId: 'lease-a' })
})

it('records a browser interruption as a task-local blocker and clears it after a fresh observation', async () => {
  const { ctx, agent } = await harness()
  const interruption: ApplyBrowserInterruption = { kind: 'verification', message: 'The site requires verification.', next: 'Complete the visible step, then take a fresh snapshot.' }
  let snapshotCalls = 0
  installNativeBroker((request) => {
    if (request.op === 'snapshot') {
      snapshotCalls += 1
      return snapshotCalls === 1 ? { url: 'https://jobs.acme.test/1', title: 'Verify', text: 'check', interruption } : { url: 'https://jobs.acme.test/1', title: 'Apply', text: 'ok' }
    }
    if (request.op === 'fill') throw new ApplyBrokerError('verification required', 'APPLY_BROWSER_VERIFICATION_REQUIRED', interruption)
    throw new Error(`unexpected ${String(request.op)}`)
  })
  const blocked = await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-1' }, 'interruption-snapshot')
  expect(blocked).toMatchObject({ interruption: { kind: 'verification' } })
  const checkpoint = ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')
  expect(checkpoint).toMatchObject({ taskId: 'session:apply-tool-session', phase: 'browser', state: 'blocked',
    blockedReason: 'verification: The site requires verification.', unblockCondition: interruption.next })
  expect(ctx.employmentActions.core.blockedCheckpoints()).toHaveLength(1)

  const cleared = await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-1' }, 'interruption-clear')
  expect(cleared).toMatchObject({ text: 'ok' })
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({ phase: 'browser', state: 'active' })
  await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-1' }, 'interruption-clear-again')

  const failed = await call(ctx, agent, 'apply_browser', { op: 'fill', lease: 'lease-1', selector: '#name', value: 'x', purpose: 'apply', operationId: 'fill-1' }, 'interruption-fill')
    .catch((error: unknown) => error)
  expect(String(failed)).toContain('The site requires verification')
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({ phase: 'browser', state: 'blocked' })
})


it('maps interruption replies and explicit verification codes from the native client', async () => {
  const { ctx, agent } = await harness()
  let mode: 'code' | 'auth' = 'code'
  installNativeBroker((request) => {
    if (request.op !== 'snapshot') throw new Error(`unexpected ${String(request.op)}`)
    if (mode === 'code') throw new ApplyBrokerError('verification required', 'APPLY_BROWSER_VERIFICATION_REQUIRED')
    throw new ApplyBrokerError('authentication required', 'APPLY_BROWSER_VERIFICATION_REQUIRED', {
      kind: 'authentication', message: 'The site requires sign-in.', next: 'Sign in in the visible tab.',
    })
  })
  const codeOnly = await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-1' }, 'interruption-code')
    .catch((error: unknown) => error)
  expect(String(codeOnly)).toContain('The site requires verification or recovery')
  mode = 'auth'
  const auth = await call(ctx, agent, 'apply_browser', { op: 'snapshot', lease: 'lease-1' }, 'interruption-auth')
    .catch((error: unknown) => error)
  expect(String(auth)).toContain('The site requires sign-in')
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({
    phase: 'browser', state: 'blocked', blockedReason: 'authentication: The site requires sign-in.',
  })
})

it('probes unknown and created accounts, handles unmatched correlation and records generic browser-snapshot blockers', async () => {
  const { ctx, agent } = await harness({ guard: false })
  const origin = 'https://jobs.acme.test'
  let probeState: 'unknown' | 'existing' = 'unknown'
  let snapshotCalls = 0
  const interrupt = { kind: 'authentication', message: 'The site requires sign-in.', next: 'Sign in in the visible tab.' }
  const broker = installNativeBroker((request) => {
    if (request.op === 'probe-account') return { origin, state: probeState, ...probeState === 'existing' ? { credentialRef: 'secret-1' } : {}, credentialRefs: probeState === 'existing' ? ['secret-1'] : [] }
    if (request.op === 'browser-list') return { targets: [null, { targetId: 'lease-b', accountId: 'acct-b' }, {}] }
    if (request.op === 'browser-navigate') return { targetId: 'lease-c', url: 'https://jobs.acme.test/1', title: 'Fixture' }
    if (request.op === 'browser-snapshot') {
      snapshotCalls += 1
      return snapshotCalls <= 2 ? { targetId: 'lease-b', snapshot: 'check', interruption: interrupt } : { targetId: 'lease-b', snapshot: 'ok' }
    }
    if (request.op === 'generate-password') return { id: 'secret-1', label: 'x', origin, kind: 'password' }
    if (request.op === 'fill') throw new Error('offline')
    throw new Error(`unexpected ${String(request.op)}`)
  })
  const unknown = await call(ctx, agent, 'apply_account', { op: 'probe', origin }, 'probe-unknown')
  expect(unknown).toEqual({ probe: { origin, state: 'unknown', credentialRefs: [] } })
  await ctx.applyStore.core.saveAccount({ origin, state: 'created', credentialRef: 'generated-ref' })
  probeState = 'existing'
  const preserved = await call(ctx, agent, 'apply_account', { op: 'probe', origin }, 'probe-created')
  expect(preserved.probe).toEqual({ origin, state: 'existing', credentialRef: 'secret-1', credentialRefs: ['secret-1'] })
  expect(preserved.account).toMatchObject({ state: 'created', credentialRef: 'generated-ref' })
  const unmatched = await call(ctx, agent, 'apply_account', { op: 'correlate', origin }, 'correlate-none')
  expect(unmatched).toEqual({ origin, matched: false, messages: [] })

  const callTool = async (name: string, args: object, id: string) => await executeToolFixture(ctx, {
    callId: ToolCallId(id), name, arguments: args, signal: new AbortController().signal, agent,
  })
  expect((await callTool('browser_list', {}, 'browser-list')).isError).toBe(false)
  expect((await callTool('browser_navigate', { url: 'not a url' }, 'browser-navigate')).isError).toBe(false)
  expect(broker.envelopes.find(message => message.request !== undefined
    && (message.request as { op?: string }).op === 'browser-navigate')?.context).toMatchObject({ sessionId: 'apply-tool-session' })
  expect((await callTool('browser_snapshot', { targetId: 'lease-b' }, 'browser-snapshot-1')).isError).toBe(false)
  expect(broker.envelopes.find(message => message.request !== undefined
    && (message.request as { op?: string }).op === 'browser-snapshot')?.context).toMatchObject({ accountId: 'acct-b' })
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({ phase: 'browser', state: 'blocked' })
  expect((await callTool('browser_snapshot', { targetId: 'lease-b' }, 'browser-snapshot-2')).isError).toBe(false)
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({ phase: 'browser', state: 'blocked' })
  expect((await callTool('browser_snapshot', { targetId: 'lease-b' }, 'browser-snapshot-3')).isError).toBe(false)
  expect(ctx.employmentActions.core.getCheckpoint('session:apply-tool-session')).toMatchObject({ phase: 'browser', state: 'active' })

  const generated = await call(ctx, agent, 'apply_browser', { op: 'generate-password', origin: 'not a url', label: 'x' }, 'invalid-origin')
  expect(generated).toMatchObject({ id: 'secret-1' })
  const generic = await call(ctx, agent, 'apply_browser', { op: 'fill', lease: 'lease-b', selector: '#name', value: 'x', purpose: 'apply', operationId: 'fill-offline' }, 'fill-offline')
    .catch((error: unknown) => error)
  expect(String(generic)).toContain('offline')
})

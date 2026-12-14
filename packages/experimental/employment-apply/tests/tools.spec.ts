/** The real Apply tools accept the operation envelope their declared schema sends. */
import { Context } from '@deepseek-ai/cordis'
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
import ApplyStore from '@deepseek-ai/dsh-employment-apply/store'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import * as ApplyTools from '@deepseek-ai/dsh-employment-apply'
import * as Policy from '@deepseek-ai/dsh-employment-policy'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'

/** Boot the real Apply store, tools and protected policy over an in-memory medium. */
async function harness() {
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
  await ctx.plugin(MemoryStore)
  await ctx.plugin(EmploymentActions)
  await ctx.plugin(ApplyStore)
  await ctx.applyStore.core.putAnswer({ id: 'answer-1', question: 'Fixture question?', answer: 'Fixture answer.', scope: 'global' })
  const agent = { session: { id: 'apply-tool-session' } } as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    await scoped.plugin(ApplyTools)
    await scoped.plugin(Policy, { preset: 'apply' })
  } })
  return { ctx, agent, memory: ctx.memoryStore.core }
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

  const listed = await call(ctx, agent, 'apply_jobs', { op: 'list' }, 'posting-list')
  expect(listed.postings).toHaveLength(1)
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

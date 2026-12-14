/** Immutable submission manifests and receipt-bound completion over the Apply domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { createHash } from 'node:crypto'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ApplyCore, type ApplyEvidence } from '../src/apply-core.ts'
import { applyDomain } from '../src/domain.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

const hash = (letter: string): string => letter.repeat(64)
const textHash = (text: string): string => createHash('sha256').update(text).digest('hex')

/** Open the Apply domain with one fact bound to version 1. */
async function open(): Promise<{ core: ApplyCore; close: () => Promise<void> }> {
  const pool = new MemoryMediaPool()
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(applyDomain)
  const close = async (): Promise<void> => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  const evidence: ApplyEvidence = { factVersion: factId => factId === 'fact-1' ? 1 : undefined, hasRole: () => true }
  const core = new ApplyCore(domain, undefined, evidence)
  if (domain.table('answers').get('answer-1') === undefined) {
    await core.putAnswer({ id: 'answer-1', question: 'Fixture question?', answer: 'Fixture answer.', scope: 'global' })
  }
  return { core, close }
}

/** Build the posting, account, fit, draft and application a submission needs. */
async function fixture(core: ApplyCore) {
  const posting = await core.savePosting({
    company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1',
    requisition: 'R-1', jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a'), text: 'Python and SQL' },
  })
  const account = await core.saveAccount({ origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1' })
  const fit = await core.saveFit({
    postingId: posting.posting.id, jdSha256: hash('a'), rubricVersion: 1,
    factRevisions: [{ factId: 'fact-1', version: 1 }],
    criteria: [{ criterion: 'Python experience', verdict: 'meets', factIds: ['fact-1'], jdQuotes: [] }],
  })
  const draft = await core.saveDraft({
    postingId: posting.posting.id, accountId: account.id, origin: 'https://jobs.acme.test',
    url: 'https://jobs.acme.test/1', jdSha256: hash('a'), resumeArtifactId: 'resume-1', resumeSha256: hash('b'),
    factRevisions: [{ factId: 'fact-1', version: 1 }], answerIds: ['answer-1'],
    fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') }],
  })
  const application = await core.createApplication({
    company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', requisition: 'R-1',
  })
  await core.recordUpload({
    postingId: posting.posting.id, jdSha256: hash('a'), artifactSha256: hash('b'),
    parsedFields: 'Jordan Example jordan@example.test', factRevisions: [{ factId: 'fact-1', version: 1 }],
  })
  return { posting: posting.posting, account, fit, draft, application }
}

const manifest = (parts: Awaited<ReturnType<typeof fixture>>) => ({
  applicationId: parts.application.id, draftId: parts.draft.id, fitId: parts.fit.id,
  postingId: parts.posting.id, accountId: parts.account.id, jdSha256: hash('a'),
  resumeArtifactId: 'resume-1', resumeSha256: hash('b'), answerIds: ['answer-1'],
  factRevisions: [{ factId: 'fact-1', version: 1 }], formRevision: parts.draft.formRevision,
  fieldsSha256: parts.draft.fieldsSha256, idempotencyKey: 'submit-once',
})

describe('submission manifests', () => {
  it('prepares once, confirms only with receipt evidence and completes the application', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const parts = await fixture(core)
    const first = await core.prepareSubmission(manifest(parts))
    const repeated = await core.prepareSubmission(manifest(parts))
    expect(repeated.id).toBe(first.id)
    expect(core.submissions()).toHaveLength(1)

    const text = 'Thank you. Your application was submitted.'
    const confirmed = await core.settleSubmission(first.id, {
      state: 'confirmed', actionId: 'action-1', journalId: 'journal-1',
      receipt: { kind: 'portal', reference: 'receipt-1', evidence: 'Thank you', at: Date.now() },
      evidence: { url: 'https://jobs.acme.test/thanks', title: 'Submitted', text, textSha256: textHash(text),
        receiptText: 'Thank you. Your application was submitted.', capturedAt: Date.now() },
    })
    expect(confirmed.state).toBe('confirmed')
    expect(core.getApplication(parts.application.id)).toMatchObject({
      status: 'submitted', resumeArtifactId: 'resume-1', resumeSha256: hash('b'), receipt: { kind: 'portal' },
    })
  })

  it('refuses a draft whose resume has no verified portal upload', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const parts = await fixture(core)
    const unverified = await core.saveDraft({
      postingId: parts.posting.id, accountId: parts.account.id, origin: 'https://jobs.acme.test',
      url: 'https://jobs.acme.test/1', jdSha256: hash('a'), resumeArtifactId: 'missing-artifact', resumeSha256: hash('e'),
      factRevisions: [{ factId: 'fact-1', version: 1 }], answerIds: ['answer-1'],
      fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') }],
    })
    await expect(core.prepareSubmission({
      ...manifest(parts), draftId: unverified.id, resumeArtifactId: 'missing-artifact', resumeSha256: hash('e'),
      formRevision: unverified.formRevision, fieldsSha256: unverified.fieldsSha256, idempotencyKey: 'no-upload',
    })).rejects.toThrow('no verified portal upload')
  })

  it('refuses confirmation without receipt text or with altered evidence', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const parts = await fixture(core)
    const submission = await core.prepareSubmission(manifest(parts))
    await expect(core.settleSubmission(submission.id, {
      state: 'confirmed', receipt: { kind: 'portal', at: Date.now() },
      evidence: { url: 'https://jobs.acme.test/thanks', title: 'Submitted', text: 'Thanks', textSha256: textHash('Thanks'), capturedAt: Date.now() },
    })).rejects.toThrow('requires portal receipt text')
    await expect(core.settleSubmission(submission.id, {
      state: 'confirmed', receipt: { kind: 'portal', at: Date.now() },
      evidence: { url: 'https://jobs.acme.test/thanks', title: 'Submitted', text: 'Thanks', textSha256: hash('f'),
        receiptText: 'Thanks', capturedAt: Date.now() },
    })).rejects.toThrow('does not match its hash')
    expect(core.getApplication(parts.application.id)?.status).toBe('draft')
  })

  it('leaves the application incomplete on an unknown outcome and refuses a stale fit', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const parts = await fixture(core)
    const submission = await core.prepareSubmission(manifest(parts))
    const dispatched = await core.markSubmissionDispatched(submission.id, 'action-1')
    expect(dispatched.journalId).toBeUndefined()
    const unknown = await core.settleSubmission(submission.id, { state: 'unknown', error: 'reply lost' })
    expect(unknown.state).toBe('unknown')
    expect(core.getApplication(parts.application.id)?.status).toBe('draft')

    await core.savePosting({
      company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1',
      requisition: 'R-1', jd: { url: 'https://jobs.acme.test/jd/2', sha256: hash('d'), text: 'Python and SQL' },
    })
    await expect(core.prepareSubmission({ ...manifest(parts), idempotencyKey: 'second' })).rejects.toThrow('current JD')
  })
})

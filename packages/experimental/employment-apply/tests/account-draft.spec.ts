/** Portal account state and form drafts over the durable Apply domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ApplyCore } from '../src/apply-core.ts'
import { applyDomain } from '../src/domain.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open the Apply domain over one in-memory medium. */
async function open(pool = new MemoryMediaPool()): Promise<{ core: ApplyCore; close: () => Promise<void> }> {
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
  return { core: new ApplyCore(domain), close }
}

/** Open, run, and close against a medium shared with the next open. */
async function once(pool: MemoryMediaPool, body: (core: ApplyCore) => Promise<void>): Promise<void> {
  const opened = await open(pool)
  try {
    await body(opened.core)
  } finally {
    await opened.close()
  }
}

const hash = (letter: string): string => letter.repeat(64)
const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', requisition: 'R-1' }

describe('portal accounts', () => {
  it('keeps one account per tenant and requires a reason for user action', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const first = await core.saveAccount({ origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1' })
    const other = await core.saveAccount({ origin: 'https://other.test', state: 'created' })
    await expect(core.saveAccount({ origin: 'https://jobs.acme.test', state: 'needs_user' })).rejects.toThrow('requires a reason')
    const updated = await core.saveAccount({
      origin: 'https://jobs.acme.test', state: 'needs_user', reason: 'email verification required', verificationRef: 'message-1',
    })
    expect(updated.id).toBe(first.id)
    expect(updated.createdAt).toBe(first.createdAt)
    expect(core.accountFor('https://jobs.acme.test')).toMatchObject({
      state: 'needs_user', reason: 'email verification required', verificationRef: 'message-1',
    })
    expect(core.listAccounts()).toHaveLength(2)
    expect(other.id).not.toBe(first.id)
  })
})

describe('form drafts', () => {
  it('saves a bound draft, refuses mismatched resume revisions and survives restart', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const saved = await core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a'), text: 'Python and SQL' },
    })
    const draft = await core.saveDraft({
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
      resumeArtifactId: 'resume-1', resumeSha256: hash('b'),
      factRevisions: [{ factId: 'fact-1', version: 1 }], answerIds: ['answer-1'],
      fields: [
        { selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') },
        { selector: '#email', name: 'email', type: 'email', valueSha256: hash('d') },
      ],
    })
    expect(draft).toMatchObject({ status: 'draft', formRevision: 1 })
    expect(draft.fieldsSha256).toMatch(/^[a-f0-9]{64}$/u)
    expect(core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a'), resumeSha256: hash('b') }).id).toBe(draft.id)
    expect(() => core.resumeDraft(draft.id, { formRevision: 2, jdSha256: hash('a') })).toThrow('form revision changed')
    expect(() => core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a'), resumeSha256: hash('e') })).toThrow('resume artifact changed')

    const changed = await core.saveDraft({
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
      resumeArtifactId: 'resume-1', resumeSha256: hash('b'), fields: [],
    })
    expect(changed.formRevision).toBe(2)
    expect(() => core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a') })).toThrow('form revision changed')
  })

  it('blocks only the draft with unanswered questions and persists both across restart', async () => {
    const pool = new MemoryMediaPool()
    let blockedId = ''
    let activeId = ''
    await once(pool, async (core) => {
      const first = await core.savePosting({
        ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
      })
      const second = await core.savePosting({
        ...base, role: 'Designer', url: 'https://jobs.acme.test/2', requisition: 'R-2',
        jd: { url: 'https://jobs.acme.test/jd/2', sha256: hash('b') },
      })
      const blocked = await core.saveDraft({
        postingId: first.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
        unanswered: ['What is your salary expectation?'], blocker: 'missing answer',
        unblockCondition: 'save the salary answer',
      })
      const active = await core.saveDraft({
        postingId: second.posting.id, origin: base.origin, url: 'https://jobs.acme.test/2', jdSha256: hash('b'),
      })
      blockedId = blocked.id
      activeId = active.id
      expect(blocked).toMatchObject({ status: 'blocked', unanswered: ['What is your salary expectation?'] })
      expect(active.status).toBe('draft')
      expect(() => core.resumeDraft(blockedId, { formRevision: 1, jdSha256: hash('a') })).toThrow('missing answer')
    })
    await once(pool, async (core) => {
      expect(core.getDraft(blockedId)).toMatchObject({ status: 'blocked' })
      expect(core.resumeDraft(activeId, { formRevision: 1, jdSha256: hash('b') }).status).toBe('draft')
      expect(core.draftsFor()).toHaveLength(2)
    })
  })

  it('refuses a resume request after the posting JD changes', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const saved = await core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
    })
    const draft = await core.saveDraft({ postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a') })
    await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/2', sha256: hash('b') } })
    expect(core.draftStaleness(draft)).toMatchObject({ stale: true })
    expect(() => core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a') })).toThrow('posting JD changed')
  })
})

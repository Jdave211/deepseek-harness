/** Portal account state and form drafts over the durable Apply domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ApplyCore, type ApplyEvidence } from '../src/apply-core.ts'
import { applyDomain } from '../src/domain.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open the Apply domain over one in-memory medium. */
async function open(pool = new MemoryMediaPool(), evidence: ApplyEvidence = {
  factVersion: factId => factId === 'fact-1' ? 1 : undefined,
  hasRole: roleId => roleId === 'role-1',
}): Promise<{ core: ApplyCore; domain: Domain<typeof applyDomain>; close: () => Promise<void> }> {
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
  const core = new ApplyCore(domain, undefined, evidence)
  if (domain.table('answers').get('answer-1') === undefined) {
    await core.putAnswer({ id: 'answer-1', question: 'Fixture question?', answer: 'Fixture answer.', scope: 'global' })
  }
  return { core, domain, close }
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
    const other = await core.saveAccount({ origin: 'https://other.test', state: 'created', credentialRef: 'secret-2' })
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
    await expect(core.saveAccount({ origin: 'https://other.test', state: 'created', credentialRef: 'secret-3' }))
      .rejects.toThrow('cannot change a created account to created')
    await expect(core.saveAccount({ origin: 'https://sso.test', state: 'existing' }))
      .rejects.toThrow('credential reference or an SSO note')
    expect((await core.saveAccount({ origin: 'https://sso.test', state: 'existing', authKind: 'sso' })).authKind).toBe('sso')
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

  it('keys one account per canonical tenant origin and keeps it across restart', async () => {
    const pool = new MemoryMediaPool()
    let accountId = ''
    await once(pool, async (core) => {
      accountId = (await core.saveAccount({ origin: 'https://JOBS.acme.test:443/', state: 'unknown' })).id
      const merged = await core.saveAccount({
        origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1',
      })
      expect(merged).toMatchObject({
        id: accountId, origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1',
      })
      expect(core.listAccounts()).toHaveLength(1)
    })
    await once(pool, async (core) => {
      expect(core.accountFor('https://jobs.acme.test/apply')).toMatchObject({
        id: accountId, state: 'existing', credentialRef: 'secret-1',
      })
    })
  })

  it('normalizes the field inventory and refuses unbound or contradictory drafts', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const saved = await core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
    })
    const input = {
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
      fields: [
        { selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') },
        { selector: '#email', name: 'email', type: 'email', valueSha256: hash('d') },
      ],
    }
    const first = await core.saveDraft(input)
    const reordered = await core.saveDraft({ ...input, fields: [...input.fields].reverse() })
    expect(reordered.id).toBe(first.id)
    expect(reordered.fieldsSha256).toBe(first.fieldsSha256)
    expect(reordered.formRevision).toBe(2)
    expect(core.draftsFor(saved.posting.id)).toHaveLength(1)

    await expect(core.saveDraft({
      ...input, fields: [{ selector: '#name', type: 'text' }, { selector: '#name', type: 'email' }],
    })).rejects.toThrow('repeat a selector')
    await expect(core.saveDraft({ ...input, fields: [{ selector: ' ', type: 'text' }] }))
      .rejects.toThrow('selector and type')
    await expect(core.saveDraft({ ...input, fields: [], resumeArtifactId: 'resume-1' }))
      .rejects.toThrow('artifact id and sha256')
    await expect(core.saveDraft({ ...input, origin: 'https://other.test' }))
      .rejects.toThrow('does not match the posting tenant')
    await expect(core.saveDraft({ ...input, jdSha256: hash('z') }))
      .rejects.toThrow("does not match the posting's current JD")
    await expect(core.saveDraft({ ...input, blocker: 'missing answer' }))
      .rejects.toThrow('at least one unanswered question')
    await expect(core.saveDraft({ ...input, postingId: 'missing' })).rejects.toThrow('unknown posting')
  })

  it('keeps bound facts, answers and the field inventory across restart', async () => {
    const pool = new MemoryMediaPool()
    let draftId = ''
    let fieldsSha256 = ''
    await once(pool, async (core) => {
      const saved = await core.savePosting({
        ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
      })
      const draft = await core.saveDraft({
        postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
        resumeArtifactId: 'resume-1', resumeSha256: hash('b'),
        factRevisions: [{ factId: 'fact-1', version: 1 }], answerIds: ['answer-1'],
        fields: [{ selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') }],
      })
      draftId = draft.id
      fieldsSha256 = draft.fieldsSha256
    })
    await once(pool, async (core) => {
      const resumed = core.resumeDraft(draftId, {
        formRevision: 1, jdSha256: hash('a'), resumeSha256: hash('b'),
      })
      expect(resumed).toMatchObject({
        fieldsSha256, resumeArtifactId: 'resume-1', answerIds: ['answer-1'],
        factRevisions: [{ factId: 'fact-1', version: 1 }],
      })
      expect(resumed.fields).toEqual([{ selector: '#name', name: 'name', type: 'text', valueSha256: hash('c') }])
    })
  })

  it('serializes concurrent account and draft saves to one current record', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const [left, right] = await Promise.all([
      core.saveAccount({ origin: 'https://jobs.acme.test', state: 'unknown' }),
      core.saveAccount({ origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1' }),
    ])
    expect(left.id).toBe(right.id)
    expect(core.listAccounts()).toHaveLength(1)
    expect(core.accountFor('https://jobs.acme.test')).toMatchObject({ state: 'existing' })

    const saved = await core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
    })
    const input = {
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
      factRevisions: [{ factId: 'fact-1', version: 1 }],
    }
    const [first, second] = await Promise.all([core.saveDraft(input), core.saveDraft(input)])
    expect(first.id).toBe(second.id)
    expect(core.draftsFor(saved.posting.id)).toHaveLength(1)
    expect([first.formRevision, second.formRevision].sort((a, b) => a - b)).toEqual([1, 2])
    expect(core.getDraft(first.id)?.formRevision).toBe(2)
  })

  it('collapses legacy duplicate account and draft rows', async () => {
    const { core, domain, close } = await open()
    cleanups.push(close)
    const account = await core.saveAccount({ origin: 'https://jobs.acme.test', state: 'existing', credentialRef: 'secret-1' })
    await domain.table('accounts').put('legacy-account', { ...account, id: 'legacy-account', updatedAt: account.updatedAt - 1 })
    const saved = await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') } })
    await core.saveDraft({ postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'), accountId: 'legacy-account' })
    const draft = await core.saveDraft({ postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a') })
    await domain.table('drafts').put('legacy-draft', { ...draft, id: 'legacy-draft', formRevision: 1, updatedAt: draft.updatedAt - 1 })
    expect(core.listAccounts()).toHaveLength(2)
    expect(core.draftsFor(saved.posting.id)).toHaveLength(2)
    expect(await core.reconcileDuplicates()).toBe(2)
    expect(core.listAccounts()).toHaveLength(1)
    expect(core.draftsFor(saved.posting.id)).toHaveLength(1)
    expect(core.draftsFor(saved.posting.id)[0]?.formRevision).toBe(2)
  })

  it('enforces fact revisions inside the core when resuming', async () => {
    const versions = new Map([['fact-1', 1]])
    const opened = await open(undefined, {
      factVersion: factId => versions.get(factId),
      hasRole: roleId => roleId === 'role-1',
    })
    cleanups.push(opened.close)
    const saved = await opened.core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
    })
    const draft = await opened.core.saveDraft({
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'),
      factRevisions: [{ factId: 'fact-1', version: 1 }],
    })
    versions.set('fact-1', 2)
    expect(() => opened.core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a') }))
      .toThrow('draft is stale: fact fact-1 moved from version 1 to 2')
  })

  it('stales a draft after its saved answer is edited', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const saved = await core.savePosting({
      ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: hash('a') },
    })
    const draft = await core.saveDraft({
      postingId: saved.posting.id, origin: base.origin, url: base.url, jdSha256: hash('a'), answerIds: ['answer-1'],
    })
    await core.putAnswer({ id: 'answer-1', question: 'Fixture question?', answer: 'Edited answer.', scope: 'global' })
    expect(() => core.resumeDraft(draft.id, { formRevision: 1, jdSha256: hash('a') }))
      .toThrow('draft is stale: answer answer-1 moved from revision 1 to 2')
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

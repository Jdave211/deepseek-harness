/** The durable answer bank, backlog and application records over a real storage domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ApplyCore, type ApplyLimits } from '../src/apply-core.ts'
import { applyDomain } from '../src/domain.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open the Apply domain over one in-memory medium. */
async function open(pool = new MemoryMediaPool(), limits?: ApplyLimits): Promise<{ core: ApplyCore; close: () => Promise<void> }> {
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
  return { core: new ApplyCore(domain, limits === undefined ? undefined : () => limits), close }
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

describe('answer bank', () => {
  it('ranks a company answer above a global one and skips an expired answer', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    await core.putAnswer({ question: 'Are you authorized to work here?', answer: 'Yes.', scope: 'global' })
    await core.putAnswer({ question: 'Are you authorized to work here?', answer: 'Yes, permit B.', scope: 'company', company: 'Acme' })
    await core.putAnswer({ question: 'Do you need sponsorship?', answer: 'No.', scope: 'global', expiresAt: Date.now() - 1 })
    expect(core.findAnswers({ question: 'Authorized to work?', company: 'Acme' })).toEqual([
      expect.objectContaining({ answer: 'Yes, permit B.', scope: 'company' }),
      expect.objectContaining({ answer: 'Yes.', scope: 'global' }),
    ])
    expect(core.findAnswers({ question: 'Do you need sponsorship?' })).toEqual([])
  })

  it('hides an answer whose scope does not match the application context', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    await core.putAnswer({ question: 'What is your notice period?', answer: 'Four weeks.', scope: 'company', company: 'Acme' })
    expect(core.findAnswers({ question: 'What is your notice period?', company: 'Globex' })).toEqual([])
    expect(core.findAnswers({ question: 'What is your notice period?', company: 'Acme' })).toHaveLength(1)
  })

  it('matches a short question only exactly', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    await core.putAnswer({ question: 'No', answer: 'No, I do not.', scope: 'global' })
    expect(core.findAnswers({ question: 'Yes' })).toEqual([])
    expect(core.findAnswers({ question: 'No' })).toHaveLength(1)
  })

  it('keeps answers across a restart and deletes them durably', async () => {
    const pool = new MemoryMediaPool()
    await once(pool, async (core) => {
      await core.putAnswer({ question: 'Do you have a driving licence?', answer: 'Yes, category B.', scope: 'global' })
    })
    await once(pool, async (core) => {
      expect(core.listAnswers()).toEqual([expect.objectContaining({ answer: 'Yes, category B.' })])
      expect(await core.removeAnswer(core.listAnswers()[0]!.id)).toBe(true)
    })
    await once(pool, async (core) => {
      expect(core.listAnswers()).toEqual([])
    })
  })

  it('rejects a scoped answer without its scope value', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    await expect(core.putAnswer({ question: 'Salary?', answer: '100', scope: 'company' }))
      .rejects.toThrow('company scope requires company')
  })
})

describe('application records', () => {
  it('records a submission only with a receipt and a tailored resume', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const record = await core.createApplication({
      company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test',
    })
    await expect(core.updateApplication(record.id, { status: 'submitted' }))
      .rejects.toThrow('submitted status requires a portal or email receipt')
    const receipt = { kind: 'portal' as const, reference: 'ACME-48584', at: Date.now() }
    await expect(core.updateApplication(record.id, { status: 'submitted', receipt }))
      .rejects.toThrow('resume_tailor')
    const sha256 = 'a'.repeat(64)
    const submitted = await core.updateApplication(record.id, {
      status: 'submitted', receipt, resumeArtifactId: sha256, resumeSha256: sha256,
    })
    expect(submitted).toMatchObject({ status: 'submitted', receipt: { reference: 'ACME-48584' }, resumeArtifactId: sha256 })
    expect(submitted?.submittedAt).toBeGreaterThan(0)
  })

  it('refuses a second record for the same URL', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const input = { company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test' }
    const first = await core.createApplication(input)
    await expect(core.createApplication(input)).rejects.toThrow('already exists')
    expect(core.listApplications()).toHaveLength(1)
    expect(core.getApplication(first.id)).toBeDefined()
  })

  it('refuses a new record past the weekly cap', async () => {
    const { core, close } = await open(undefined, { perRun: 5, weeklyCap: 2 })
    cleanups.push(close)
    const input = (index: number) => ({
      company: 'Acme', role: 'Engineer', url: `https://jobs.acme.test/${String(index)}`, origin: 'https://jobs.acme.test',
    })
    await core.createApplication(input(1))
    await core.createApplication(input(2))
    await expect(core.createApplication(input(3))).rejects.toThrow('Weekly application cap reached')
  })

  it('refuses a new record past this run cap and allows another run', async () => {
    const { core, close } = await open(undefined, { perRun: 1, weeklyCap: 10 })
    cleanups.push(close)
    const input = (index: number) => ({
      company: 'Acme', role: 'Engineer', url: `https://jobs.acme.test/${String(index)}`, origin: 'https://jobs.acme.test',
    })
    await core.createApplication(input(1), 'session-run-a')
    await expect(core.createApplication(input(2), 'session-run-a')).rejects.toThrow('Run application cap reached')
    await expect(core.createApplication(input(2), 'session-run-b')).resolves.toMatchObject({ createdBy: 'session-run-b' })
  })

  it('keeps one sourced posting per role and marks it applied', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const posting = { company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test', requisition: 'R-1' }
    const first = await core.savePosting(posting)
    expect(first.created).toBe(true)
    const second = await core.savePosting({ ...posting, location: 'Remote' })
    expect(second.created).toBe(false)
    expect(second.posting).toMatchObject({ id: first.posting.id, location: 'Remote', status: 'sourced' })
    expect(core.listPostings()).toHaveLength(1)
    const application = await core.createApplication(posting)
    expect(application.postingId).toBe(first.posting.id)
    expect(core.listPostings('applied')).toEqual([expect.objectContaining({ id: first.posting.id })])
    await core.updatePosting(first.posting.id, { status: 'dismissed' })
    const regained = await core.savePosting(posting)
    expect(regained.posting.status).toBe('sourced')
  })

  it('pauses one application and keeps its unanswered question in the backlog', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const paused = await core.createApplication({ company: 'Acme', role: 'Engineer', url: 'https://a.test/1', origin: 'https://a.test' })
    const other = await core.createApplication({ company: 'Globex', role: 'Designer', url: 'https://g.test/2', origin: 'https://g.test' })
    await core.updateApplication(paused.id, { status: 'paused', unanswered: ['What is your salary expectation?'] })
    await core.updateApplication(other.id, { status: 'paused', unanswered: ['what is your salary expectation'] })
    expect(core.backlog()).toHaveLength(1)
    const [entry] = core.backlog()
    expect(entry?.question).toBe('What is your salary expectation?')
    expect(entry?.applicationIds).toEqual(expect.arrayContaining([paused.id, other.id]))
    expect(core.listApplications('draft')).toEqual([])
  })

  it('keeps records across a restart and drops the backlog once answered', async () => {
    const pool = new MemoryMediaPool()
    let id = ''
    await once(pool, async (core) => {
      const record = await core.createApplication({
        company: 'Acme', role: 'Engineer', url: 'https://a.test/1', origin: 'https://a.test', requisition: '48584',
      })
      id = record.id
      await core.updateApplication(record.id, { status: 'paused', unanswered: ['When can you start?'] })
    })
    await once(pool, async (core) => {
      expect(core.getApplication(id)).toMatchObject({ company: 'Acme', requisition: '48584', status: 'paused' })
      await core.updateApplication(id, { status: 'draft', unanswered: [] })
      expect(core.backlog()).toEqual([])
    })
  })
})

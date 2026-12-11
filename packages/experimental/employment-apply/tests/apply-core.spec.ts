/** The durable answer bank, backlog and application records over a real storage domain. */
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
  it('records a submission only with a receipt', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const record = await core.createApplication({
      company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test',
    })
    await expect(core.updateApplication(record.id, { status: 'submitted' }))
      .rejects.toThrow('submitted status requires a portal or email receipt')
    const submitted = await core.updateApplication(record.id, {
      status: 'submitted', receipt: { kind: 'portal', reference: 'ACME-48584', at: Date.now() },
    })
    expect(submitted).toMatchObject({ status: 'submitted', receipt: { reference: 'ACME-48584' } })
    expect(submitted?.submittedAt).toBeGreaterThan(0)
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

/** Posting identity, JD snapshots and sourcing coverage over the durable Apply domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { defineDomain, DomainFacility, domainTable } from '@deepseek-ai/dsh-storage-domain'
import z from 'zod'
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

const jdHash = (letter: string): string => letter.repeat(64)

describe('posting identity', () => {
  it('resolves URL aliases of one tenant and requisition to a single posting', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Staff Engineer', origin: 'https://jobs.acme.test' }

    const first = await core.savePosting({
      ...base, requisition: 'R-1',
      url: 'https://Jobs.Acme.Test:443/apply/1/?utm_source=feed&utm_campaign=spring#application',
    })
    expect(first.created).toBe(true)
    expect(first.posting.aliases).toEqual(['https://jobs.acme.test/apply/1'])

    const trackingOnly = await core.savePosting({ ...base, requisition: 'R-1', url: 'https://jobs.acme.test/apply/1/' })
    expect(trackingOnly.created).toBe(false)
    expect(trackingOnly.posting.id).toBe(first.posting.id)
    expect(trackingOnly.posting.aliases).toHaveLength(1)

    const alternatePath = await core.savePosting({
      ...base, requisition: 'R-1', url: 'https://jobs.acme.test/roles/1',
      aliases: ['https://jobs.acme.test/apply/1/?referrer=mail'],
    })
    expect(alternatePath.posting.id).toBe(first.posting.id)
    expect(alternatePath.posting.aliases).toEqual([
      'https://jobs.acme.test/apply/1', 'https://jobs.acme.test/roles/1',
    ])

    const distinct = await core.savePosting({ ...base, requisition: 'R-2', url: 'https://jobs.acme.test/apply/1' })
    expect(distinct.created).toBe(true)
    expect(distinct.posting.id).not.toBe(first.posting.id)
    expect(core.listPostings()).toHaveLength(2)
  })

  it('reads version-1 posting records and stamps the next write with version 2', async () => {
    const pool = new MemoryMediaPool()
    const legacyDomain = defineDomain({
      name: 'employment_apply',
      version: 1,
      tables: {
        answers: domainTable<string, Record<string, unknown>>(z.record(z.string(), z.unknown())),
        applications: domainTable<string, Record<string, unknown>>(z.record(z.string(), z.unknown())),
        postings: domainTable<string, Record<string, unknown>>(z.record(z.string(), z.unknown())),
      },
    })
    const ctx = new Context()
    const backend = new MemoryStorageBackend(pool)
    ctx.provide('storage', { backend: { get: () => backend } })
    const facility = new DomainFacility(ctx, { backend: 'memory' })
    const legacy = await facility.open(legacyDomain)
    await legacy.table('postings').put('posting-legacy', {
      id: 'posting-legacy', company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1',
      origin: 'https://jobs.acme.test', requisition: 'R-1', status: 'sourced', discoveredAt: 1, updatedAt: 1,
    })
    await legacy.close()
    await facility.closeAll()
    await ctx.fiber.dispose()

    await once(pool, async (core) => {
      expect(core.listPostings()).toEqual([expect.objectContaining({
        id: 'posting-legacy', aliases: [], jdSnapshots: [],
      })])
      const merged = await core.savePosting({
        company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test', requisition: 'R-1',
      })
      expect(merged.created).toBe(false)
      expect(merged.posting.id).toBe('posting-legacy')
    })
  })

  it('serializes concurrent posting and application saves for one requisition', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', requisition: 'R-1' }
    const [left, right] = await Promise.all([
      core.savePosting({ ...base, url: 'https://jobs.acme.test/1' }),
      core.savePosting({ ...base, url: 'https://jobs.acme.test/2' }),
    ])
    expect(left.posting.id).toBe(right.posting.id)
    expect(core.listPostings()).toHaveLength(1)

    const created = await Promise.allSettled([
      core.createApplication({ ...base, url: 'https://jobs.acme.test/1' }),
      core.createApplication({ ...base, url: 'https://jobs.acme.test/2' }),
    ])
    expect(created.filter(result => result.status === 'fulfilled')).toHaveLength(1)
    expect(created.filter(result => result.status === 'rejected')).toHaveLength(1)
    expect(core.listApplications()).toHaveLength(1)
  })

  it('merges aliases without a requisition and fills a later requisition', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test' }
    const first = await core.savePosting({ ...base, url: 'https://jobs.acme.test/1?ref=feed' })
    const second = await core.savePosting({ ...base, url: 'https://jobs.acme.test/1/' })
    expect(second.posting.id).toBe(first.posting.id)

    const href = await core.savePosting({
      ...base, url: 'https://jobs.acme.test/jobs/42', aliases: ['https://jobs.acme.test/1/'],
    })
    expect(href.posting.id).toBe(first.posting.id)
    expect(core.listPostings()[0]!.aliases).toEqual([
      'https://jobs.acme.test/1',
      'https://jobs.acme.test/jobs/42',
    ])

    const withRequisition = await core.savePosting({ ...base, requisition: 'R-9', url: 'https://jobs.acme.test/1' })
    expect(withRequisition.posting.id).toBe(first.posting.id)
    expect(withRequisition.posting.requisition).toBe('R-9')

    const conflicting = await core.savePosting({ ...base, requisition: 'R-10', url: 'https://jobs.acme.test/1' })
    expect(conflicting.created).toBe(true)
    expect(conflicting.posting.requisition).toBe('R-10')
  })

  it('refuses an alias or JD URL outside the posting origin', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1' }
    await expect(core.savePosting({ ...base, aliases: ['https://other.test/1'] })).rejects.toThrow('not on the supplied origin')
    await expect(core.savePosting({
      ...base, jd: { url: 'https://other.test/jd', sha256: jdHash('a') },
    })).rejects.toThrow('not on the posting origin')
  })

  it('refuses a second application for another URL alias of one posting', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', requisition: 'R-1' }
    const saved = await core.savePosting({
      ...base, url: 'https://jobs.acme.test/apply/1', aliases: ['https://jobs.acme.test/roles/1'],
    })
    const application = await core.createApplication({ ...base, url: 'https://jobs.acme.test/apply/1' })
    expect(application.postingId).toBe(saved.posting.id)
    await expect(core.createApplication({ ...base, url: 'https://jobs.acme.test/roles/1' }))
      .rejects.toThrow('already exists')
    expect(core.listApplications()).toHaveLength(1)
  })

  it('creates separate applications for distinct requisitions sharing one URL', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1' }
    const first = await core.savePosting({ ...base, requisition: 'R-1' })
    const second = await core.savePosting({ ...base, requisition: 'R-2' })
    expect(second.posting.id).not.toBe(first.posting.id)
    const left = await core.createApplication({ ...base, requisition: 'R-1' })
    const right = await core.createApplication({ ...base, requisition: 'R-2' })
    expect(left.postingId).toBe(first.posting.id)
    expect(right.postingId).toBe(second.posting.id)
    expect(core.listApplications()).toHaveLength(2)
  })

  it('reuses one application identity across posting URL aliases', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', requisition: 'R-1' }
    await core.savePosting({ ...base, url: 'https://jobs.acme.test/apply/1?utm_source=feed' })
    const application = await core.createApplication({ ...base, url: 'https://jobs.acme.test/apply/1/' })
    expect(application.postingId).toBeDefined()
    await expect(core.createApplication({ ...base, url: 'https://jobs.acme.test/apply/1#top' }))
      .rejects.toThrow('already exists')
  })
})

describe('JD evidence', () => {
  it('appends changed JD snapshots and marks an existing draft stale across restart', async () => {
    const pool = new MemoryMediaPool()
    let applicationId = ''
    let postingId = ''
    await once(pool, async (core) => {
      const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', requisition: 'R-1' }
      const created = await core.savePosting({
        ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a'), title: 'Engineer' },
      })
      postingId = created.posting.id
      expect(created.posting.jdSnapshots).toHaveLength(1)
      expect(created.posting.jdSnapshots[0]).toMatchObject({ sha256: jdHash('a'), title: 'Engineer' })
      expect(created.posting.jdSnapshots[0]?.capturedAt).toEqual(expect.any(Number))

      const unchanged = await core.savePosting({
        ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a') },
      })
      expect(unchanged.jdChanged).toBe(false)
      expect(unchanged.posting.jdSnapshots).toHaveLength(1)

      const application = await core.createApplication(base)
      applicationId = application.id
      expect(application.postingJdSha256).toBe(jdHash('a'))

      const changed = await core.savePosting({
        ...base, jd: { url: 'https://jobs.acme.test/jd/2', sha256: jdHash('b'), source: 'primary' },
      })
      expect(changed.jdChanged).toBe(true)
      expect(changed.posting.jdChangedAt).toEqual(expect.any(Number))
      expect(changed.posting.jdSnapshots.map(snapshot => snapshot.sha256)).toEqual([jdHash('a'), jdHash('b')])
      expect(changed.staleApplicationIds).toEqual([applicationId])
      expect(core.getApplication(applicationId)).toMatchObject({ postingJdSha256: jdHash('a'), staleReason: 'jd-changed' })
      expect(core.getApplication(applicationId)?.staleAt).toEqual(expect.any(Number))
    })
    await once(pool, async (core) => {
      const [stored] = core.listPostings()
      expect(stored).toMatchObject({ id: postingId })
      expect(stored?.jdSnapshots.map(snapshot => snapshot.sha256)).toEqual([jdHash('a'), jdHash('b')])
      expect(core.getApplication(applicationId)).toMatchObject({ staleReason: 'jd-changed', postingJdSha256: jdHash('a') })
    })
  })

  it('clears staleness when the JD returns to the captured version', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', requisition: 'R-1' }
    await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a') } })
    const application = await core.createApplication(base)
    const changed = await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/2', sha256: jdHash('b') } })
    expect(changed.staleApplicationIds).toEqual([application.id])
    expect(core.isApplicationStale(core.getApplication(application.id)!)).toBe(true)
    const restored = await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a') } })
    expect(restored.posting.jdSnapshots.map(snapshot => snapshot.sha256)).toEqual([jdHash('a'), jdHash('b'), jdHash('a')])
    expect(restored.staleApplicationIds).toEqual([])
    expect(core.getApplication(application.id)).not.toHaveProperty('staleReason')
    expect(core.isApplicationStale(core.getApplication(application.id)!)).toBe(false)
  })

  it('does not mark a submitted application stale', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const base = { company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1', requisition: 'R-1' }
    await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a') } })
    const application = await core.createApplication(base)
    await core.updateApplication(application.id, {
      status: 'submitted',
      receipt: { kind: 'portal', at: Date.now() },
      resumeArtifactId: 'resume-1',
      resumeSha256: jdHash('c'),
    })
    const changed = await core.savePosting({ ...base, jd: { url: 'https://jobs.acme.test/jd/2', sha256: jdHash('b') } })
    expect(changed.jdChanged).toBe(true)
    expect(changed.staleApplicationIds).toEqual([])
    expect(core.getApplication(application.id)).not.toHaveProperty('staleReason')
  })
})

describe('upload evidence', () => {
  it('persists normalized portal-parsed fields and refuses a stale JD binding', async () => {
    const pool = new MemoryMediaPool()
    let uploadId = ''
    let postingId = ''
    await once(pool, async (core) => {
      const saved = await core.savePosting({
        company: 'Acme', role: 'Engineer', origin: 'https://jobs.acme.test', url: 'https://jobs.acme.test/1',
        requisition: 'R-1', jd: { url: 'https://jobs.acme.test/jd/1', sha256: jdHash('a'), text: 'Python and SQL' },
      })
      postingId = saved.posting.id
      const upload = await core.recordUpload({
        postingId, jdSha256: jdHash('a'), artifactSha256: jdHash('b'),
        parsedFields: 'Jordan  Example\n jordan@example.test ', factRevisions: [{ factId: 'fact-1', version: 1 }],
      })
      uploadId = upload.id
      expect(upload.parsedFields).toBe('Jordan Example jordan@example.test')
      expect(upload.parsedFieldsSha256).toMatch(/^[a-f0-9]{64}$/u)
      await expect(core.recordUpload({
        postingId, jdSha256: jdHash('c'), artifactSha256: jdHash('b'),
        parsedFields: 'Jordan Example', factRevisions: [{ factId: 'fact-1', version: 1 }],
      })).rejects.toThrow('does not match')
    })
    await once(pool, async (core) => {
      expect(core.getUpload(uploadId)).toMatchObject({ postingId, parsedFields: 'Jordan Example jordan@example.test' })
      expect(core.listUploads(postingId)).toHaveLength(1)
    })
  })
})

describe('sourcing coverage', () => {
  it('records a failed pass as incomplete and never reports empty coverage as complete', async () => {
    const pool = new MemoryMediaPool()
    await once(pool, async (core) => {
      expect(core.coverage()).toEqual({ complete: false, latest: [], reason: 'no sourcing pass recorded' })
      await expect(core.recordDiscovery({ source: 'company site', outcome: 'incomplete' }))
        .rejects.toThrow('requires a reason')
      await expect(core.recordDiscovery({ source: 'company site', outcome: 'complete', postingIds: ['posting-missing'] }))
        .rejects.toThrow('unknown posting')
      const failed = await core.recordDiscovery({
        source: 'company site', query: 'engineer', outcome: 'incomplete', reason: 'listing page returned 403',
      })
      expect(failed).toMatchObject({ outcome: 'incomplete', reason: 'listing page returned 403', postingIds: [] })
      expect(core.coverage().complete).toBe(false)
      expect(core.coverage().reason).toContain('403')
      await core.recordDiscovery({ source: 'aggregator', outcome: 'complete' })
      expect(core.coverage()).toMatchObject({ complete: false })
    })
    await once(pool, async (core) => {
      expect(core.coverage().latest.map(discovery => discovery.source)).toEqual(['aggregator', 'company site'])
      expect(core.coverage().complete).toBe(false)
      await core.recordDiscovery({ source: 'company site', outcome: 'complete' })
      expect(core.coverage().complete).toBe(true)
      expect(core.coverage().reason).toBeUndefined()
    })
  })
})

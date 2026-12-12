/** Versioned fact history, bounded context assembly and the Interview read-only selector. */
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { answerBankSource, MemoryCore, USER_SOURCE } from '../src/core.ts'
import { memoryDomain } from '../src/domain.ts'
import { MemorySelector } from '../src/selector.ts'
import type { InterviewScope } from '../src/types.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open the shared-memory domain over one in-memory medium. */
async function open(pool = new MemoryMediaPool()): Promise<{ core: MemoryCore; close: () => Promise<void> }> {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(memoryDomain)
  const close = async (): Promise<void> => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  return { core: new MemoryCore(domain), close }
}

/** Open, run, and close against a medium shared with the next open. */
async function once(pool: MemoryMediaPool, body: (core: MemoryCore) => Promise<void>): Promise<void> {
  const opened = await open(pool)
  try {
    await body(opened.core)
  } finally {
    await opened.close()
  }
}

describe('fact history', () => {
  it('appends a correction and preserves the superseded version', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const first = await core.recordFact({
      category: 'experience', key: 'experience.acme.staff', statement: 'Led the platform team.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const second = await core.recordFact({
      id: first.fact.id, category: 'experience', key: 'experience.acme.staff', statement: 'Led a platform team of twelve.',
      status: 'confirmed', source: USER_SOURCE,
    })
    expect(second.fact.version).toBe(2)
    expect(second.previous?.version).toBe(1)
    expect(core.getFact(first.fact.id)).toMatchObject({ version: 2, statement: 'Led a platform team of twelve.' })
    expect(core.getFact(first.fact.id, 1)).toMatchObject({ version: 1, supersededBy: 2 })
    expect(core.factHistory(first.fact.id).map(fact => fact.version)).toEqual([1, 2])
  })

  it('keeps a model proposal unconfirmed and supersedes the earlier value', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const confirmed = await core.recordFact({
      category: 'skill', key: 'skill.typescript', statement: 'TypeScript since 2019.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const proposed = await core.recordFact({
      id: confirmed.fact.id, category: 'skill', key: 'skill.typescript', statement: 'TypeScript since 2018.',
      status: 'unconfirmed', source: { kind: 'model', quality: 'model_derived' },
    })
    expect(proposed.fact).toMatchObject({ status: 'unconfirmed', source: { kind: 'model', quality: 'model_derived' } })
    expect(core.getFact(confirmed.fact.id)?.status).toBe('unconfirmed')
  })

  it('serializes concurrent corrections so no version or statement is lost', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const first = await core.recordFact({
      category: 'experience', key: 'experience.acme', statement: 'Version one.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const writes = await Promise.all(Array.from({ length: 8 }, async (_, index) => await core.recordFact({
      id: first.fact.id,
      category: 'experience',
      key: 'experience.acme',
      statement: `Correction ${String(index + 1)}.`,
      status: 'confirmed',
      source: USER_SOURCE,
    })))
    expect(writes.map(write => write.fact.version).sort((left, right) => left - right))
      .toEqual([2, 3, 4, 5, 6, 7, 8, 9])
    const history = core.factHistory(first.fact.id)
    expect(history.map(fact => fact.version)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(history.filter(fact => fact.supersededBy === undefined)).toHaveLength(1)
    expect(core.getFact(first.fact.id)?.version).toBe(9)
  })

  it('keeps a proposal beside a confirmed fact with the same key', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const confirmed = await core.recordFact({
      category: 'skill', key: 'skill.typescript', statement: 'TypeScript since 2019.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const proposal = await core.recordFact({
      category: 'skill', key: 'skill.typescript', statement: 'TypeScript since 2018.',
      status: 'unconfirmed', source: { kind: 'model', quality: 'model_derived' },
    })
    expect(proposal.fact.id).not.toBe(confirmed.fact.id)
    expect(core.currentFacts(confirmed.fact.candidateId)).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: confirmed.fact.id, status: 'confirmed' }),
      expect.objectContaining({ id: proposal.fact.id, status: 'unconfirmed' }),
    ]))
  })

  it('imports an answer-bank entry as an unverified assertion and confirms through the trusted path', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const assertion = await core.recordFact({
      category: 'availability', key: 'availability.notice', statement: 'Four weeks.',
      status: 'unconfirmed', source: answerBankSource('answer-1'),
    })
    expect(assertion.fact.source).toEqual({ kind: 'answer_bank', reference: 'answer-1', quality: 'unverified' })
    const confirmed = await core.confirmFact(assertion.fact.id, 'Four weeks from acceptance.', USER_SOURCE)
    expect(confirmed).toMatchObject({ version: 2, status: 'confirmed', statement: 'Four weeks from acceptance.' })
  })

  it('survives a cold restart with the same revisions', async () => {
    const pool = new MemoryMediaPool()
    let id: import('../src/types.ts').FactId | undefined
    const opened = await open(pool)
    try {
      const learned = await opened.core.recordFact({
        category: 'education', key: 'education.degree', statement: 'BSc Computer Science.',
        status: 'confirmed', source: USER_SOURCE,
      })
      id = learned.fact.id
    } finally {
      await opened.close()
    }
    if (id === undefined) throw new Error('the fixture recorded no fact')
    await once(pool, async (core) => {
      expect(core.getFact(id)).toMatchObject({ version: 1, statement: 'BSc Computer Science.' })
    })
  })
})

describe('exact role records', () => {
  it('serializes an employer update by id against a concurrent update by name', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const company = await core.saveCompany({ name: 'Acme' })
    const [byId, byName] = await Promise.all([
      core.saveCompany({ id: company.id, name: 'Acme', domain: 'acme.test' }),
      core.saveCompany({ name: 'Acme', aliases: ['ACME Corp'] }),
    ])
    expect(new Set([byId.revision, byName.revision])).toEqual(new Set([2, 3]))
    expect(core.getCompany(company.id)).toMatchObject({
      revision: 3,
      domain: 'acme.test',
      aliases: ['ACME Corp'],
    })
  })

  it('matches only an exact requisition or URL and keeps earlier job-description revisions', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const first = await core.saveRole({
      company: 'Acme', title: 'Staff Engineer', requisition: 'REQ-17',
      url: 'https://jobs.acme.test/req-17', origin: 'https://jobs.acme.test',
      jdText: 'Build the platform.', source: 'portal',
    })
    const other = await core.saveRole({
      company: 'Acme', title: 'Staff Engineer', requisition: 'REQ-18',
      url: 'https://jobs.acme.test/req-18', origin: 'https://jobs.acme.test',
      jdText: 'Build another platform.', source: 'portal',
    })
    expect(other.id).not.toBe(first.id)
    const revised = await core.saveRole({
      companyId: first.companyId, title: 'Staff Engineer', requisition: 'REQ-17',
      url: 'https://jobs.acme.test/req-17', origin: 'https://jobs.acme.test',
      jdText: 'Build the platform, now with GraphQL.', source: 'portal',
    })
    expect(revised.id).toBe(first.id)
    expect(revised.revision).toBe(2)
    expect(core.roleHistory(first.id)).toEqual([expect.objectContaining({ revision: 1, jdText: 'Build the platform.' })])
  })
})

describe('bounded context', () => {
  it('admits only the fact bound, truncates the job description and changes its hash after a correction', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const role = await core.saveRole({
      company: 'Globex', title: 'Principal Engineer', requisition: 'G-1',
      url: 'https://globex.test/g-1', origin: 'https://globex.test',
      jdText: 'Lead the platform and the people who run it.', source: 'portal',
    })
    const about = await core.recordFact({
      category: 'identity', key: 'identity.headline', statement: 'Platform engineer.',
      status: 'confirmed', source: USER_SOURCE,
    })
    await core.recordFact({
      category: 'experience', key: 'experience.globex', statement: 'Scaled the fleet to 4,000 nodes.',
      status: 'confirmed', source: USER_SOURCE, companyId: role.companyId, roleId: role.id,
    })
    await core.recordFact({
      category: 'skill', key: 'skill.go', statement: 'Go since 2021.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const limits = { maxFacts: 2, maxJdChars: 9 }
    const manifest = await core.buildContext({ task: 'apply', roleId: role.id }, limits)
    expect(manifest.facts).toHaveLength(2)
    expect(manifest.omittedFacts).toBe(1)
    expect(manifest.role).toMatchObject({ roleId: role.id, revision: 1, jdExcerpt: 'Lead the ', jdTruncated: true })
    expect(manifest.company).toMatchObject({ companyId: role.companyId, name: 'Globex' })
    expect(manifest.contentHash).toMatch(/^[a-f0-9]{64}$/u)

    await core.recordFact({
      id: about.fact.id, category: 'identity', key: 'identity.headline', statement: 'Staff platform engineer.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const corrected = await core.buildContext({ task: 'apply', roleId: role.id }, limits)
    expect(corrected.contentHash).not.toBe(manifest.contentHash)
    expect(corrected.facts.map(fact => fact.statement)).toContain('Staff platform engineer.')
  })

  it('excludes a superseded version from the next manifest', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const original = await core.recordFact({
      category: 'identity', key: 'identity.location', statement: 'Lives in Berlin.',
      status: 'confirmed', source: USER_SOURCE,
    })
    await core.recordFact({
      id: original.fact.id, category: 'identity', key: 'identity.location', statement: 'Lives in Lisbon.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const manifest = await core.buildContext({ task: 'outbound' }, { maxFacts: 10, maxJdChars: 0 })
    expect(manifest.facts).toEqual([expect.objectContaining({ version: 2, statement: 'Lives in Lisbon.' })])
  })
})

describe('artifact staleness', () => {
  it('excludes model-derived proposals from default context while explicit hypotheses remain available', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const confirmed = await core.recordFact({
      category: 'skill', key: 'skill.rust', statement: 'Rust since 2022.', status: 'confirmed', source: USER_SOURCE,
    })
    await core.recordFact({
      category: 'skill', key: 'skill.rust', statement: 'Rust since 2018.', status: 'unconfirmed',
      source: { kind: 'model', quality: 'model_derived' },
    })
    const manifest = await core.buildContext({ task: 'apply' }, { maxFacts: 10, maxJdChars: 0 })
    expect(manifest.facts).toEqual([expect.objectContaining({ factId: confirmed.fact.id, statement: 'Rust since 2022.' })])
    expect(manifest.facts.some(fact => fact.statement === 'Rust since 2018.')).toBe(false)
    const hypotheses = await core.buildContext({ task: 'apply', includeDerived: true }, { maxFacts: 10, maxJdChars: 0 })
    expect(hypotheses.facts.map(fact => fact.statement)).toEqual(expect.arrayContaining(['Rust since 2018.']))
  })

  it('does not expose a model-derived proposal through the Interview selector', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const proposal = await core.recordFact({
      category: 'experience', key: 'experience.proposed', statement: 'Perhaps led a migration.',
      status: 'unconfirmed', source: { kind: 'model', quality: 'model_derived' },
    })
    const selector = new MemorySelector(core, { maxJdChars: 100 })
    const scope: InterviewScope = {
      candidateId: proposal.fact.candidateId,
      categories: ['experience'],
    }
    expect(selector.search(scope, { text: 'migration' })).toEqual([])
    expect(selector.select(scope, 'fact', proposal.fact.id)).toMatchObject({ ok: false })
  })

  it('uses the role employer when only a role scopes the context', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const employerA = await core.saveCompany({ name: 'Employer A' })
    const employerB = await core.saveCompany({ name: 'Employer B' })
    const role = await core.saveRole({
      companyId: employerA.id, title: 'Engineer', requisition: 'A-1',
      url: 'https://a.test/a-1', origin: 'https://a.test', source: 'portal',
    })
    const own = await core.recordFact({
      category: 'experience', key: 'experience.a', statement: 'Employer A evidence.', status: 'confirmed',
      source: USER_SOURCE, companyId: employerA.id, roleId: role.id,
    })
    const foreign = await core.recordFact({
      category: 'experience', key: 'experience.b', statement: 'Employer B evidence.', status: 'confirmed',
      source: USER_SOURCE, companyId: employerB.id,
    })
    const manifest = await core.buildContext({ task: 'apply', roleId: role.id }, { maxFacts: 10, maxJdChars: 100 })
    expect(manifest.company).toMatchObject({ companyId: employerA.id, name: 'Employer A' })
    expect(manifest.facts.map(fact => fact.factId)).toContain(own.fact.id)
    expect(manifest.facts.map(fact => fact.factId)).not.toContain(foreign.fact.id)
    await expect(core.buildContext({ task: 'apply', roleId: role.id, companyId: employerB.id }, { maxFacts: 10, maxJdChars: 0 }))
      .rejects.toThrow(`belongs to company ${employerA.id}`)
  })

  it('marks a resume stale after a bound fact changes', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const fact = await core.recordFact({
      category: 'experience', key: 'experience.acme', statement: 'Owned billing.',
      status: 'confirmed', source: USER_SOURCE,
    })
    const artifact = await core.recordArtifact({
      kind: 'resume', factRevisions: [{ factId: fact.fact.id, version: fact.fact.version }], sha256: 'a'.repeat(64),
    })
    expect(core.artifactStaleness(artifact)).toEqual({ stale: false, reasons: [] })
    await core.recordFact({
      id: fact.fact.id, category: 'experience', key: 'experience.acme', statement: 'Owned billing and payments.',
      status: 'confirmed', source: USER_SOURCE,
    })
    expect(core.artifactStaleness(artifact)).toMatchObject({ stale: true, reasons: [expect.stringContaining('version 1')] })
  })
})

describe('Interview selector', () => {
  it('returns only standard, in-scope facts and refuses private or other-role records', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const role = await core.saveRole({
      company: 'Initech', title: 'Backend Engineer', requisition: 'I-9',
      url: 'https://initech.test/i-9', origin: 'https://initech.test',
      jdText: 'Own the billing service.', source: 'portal',
    })
    const visible = await core.recordFact({
      category: 'experience', key: 'experience.initech', statement: 'Owned the billing service.',
      status: 'confirmed', source: USER_SOURCE, companyId: role.companyId, roleId: role.id,
    })
    const privateFact = await core.recordFact({
      category: 'compensation', key: 'compensation.target', statement: 'Targets 240k.',
      status: 'confirmed', source: USER_SOURCE, confidentiality: 'private',
    })
    const otherRoleFact = await core.recordFact({
      category: 'experience', key: 'experience.other', statement: 'Other role evidence.',
      status: 'confirmed', source: USER_SOURCE, companyId: role.companyId,
      roleId: (await core.saveRole({
        companyId: role.companyId, title: 'Other', requisition: 'I-10',
        url: 'https://initech.test/i-10', origin: 'https://initech.test', source: 'portal',
      })).id,
    })
    const selector = new MemorySelector(core, { maxJdChars: 20 })
    const scope: InterviewScope = {
      candidateId: await core.ensureCandidate(),
      roleId: role.id,
      companyId: role.companyId,
      categories: ['identity', 'experience', 'skill', 'compensation'],
    }
    const found = selector.search(scope, { text: 'billing' })
    expect(found).toEqual([expect.objectContaining({ factId: visible.fact.id, version: 1 })])
    expect(selector.select(scope, 'fact', privateFact.fact.id)).toMatchObject({ ok: false })
    expect(selector.select(scope, 'fact', otherRoleFact.fact.id)).toMatchObject({ ok: false })
    const roleSnapshot = selector.select(scope, 'role', role.id)
    expect(roleSnapshot).toMatchObject({ ok: true, content: { kind: 'role', jdExcerpt: 'Own the billing serv', jdTruncated: true } })
  })
})

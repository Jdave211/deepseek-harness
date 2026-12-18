/**
 * Main-memory operations over one open storage domain.
 *
 * Reads are synchronous from the domain's authoritative memory. Writes await
 * durability through the domain's own write chain. Fact corrections append a
 * version and mark the previous one superseded, so an earlier draft or
 * submission keeps the exact revisions it used.
 * @module @deepseek-ai/dsh-employment-memory/core
 */

import { createHash, randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { factVersionKey, memoryDomain } from './domain.ts'
import type {
  ArtifactId, CandidateId, CompanyId, ContextManifest, FactCategory, FactId, FactQuery, FactSource,
  FactStatus, MemoryArtifact, MemoryCompany, MemoryFactVersion, MemoryRole, RoleId,
} from './types.ts'

/** Evidence accepted by a fact write. */
export interface FactEvidenceInput {
  /** Source record identity. */
  readonly sourceId: string
  /** Verbatim supporting text. */
  readonly quote?: string | undefined
  /** Content hash of the source version. */
  readonly sha256?: string | undefined
  /** Observation time; defaults to now. */
  readonly observedAt: number
}

/** Mutable candidate fact input. */
export interface RecordFactInput {
  /** Existing logical fact to correct; omit to record a new logical fact. */
  readonly id?: FactId
  /** Refuse the write when the current version is confirmed; model proposals use this. */
  readonly rejectConfirmed?: boolean
  /** Broad category. */
  readonly category: FactCategory
  /** Stable machine key. */
  readonly key: string
  /** Self-contained statement. */
  readonly statement: string
  /** Trust status; model-facing callers are limited to `unconfirmed`. */
  readonly status: FactStatus
  /** Source record. */
  readonly source: FactSource
  /** Supporting evidence. */
  readonly evidence?: readonly FactEvidenceInput[] | undefined
  /** Employer scope. */
  readonly companyId?: CompanyId
  /** Exact role scope. */
  readonly roleId?: RoleId
  /** Whether the fact may enter Interview imports. */
  readonly confidentiality?: 'standard' | 'private'
  /** Observation time; defaults to now. */
  readonly observedAt?: number
  /** Effective time when it differs from the observation time. */
  readonly effectiveAt?: number
}

/** Company write input. */
export interface CompanyInput {
  /** Existing identity to revise; omitted to match by exact normalized name. */
  readonly id?: CompanyId
  /** Exact employer display name. */
  readonly name: string
  /** Primary domain. */
  readonly domain?: string
  /** Additional exact spellings. */
  readonly aliases?: readonly string[]
}

/** Exact role write input. */
export interface RoleInput {
  /** Existing identity to revise; omitted to match exact requisition or URL. */
  readonly id?: RoleId
  /** Employer name; required when `companyId` is absent. */
  readonly company?: string | undefined
  /** Existing employer identity. */
  readonly companyId?: CompanyId
  /** Posted title. */
  readonly title: string
  /** Employer requisition when shown. */
  readonly requisition?: string
  /** Canonical URL. */
  readonly url: string
  /** Exact site origin. */
  readonly origin: string
  /** Posted location. */
  readonly location?: string
  /** Captured job description. */
  readonly jdText?: string
  /** Where the capture came from. */
  readonly source: string
  /** Capture time; defaults to now. */
  readonly capturedAt?: number
}

/** Artifact write input. */
export interface ArtifactInput {
  /** Artifact kind. */
  readonly kind: MemoryArtifact['kind']
  /** Exact role the artifact was built for. */
  readonly roleId?: RoleId
  /** Fact revisions the artifact used. */
  readonly factRevisions: readonly { readonly factId: FactId; readonly version: number }[]
  /** Produced byte hash. */
  readonly sha256?: string
  /** Path or provider reference. */
  readonly reference?: string
}

/** Staleness of one artifact after later corrections. */
export interface ArtifactStaleness {
  /** Whether any bound fact changed or disappeared. */
  readonly stale: boolean
  /** Human-readable reasons for each changed binding. */
  readonly reasons: readonly string[]
}

/** Request for one bounded context manifest. */
export interface ContextRequest {
  /** Task receiving the context. */
  readonly task: 'apply' | 'outbound'
  /** Exact role to include. */
  readonly roleId?: RoleId
  /** Employer to include. */
  readonly companyId?: CompanyId
  /** Admit model-derived statements; defaults to false. */
  readonly includeDerived?: boolean
}

/** Bounds applied to one context manifest. */
export interface ContextLimits {
  /** Maximum admitted facts. */
  readonly maxFacts: number
  /** Maximum characters of job description. */
  readonly maxJdChars: number
}

/** Result of recording one fact version. */
export interface FactWrite {
  /** Newly stored version. */
  readonly fact: MemoryFactVersion
  /** Previous current version, when this write corrected one. */
  readonly previous?: MemoryFactVersion
}

/**
 * Compute the lowercase SHA-256 of a string.
 * @param text - UTF-8 text to hash.
 * @returns lowercase hexadecimal digest.
 */
export function sha256Text(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Canonical JSON with object keys sorted, used for content hashes. */
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(item => canonicalJson(item)).join(',')}]`
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([left], [right]) => left.localeCompare(right))
  return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`
}

/** Trim and casefold an employer name for exact matching only. */
function normalizedName(name: string): string {
  return name.trim().replace(/\s+/gu, ' ').toLowerCase()
}

/** Sort facts so confirmed, role-specific statements lead. */
function compareFacts(left: MemoryFactVersion, right: MemoryFactVersion): number {
  const statusOrder: Record<FactStatus, number> = { confirmed: 0, unconfirmed: 1, derived: 2 }
  return statusOrder[left.status] - statusOrder[right.status]
    || left.category.localeCompare(right.category)
    || right.observedAt - left.observedAt
    || left.key.localeCompare(right.key)
}

/**
 * Shared main-memory operations.
 *
 * The class is a pure consumer of one open domain; the composition-level
 * service owns opening and closing it.
 */
export class MemoryCore {
  /** Per-identity write chains; version allocation must run after the previous write settles. */
  private readonly chains = new Map<string, Promise<void>>()

  /** @param domain - open shared main-memory domain. */
  constructor(private readonly domain: Domain<typeof memoryDomain>) {}

  /**
   * Serialize one read-modify-write sequence within this Host process.
   * @param key - identity whose writes must not interleave.
   * @param operation - sequence run after the previous holder settles.
   * @returns the operation result.
   */
  private async runExclusive<T>(key: string, operation: () => Promise<T>): Promise<T> {
    const previous = this.chains.get(key) ?? Promise.resolve()
    const result = previous.then(operation, operation)
    const tail = result.then(() => undefined, () => undefined)
    this.chains.set(key, tail)
    void tail.then(() => {
      if (this.chains.get(key) === tail) this.chains.delete(key)
    })
    return result
  }

  /**
   * Serialize one operation against every identity that can address the same record.
   * @param keys - identities; duplicates are removed and the rest are locked in stable order.
   * @param operation - sequence run while every identity is held.
   * @returns the operation result.
   */
  private async runExclusiveMany<T>(keys: readonly string[], operation: () => Promise<T>): Promise<T> {
    const ordered = [...new Set(keys)].sort()
    const run = async (index: number): Promise<T> => index === ordered.length
      ? await operation()
      : await this.runExclusive(ordered[index] ?? '', () => run(index + 1))
    return await run(0)
  }

  /**
   * Resolve the workspace's primary candidate, creating it on first use.
   * @returns the candidate identity.
   */
  async ensureCandidate(): Promise<CandidateId> {
    const existing = this.domain.table('candidates').get('primary')
    if (existing !== undefined) return existing.id
    return await this.runExclusive('candidate:primary', async () => {
      const raced = this.domain.table('candidates').get('primary')
      if (raced !== undefined) return raced.id
      const now = Date.now()
      const id = brandString<CandidateId>(randomUUID())
      await this.domain.table('candidates').put('primary', { id, revision: 1, updatedAt: now })
      return id
    })
  }

  /**
   * Read the primary candidate without creating one.
   * @returns the candidate identity, or undefined before first use.
   */
  primaryCandidate(): CandidateId | undefined {
    return this.domain.table('candidates').get('primary')?.id
  }

  /** Every fact version, including superseded history. */
  private allFactVersions(): MemoryFactVersion[] {
    return [...this.domain.table('facts').entries()].map(([, fact]) => fact)
  }

  /**
   * Current version of one logical fact.
   * @param id - logical fact identity.
   * @returns the highest stored version, including one still marked current.
   */
  latestFactVersion(id: FactId): MemoryFactVersion | undefined {
    let latest: MemoryFactVersion | undefined
    for (const fact of this.allFactVersions()) {
      if (fact.id !== id) continue
      if (latest === undefined || fact.version > latest.version) latest = fact
    }
    return latest
  }

  /**
   * Read one fact version.
   * @param id - logical identity.
   * @param version - exact version; the current version when omitted.
   * @returns the stored version or undefined.
   */
  getFact(id: FactId, version?: number): MemoryFactVersion | undefined {
    if (version !== undefined) return this.domain.table('facts').get(factVersionKey(id, version))
    const latest = this.latestFactVersion(id)
    return latest?.supersededBy === undefined ? latest : undefined
  }

  /**
   * Every version of one logical fact, oldest first.
   * @param id - logical identity.
   * @returns stored versions.
   */
  factHistory(id: FactId): MemoryFactVersion[] {
    return this.allFactVersions().filter(fact => fact.id === id).sort((left, right) => left.version - right.version)
  }

  /**
   * Current versions for one candidate.
   * @param candidateId - candidate whose facts are read.
   * @returns current facts, including ones a crash left with two candidates for current.
   */
  currentFacts(candidateId: CandidateId): MemoryFactVersion[] {
    const latest = new Map<FactId, MemoryFactVersion>()
    for (const fact of this.allFactVersions()) {
      if (fact.candidateId !== candidateId) continue
      const existing = latest.get(fact.id)
      if (existing === undefined || fact.version > existing.version) latest.set(fact.id, fact)
    }
    return [...latest.values()].filter(fact => fact.supersededBy === undefined)
  }

  /**
   * Append a fact version, superseding the previous current version.
   * @param input - statement, source and scope.
   * @returns the new version and, for a correction, the superseded one.
   */
  async recordFact(input: RecordFactInput): Promise<FactWrite> {
    const id = input.id ?? brandString<FactId>(randomUUID())
    return await this.runExclusive(`fact:${id}`, async () => {
      const candidateId = await this.ensureCandidate()
      const previous = input.id === undefined ? undefined : this.latestFactVersion(input.id)
      if (previous?.status === 'confirmed' && input.rejectConfirmed === true) {
        throw new Error('a confirmed fact changes only through the trusted evidence-review path')
      }
      const version = (previous?.version ?? 0) + 1
      const now = Date.now()
      const fact: MemoryFactVersion = {
        id,
        version,
        candidateId,
        category: input.category,
        key: input.key,
        statement: input.statement,
        status: input.status,
        source: input.source,
        evidence: input.evidence ?? [],
        ...input.companyId === undefined ? {} : { companyId: input.companyId },
        ...input.roleId === undefined ? {} : { roleId: input.roleId },
        confidentiality: input.confidentiality ?? 'standard',
        observedAt: input.observedAt ?? now,
        ...input.effectiveAt === undefined ? {} : { effectiveAt: input.effectiveAt },
        createdAt: now,
        ...previous === undefined ? {} : { supersedes: previous.version },
      }
      await this.domain.table('facts').put(factVersionKey(id, version), fact)
      if (previous !== undefined) {
        const superseded: MemoryFactVersion = { ...previous, supersededBy: version }
        await this.domain.table('facts').put(factVersionKey(id, previous.version), superseded)
      }
      return { fact, ...previous === undefined ? {} : { previous } }
    })
  }

  /**
   * Promote a fact version through the trusted confirmation path.
   *
   * This method is deliberately not exposed as a model tool: confirmation
   * comes from the user or an evidence-review decision, never from the model's
   * own summary.
   * @param id - logical fact identity.
   * @param statement - confirmed statement.
   * @param source - confirmed source.
   * @returns the new confirmed version.
   * @throws when the fact does not exist.
   */
  async confirmFact(id: FactId, statement: string, source: FactSource): Promise<MemoryFactVersion> {
    const current = this.getFact(id)
    if (current === undefined) throw new Error(`unknown fact ${id}`)
    const { fact } = await this.recordFact({
      id,
      category: current.category,
      key: current.key,
      statement,
      status: 'confirmed',
      source: { ...source, quality: source.quality === 'model_derived' ? 'user_confirmed' : source.quality },
      evidence: [...current.evidence],
      ...current.companyId === undefined ? {} : { companyId: current.companyId },
      ...current.roleId === undefined ? {} : { roleId: current.roleId },
      confidentiality: current.confidentiality,
    })
    return fact
  }

  /**
   * Search current facts lexically.
   * @param query - candidate, optional terms and scope.
   * @returns matching current facts, newest first.
   */
  searchFacts(query: FactQuery): MemoryFactVersion[] {
    const terms = query.text?.toLowerCase().split(/\s+/u).filter(term => term.length > 0) ?? []
    const limit = Math.max(1, Math.min(query.limit ?? 20, 100))
    return (query.includeHistory === true ? this.allFactVersions() : this.currentFacts(query.candidateId))
      .filter(fact => fact.candidateId === query.candidateId)
      .filter(fact => query.category === undefined || fact.category === query.category)
      .filter(fact => query.status === undefined || fact.status === query.status)
      .filter(fact => query.companyId === undefined || fact.companyId === undefined || fact.companyId === query.companyId)
      .filter(fact => query.roleId === undefined || fact.roleId === undefined || fact.roleId === query.roleId)
      .filter((fact) => {
        const haystack = `${fact.key} ${fact.statement} ${fact.category}`.toLowerCase()
        return terms.every(term => haystack.includes(term))
      })
      .sort(compareFacts)
      .slice(0, limit)
  }

  /**
   * Read one employer.
   * @param id - company identity.
   * @returns the record or undefined.
   */
  getCompany(id: CompanyId): MemoryCompany | undefined {
    return this.domain.table('companies').get(id)
  }

  /**
   * List employers by name order.
   * @returns every employer record.
   */
  listCompanies(): MemoryCompany[] {
    return [...this.domain.table('companies').entries()]
      .map(([, company]) => company)
      .sort((left, right) => left.name.localeCompare(right.name))
  }

  /**
   * Match an employer by exact normalized name or alias.
   * @param name - display name to match.
   * @returns the matching record or undefined.
   */
  companyByName(name: string): MemoryCompany | undefined {
    const wanted = normalizedName(name)
    return this.listCompanies().find(company =>
      normalizedName(company.name) === wanted || company.aliases.some(alias => normalizedName(alias) === wanted))
  }

  /**
   * Save an employer, revising an existing exact identity instead of guessing
   * from a name fragment.
   * @param input - employer fields.
   * @returns the durable record.
   */
  async saveCompany(input: CompanyInput): Promise<MemoryCompany> {
    const matched = input.id === undefined ? this.companyByName(input.name) : this.getCompany(input.id)
    const canonicalId = input.id ?? matched?.id
    const keys = [
      `company:name:${normalizedName(input.name)}`,
      ...canonicalId === undefined ? [] : [`company:id:${canonicalId}`],
    ]
    return await this.runExclusiveMany(keys, async () => {
      const existing = canonicalId === undefined ? this.companyByName(input.name) : this.getCompany(canonicalId)
      const now = Date.now()
      const domain = input.domain ?? existing?.domain
      const record: MemoryCompany = {
        id: existing?.id ?? canonicalId ?? brandString<CompanyId>(randomUUID()),
        name: input.name,
        ...domain === undefined ? {} : { domain },
        aliases: [...new Set([...(existing?.aliases ?? []), ...(input.aliases ?? [])])]
          .filter(alias => normalizedName(alias) !== normalizedName(input.name)),
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      }
      await this.domain.table('companies').put(record.id, record)
      return record
    })
  }

  /**
   * Read one exact role.
   * @param id - role identity.
   * @returns the record or undefined.
   */
  getRole(id: RoleId): MemoryRole | undefined {
    return this.domain.table('roles').get(id)
  }

  /**
   * List roles, newest capture first.
   * @returns every role record.
   */
  listRoles(): MemoryRole[] {
    return [...this.domain.table('roles').entries()]
      .map(([, role]) => role)
      .sort((left, right) => right.jdCapturedAt - left.jdCapturedAt)
  }

  /**
   * Find a role by exact requisition or exact canonical URL within an employer.
   * @param companyId - employer identity.
   * @param requisition - exact requisition when known.
   * @param url - exact canonical URL.
   * @returns the matching role or undefined.
   */
  findRole(companyId: CompanyId, requisition: string | undefined, url: string): MemoryRole | undefined {
    return this.listRoles().find(role => role.companyId === companyId
      && (requisition === undefined ? role.url === url : role.requisition === requisition))
  }

  /** Validate the employer name used when no existing identity matched. */
  private requiredCompanyName(input: RoleInput): string {
    if (input.company === undefined || input.company.trim().length === 0) {
      throw new Error('a role needs an existing companyId or a non-empty company name')
    }
    return input.company
  }

  /**
   * Save an exact role and preserve the previous job-description revision.
   * @param input - employer, title, identifiers and captured description.
   * @returns the durable role revision.
   */
  async saveRole(input: RoleInput): Promise<MemoryRole> {
    const company = input.companyId === undefined
      ? await this.saveCompany({ name: this.requiredCompanyName(input) })
      : this.getCompany(input.companyId) ?? await this.saveCompany({ name: this.requiredCompanyName(input) })
    const initial = input.id === undefined ? this.findRole(company.id, input.requisition, input.url) : this.getRole(input.id)
    const identity = initial?.id ?? input.id ?? `${company.id}:${input.requisition ?? input.url}`
    return await this.runExclusive(`role:${identity}`, async () => {
      const existing = input.id === undefined ? this.findRole(company.id, input.requisition, input.url) : this.getRole(input.id)
      const now = Date.now()
      const resolvedJdText = input.jdText ?? existing?.jdText
      const next: MemoryRole = {
        id: existing?.id ?? brandString<RoleId>(randomUUID()),
        companyId: company.id,
        title: input.title,
        ...input.requisition === undefined ? {} : { requisition: input.requisition },
        url: input.url,
        origin: input.origin,
        ...input.location === undefined ? {} : { location: input.location },
        jdSha256: resolvedJdText === undefined ? existing?.jdSha256 ?? sha256Text('') : sha256Text(resolvedJdText),
        ...resolvedJdText === undefined ? {} : { jdText: resolvedJdText },
        jdCapturedAt: input.capturedAt ?? existing?.jdCapturedAt ?? now,
        source: input.source,
        revision: (existing?.revision ?? 0) + 1,
        updatedAt: now,
      }
      const unchanged = existing !== undefined
        && existing.title === next.title
        && existing.url === next.url
        && existing.origin === next.origin
        && existing.requisition === next.requisition
        && existing.location === next.location
        && existing.jdSha256 === next.jdSha256
        && existing.jdText === next.jdText
      if (unchanged) return existing
      if (existing !== undefined) {
        await this.domain.table('role_versions').put(`${existing.id}#${String(existing.revision)}`, existing)
      }
      await this.domain.table('roles').put(next.id, next)
      return next
    })
  }

  /**
   * Previous job-description revisions for one role.
   * @param id - role identity.
   * @returns stored earlier revisions, oldest first.
   */
  roleHistory(id: RoleId): MemoryRole[] {
    return [...this.domain.table('role_versions').entries()]
      .map(([, role]) => role)
      .filter(role => role.id === id)
      .sort((left, right) => left.revision - right.revision)
  }

  /**
   * Record an artifact and the fact revisions it used.
   * @param input - artifact identity and bindings.
   * @returns the durable artifact.
   */
  async recordArtifact(input: ArtifactInput): Promise<MemoryArtifact> {
    const artifact: MemoryArtifact = {
      id: brandString<ArtifactId>(randomUUID()),
      kind: input.kind,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      factRevisions: [...input.factRevisions],
      ...input.sha256 === undefined ? {} : { sha256: input.sha256 },
      ...input.reference === undefined ? {} : { reference: input.reference },
      createdAt: Date.now(),
    }
    await this.domain.table('artifacts').put(artifact.id, artifact)
    return artifact
  }

  /**
   * Read one artifact.
   * @param id - artifact identity.
   * @returns the artifact or undefined.
   */
  getArtifact(id: ArtifactId): MemoryArtifact | undefined {
    return this.domain.table('artifacts').get(id)
  }

  /**
   * List recorded artifacts, newest first.
   * @param kind - optional exact artifact kind filter.
   * @returns matching artifacts.
   */
  listArtifacts(kind?: MemoryArtifact['kind']): MemoryArtifact[] {
    return [...this.domain.table('artifacts').entries()]
      .map(([, artifact]) => artifact)
      .filter(artifact => kind === undefined || artifact.kind === kind)
      .sort((left, right) => right.createdAt - left.createdAt || left.id.localeCompare(right.id))
  }

  /**
   * Compare an artifact's fact bindings with current facts.
   * @param artifact - artifact to check.
   * @returns whether later corrections made the artifact stale.
   */
  artifactStaleness(artifact: MemoryArtifact): ArtifactStaleness {
    const reasons: string[] = []
    for (const binding of artifact.factRevisions) {
      const current = this.getFact(binding.factId)
      if (current === undefined) {
        reasons.push(`${binding.factId}@${String(binding.version)} is no longer a current fact`)
      } else if (current.version !== binding.version) {
        reasons.push(`${binding.factId} moved from version ${String(binding.version)} to ${String(current.version)}`)
      }
    }
    return { stale: reasons.length > 0, reasons }
  }

  /**
   * Assemble a bounded, reproducible context manifest.
   * @param request - task and exact role or employer scope.
   * @param limits - fact and job-description bounds chosen by the consumer.
   * @returns admitted records and a stable content hash.
   */
  async buildContext(request: ContextRequest, limits: ContextLimits): Promise<ContextManifest> {
    const candidateId = await this.ensureCandidate()
    const role = request.roleId === undefined ? undefined : this.getRole(request.roleId)
    if (request.roleId !== undefined && role === undefined) throw new Error(`unknown role ${request.roleId}`)
    if (request.companyId !== undefined && role !== undefined && role.companyId !== request.companyId) {
      throw new Error(`role ${role.id} belongs to company ${role.companyId}, not ${request.companyId}`)
    }
    const requestedCompanyId = request.companyId ?? role?.companyId
    const company = requestedCompanyId === undefined ? undefined : this.getCompany(requestedCompanyId)
    if (request.companyId !== undefined && company === undefined) throw new Error(`unknown company ${request.companyId}`)
    const effectiveCompanyId = request.companyId ?? role?.companyId
    const eligible = this.currentFacts(candidateId)
      .filter(fact => request.includeDerived === true
        || fact.status !== 'derived' && fact.source.quality !== 'model_derived')
      .filter(fact => request.roleId === undefined || fact.roleId === undefined || fact.roleId === request.roleId)
      .filter(fact => effectiveCompanyId === undefined
        || fact.companyId === undefined || fact.companyId === effectiveCompanyId)
      .filter(fact => role === undefined || fact.roleId === undefined || fact.roleId === role.id)
      .sort(compareFacts)
    const selected = eligible.slice(0, limits.maxFacts)
    const facts = selected.map(fact => ({
      factId: fact.id,
      version: fact.version,
      category: fact.category,
      key: fact.key,
      statement: fact.statement,
      status: fact.status,
      source: { kind: fact.source.kind, quality: fact.source.quality },
      evidenceCount: fact.evidence.length,
      observedAt: fact.observedAt,
    }))
    const jdText = role?.jdText
    const excerpt = jdText === undefined ? undefined : jdText.slice(0, limits.maxJdChars)
    const roleRequisition = role?.requisition === undefined ? {} : { requisition: role.requisition }
    const jdExcerpt = excerpt === undefined ? {} : { jdExcerpt: excerpt }
    const manifestWithoutHash = {
      task: request.task,
      candidateId,
      facts,
      ...role === undefined ? {} : {
        role: {
          roleId: role.id,
          companyId: role.companyId,
          title: role.title,
          ...roleRequisition,
          url: role.url,
          origin: role.origin,
          jdSha256: role.jdSha256,
          ...jdExcerpt,
          jdTruncated: jdText !== undefined && jdText.length > limits.maxJdChars,
          jdCapturedAt: role.jdCapturedAt,
          revision: role.revision,
        },
      },
      ...company === undefined ? {} : {
        company: { companyId: company.id, name: company.name, revision: company.revision },
      },
      omittedFacts: eligible.length - selected.length,
    }
    return {
      id: randomUUID(),
      assembledAt: Date.now(),
      ...manifestWithoutHash,
      contentHash: sha256Text(canonicalJson(manifestWithoutHash)),
    }
  }
}

/** Source quality for a model proposal; confirmation upgrades it. */
export const MODEL_SOURCE: FactSource = { kind: 'model', quality: 'model_derived' }

/** Source quality for a user-confirmed value. */
export const USER_SOURCE: FactSource = { kind: 'user', quality: 'user_confirmed' }

/**
 * Build the source record of an imported answer-bank entry.
 * @param reference - answer-bank entry identity.
 * @returns unverified answer-bank source record.
 */
export function answerBankSource(reference: string): FactSource {
  return { kind: 'answer_bank', reference, quality: 'unverified' }
}

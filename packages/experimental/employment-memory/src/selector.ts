/**
 * Read-only selector used by the Interview harness.
 *
 * The selector exposes current standard-confidentiality records inside a
 * preparation scope, with the source identity and version attached. It has no
 * write method, no route to Interview-owned records, and no access to private
 * facts. Main context assembly never calls it.
 * @module @deepseek-ai/dsh-employment-memory/selector
 */

import type { MemoryCore } from './core.ts'
import type {
  CompanyId, FactCategory, FactId, ImportedCompany, ImportedContent, ImportedFact, ImportedRole, InterviewScope,
  MemoryFactVersion, RoleId, SelectedFact,
} from './types.ts'

/** Query admitted to the Interview selector. */
export interface SelectorQuery {
  /** Free-text terms matched against key and statement. */
  readonly text?: string
  /** Restrict to one category. */
  readonly category?: FactCategory
  /** Maximum results, bounded by the configured ceiling. */
  readonly limit?: number
}

/** Episodic source kinds Interview preparation may select. */
export type EpisodicKind = 'resume' | 'correspondence'

/** Bounded episode summary returned by preparation search. */
export interface EpisodeSummary {
  /** Episode kind. */
  readonly kind: EpisodicKind
  /** Source identity passed to import. */
  readonly sourceId: string
  /** Current source version. */
  readonly version: number
  /** Short display title. */
  readonly title: string
  /** Bounded content excerpt. */
  readonly summary: string
  /** Observation or send time. */
  readonly observedAt: number
  /** Exact role scope, when known. */
  readonly roleId?: RoleId | undefined
  /** Employer scope, when known. */
  readonly companyId?: CompanyId | undefined
}

/** Read-only access to permitted episodic records outside main-memory facts. */
export interface EpisodicSource {
  /** Current version of one episodic source, or undefined when absent. */
  currentVersion(kind: EpisodicKind, id: string): number | undefined
  /** Select one source snapshot inside the preparation scope. */
  select(scope: InterviewScope, kind: EpisodicKind, id: string, version?: number): SelectionResult
  /** List bounded episode summaries inside the preparation scope. */
  search(scope: InterviewScope, query: SelectorQuery): EpisodeSummary[]
}

/** Outcome of selecting one source for import. */
export type SelectionResult =
  | { readonly ok: true; readonly content: ImportedContent }
  | { readonly ok: false; readonly reason: string }

/** Bounds owned by the Interview consumer. */
export interface SelectorLimits {
  /** Maximum job-description characters in one imported role. */
  readonly maxJdChars: number
}

/** Read-only view over main memory for Interview preparation. */
export class MemorySelector {
  /**
   * @param core - shared main-memory operations.
   * @param limits - import bounds.
   * @param episodic - optional read-only episodic source; absent when the composition has none.
   */
  constructor(
    private readonly core: MemoryCore,
    private readonly limits: SelectorLimits,
    private readonly episodic?: EpisodicSource,
  ) {}

  /**
   * Whether a current fact falls inside a preparation scope.
   * @param scope - configured scope.
   * @param fact - current fact.
   * @returns true when the fact may be read or imported.
   */
  private visible(scope: InterviewScope, fact: MemoryFactVersion): boolean {
    if (!scope.categories.includes(fact.category)) return false
    if (fact.confidentiality !== 'standard') return false
    if (fact.status === 'derived' || fact.source.quality === 'model_derived') return false
    if (scope.roleId === undefined ? fact.roleId !== undefined : fact.roleId !== undefined && fact.roleId !== scope.roleId) {
      return false
    }
    if (scope.companyId === undefined ? fact.companyId !== undefined : fact.companyId !== undefined && fact.companyId !== scope.companyId) {
      return false
    }
    if (scope.from !== undefined && fact.observedAt < scope.from) return false
    if (scope.to !== undefined && fact.observedAt > scope.to) return false
    return true
  }

  /** Project one visible fact. */
  private selected(fact: MemoryFactVersion): SelectedFact {
    return {
      factId: fact.id,
      version: fact.version,
      category: fact.category,
      key: fact.key,
      statement: fact.statement,
      status: fact.status,
      source: { kind: fact.source.kind, quality: fact.source.quality },
      observedAt: fact.observedAt,
    }
  }

  /**
   * Search visible facts inside the scope.
   * @param scope - configured preparation scope.
   * @param query - terms and bounds.
   * @returns matching facts, newest first.
   */
  search(scope: InterviewScope, query: SelectorQuery): SelectedFact[] {
    const terms = query.text?.toLowerCase().split(/\s+/u).filter(term => term.length > 0) ?? []
    const limit = Math.max(1, Math.min(query.limit ?? 12, 50))
    return this.core.currentFacts(scope.candidateId)
      .filter(fact => this.visible(scope, fact))
      .filter(fact => query.category === undefined || fact.category === query.category)
      .filter((fact) => {
        const haystack = `${fact.key} ${fact.statement} ${fact.category}`.toLowerCase()
        return terms.every(term => haystack.includes(term))
      })
      .sort((left, right) => right.observedAt - left.observedAt)
      .slice(0, limit)
      .map(fact => this.selected(fact))
  }

  /**
   * Current version of one import source.
   * @param kind - source kind.
   * @param id - source identity.
   * @returns the current version, or undefined when the source is absent.
   */
  currentVersion(kind: ImportedContent['kind'], id: string): number | undefined {
    if (kind === 'fact') return this.core.getFact(id as FactId)?.version
    if (kind === 'role') return this.core.getRole(id as RoleId)?.revision
    if (kind === 'company') return this.core.getCompany(id as CompanyId)?.revision
    return this.episodic?.currentVersion(kind, id)
  }

  /**
   * Search permitted episodic records inside the scope.
   * @param scope - configured preparation scope.
   * @param query - terms and bounds.
   * @returns bounded summaries, newest first.
   */
  searchEpisodes(scope: InterviewScope, query: SelectorQuery): EpisodeSummary[] {
    return this.episodic?.search(scope, query) ?? []
  }

  /**
   * Select one source snapshot for import.
   * @param scope - configured preparation scope.
   * @param kind - source kind.
   * @param id - source identity.
   * @param version - exact current version, or omitted for the current one.
   * @returns the immutable snapshot or a model-facing refusal.
   */
  select(scope: InterviewScope, kind: ImportedContent['kind'], id: string, version?: number): SelectionResult {
    const currentVersion = this.currentVersion(kind, id)
    if (currentVersion === undefined) return { ok: false, reason: `${kind} ${id} is not a current main-memory record` }
    if (version !== undefined && version !== currentVersion) {
      return { ok: false, reason: `${kind} ${id} is at version ${String(currentVersion)}, not ${String(version)}` }
    }
    if (kind === 'fact') {
      const fact = this.core.getFact(id as FactId)
      if (fact === undefined || !this.visible(scope, fact)) {
        return { ok: false, reason: `fact ${id} is outside the preparation scope` }
      }
      const content: ImportedFact = {
        kind: 'fact',
        factId: fact.id,
        version: fact.version,
        category: fact.category,
        key: fact.key,
        statement: fact.statement,
        status: fact.status,
        source: { kind: fact.source.kind, quality: fact.source.quality },
        observedAt: fact.observedAt,
      }
      return { ok: true, content }
    }
    if (kind === 'role') {
      const role = this.core.getRole(id as RoleId)
      if (role === undefined) return { ok: false, reason: `role ${id} is absent` }
      if (scope.roleId !== undefined && role.id !== scope.roleId) {
        return { ok: false, reason: `role ${id} is outside the preparation scope` }
      }
      if (scope.companyId !== undefined && role.companyId !== scope.companyId) {
        return { ok: false, reason: `role ${id} belongs to another employer` }
      }
      if (scope.roleId === undefined && scope.companyId === undefined) {
        return { ok: false, reason: 'the preparation scope names no role or employer' }
      }
      const excerpt = role.jdText?.slice(0, this.limits.maxJdChars)
      const content: ImportedRole = {
        kind: 'role',
        roleId: role.id,
        revision: role.revision,
        companyId: role.companyId,
        title: role.title,
        ...role.requisition === undefined ? {} : { requisition: role.requisition },
        jdSha256: role.jdSha256,
        ...excerpt === undefined ? {} : { jdExcerpt: excerpt },
        jdTruncated: role.jdText !== undefined && role.jdText.length > this.limits.maxJdChars,
        jdCapturedAt: role.jdCapturedAt,
      }
      return { ok: true, content }
    }
    if (kind === 'resume' || kind === 'correspondence') {
      if (this.episodic === undefined) return { ok: false, reason: `${kind} history is unavailable in this composition` }
      return this.episodic.select(scope, kind, id, version)
    }
    const company = this.core.getCompany(id as CompanyId)
    if (company === undefined) return { ok: false, reason: `company ${id} is absent` }
    if (scope.companyId === undefined || company.id !== scope.companyId) {
      return { ok: false, reason: `company ${id} is outside the preparation scope` }
    }
    const content: ImportedCompany = {
      kind: 'company',
      companyId: company.id,
      revision: company.revision,
      name: company.name,
    }
    return { ok: true, content }
  }
}

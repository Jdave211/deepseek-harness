/**
 * Interview preparation and import operations over one open domain.
 *
 * Imports are append-only snapshots. A later main-memory correction never
 * rewrites a snapshot; the view reports it stale and a refresh appends a new
 * import. Removing a record from the active scope stops future retrieval while
 * already imported history stays readable.
 * @module @deepseek-ai/dsh-employment-interview/store-core
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { MemorySelector, SelectionResult, SelectorQuery } from '@deepseek-ai/dsh-employment-memory'
import type { CandidateId, ImportedContent, InterviewScope, SelectedFact, CompanyId, RoleId, FactCategory } from '@deepseek-ai/dsh-employment-memory/types'
import { factCategories } from '@deepseek-ai/dsh-employment-memory'
import type { ImportId, InterviewImport, InterviewImportView, InterviewPreparation, PreparationId } from '../practice.ts'
import { interviewDomain } from './domain.ts'

/** Scope input for a new or revised preparation. */
export interface PreparationInput {
  /** Existing preparation to revise; omitted to start a new active preparation. */
  readonly id?: PreparationId
  /** Exact role admitted. */
  readonly roleId?: RoleId
  /** Employer admitted. */
  readonly companyId?: CompanyId
  /** Admitted fact categories; defaults to every standard category. */
  readonly categories?: readonly string[]
  /** Earliest observation time admitted. */
  readonly from?: number
  /** Latest observation time admitted. */
  readonly to?: number
}

/** Interview preparation and import operations. */
export class InterviewCore {
  /**
   * @param domain - open Interview-owned domain.
   * @param selector - read-only selector over main memory.
   */
  constructor(
    private readonly domain: Domain<typeof interviewDomain>,
    private readonly selector: MemorySelector,
  ) {}

  /**
   * Start a preparation or revise its scope, closing the previous active one.
   * @param candidateId - candidate whose records the preparation may read.
   * @param input - scope fields.
   * @returns the durable preparation.
   */
  async startPreparation(candidateId: CandidateId, input: PreparationInput): Promise<InterviewPreparation> {
    const now = Date.now()
    if (input.id !== undefined) {
      const existing = this.getPreparation(input.id)
      if (existing === undefined) throw new Error(`unknown preparation ${input.id}`)
      const revised: InterviewPreparation = {
        ...existing,
        ...input.roleId === undefined ? {} : { roleId: input.roleId },
        ...input.companyId === undefined ? {} : { companyId: input.companyId },
        ...input.categories === undefined ? {} : { categories: this.categories(input.categories) },
        ...input.from === undefined ? {} : { from: input.from },
        ...input.to === undefined ? {} : { to: input.to },
        revision: existing.revision + 1,
        updatedAt: now,
      }
      await this.domain.table('preparations').put(revised.id, revised)
      return revised
    }
    for (const preparation of this.listPreparations()) {
      if (preparation.status !== 'active' || preparation.candidateId !== candidateId) continue
      await this.domain.table('preparations').put(preparation.id, {
        ...preparation,
        status: 'closed',
        updatedAt: now,
      })
    }
    const preparation: InterviewPreparation = {
      id: brandString<PreparationId>(randomUUID()),
      candidateId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      ...input.companyId === undefined ? {} : { companyId: input.companyId },
      categories: this.categories(input.categories),
      ...input.from === undefined ? {} : { from: input.from },
      ...input.to === undefined ? {} : { to: input.to },
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }
    await this.domain.table('preparations').put(preparation.id, preparation)
    return preparation
  }

  /** Validate and deduplicate selected categories. */
  private categories(values: readonly string[] | undefined): readonly FactCategory[] {
    if (values === undefined) return [...factCategories]
    const allowed = new Set<string>(factCategories)
    const selected = [...new Set(values)]
    const unknown = selected.filter(value => !allowed.has(value))
    if (unknown.length > 0) throw new Error(`unknown fact categories: ${unknown.join(', ')}`)
    return selected.filter((value): value is FactCategory => allowed.has(value))
  }

  /**
   * Read one preparation.
   * @param id - preparation identity.
   * @returns the record or undefined.
   */
  getPreparation(id: PreparationId): InterviewPreparation | undefined {
    return this.domain.table('preparations').get(id)
  }

  /**
   * List preparations, newest first.
   * @returns every preparation record.
   */
  listPreparations(): InterviewPreparation[] {
    return [...this.domain.table('preparations').entries()]
      .map(([, preparation]) => preparation)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Latest active preparation.
   * @returns the active record or undefined.
   */
  activePreparation(): InterviewPreparation | undefined {
    return this.listPreparations().find(preparation => preparation.status === 'active')
  }

  /**
   * Close one preparation.
   * @param id - preparation identity.
   * @returns the closed record, or undefined when absent.
   */
  async closePreparation(id: PreparationId): Promise<InterviewPreparation | undefined> {
    const existing = this.getPreparation(id)
    if (existing === undefined) return undefined
    const closed: InterviewPreparation = { ...existing, status: 'closed', updatedAt: Date.now() }
    await this.domain.table('preparations').put(closed.id, closed)
    return closed
  }

  /**
   * Convert a preparation into the selector scope.
   * @param preparation - preparation record.
   * @returns the scope used for retrieval and import.
   */
  scopeOf(preparation: InterviewPreparation): InterviewScope {
    return {
      candidateId: preparation.candidateId,
      ...preparation.roleId === undefined ? {} : { roleId: preparation.roleId },
      ...preparation.companyId === undefined ? {} : { companyId: preparation.companyId },
      categories: preparation.categories,
      ...preparation.from === undefined ? {} : { from: preparation.from },
      ...preparation.to === undefined ? {} : { to: preparation.to },
    }
  }

  /**
   * Search main memory inside one preparation scope.
   * @param preparation - preparation record.
   * @param query - terms and bounds.
   * @returns visible facts.
   */
  search(preparation: InterviewPreparation, query: SelectorQuery): SelectedFact[] {
    return this.selector.search(this.scopeOf(preparation), query)
  }

  /**
   * Select one source for import.
   * @param preparation - preparation record.
   * @param kind - source kind.
   * @param id - source identity.
   * @param version - exact current version, or omitted.
   * @returns the snapshot or refusal.
   */
  select(preparation: InterviewPreparation, kind: ImportedContent['kind'], id: string, version?: number): SelectionResult {
    return this.selector.select(this.scopeOf(preparation), kind, id, version)
  }

  /**
   * Append an immutable import snapshot; repeat imports of the same source
   * version return the existing snapshot.
   * @param preparation - preparation that owns the snapshot.
   * @param content - selected source content.
   * @returns the stored import.
   */
  async recordImport(preparation: InterviewPreparation, content: ImportedContent): Promise<InterviewImport> {
    const sourceVersion = content.kind === 'fact' ? content.version : content.revision
    const sourceId = content.kind === 'fact'
      ? content.factId
      : content.kind === 'role' ? content.roleId : content.companyId
    const existing = this.listImports(preparation.id).find(item =>
      item.content.kind === content.kind && this.sourceIdOf(item.content) === sourceId
      && this.sourceVersionOf(item.content) === sourceVersion)
    if (existing !== undefined) return existing
    const imported: InterviewImport = {
      id: brandString<ImportId>(randomUUID()),
      preparationId: preparation.id,
      content,
      importedAt: Date.now(),
    }
    await this.domain.table('imports').put(imported.id, imported)
    return imported
  }

  /** Identity of one imported source. */
  private sourceIdOf(content: ImportedContent): string {
    return content.kind === 'fact' ? content.factId : content.kind === 'role' ? content.roleId : content.companyId
  }

  /** Version of one imported source snapshot. */
  private sourceVersionOf(content: ImportedContent): number {
    return content.kind === 'fact' ? content.version : content.revision
  }

  /**
   * Read imports for one preparation.
   * @param preparationId - owning preparation.
   * @returns stored imports, newest first.
   */
  listImports(preparationId: PreparationId): InterviewImport[] {
    return [...this.domain.table('imports').entries()]
      .map(([, imported]) => imported)
      .filter(imported => imported.preparationId === preparationId)
      .sort((left, right) => right.importedAt - left.importedAt)
  }

  /**
   * Project imports with staleness and current-scope status.
   * @param preparation - preparation that owns the imports.
   * @returns import views for the context drawer.
   */
  importViews(preparation: InterviewPreparation): InterviewImportView[] {
    return this.listImports(preparation.id).map((imported) => {
      const current = this.selector.currentVersion(imported.content.kind, this.sourceIdOf(imported.content))
      const inScope = this.selector.select(
        this.scopeOf(preparation),
        imported.content.kind,
        this.sourceIdOf(imported.content),
      ).ok
      return {
        ...imported,
        stale: current !== this.sourceVersionOf(imported.content),
        inScope,
      }
    })
  }
}

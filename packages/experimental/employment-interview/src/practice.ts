/**
 * Host-side Interview preparation state.
 *
 * Interview owns its preparation scope and immutable import snapshots. It
 * reads main memory only through the selector and writes only this domain;
 * there is no route that copies practice answers or imported material back
 * into main memory.
 * @module @deepseek-ai/dsh-employment-interview/practice
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type {
  CandidateId, CompanyId, FactCategory, ImportedContent, RoleId,
} from '@deepseek-ai/dsh-employment-memory/types'

/** Interview preparation identity. */
export type PreparationId = Branded<'InterviewPreparationId'>

/** Immutable import snapshot identity. */
export type ImportId = Branded<'InterviewImportId'>

/** One preparation's bounded read scope. */
export interface InterviewPreparation {
  /** Preparation identity. */
  readonly id: PreparationId
  /** Candidate whose records may be read. */
  readonly candidateId: CandidateId
  /** Exact role admitted, when the practice targets one. */
  readonly roleId?: RoleId | undefined
  /** Employer admitted. */
  readonly companyId?: CompanyId | undefined
  /** Fact categories admitted. */
  readonly categories: readonly FactCategory[]
  /** Earliest observation time admitted. */
  readonly from?: number | undefined
  /** Latest observation time admitted. */
  readonly to?: number | undefined
  /** Only one preparation is active per candidate at a time. */
  readonly status: 'active' | 'closed'
  /** Monotonic scope revision. */
  readonly revision: number
  /** Creation time. */
  readonly createdAt: number
  /** Last scope change. */
  readonly updatedAt: number
}

/** Immutable record of one source imported into a preparation. */
export interface InterviewImport {
  /** Import identity. */
  readonly id: ImportId
  /** Preparation that owns the snapshot. */
  readonly preparationId: PreparationId
  /** Snapshot content, including its source identity and version. */
  readonly content: ImportedContent
  /** When the snapshot was taken. */
  readonly importedAt: number
}

/** Import view with current staleness and scope status. */
export interface InterviewImportView extends InterviewImport {
  /** Whether the source moved on after the snapshot. */
  readonly stale: boolean
  /** Whether the source still falls inside the active preparation scope. */
  readonly inScope: boolean
}

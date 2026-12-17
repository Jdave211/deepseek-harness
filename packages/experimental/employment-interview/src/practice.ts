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
import type { RealtimeSegmentId } from './realtime.ts'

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


/** Practice session identity. */
export type PracticeId = Branded<'InterviewPracticeId'>

/** Practice answer identity. */
export type PracticeAnswerId = Branded<'InterviewPracticeAnswerId'>

/** Rubric result identity. */
export type RubricResultId = Branded<'InterviewRubricResultId'>

/** One practice session linked to a preparation and optionally a DSH Session, role and employer. */
export interface InterviewPractice {
  readonly id: PracticeId
  readonly preparationId: PreparationId
  readonly sessionId?: string | undefined
  readonly roleId?: RoleId | undefined
  readonly companyId?: CompanyId | undefined
  readonly rubricVersion: number
  readonly status: 'active' | 'completed'
  readonly startedAt: number
  readonly updatedAt: number
}

/** One answer supplied during a practice session. */
export interface InterviewPracticeAnswer {
  readonly id: PracticeAnswerId
  readonly practiceId: PracticeId
  readonly question: string
  readonly answer: string
  readonly transcriptRef?: string | undefined
  readonly recordingId?: string | undefined
  readonly revision: number
  readonly createdAt: number
  readonly updatedAt: number
}

/** Verdict of one rubric criterion. */
export type InterviewRubricVerdict = 'strong' | 'adequate' | 'missing' | 'unknown'

/** One evidence-linked rubric result for a practice session. */
export interface InterviewRubricResult {
  readonly id: RubricResultId
  readonly practiceId: PracticeId
  readonly answerId?: PracticeAnswerId | undefined
  readonly rubricVersion: number
  readonly criterion: string
  readonly dimension?: string | undefined
  readonly verdict: InterviewRubricVerdict
  readonly evidenceQuote?: string | undefined
  readonly segmentId?: RealtimeSegmentId | undefined
  readonly feedback: string
  readonly createdAt: number
}

/** Aggregated progress for one practice session. */
export interface InterviewProgress {
  readonly practiceId: PracticeId
  readonly rubricVersion: number
  readonly answers: number
  readonly results: number
  readonly byVerdict: Readonly<Record<InterviewRubricVerdict, number>>
  readonly status: 'active' | 'completed'
}

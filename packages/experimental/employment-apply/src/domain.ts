/**
 * Durable Apply answer bank, backlog and application records.
 *
 * Answers and application records outlive the Host process, so they live in the
 * `employment_apply` storage domain rather than in session history. The domain
 * is authoritative: every write in {@link ApplyCore} awaits durability before
 * the tool reports success, and an unreadable record fails the open instead of
 * silently disappearing.
 * @module @deepseek-ai/dsh-employment-apply/src/domain
 */

import z from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'

/** Where a saved answer applies. */
export type ApplyAnswerScope = 'global' | 'company' | 'role' | 'site'

/** One reusable answer the model may fill into an application. */
export type ApplyAnswer = {
  readonly id: string
  readonly question: string
  readonly answer: string
  readonly scope: ApplyAnswerScope
  readonly company?: string | undefined
  readonly role?: string | undefined
  readonly origin?: string | undefined
  readonly updatedAt: number
  readonly expiresAt?: number | undefined
}

/** Lifecycle state of one application record. */
export type ApplyApplicationStatus = 'draft' | 'paused' | 'submitted' | 'failed' | 'withdrawn'

/** Evidence returned by the portal after a submission. */
export type ApplyReceipt = {
  readonly kind: 'portal' | 'email' | 'unknown'
  readonly reference?: string | undefined
  readonly evidence?: string | undefined
  readonly at: number
}

/** One application the Apply runner owns and the pipeline can reference. */
export type ApplyApplication = {
  readonly id: string
  readonly company: string
  readonly role: string
  readonly url: string
  readonly origin: string
  readonly requisition?: string | undefined
  readonly status: ApplyApplicationStatus
  readonly createdAt: number
  readonly updatedAt: number
  /** Session whose run created the record, which is what the per-run cap counts. */
  readonly createdBy?: string | undefined
  /** Sourced posting this application came from, when one matched. */
  readonly postingId?: string | undefined
  readonly submittedAt?: number | undefined
  readonly resumeArtifactId?: string | undefined
  readonly resumeSha256?: string | undefined
  readonly answerIds: string[]
  readonly unanswered: string[]
  readonly receipt?: ApplyReceipt | undefined
  readonly notes?: string | undefined
}

/** Lifecycle of one sourced posting that is not yet an application. */
export type ApplyPostingStatus = 'sourced' | 'shortlisted' | 'applied' | 'dismissed'

/** One role the runner found while sourcing, before it becomes an application. */
export type ApplyPosting = {
  readonly id: string
  readonly company: string
  readonly role: string
  readonly url: string
  readonly origin: string
  readonly requisition?: string | undefined
  readonly location?: string | undefined
  readonly salary?: string | undefined
  readonly source?: string | undefined
  readonly notes?: string | undefined
  readonly status: ApplyPostingStatus
  readonly discoveredAt: number
  readonly updatedAt: number
}

/** One sourced posting supplied by a run or a user. */
export interface ApplyPostingInput {
  readonly company: string
  readonly role: string
  readonly url: string
  readonly origin: string
  readonly requisition?: string
  readonly location?: string
  readonly salary?: string
  readonly source?: string
  readonly notes?: string
}

/** Mutable fields of a sourced posting. */
export interface ApplyPostingPatch {
  readonly status?: ApplyPostingStatus
  readonly notes?: string
  readonly location?: string
  readonly salary?: string
}

/** New answer supplied by a user or an import. */
export interface ApplyAnswerInput {
  readonly id?: string
  readonly question: string
  readonly answer: string
  readonly scope: ApplyAnswerScope
  readonly company?: string
  readonly role?: string
  readonly origin?: string
  readonly expiresAt?: number
}

/** Context used to rank saved answers for one application. */
export interface ApplyAnswerQuery {
  readonly question: string
  readonly company?: string
  readonly role?: string
  readonly origin?: string
  readonly limit?: number
}

/** New application record supplied by the runner. */
export interface ApplyApplicationInput {
  readonly company: string
  readonly role: string
  readonly url: string
  readonly origin: string
  readonly requisition?: string
  readonly resumeArtifactId?: string
  readonly resumeSha256?: string
}

/** Mutable fields of an application record. */
export interface ApplyApplicationPatch {
  readonly status?: ApplyApplicationStatus
  readonly url?: string
  readonly requisition?: string
  readonly submittedAt?: number | undefined
  readonly resumeArtifactId?: string | undefined
  readonly resumeSha256?: string | undefined
  readonly answerIds?: string[]
  readonly unanswered?: string[]
  readonly receipt?: ApplyReceipt | undefined
  readonly notes?: string | undefined
}

/** A question no saved answer covered, kept until the bank learns it. */
export type ApplyBacklogEntry = {
  readonly question: string
  readonly applicationIds: string[]
}

const answerSchema: z.ZodType<ApplyAnswer> = z.object({
  id: z.string().min(1),
  question: z.string().min(1),
  answer: z.string().min(1),
  scope: z.enum(['global', 'company', 'role', 'site']),
  company: z.string().min(1).optional(),
  role: z.string().min(1).optional(),
  origin: z.string().min(1).optional(),
  updatedAt: z.number().int().nonnegative(),
  expiresAt: z.number().int().positive().optional(),
}).strict()

const receiptSchema: z.ZodType<ApplyReceipt> = z.object({
  kind: z.enum(['portal', 'email', 'unknown']),
  reference: z.string().min(1).optional(),
  evidence: z.string().min(1).optional(),
  at: z.number().int().positive(),
}).strict()

const applicationSchema: z.ZodType<ApplyApplication> = z.object({
  id: z.string().min(1),
  company: z.string().min(1),
  role: z.string().min(1),
  url: z.string().min(1),
  origin: z.string().min(1),
  requisition: z.string().min(1).optional(),
  status: z.enum(['draft', 'paused', 'submitted', 'failed', 'withdrawn']),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  createdBy: z.string().min(1).optional(),
  postingId: z.string().min(1).optional(),
  submittedAt: z.number().int().positive().optional(),
  resumeArtifactId: z.string().min(1).optional(),
  resumeSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  answerIds: z.array(z.string().min(1)),
  unanswered: z.array(z.string().min(1)),
  receipt: receiptSchema.optional(),
  notes: z.string().optional(),
}).strict()

const postingSchema: z.ZodType<ApplyPosting> = z.object({
  id: z.string().min(1),
  company: z.string().min(1),
  role: z.string().min(1),
  url: z.string().min(1),
  origin: z.string().min(1),
  requisition: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  salary: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  notes: z.string().min(1).optional(),
  status: z.enum(['sourced', 'shortlisted', 'applied', 'dismissed']),
  discoveredAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

/** The application state Apply owns across restarts. */
export const applyDomain = defineDomain({
  name: 'employment_apply',
  version: 1,
  tables: {
    answers: domainTable<string, ApplyAnswer>(answerSchema),
    applications: domainTable<string, ApplyApplication>(applicationSchema),
    postings: domainTable<string, ApplyPosting>(postingSchema),
  },
})

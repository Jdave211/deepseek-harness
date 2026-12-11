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
import type { ApplyAnswer, ApplyApplication, ApplyPosting, ApplyReceipt } from './types.ts'

export type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyAnswerScope, ApplyApplication, ApplyApplicationInput,
  ApplyApplicationPatch, ApplyApplicationStatus, ApplyPosting, ApplyPostingInput,
  ApplyPostingPatch, ApplyPostingStatus, ApplyReceipt, ApplyStage,
} from './types.ts'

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
  stage: z.enum(['applied', 'replied', 'interviewing', 'final', 'offer', 'accepted', 'rejected', 'rejected-early', 'withdrawn']).optional(),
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

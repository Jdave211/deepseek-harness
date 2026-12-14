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
import type { ApplyAccount, ApplyAnswer, ApplyAnswerRevision, ApplyApplication, ApplyDiscovery, ApplyDraft, ApplyDraftField, ApplyFactRevision, ApplyFit, ApplyFitCriterion, ApplyJdSnapshot, ApplyPosting, ApplyReceipt, ApplySubmission, ApplySubmissionEvidence, ApplyUpload } from './types.ts'

export type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyAnswerScope, ApplyApplication, ApplyApplicationInput,
  ApplyApplicationPatch, ApplyApplicationStatus, ApplyCoverage, ApplyCoverageOutcome, ApplyDiscovery,
  ApplyDiscoveryInput, ApplyFactRevision, ApplyFit, ApplyFitCriterion, ApplyFitInput, ApplyFitStaleness,
  ApplyFitVerdict, ApplyJdInput, ApplyJdSnapshot, ApplyPosting, ApplyPostingInput, ApplyPostingPatch,
  ApplyAccount, ApplyAccountInput, ApplyAccountState, ApplyAnswerRevision, ApplyDraft, ApplyDraftField, ApplyDraftInput,
  ApplyDraftResumeRequest, ApplyDraftStatus, ApplyPostingSave, ApplyPostingStatus, ApplyReceipt, ApplyStage,
  ApplySubmission, ApplySubmissionEvidence, ApplySubmissionInput, ApplySubmissionOutcome, ApplySubmissionState,
  ApplyUpload, ApplyUploadInput,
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
  revision: z.number().int().positive().default(1),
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
  postingJdSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  staleReason: z.literal('jd-changed').optional(),
  staleAt: z.number().int().nonnegative().optional(),
  submittedAt: z.number().int().positive().optional(),
  resumeArtifactId: z.string().min(1).optional(),
  resumeSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  answerIds: z.array(z.string().min(1)),
  unanswered: z.array(z.string().min(1)),
  receipt: receiptSchema.optional(),
  notes: z.string().optional(),
}).strict()

const jdSnapshotSchema: z.ZodType<ApplyJdSnapshot> = z.object({
  url: z.string().min(1),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  capturedAt: z.number().int().nonnegative(),
  title: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  text: z.string().min(1).max(40_000).optional(),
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
  aliases: z.array(z.string().min(1)).default([]),
  jdSnapshots: z.array(jdSnapshotSchema).default([]),
  jdChangedAt: z.number().int().nonnegative().optional(),
  discoveredAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const factRevisionSchema: z.ZodType<ApplyFactRevision> = z.object({
  factId: z.string().min(1),
  version: z.number().int().positive(),
}).strict()

const fitCriterionSchema: z.ZodType<ApplyFitCriterion> = z.object({
  criterion: z.string().min(1),
  verdict: z.enum(['meets', 'partial', 'missing']),
  factIds: z.array(z.string().min(1)),
  jdQuotes: z.array(z.string().min(1)),
}).strict()

const fitSchema: z.ZodType<ApplyFit> = z.object({
  id: z.string().min(1),
  postingId: z.string().min(1),
  roleId: z.string().min(1).optional(),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  factRevisions: z.array(factRevisionSchema),
  rubricVersion: z.number().int().positive(),
  criteria: z.array(fitCriterionSchema),
  createdAt: z.number().int().nonnegative(),
}).strict()

const submissionEvidenceSchema: z.ZodType<ApplySubmissionEvidence> = z.object({
  url: z.string().min(1).max(4096),
  title: z.string().max(500),
  text: z.string().min(1).max(20_000),
  textSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  receiptText: z.string().min(1).max(2_000).optional(),
  capturedAt: z.number().int().nonnegative(),
}).strict()

const submissionSchema: z.ZodType<ApplySubmission> = z.object({
  id: z.string().min(1),
  applicationId: z.string().min(1),
  draftId: z.string().min(1),
  fitId: z.string().min(1),
  postingId: z.string().min(1),
  roleId: z.string().min(1).optional(),
  accountId: z.string().min(1),
  taskId: z.string().min(1).optional(),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  resumeArtifactId: z.string().min(1),
  resumeSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  factRevisions: z.array(factRevisionSchema),
  answerIds: z.array(z.string().min(1)),
  formRevision: z.number().int().positive(),
  fieldsSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  idempotencyKey: z.string().min(1),
  state: z.enum(['prepared', 'dispatched', 'unknown', 'confirmed', 'failed']),
  actionId: z.string().min(1).optional(),
  journalId: z.string().min(1).optional(),
  receipt: receiptSchema.optional(),
  evidence: submissionEvidenceSchema.optional(),
  error: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const accountSchema: z.ZodType<ApplyAccount> = z.object({
  id: z.string().min(1),
  origin: z.string().min(1),
  state: z.enum(['unknown', 'existing', 'created', 'needs_user']),
  credentialRef: z.string().min(1).optional(),
  verificationRef: z.string().min(1).optional(),
  authKind: z.enum(['password', 'sso']).optional(),
  reason: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const answerRevisionSchema: z.ZodType<ApplyAnswerRevision> = z.object({
  answerId: z.string().min(1),
  revision: z.number().int().positive(),
}).strict()

const draftFieldSchema: z.ZodType<ApplyDraftField> = z.object({
  selector: z.string().min(1),
  name: z.string().min(1).optional(),
  type: z.string().min(1),
  valueSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
}).strict()

const draftSchema: z.ZodType<ApplyDraft> = z.object({
  id: z.string().min(1),
  postingId: z.string().min(1),
  roleId: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  taskId: z.string().min(1).optional(),
  origin: z.string().min(1),
  url: z.string().min(1),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  resumeArtifactId: z.string().min(1).optional(),
  resumeSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  factRevisions: z.array(factRevisionSchema),
  answerIds: z.array(z.string().min(1)),
  answerRevisions: z.array(answerRevisionSchema).default([]),
  fields: z.array(draftFieldSchema),
  fieldsSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  formRevision: z.number().int().positive(),
  status: z.enum(['draft', 'blocked']),
  unanswered: z.array(z.string().min(1)),
  blocker: z.string().min(1).optional(),
  unblockCondition: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const uploadSchema: z.ZodType<ApplyUpload> = z.object({
  id: z.string().min(1),
  postingId: z.string().min(1),
  roleId: z.string().min(1).optional(),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  parsedFields: z.string().min(1).max(40_000),
  parsedFieldsSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  factRevisions: z.array(factRevisionSchema),
  at: z.number().int().nonnegative(),
}).strict()

const discoverySchema: z.ZodType<ApplyDiscovery> = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  query: z.string().min(1).optional(),
  outcome: z.enum(['complete', 'incomplete']),
  reason: z.string().min(1).optional(),
  postingIds: z.array(z.string().min(1)),
  at: z.number().int().nonnegative(),
}).strict()

/** The application state Apply owns across restarts. */
export const applyDomain = defineDomain({
  name: 'employment_apply',
  version: 6,
  compatibleVersions: [1, 2, 3, 4, 5],
  tables: {
    answers: domainTable<string, ApplyAnswer>(answerSchema),
    applications: domainTable<string, ApplyApplication>(applicationSchema),
    postings: domainTable<string, ApplyPosting>(postingSchema),
    discoveries: domainTable<string, ApplyDiscovery>(discoverySchema),
    fits: domainTable<string, ApplyFit>(fitSchema),
    uploads: domainTable<string, ApplyUpload>(uploadSchema),
    accounts: domainTable<string, ApplyAccount>(accountSchema),
    drafts: domainTable<string, ApplyDraft>(draftSchema),
    submissions: domainTable<string, ApplySubmission>(submissionSchema),
  },
})

/**
 * Durable Interview-owned storage.
 *
 * The domain contains preparation scopes and immutable import snapshots only.
 * No table mirrors main-memory records, and no consumer writes these tables
 * from Apply or Outbound.
 * @module @deepseek-ai/dsh-employment-interview/store-domain
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type {
  ArtifactId, CandidateId, CompanyId, FactCategory, FactId, ImportedContent, RoleId,
} from '@deepseek-ai/dsh-employment-memory/types'
import { factCategories, factStatuses } from '@deepseek-ai/dsh-employment-memory/values'
import z from 'zod'
import type { InterviewImport, InterviewPractice, InterviewPracticeAnswer, InterviewPreparation, InterviewRubricResult,
  PreparationId, ImportId, PracticeId, PracticeAnswerId, RubricResultId } from '../practice.ts'

const preparationId = z.string().min(1).transform(value => brandString<PreparationId>(value))
const importId = z.string().min(1).transform(value => brandString<ImportId>(value))
const practiceId = z.string().min(1).transform(value => brandString<PracticeId>(value))
const practiceAnswerId = z.string().min(1).transform(value => brandString<PracticeAnswerId>(value))
const rubricResultId = z.string().min(1).transform(value => brandString<RubricResultId>(value))
const candidateId = z.string().min(1).transform(value => brandString<CandidateId>(value))
const roleId = z.string().min(1).transform(value => brandString<RoleId>(value))
const companyId = z.string().min(1).transform(value => brandString<CompanyId>(value))
const factId = z.string().min(1).transform(value => brandString<FactId>(value))
const artifactId = z.string().min(1).transform(value => brandString<ArtifactId>(value))

const sourceSchema = z.object({
  kind: z.enum(['user', 'answer_bank', 'resume', 'artifact', 'portal', 'import', 'model']),
  quality: z.enum(['primary', 'user_confirmed', 'unverified', 'model_derived']),
}).strict()

const importedContentSchema: z.ZodType<ImportedContent> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('fact'),
    factId,
    version: z.number().int().positive(),
    category: z.enum(factCategories),
    key: z.string().min(1),
    statement: z.string().min(1),
    status: z.enum(factStatuses),
    source: sourceSchema,
    observedAt: z.number().int().nonnegative(),
  }).strict(),
  z.object({
    kind: z.literal('role'),
    roleId,
    revision: z.number().int().positive(),
    companyId,
    title: z.string().min(1),
    requisition: z.string().min(1).optional(),
    jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    jdExcerpt: z.string().min(1).optional(),
    jdTruncated: z.boolean(),
    jdCapturedAt: z.number().int().nonnegative(),
  }).strict(),
  z.object({
    kind: z.literal('company'),
    companyId,
    revision: z.number().int().positive(),
    name: z.string().min(1),
  }).strict(),
  z.object({
    kind: z.literal('resume'),
    artifactId,
    revision: z.number().int().positive(),
    roleId: roleId.optional(),
    companyId: companyId.optional(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
    reference: z.string().min(1).optional(),
    label: z.string().min(1).optional(),
    factRevisions: z.array(z.object({ factId, version: z.number().int().positive() }).strict()),
    createdAt: z.number().int().nonnegative(),
  }).strict(),
  z.object({
    kind: z.literal('correspondence'),
    messageId: z.string().min(1),
    revision: z.number().int().positive(),
    threadId: z.string().min(1).optional(),
    contactName: z.string().min(1),
    contactAddress: z.string().min(1),
    companyId: companyId.optional(),
    roleId: roleId.optional(),
    subject: z.string().min(1),
    body: z.string().min(1),
    sentAt: z.number().int().nonnegative(),
    providerMessageId: z.string().min(1).optional(),
    providerThreadId: z.string().min(1).optional(),
    replyText: z.string().min(1).optional(),
    replyAt: z.number().int().nonnegative().optional(),
  }).strict(),
])

const preparationSchema: z.ZodType<InterviewPreparation> = z.object({
  id: preparationId,
  candidateId,
  roleId: roleId.optional(),
  companyId: companyId.optional(),
  categories: z.array(z.enum(factCategories)),
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
  status: z.enum(['active', 'closed']),
  revision: z.number().int().positive(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const importSchema: z.ZodType<InterviewImport> = z.object({
  id: importId,
  preparationId,
  content: importedContentSchema,
  importedAt: z.number().int().nonnegative(),
}).strict()

const practiceSchema: z.ZodType<InterviewPractice> = z.object({
  id: practiceId,
  preparationId,
  sessionId: z.string().min(1).optional(),
  roleId: roleId.optional(),
  companyId: companyId.optional(),
  rubricVersion: z.number().int().positive(),
  status: z.enum(['active', 'completed']),
  startedAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const practiceAnswerSchema: z.ZodType<InterviewPracticeAnswer> = z.object({
  id: practiceAnswerId,
  practiceId,
  question: z.string().min(1).max(4_000),
  answer: z.string().min(1).max(40_000),
  transcriptRef: z.string().min(1).optional(),
  recordingId: z.string().min(1).optional(),
  revision: z.number().int().positive(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const rubricResultSchema: z.ZodType<InterviewRubricResult> = z.object({
  id: rubricResultId,
  practiceId,
  answerId: practiceAnswerId.optional(),
  rubricVersion: z.number().int().positive(),
  criterion: z.string().min(1).max(1_000),
  verdict: z.enum(['strong', 'adequate', 'missing', 'unknown']),
  evidenceQuote: z.string().min(1).max(4_000).optional(),
  feedback: z.string().min(1).max(4_000),
  createdAt: z.number().int().nonnegative(),
}).strict()

/** Interview-owned preparation and import domain. */
export const interviewDomain = defineDomain({
  name: 'employment_interview',
  version: 2,
  compatibleVersions: [1],
  tables: {
    preparations: domainTable<string, InterviewPreparation>(preparationSchema),
    imports: domainTable<string, InterviewImport>(importSchema),
    practices: domainTable<string, InterviewPractice>(practiceSchema),
    practice_answers: domainTable<string, InterviewPracticeAnswer>(practiceAnswerSchema),
    rubric_results: domainTable<string, InterviewRubricResult>(rubricResultSchema),
  },
})

export type { FactCategory }

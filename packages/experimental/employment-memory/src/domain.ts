/**
 * Durable storage declarations for shared main memory.
 *
 * One domain owns candidate facts, employers, exact roles and artifacts. The
 * schema is strict: unknown fields on a stored record fail the open instead of
 * being silently ignored.
 * @module @deepseek-ai/dsh-employment-memory/domain
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import z from 'zod'
import type {
  ArtifactId, CandidateId, CompanyId, FactCategory, FactEvidence, FactId, FactSource, FactSourceQuality,
  FactStatus, MemoryArtifact, MemoryCompany, MemoryFactVersion, MemoryRole, RoleId,
} from './types.ts'

export type {
  ArtifactId, CandidateId, CompanyId, ContextCompany, ContextFact, ContextManifest, ContextRole, FactCategory,
  FactEvidence, FactId, FactQuery, FactSource, FactSourceQuality, FactStatus, InterviewScope, MemoryArtifact,
  MemoryCompany, MemoryFactVersion, MemoryRole, RoleId, SelectedFact,
} from './types.ts'

/** Candidate identity parser. */
const candidateId = z.string().min(1).transform(value => brandString<CandidateId>(value))
/** Fact identity parser. */
const factId = z.string().min(1).transform(value => brandString<FactId>(value))
/** Company identity parser. */
const companyId = z.string().min(1).transform(value => brandString<CompanyId>(value))
/** Role identity parser. */
const roleId = z.string().min(1).transform(value => brandString<RoleId>(value))
/** Artifact identity parser. */
const artifactId = z.string().min(1).transform(value => brandString<ArtifactId>(value))

/** Candidate fact categories, excluding values that must never be stored. */
export const factCategories = [
  'identity', 'experience', 'education', 'skill', 'preference', 'compensation', 'availability', 'project', 'other',
] as const satisfies readonly FactCategory[]

/** Trust statuses in increasing strength. */
export const factStatuses = ['confirmed', 'unconfirmed', 'derived'] as const satisfies readonly FactStatus[]

/** Source mechanisms for a fact or correction. */
export const factSourceKinds = ['user', 'answer_bank', 'resume', 'artifact', 'portal', 'import', 'model'] as const

/** Source qualities a fact can carry. */
export const factSourceQualities = ['primary', 'user_confirmed', 'unverified', 'model_derived'] as const satisfies readonly FactSourceQuality[]

const sourceSchema: z.ZodType<FactSource> = z.object({
  kind: z.enum(factSourceKinds),
  reference: z.string().min(1).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  quality: z.enum(factSourceQualities),
}).strict()

const evidenceSchema: z.ZodType<FactEvidence> = z.object({
  sourceId: z.string().min(1),
  quote: z.string().min(1).optional(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  observedAt: z.number().int().nonnegative(),
}).strict()

const factSchema: z.ZodType<MemoryFactVersion> = z.object({
  id: factId,
  version: z.number().int().positive(),
  candidateId,
  category: z.enum(factCategories),
  key: z.string().min(1),
  statement: z.string().min(1),
  status: z.enum(factStatuses),
  source: sourceSchema,
  evidence: z.array(evidenceSchema),
  companyId: companyId.optional(),
  roleId: roleId.optional(),
  confidentiality: z.enum(['standard', 'private']),
  observedAt: z.number().int().nonnegative(),
  effectiveAt: z.number().int().nonnegative().optional(),
  createdAt: z.number().int().nonnegative(),
  supersedes: z.number().int().positive().optional(),
  supersededBy: z.number().int().positive().optional(),
}).strict()

const companySchema: z.ZodType<MemoryCompany> = z.object({
  id: companyId,
  name: z.string().min(1),
  domain: z.string().min(1).optional(),
  aliases: z.array(z.string().min(1)),
  revision: z.number().int().positive(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const roleSchema: z.ZodType<MemoryRole> = z.object({
  id: roleId,
  companyId,
  title: z.string().min(1),
  requisition: z.string().min(1).optional(),
  url: z.string().min(1),
  origin: z.string().min(1),
  location: z.string().min(1).optional(),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  jdText: z.string().min(1).optional(),
  jdCapturedAt: z.number().int().nonnegative(),
  source: z.string().min(1),
  revision: z.number().int().positive(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const artifactSchema: z.ZodType<MemoryArtifact> = z.object({
  id: artifactId,
  kind: z.enum(['resume', 'outbound_draft', 'answer']),
  roleId: roleId.optional(),
  factRevisions: z.array(z.object({ factId, version: z.number().int().positive() }).strict()),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
  reference: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
}).strict()

/** Shared main-memory domain. */
export const memoryDomain = defineDomain({
  name: 'employment_memory',
  version: 1,
  tables: {
    candidates: domainTable<string, { readonly id: CandidateId; readonly revision: number; readonly updatedAt: number }>(
      z.object({
        id: candidateId,
        revision: z.number().int().positive(),
        updatedAt: z.number().int().nonnegative(),
      }).strict(),
    ),
    facts: domainTable<string, MemoryFactVersion>(factSchema),
    companies: domainTable<string, MemoryCompany>(companySchema),
    roles: domainTable<string, MemoryRole>(roleSchema),
    role_versions: domainTable<string, MemoryRole>(roleSchema),
    artifacts: domainTable<string, MemoryArtifact>(artifactSchema),
  },
})

/**
 * Compose the storage key of one fact version.
 * @param id - logical fact identity.
 * @param version - positive version number.
 * @returns the key used in the facts table.
 */
export function factVersionKey(id: FactId, version: number): string {
  return `${id}#${String(version)}`
}

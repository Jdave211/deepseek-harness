/**
 * Versioned main-memory records shared by Apply and Outbound.
 *
 * Facts, companies, exact roles and artifacts are durable domain values. Every
 * fact is an immutable version: a correction appends a version and supersedes
 * the previous one instead of overwriting it, so historical drafts and
 * submissions keep the values they used.
 * @module @deepseek-ai/dsh-employment-memory/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Candidate identity inside one Career Harness workspace. */
export type CandidateId = Branded<'CareerCandidateId'>

/** Stable logical fact identity; versions share it. */
export type FactId = Branded<'CareerFactId'>

/** Employer identity. */
export type CompanyId = Branded<'CareerCompanyId'>

/** Exact role or requisition identity. */
export type RoleId = Branded<'CareerRoleId'>

/** Generated or submitted artifact identity. */
export type ArtifactId = Branded<'CareerArtifactId'>

/** Broad kind of a candidate fact. */
export type FactCategory =
  | 'identity'
  | 'experience'
  | 'education'
  | 'skill'
  | 'preference'
  | 'compensation'
  | 'availability'
  | 'project'
  | 'other'

/** How far a fact may be trusted. */
export type FactStatus = 'confirmed' | 'unconfirmed' | 'derived'

/** Trust quality of a fact source. */
export type FactSourceQuality = 'primary' | 'user_confirmed' | 'unverified' | 'model_derived'

/** Where one fact or correction came from. */
export interface FactSource {
  /** Source mechanism. */
  readonly kind: 'user' | 'answer_bank' | 'resume' | 'artifact' | 'portal' | 'import' | 'model'
  /** External record identity, such as an answer-bank entry or resume path. */
  readonly reference?: string | undefined
  /** Content hash of the source when one is available. */
  readonly sha256?: string | undefined
  /** Trust the source carries on its own; promotion still requires confirmation. */
  readonly quality: FactSourceQuality
}

/** One quoted or referenced support for a fact version. */
export interface FactEvidence {
  /** Source record identity. */
  readonly sourceId: string
  /** Verbatim supporting text when one was captured. */
  readonly quote?: string | undefined
  /** Content hash of the source version. */
  readonly sha256?: string | undefined
  /** When the evidence was observed. */
  readonly observedAt: number
}

/** One immutable version of a candidate fact. */
export interface MemoryFactVersion {
  /** Stable logical identity shared by every version. */
  readonly id: FactId
  /** Monotonic version within `id`, starting at 1. */
  readonly version: number
  /** Candidate the fact describes. */
  readonly candidateId: CandidateId
  /** Broad category used for selection. */
  readonly category: FactCategory
  /** Stable machine key such as `experience.acme.staff-engineer`. */
  readonly key: string
  /** Self-contained statement the model may quote. */
  readonly statement: string
  /** Trust status of this version. */
  readonly status: FactStatus
  /** Source record of this version. */
  readonly source: FactSource
  /** Supporting evidence captured with this version. */
  readonly evidence: readonly FactEvidence[]
  /** Employer scope, absent for a general fact. */
  readonly companyId?: CompanyId | undefined
  /** Exact role scope, absent for a general fact. */
  readonly roleId?: RoleId | undefined
  /** `private` facts stay out of Interview imports. */
  readonly confidentiality: 'standard' | 'private'
  /** When the statement was observed. */
  readonly observedAt: number
  /** When the statement became true, when that differs from `observedAt`. */
  readonly effectiveAt?: number | undefined
  /** When this version was recorded. */
  readonly createdAt: number
  /** Version this one replaces, absent for the first version. */
  readonly supersedes?: number | undefined
  /** Set on a superseded version to name its successor. */
  readonly supersededBy?: number | undefined
}

/** Employer record. */
export interface MemoryCompany {
  /** Employer identity. */
  readonly id: CompanyId
  /** Display name exactly as the employer uses it. */
  readonly name: string
  /** Primary web domain when known. */
  readonly domain?: string | undefined
  /** Other observed spellings. */
  readonly aliases: readonly string[]
  /** Monotonic revision. */
  readonly revision: number
  /** When the record last changed. */
  readonly updatedAt: number
}

/** Exact employer role and job-description snapshot. */
export interface MemoryRole {
  /** Role identity. */
  readonly id: RoleId
  /** Owning employer. */
  readonly companyId: CompanyId
  /** Posted title. */
  readonly title: string
  /** Employer requisition identity when the portal shows one. */
  readonly requisition?: string | undefined
  /** Canonical posting or application URL. */
  readonly url: string
  /** Exact site origin. */
  readonly origin: string
  /** Posted location text. */
  readonly location?: string | undefined
  /** Hash of the captured job description. */
  readonly jdSha256: string
  /** Captured job description; bounded when returned in a context manifest. */
  readonly jdText?: string | undefined
  /** When the job description was captured. */
  readonly jdCapturedAt: number
  /** Where the description came from. */
  readonly source: string
  /** Monotonic revision. */
  readonly revision: number
  /** When the record last changed. */
  readonly updatedAt: number
}

/** An artifact whose facts can become stale after a correction. */
export interface MemoryArtifact {
  /** Artifact identity. */
  readonly id: ArtifactId
  /** Artifact kind. */
  readonly kind: 'resume' | 'outbound_draft' | 'answer'
  /** Exact role the artifact was built for, when applicable. */
  readonly roleId?: RoleId | undefined
  /** The fact versions the artifact used. */
  readonly factRevisions: readonly { readonly factId: FactId; readonly version: number }[]
  /** Hash of the produced bytes, when one exists. */
  readonly sha256?: string | undefined
  /** Path or provider reference, when one exists. */
  readonly reference?: string | undefined
  /** When the artifact was created. */
  readonly createdAt: number
}

/** One fact version selected into a model context. */
export interface ContextFact {
  /** Stable logical identity. */
  readonly factId: FactId
  /** Selected version. */
  readonly version: number
  /** Broad category. */
  readonly category: FactCategory
  /** Stable machine key. */
  readonly key: string
  /** Statement admitted to the request. */
  readonly statement: string
  /** Trust status. */
  readonly status: FactStatus
  /** Source kind and quality. */
  readonly source: Pick<FactSource, 'kind' | 'quality'>
  /** Number of captured evidence entries. */
  readonly evidenceCount: number
  /** Observation time of this version. */
  readonly observedAt: number
}

/** Company facts included in a manifest. */
export interface ContextCompany {
  /** Employer identity. */
  readonly companyId: CompanyId
  /** Display name. */
  readonly name: string
  /** Monotonic revision. */
  readonly revision: number
}

/** Exact role admitted to a manifest. */
export interface ContextRole {
  /** Role identity. */
  readonly roleId: RoleId
  /** Employer identity. */
  readonly companyId: CompanyId
  /** Posted title. */
  readonly title: string
  /** Employer requisition when present. */
  readonly requisition?: string | undefined
  /** Canonical URL. */
  readonly url: string
  /** Exact site origin. */
  readonly origin: string
  /** Job-description hash. */
  readonly jdSha256: string
  /** Captured description excerpt within the configured budget. */
  readonly jdExcerpt?: string | undefined
  /** Whether the excerpt was shortened. */
  readonly jdTruncated: boolean
  /** Capture time. */
  readonly jdCapturedAt: number
  /** Record revision. */
  readonly revision: number
}

/** Bounded, reproducible set of main-memory records admitted to one request. */
export interface ContextManifest {
  /** Manifest identity, unique per assembly. */
  readonly id: string
  /** Task whose request received the manifest. */
  readonly task: 'apply' | 'outbound'
  /** Assembly time. */
  readonly assembledAt: number
  /** Candidate whose records were read. */
  readonly candidateId: CandidateId
  /** Selected fact versions. */
  readonly facts: readonly ContextFact[]
  /** Exact role when one was requested. */
  readonly role?: ContextRole
  /** Employer when one was requested or derived from the role. */
  readonly company?: ContextCompany
  /** Records left out because of the fact bound. */
  readonly omittedFacts: number
  /** Stable hash over the admitted content and versions. */
  readonly contentHash: string
}

/** Query for lexical fact retrieval. */
export interface FactQuery {
  /** Candidate whose facts are searched. */
  readonly candidateId: CandidateId
  /** Free-text terms matched against key and statement. */
  readonly text?: string | undefined
  /** Restrict to one category. */
  readonly category?: FactCategory
  /** Restrict to one trust status. */
  readonly status?: FactStatus
  /** Restrict to a company or general facts. */
  readonly companyId?: CompanyId | undefined
  /** Restrict to a role or general facts. */
  readonly roleId?: RoleId | undefined
  /** Include superseded history. */
  readonly includeHistory?: boolean | undefined
  /** Maximum records, bounded by the caller's configured limit. */
  readonly limit?: number | undefined
}

/** Scope configured for one Interview preparation. */
export interface InterviewScope {
  /** Candidate the preparation covers. */
  readonly candidateId: CandidateId
  /** Exact role whose records may be imported. */
  readonly roleId?: RoleId | undefined
  /** Employer whose records may be imported. */
  readonly companyId?: CompanyId | undefined
  /** Categories the preparation may read. */
  readonly categories: readonly FactCategory[]
  /** Earliest observation time admitted. */
  readonly from?: number | undefined
  /** Latest observation time admitted. */
  readonly to?: number | undefined
}

/** One fact the Interview selector may expose. */
export interface SelectedFact {
  /** Stable logical identity. */
  readonly factId: FactId
  /** Current version. */
  readonly version: number
  /** Broad category. */
  readonly category: FactCategory
  /** Stable machine key. */
  readonly key: string
  /** Statement available for import. */
  readonly statement: string
  /** Trust status. */
  readonly status: FactStatus
  /** Source kind and quality. */
  readonly source: Pick<FactSource, 'kind' | 'quality'>
  /** Observation time. */
  readonly observedAt: number
}

/** Source kinds Interview may import from main memory. */
export type ImportSourceKind = 'fact' | 'role' | 'company' | 'resume' | 'correspondence'

/** Immutable fact snapshot admitted to Interview. */
export interface ImportedFact {
  /** Snapshot discriminator. */
  readonly kind: 'fact'
  /** Logical fact identity. */
  readonly factId: FactId
  /** Imported version. */
  readonly version: number
  /** Broad category. */
  readonly category: FactCategory
  /** Stable machine key. */
  readonly key: string
  /** Imported statement. */
  readonly statement: string
  /** Trust status at import time. */
  readonly status: FactStatus
  /** Source kind and quality at import time. */
  readonly source: Pick<FactSource, 'kind' | 'quality'>
  /** Observation time. */
  readonly observedAt: number
}

/** Immutable role snapshot admitted to Interview. */
export interface ImportedRole {
  /** Snapshot discriminator. */
  readonly kind: 'role'
  /** Role identity. */
  readonly roleId: RoleId
  /** Imported revision. */
  readonly revision: number
  /** Employer identity. */
  readonly companyId: CompanyId
  /** Posted title. */
  readonly title: string
  /** Employer requisition when present. */
  readonly requisition?: string | undefined
  /** Job-description hash. */
  readonly jdSha256: string
  /** Bounded description excerpt. */
  readonly jdExcerpt?: string | undefined
  /** Whether the excerpt was shortened. */
  readonly jdTruncated: boolean
  /** Capture time. */
  readonly jdCapturedAt: number
}

/** Immutable company snapshot admitted to Interview. */
export interface ImportedCompany {
  /** Snapshot discriminator. */
  readonly kind: 'company'
  /** Employer identity. */
  readonly companyId: CompanyId
  /** Imported revision. */
  readonly revision: number
  /** Display name. */
  readonly name: string
}

/** Immutable submitted-resume snapshot admitted to Interview. */
export interface ImportedResume {
  /** Snapshot discriminator. */
  readonly kind: 'resume'
  /** Resume artifact identity. */
  readonly artifactId: ArtifactId
  /** Snapshot revision. */
  readonly revision: number
  /** Exact role the resume was submitted for, when known. */
  readonly roleId?: RoleId | undefined
  /** Employer the resume was submitted to, when known. */
  readonly companyId?: CompanyId | undefined
  /** Hash of the submitted resume bytes. */
  readonly sha256?: string | undefined
  /** Source path or storage reference. */
  readonly reference?: string | undefined
  /** Human-readable label for the resume version. */
  readonly label?: string | undefined
  /** Candidate fact versions the resume relied on. */
  readonly factRevisions: readonly { readonly factId: FactId; readonly version: number }[]
  /** When the resume version was recorded. */
  readonly createdAt: number
}

/** One selected sent message and its latest reply snapshot. */
export interface ImportedCorrespondence {
  /** Snapshot discriminator. */
  readonly kind: 'correspondence'
  /** Outbound message identity. */
  readonly messageId: string
  /** Snapshot revision. */
  readonly revision: number
  /** Thread identity when the message belongs to a thread. */
  readonly threadId?: string | undefined
  /** Recipient display name. */
  readonly contactName: string
  /** Recipient email address. */
  readonly contactAddress: string
  /** Employer scope, when the message names one. */
  readonly companyId?: CompanyId | undefined
  /** Exact role scope, when the message names one. */
  readonly roleId?: RoleId | undefined
  /** Message subject. */
  readonly subject: string
  /** Message body. */
  readonly body: string
  /** When the message was sent. */
  readonly sentAt: number
  /** Provider message identity, when available. */
  readonly providerMessageId?: string | undefined
  /** Provider thread identity, when available. */
  readonly providerThreadId?: string | undefined
  /** Latest provider reply text on the thread at import time. */
  readonly replyText?: string | undefined
  /** Latest provider reply time on the thread at import time. */
  readonly replyAt?: number | undefined
}

/** Any source snapshot Interview may import. */
export type ImportedContent = ImportedFact | ImportedRole | ImportedCompany | ImportedResume | ImportedCorrespondence

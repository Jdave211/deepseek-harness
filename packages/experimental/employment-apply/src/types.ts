/** Model-blind desktop Apply protocol; password values exist only on the user-input operation. @module */

/** Actions a user can grant once for one exact origin. */
export type ApplyAction = 'create_account' | 'apply' | 'captcha'

/** Public reference; never includes password bytes or ciphertext. */
export interface ApplySecretRef {
  readonly id: string
  readonly label: string
  readonly origin: string
  readonly kind: 'password' | 'captcha-key'
}

/** A bounded standing grant entered by the user. */
export interface ApplyGrant {
  readonly id: string
  readonly origin: string
  readonly actions: readonly ApplyAction[]
  readonly expiresAt: number
  readonly maxActions: number
  readonly maxCaptchaAttempts: number
  readonly usedActions: number
  readonly usedCaptchaAttempts: number
}

/** Public Native state; journal receipts identify dispatch, not successful hiring outcomes. */
export interface ApplyState {
  readonly resumes: readonly { readonly id: string; readonly name: string; readonly sha256: string }[]
  readonly secrets: readonly ApplySecretRef[]
  readonly grants: readonly ApplyGrant[]
  readonly actions: readonly { readonly id: string; readonly origin: string; readonly action: ApplyAction; readonly state: string }[]
}

/** Only the trusted product UI can add a secret or confer authority. */
export type ApplyUserRequest =
  | { readonly op: 'state' }
  | { readonly op: 'put-secret'; readonly label: string; readonly origin: string; readonly kind: 'password' | 'captcha-key'; readonly value: string }
  | { readonly op: 'delete-secret'; readonly id: string }
  | { readonly op: 'grant'
    readonly origin: string
    readonly actions: readonly ApplyAction[]
    readonly hours: number
    readonly maxActions: number
    readonly maxCaptchaAttempts: number }
  | { readonly op: 'revoke'; readonly id: string }
  | { readonly op: 'import-resume'; readonly name: string; readonly bytes: readonly number[] }
  | { readonly op: 'configure-google'; readonly clientId: string; readonly clientSecretConfigured: boolean }
  | { readonly op: 'configure-agentmail'; readonly mode: 'oauth' | 'api-key' }

/** Trusted task, session and optional account identity carried on the Main broker envelope. */
export interface ApplyBrokerContext {
  readonly taskId: string
  readonly sessionId: string
  readonly accountId?: string | undefined
  readonly origin?: string | undefined
}

/** Browser-interruption classification surfaced to task-local checkpoints. */
export interface ApplyBrowserInterruption {
  readonly kind: 'authentication' | 'verification' | 'rate-limit' | 'restricted'
  readonly message: string
  readonly next: string
}

/** Main-requested visible browser opening with its trusted owner context. */
export interface ApplyOpenRequest {
  readonly url: string
  readonly context?: ApplyBrokerContext | undefined
}

/** Desktop methods available only to the application's trusted top-level renderer. */
export interface ApplyDesktopBridge {
  user(request: ApplyUserRequest): Promise<ApplyState>
  onOpen(listener: (request: ApplyOpenRequest) => void): () => void
}

/** Where a saved answer applies. */
export type ApplyAnswerScope = 'global' | 'company' | 'role' | 'site'

/** One reusable answer the model may fill into an application. */
export type ApplyAnswer = {
  readonly id: string
  readonly question: string
  readonly answer: string
  readonly scope: ApplyAnswerScope
  /** Monotonic version; editing an answer increments it. */
  readonly revision: number
  readonly company?: string | undefined
  readonly role?: string | undefined
  readonly origin?: string | undefined
  readonly updatedAt: number
  readonly expiresAt?: number | undefined
}

/** Lifecycle state of one application record. */
export type ApplyApplicationStatus = 'draft' | 'paused' | 'submitted' | 'failed' | 'withdrawn'

/**
 * Furthest point an application reached after submission, as the run recorded
 * it. Absent means the application was submitted and no outcome is known yet.
 */
export type ApplyStage =
  | 'applied' | 'replied' | 'interviewing' | 'final' | 'offer' | 'accepted'
  | 'rejected' | 'rejected-early' | 'withdrawn'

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
  readonly stage?: ApplyStage | undefined
  readonly createdAt: number
  readonly updatedAt: number
  /** Session whose run created the record, which is what the per-run cap counts. */
  readonly createdBy?: string | undefined
  /** Sourced posting this application came from, when one matched. */
  readonly postingId?: string | undefined
  /** JD snapshot hash this record was created against, when the posting had one. */
  readonly postingJdSha256?: string | undefined
  /** Why earlier work no longer matches current evidence. */
  readonly staleReason?: 'jd-changed' | undefined
  /** When the record became stale. */
  readonly staleAt?: number | undefined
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

/**
 * One immutable capture of a primary-source job description.
 *
 * `sha256` identifies the fetched bytes; a later capture with a different hash
 * appends a snapshot instead of rewriting the earlier evidence.
 */
export type ApplyJdSnapshot = {
  readonly url: string
  readonly sha256: string
  readonly capturedAt: number
  readonly title?: string | undefined
  readonly source?: string | undefined
  /** Retained primary-source text used to verify fit excerpts. */
  readonly text?: string | undefined
}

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
  /** Canonical URLs that name this same tenant and requisition. */
  readonly aliases: readonly string[]
  /** JD captures in observation order; the last entry is the current JD. */
  readonly jdSnapshots: readonly ApplyJdSnapshot[]
  /** When the current JD replaced an earlier capture. */
  readonly jdChangedAt?: number | undefined
  readonly discoveredAt: number
  readonly updatedAt: number
}

/** One JD capture supplied with a sourced posting. */
export interface ApplyJdInput {
  readonly url: string
  readonly sha256: string
  readonly title?: string
  readonly source?: string
  readonly text?: string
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
  readonly aliases?: readonly string[]
  readonly jd?: ApplyJdInput
}

/** Result of saving a posting: an appending JD capture also lists invalidated drafts. */
export interface ApplyPostingSave {
  readonly posting: ApplyPosting
  readonly created: boolean
  /** Whether this save appended a JD snapshot that replaced an earlier capture. */
  readonly jdChanged: boolean
  /** Draft or paused applications whose saved JD hash no longer matches. */
  readonly staleApplicationIds: readonly string[]
}

/** Whether one sourcing pass covered its source. */
export type ApplyCoverageOutcome = 'complete' | 'incomplete'

/** One recorded sourcing pass, kept as evidence for coverage. */
export type ApplyDiscovery = {
  readonly id: string
  readonly source: string
  readonly query?: string | undefined
  readonly outcome: ApplyCoverageOutcome
  readonly reason?: string | undefined
  readonly postingIds: readonly string[]
  readonly at: number
}


/** One saved-answer version cited by a draft. */
export type ApplyAnswerRevision = {
  readonly answerId: string
  readonly revision: number
}

/** One candidate-fact version cited by a fit or resume binding. */
export type ApplyFactRevision = {
  readonly factId: string
  readonly version: number
}

/** Whether one rubric criterion is met by the cited evidence. */
export type ApplyFitVerdict = 'meets' | 'partial' | 'missing'

/** One rubric criterion with the exact evidence it relies on. */
export type ApplyFitCriterion = {
  readonly criterion: string
  readonly verdict: ApplyFitVerdict
  /** Fact identities that must appear in the fit's bound revisions. */
  readonly factIds: readonly string[]
  /** Exact job-description excerpts supporting the verdict. */
  readonly jdQuotes: readonly string[]
}

/** One role-fit evaluation bound to a JD capture and candidate fact versions. */
export type ApplyFit = {
  readonly id: string
  readonly postingId: string
  readonly roleId?: string | undefined
  readonly jdSha256: string
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly rubricVersion: number
  readonly criteria: readonly ApplyFitCriterion[]
  readonly createdAt: number
}

/** One fit evaluation supplied by a run. */
export interface ApplyFitInput {
  readonly postingId: string
  readonly roleId?: string
  readonly jdSha256: string
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly rubricVersion: number
  readonly criteria: readonly ApplyFitCriterion[]
}

/** Account state for one portal tenant, independent of cookies or session lifetime. */
export type ApplyAccountState = 'unknown' | 'existing' | 'created' | 'needs_user'

/** Lifecycle of one prepared submission. */
export type ApplySubmissionState = 'prepared' | 'dispatched' | 'unknown' | 'confirmed' | 'failed'

/** Post-click page evidence captured by Main. */
export type ApplySubmissionEvidence = {
  readonly url: string
  readonly title: string
  /** Normalized visible page text, bounded. */
  readonly text: string
  readonly textSha256: string
  /** Text rendered by the caller-named receipt selector, when present. */
  readonly receiptText?: string | undefined
  readonly capturedAt: number
}

/** One immutable submission manifest and its observed outcome. */
export type ApplySubmission = {
  readonly id: string
  readonly applicationId: string
  readonly draftId: string
  readonly fitId: string
  readonly postingId: string
  readonly roleId?: string | undefined
  readonly accountId: string
  readonly taskId?: string | undefined
  readonly jdSha256: string
  readonly resumeArtifactId: string
  readonly resumeSha256: string
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly answerIds: readonly string[]
  readonly formRevision: number
  readonly fieldsSha256: string
  readonly idempotencyKey: string
  readonly state: ApplySubmissionState
  readonly actionId?: string | undefined
  readonly journalId?: string | undefined
  readonly receipt?: ApplyReceipt | undefined
  readonly evidence?: ApplySubmissionEvidence | undefined
  readonly error?: string | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

/** Manifest members supplied before dispatch. */
export interface ApplySubmissionInput {
  readonly applicationId: string
  readonly draftId: string
  readonly fitId: string
  readonly postingId: string
  readonly roleId?: string
  readonly accountId: string
  readonly taskId?: string
  readonly jdSha256: string
  readonly resumeArtifactId: string
  readonly resumeSha256: string
  readonly answerIds: readonly string[]
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly formRevision: number
  readonly fieldsSha256: string
  readonly idempotencyKey: string
}

/** Observed outcome applied after dispatch. */
export interface ApplySubmissionOutcome {
  readonly state: Exclude<ApplySubmissionState, 'prepared'>
  readonly actionId?: string
  readonly journalId?: string
  readonly receipt?: ApplyReceipt
  readonly evidence?: ApplySubmissionEvidence
  readonly error?: string
}

/** One portal account record keyed by exact tenant origin. */
export type ApplyAccount = {
  readonly id: string
  readonly origin: string
  readonly state: ApplyAccountState
  /** Main-owned credential reference used to sign in, never a password value. */
  readonly credentialRef?: string | undefined
  /** Read-only verification message or sender reference used to correlate recovery. */
  readonly verificationRef?: string | undefined
  /** How the account authenticates; `sso` explains an absent password reference. */
  readonly authKind?: 'password' | 'sso' | undefined
  /** Reason the account needs a user action. */
  readonly reason?: string | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

/** Account state supplied by a run. */
export interface ApplyAccountInput {
  readonly origin: string
  readonly state: ApplyAccountState
  readonly credentialRef?: string
  readonly verificationRef?: string
  readonly authKind?: 'password' | 'sso'
  readonly reason?: string
}

/** One normalized form field; values are represented by hashes, never plaintext. */
export type ApplyDraftField = {
  readonly selector: string
  readonly name?: string | undefined
  readonly type: string
  /** Hash of the normalized value last filled, when the field carries a value. */
  readonly valueSha256?: string | undefined
}

/** Lifecycle of a saved form draft. */
export type ApplyDraftStatus = 'draft' | 'blocked'

/** One saved form draft bound to a posting, JD capture, resume artifact and answers. */
export type ApplyDraft = {
  readonly id: string
  readonly postingId: string
  readonly roleId?: string | undefined
  readonly accountId?: string | undefined
  /** Owning employment-actions task, when the draft belongs to one. */
  readonly taskId?: string | undefined
  readonly origin: string
  readonly url: string
  readonly jdSha256: string
  readonly resumeArtifactId?: string | undefined
  readonly resumeSha256?: string | undefined
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly answerIds: readonly string[]
  readonly answerRevisions: readonly ApplyAnswerRevision[]
  readonly fields: readonly ApplyDraftField[]
  readonly fieldsSha256: string
  readonly formRevision: number
  readonly status: ApplyDraftStatus
  readonly unanswered: readonly string[]
  readonly blocker?: string | undefined
  readonly unblockCondition?: string | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

/** Form draft supplied or replaced by a run. */
export interface ApplyDraftInput {
  readonly postingId: string
  readonly roleId?: string
  readonly accountId?: string
  readonly taskId?: string
  readonly origin: string
  readonly url: string
  readonly jdSha256: string
  readonly resumeArtifactId?: string
  readonly resumeSha256?: string
  readonly factRevisions?: readonly ApplyFactRevision[]
  readonly answerIds?: readonly string[]
  readonly fields?: readonly ApplyDraftField[]
  readonly unanswered?: readonly string[]
  readonly blocker?: string
  readonly unblockCondition?: string
}

/** Values a caller presents when resuming a saved draft. */
export interface ApplyDraftResumeRequest {
  readonly formRevision: number
  readonly jdSha256: string
  readonly resumeSha256?: string
}

/** One resume upload whose portal-parsed fields were observed. */
export type ApplyUpload = {
  readonly id: string
  readonly postingId: string
  readonly roleId?: string | undefined
  readonly jdSha256: string
  readonly artifactSha256: string
  /** Normalized text the portal rendered from the uploaded file. */
  readonly parsedFields: string
  readonly parsedFieldsSha256: string
  readonly factRevisions: readonly ApplyFactRevision[]
  readonly at: number
}

/** Upload evidence supplied after Main observed the portal fields. */
export interface ApplyUploadInput {
  readonly postingId: string
  readonly roleId?: string
  readonly jdSha256: string
  readonly artifactSha256: string
  readonly parsedFields: string
  readonly factRevisions: readonly ApplyFactRevision[]
}

/** Whether later evidence invalidated a fit, with one reason per changed binding. */
export type ApplyFitStaleness = {
  readonly stale: boolean
  readonly reasons: readonly string[]
}

/** One sourcing pass supplied by a run. */
export interface ApplyDiscoveryInput {
  readonly source: string
  readonly query?: string
  readonly outcome: ApplyCoverageOutcome
  readonly reason?: string
  readonly postingIds?: readonly string[]
}

/** Latest coverage per source; `complete` is false when any source is missing or failed. */
export type ApplyCoverage = {
  readonly complete: boolean
  readonly latest: readonly ApplyDiscovery[]
  readonly reason?: string | undefined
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
  readonly stage?: ApplyStage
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

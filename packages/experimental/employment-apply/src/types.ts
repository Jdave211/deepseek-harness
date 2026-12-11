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

/** Desktop methods available only to the application's trusted top-level renderer. */
export interface ApplyDesktopBridge {
  user(request: ApplyUserRequest): Promise<ApplyState>
  onOpen(listener: (url: string) => void): () => void
}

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

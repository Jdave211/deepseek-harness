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

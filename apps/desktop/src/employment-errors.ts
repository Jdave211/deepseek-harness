/** Secret-free Apply failures transported from Main to the model-facing broker. @module */
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { ApplyBrowserInterruption } from '@deepseek-ai/dsh-employment-apply/types'

/** Stable Apply conditions; foreign page and provider errors never enter these messages. */
export type ApplyFailureCode =
  | 'APPLY_BROWSER_GUEST_UNAVAILABLE'
  | 'APPLY_BROWSER_SCREENSHOT_FAILED'
  | 'APPLY_BROWSER_SNAPSHOT_REQUIRED'
  | 'APPLY_BROWSER_TARGET_NOT_FOUND'
  | 'APPLY_BROWSER_UID_NOT_FOUND'
  | 'APPLY_BROWSER_VERIFICATION_REQUIRED'
  | 'APPLY_ACTION_CANCELLED'
  | 'APPLY_PUBLIC_FIELD_REQUIRED'
  | 'APPLY_CONNECTION_CONFIG_EXPRESSION_REQUIRES_MANUAL_EDIT'
  | 'APPLY_CONNECTION_CONFIG_REQUIRES_SEQUENCE'
  | 'APPLY_CONNECTION_CONFIG_UNSUPPORTED'
  | 'APPLY_GRANT_REQUIRED'
  | 'APPLY_INVALID_ORIGIN'
  | 'APPLY_INVALID_SECRET'
  | 'APPLY_ORIGIN_CHANGED'
  | 'APPLY_OS_ENCRYPTION_REQUIRED'
  | 'APPLY_PDF_REQUIRED'
  | 'APPLY_PERSISTENCE_FAILED'
  | 'APPLY_RECONCILE_REQUIRED'
  | 'APPLY_RESUME_BYTES_CHANGED'
  | 'APPLY_RESUME_BINDING_MISMATCH'
  | 'APPLY_PARSED_FIELDS_REQUIRED'
  | 'APPLY_SECRET_ORIGIN_MISMATCH'
  | 'APPLY_UNKNOWN_OPERATION'
  | 'APPLY_UNKNOWN_OUTCOME_RECONCILE_BEFORE_RETRY'
  | 'APPLY_VERIFIED_RESUME_REQUIRED'

/** Main-owned operation failure with a safe machine-readable condition. */
export class ApplyOperationError extends HarnessError {
  /** Safe task-local blocker classification when an operation observed a browser interruption. */
  readonly interruption?: ApplyBrowserInterruption

  /**
   * @param code - Public recovery condition without page content or secret values.
   * @param interruption - fixed interruption guidance when present.
   */
  constructor(code: ApplyFailureCode, interruption?: ApplyBrowserInterruption) {
    super(code, code)
    this.name = 'ApplyOperationError'
    if (interruption !== undefined) this.interruption = interruption
  }
}

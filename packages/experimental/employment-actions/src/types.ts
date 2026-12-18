/**
 * Durable action intents, attempts, budgets and outbox records.
 * @module @deepseek-ai/dsh-employment-actions/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Action intent identity; stable across Host/Main dispatch and reconciliation. */
export type ActionId = Branded<'EmploymentActionId'>

/** Action class. */
export type ActionKind = 'apply_submission' | 'outbound_send' | 'account_create' | 'captcha_attempt'

/** Lifecycle state of one action. */
export type ActionState = 'prepared' | 'reserved' | 'dispatched' | 'confirmed' | 'failed' | 'unknown'

/** Terminal or in-doubt outcome recorded by a dispatch attempt. */
export type AttemptState = 'dispatched' | 'confirmed' | 'failed' | 'unknown'

/** Exact action target; which fields matter depends on the kind. */
export interface ActionTarget {
  /** Exact role identity for an application. */
  readonly roleId?: string | undefined
  /** Employer identity for an application or outreach. */
  readonly companyId?: string | undefined
  /** Exact site origin for a portal action. */
  readonly origin?: string | undefined
  /** Durable account or tenant identity. */
  readonly accountId?: string | undefined
  /** Recipient for an outreach action. */
  readonly recipient?: string | undefined
  /** Provider thread identity when a reply already exists. */
  readonly threadId?: string | undefined
}

/** One durable action intent. */
export interface ActionIntent {
  /** Stable action identity. */
  readonly id: ActionId
  /** Business idempotency key; a repeated reservation returns this intent. */
  readonly idempotencyKey: string
  /** Action class. */
  readonly kind: ActionKind
  /** Current lifecycle state. */
  readonly state: ActionState
  /** Exact target binding. */
  readonly target: ActionTarget
  /** Budget the reservation counts against. */
  readonly budgetId: string
  /** Every budget this action reserves; includes {@link budgetId}. Absent on version 1 records. */
  readonly budgetIds?: readonly string[] | undefined
  /** Hash of the immutable provider payload. */
  readonly payloadSha256: string
  /** Hashes of immutable attachments, in upload order. */
  readonly attachmentSha256s: readonly string[]
  /** Owning task identity, when the action belongs to a task. */
  readonly taskId?: string | undefined
  /** Grant or policy revision checked at dispatch. */
  readonly grantRevision?: number | undefined
  /** Attempts started for this intent. */
  readonly attemptCount: number
  /** Monotonic fencing token; a newer claim invalidates an older worker. */
  readonly fencingToken: number
  /** Current lease holder. */
  readonly leaseOwner?: string | undefined
  /** Lease deadline in epoch milliseconds. */
  readonly leaseExpiresAt?: number | undefined
  /** Provider identity returned by dispatch. */
  readonly providerId?: string | undefined
  /** Provider receipt or response reference. */
  readonly receipt?: string | undefined
  /** Failure or unknown-outcome explanation. */
  readonly error?: string | undefined
  /** Creation time. */
  readonly createdAt: number
  /** Last state change. */
  readonly updatedAt: number
  /** Monotonic intent revision. */
  readonly revision: number
  /** Estimated provider cost reserved for this action in micro-USD. */
  readonly estimatedCostMicros?: number | undefined
}

/** One dispatch attempt; attempts are separate from the intent. */
export interface ActionAttempt {
  /** Owning action. */
  readonly actionId: ActionId
  /** One-based attempt number. */
  readonly attempt: number
  /** Attempt outcome. */
  readonly state: AttemptState
  /** Fencing token granted to the worker. */
  readonly fencingToken: number
  /** Worker or Host identity holding the lease. */
  readonly owner: string
  /** Dispatch time. */
  readonly dispatchedAt: number
  /** Settlement time, or undefined while still in flight. */
  readonly settledAt?: number | undefined
  /** Provider identity returned by dispatch. */
  readonly providerId?: string | undefined
  /** Provider receipt or response reference. */
  readonly receipt?: string | undefined
  /** Failure or unknown-outcome explanation. */
  readonly error?: string | undefined
  /** Last attempt revision. */
  readonly revision: number
}

/** Reservation counters for one budget. */
export interface ActionBudget {
  /** Budget identity, such as `weekly:2026-W50`. */
  readonly id: string
  /** Maximum confirmed plus reserved actions; `null` means uncapped. */
  readonly limit: number | null
  /** Maximum attempted actions, including failed attempts; `null` means uncapped. Absent on version 1 records. */
  readonly attemptLimit?: number | null | undefined
  /** Actions that entered a reservation against this budget. Absent on version 1 records. */
  readonly attempted?: number | undefined
  /** Active reservations, including in-doubt unknowns. */
  readonly reserved: number
  /** Confirmed actions. */
  readonly confirmed: number
  /** Monotonic revision. */
  readonly revision: number
  /** Last change time. */
  readonly updatedAt: number
  /** Maximum confirmed plus reserved spend in micro-USD; `null` or absent means uncapped. */
  readonly spendLimitMicros?: number | null | undefined
  /** Active reserved spend in micro-USD. */
  readonly reservedMicros?: number | undefined
  /** Confirmed spend in micro-USD. */
  readonly confirmedMicros?: number | undefined
  /** Configured per-attempt provider price in micro-USD. */
  readonly unitPriceMicros?: number | undefined
  /** Recorded price source for spend accounting. */
  readonly priceSource?: string | undefined
  /** Recorded price version for spend accounting. */
  readonly priceVersion?: string | undefined
}

/** Optional spend basis attached to one budget for audit and reservation checks. */
export interface SpendBudgetSpec {
  /** Maximum confirmed plus reserved spend in micro-USD. */
  readonly limitMicros: number
  /** Per-attempt provider price in micro-USD. */
  readonly unitPriceMicros: number
  /** Source of the configured price. */
  readonly priceSource: string
  /** Version of the configured price. */
  readonly priceVersion: string
}

/** Durable outbox record created atomically with a reservation. */
export interface ActionOutbox {
  /** Owning action. */
  readonly actionId: ActionId
  /** Action class. */
  readonly kind: ActionKind
  /** Immutable payload hash. */
  readonly payloadSha256: string
  /** Dispatch state of this local record. */
  readonly state: 'pending' | 'dispatched' | 'unknown'
  /** Creation time. */
  readonly createdAt: number
  /** Last state change. */
  readonly updatedAt: number
}

/** Journal state reported by the native dispatcher. */
export type JournalState = 'missing' | 'reserved' | 'dispatched' | 'unknown' | 'cancelled'

/** Result of checking an unknown action against the native journal. */
export type JournalResolution =
  | { readonly kind: 'resolved'; readonly intent: ActionIntent }
  | { readonly kind: 'unresolved'; readonly intent: ActionIntent; readonly journalState: JournalState }

/** Durable ownership of one Schedule recovery wakeup task. */
export interface ActionWakeup {
  /** Recovery key, such as `apply` or `outbound`. */
  readonly key: string
  /** Schedule task identity owned by this wakeup. */
  readonly scheduleId: string
  /** Last observed delivery time, so one delivery is handled once. */
  readonly lastDeliveryAt?: string | undefined
  /** Deliveries handled in the current pending recovery episode. */
  readonly handledDeliveries?: number | undefined
  /** Last change time. */
  readonly updatedAt: number
  /** Monotonic revision. */
  readonly revision: number
}

/** Durable task checkpoint. */
export interface ActionCheckpoint {
  /** Owning task identity. */
  readonly taskId: string
  /** Last completed or current phase. */
  readonly phase: string
  /** Whether the task may continue. */
  readonly state: 'active' | 'blocked' | 'completed'
  /** Why the task is blocked. */
  readonly blockedReason?: string | undefined
  /** What must happen before the task can continue. */
  readonly unblockCondition?: string | undefined
  /** Last change time. */
  readonly updatedAt: number
  /** Monotonic revision. */
  readonly revision: number
}

/** Input to save one task checkpoint. */
export interface CheckpointInput {
  /** Task identity. */
  readonly taskId: string
  /** Current phase. */
  readonly phase: string
  /** Task state; defaults to active. */
  readonly state?: 'active' | 'blocked' | 'completed' | undefined
  /** Why the task is blocked. */
  readonly blockedReason?: string | undefined
  /** What must happen before the task can continue. */
  readonly unblockCondition?: string | undefined
}

/** Input to reserve one action. */
export interface ReserveActionInput {
  /** Caller-chosen identity; generated when omitted. */
  readonly actionId?: ActionId | undefined
  /** Stable business key; a duplicate key returns the existing intent. */
  readonly idempotencyKey: string
  /** Action class. */
  readonly kind: ActionKind
  /** Exact target binding. */
  readonly target: ActionTarget
  /** Budget identity. */
  readonly budgetId: string
  /** Additional budgets that must all admit this reservation atomically. */
  readonly budgetIds?: readonly string[] | undefined
  /** Immutable payload hash. */
  readonly payloadSha256: string
  /** Immutable attachment hashes. */
  readonly attachmentSha256s?: readonly string[] | undefined
  /** Owning task identity. */
  readonly taskId?: string | undefined
  /** Grant or policy revision checked at dispatch. */
  readonly grantRevision?: number | undefined
  /** Estimated provider spend reserved atomically in micro-USD. */
  readonly estimatedCostMicros?: number | undefined
}

/** Result of a reservation attempt. */
export type ReserveActionResult =
  | { readonly kind: 'reserved'; readonly intent: ActionIntent }
  | { readonly kind: 'existing'; readonly intent: ActionIntent }
  | { readonly kind: 'cap-reached'; readonly budget: ActionBudget }
  | { readonly kind: 'conflict' }

/** Input to claim a reserved action for dispatch. */
export interface ClaimActionInput {
  /** Action identity. */
  readonly actionId: ActionId
  /** Worker or Host identity taking the lease. */
  readonly owner: string
  /** Lease duration in milliseconds. */
  readonly leaseMs: number
}

/** A claimed action and its new attempt. */
export interface ActionClaim {
  /** Updated intent. */
  readonly intent: ActionIntent
  /** Started attempt. */
  readonly attempt: ActionAttempt
}

/** Settlement outcome supplied by the dispatcher. */
export interface SettleActionInput {
  /** Action identity. */
  readonly actionId: ActionId
  /** Lease owner that started the attempt. */
  readonly owner: string
  /** Fencing token granted to that owner. */
  readonly fencingToken: number
  /** Observed outcome. */
  readonly outcome: AttemptState
  /** Provider identity, when one exists. */
  readonly providerId?: string | undefined
  /** Provider receipt or response reference. */
  readonly receipt?: string | undefined
  /** Failure or unknown-outcome explanation. */
  readonly error?: string | undefined
  /** Actual confirmed provider spend in micro-USD; defaults to the reserved estimate. */
  readonly actualCostMicros?: number | undefined
}

/** Reconciliation of an unknown action. */
export interface ReconcileActionInput {
  /** Action identity. */
  readonly actionId: ActionId
  /** Resolved outcome. */
  readonly outcome: 'confirmed' | 'failed'
  /** Provider identity, when one exists. */
  readonly providerId?: string | undefined
  /** Provider receipt or response reference. */
  readonly receipt?: string | undefined
  /** Evidence or failure detail. */
  readonly error?: string | undefined
  /** Actual confirmed provider spend in micro-USD; defaults to the reserved estimate. */
  readonly actualCostMicros?: number | undefined
}

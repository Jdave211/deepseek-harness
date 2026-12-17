/**
 * Durable storage for action intents, attempts, budgets, outbox and idempotency.
 * @module @deepseek-ai/dsh-employment-actions/domain
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import z from 'zod'
import type {
  ActionAttempt, ActionBudget, ActionCheckpoint, ActionId, ActionIntent, ActionOutbox, ActionTarget, ActionWakeup,
} from './types.ts'

export type {
  ActionAttempt, ActionBudget, ActionClaim, ActionId, ActionIntent, ActionKind, ActionOutbox, ActionState,
  ActionTarget, ActionWakeup, AttemptState, CheckpointInput, ClaimActionInput, JournalResolution, JournalState,
  ReconcileActionInput, ReserveActionInput, ReserveActionResult, SettleActionInput,
} from './types.ts'

const actionId = z.string().min(1).transform(value => brandString<ActionId>(value))

const targetSchema: z.ZodType<ActionTarget> = z.object({
  roleId: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  origin: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  recipient: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
}).strict()

const intentSchema: z.ZodType<ActionIntent> = z.object({
  id: actionId,
  idempotencyKey: z.string().min(1),
  kind: z.enum(['apply_submission', 'outbound_send', 'account_create', 'captcha_attempt']),
  state: z.enum(['prepared', 'reserved', 'dispatched', 'confirmed', 'failed', 'unknown']),
  target: targetSchema,
  budgetId: z.string().min(1),
  budgetIds: z.array(z.string().min(1)).optional(),
  payloadSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  attachmentSha256s: z.array(z.string().regex(/^[a-f0-9]{64}$/u)),
  taskId: z.string().min(1).optional(),
  grantRevision: z.number().int().nonnegative().optional(),
  attemptCount: z.number().int().nonnegative(),
  fencingToken: z.number().int().nonnegative(),
  leaseOwner: z.string().min(1).optional(),
  leaseExpiresAt: z.number().int().nonnegative().optional(),
  providerId: z.string().min(1).optional(),
  receipt: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
  estimatedCostMicros: z.number().int().nonnegative().optional(),
}).strict()

const attemptSchema: z.ZodType<ActionAttempt> = z.object({
  actionId,
  attempt: z.number().int().positive(),
  state: z.enum(['dispatched', 'confirmed', 'failed', 'unknown']),
  fencingToken: z.number().int().positive(),
  owner: z.string().min(1),
  dispatchedAt: z.number().int().nonnegative(),
  settledAt: z.number().int().nonnegative().optional(),
  providerId: z.string().min(1).optional(),
  receipt: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  revision: z.number().int().positive(),
}).strict()

const budgetSchema: z.ZodType<ActionBudget> = z.object({
  id: z.string().min(1),
  limit: z.number().int().nonnegative().nullable(),
  attemptLimit: z.number().int().nonnegative().nullable().optional(),
  attempted: z.number().int().nonnegative().optional(),
  reserved: z.number().int().nonnegative(),
  confirmed: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
  updatedAt: z.number().int().nonnegative(),
  spendLimitMicros: z.number().int().nonnegative().nullable().optional(),
  reservedMicros: z.number().int().nonnegative().optional(),
  confirmedMicros: z.number().int().nonnegative().optional(),
  unitPriceMicros: z.number().int().nonnegative().optional(),
  priceSource: z.string().min(1).optional(),
  priceVersion: z.string().min(1).optional(),
}).strict()

const outboxSchema: z.ZodType<ActionOutbox> = z.object({
  actionId,
  kind: z.enum(['apply_submission', 'outbound_send', 'account_create', 'captcha_attempt']),
  payloadSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  state: z.enum(['pending', 'dispatched', 'unknown']),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const checkpointSchema: z.ZodType<ActionCheckpoint> = z.object({
  taskId: z.string().min(1),
  phase: z.string().min(1),
  state: z.enum(['active', 'blocked', 'completed']),
  blockedReason: z.string().min(1).optional(),
  unblockCondition: z.string().min(1).optional(),
  updatedAt: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
}).strict()

const idempotencySchema = z.object({
  key: z.string().min(1),
  actionId,
  createdAt: z.number().int().nonnegative(),
}).strict()

const wakeupSchema: z.ZodType<ActionWakeup> = z.object({
  key: z.string().min(1),
  scheduleId: z.string().min(1),
  lastDeliveryAt: z.string().min(1).optional(),
  handledDeliveries: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative(),
  revision: z.number().int().positive(),
}).strict()

/** Durable action state owned by the Employment Host. */
export const actionsDomain = defineDomain({
  name: 'employment_actions',
  version: 3,
  compatibleVersions: [1, 2],
  tables: {
    intents: domainTable<string, ActionIntent>(intentSchema),
    attempts: domainTable<string, ActionAttempt>(attemptSchema),
    budgets: domainTable<string, ActionBudget>(budgetSchema),
    outbox: domainTable<string, ActionOutbox>(outboxSchema),
    idempotency: domainTable<string, z.infer<typeof idempotencySchema>>(idempotencySchema),
    checkpoints: domainTable<string, ActionCheckpoint>(checkpointSchema),
    wakeups: domainTable<string, ActionWakeup>(wakeupSchema),
  },
})

/**
 * Storage key of one attempt.
 * @param id - action identity.
 * @param attempt - attempt number within the action.
 * @returns stable key for this attempt record.
 */
export function attemptKey(id: ActionId, attempt: number): string {
  return `${id}#${String(attempt)}`
}

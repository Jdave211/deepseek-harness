/**
 * Durable action reservation, dispatch leases, settlement and reconciliation.
 *
 * Every state transition is one atomic conditional mutation over the intent,
 * attempt, budget and outbox records. A failed condition changes nothing; a
 * failed backend write rejects with the readable state unchanged.
 * @module @deepseek-ai/dsh-employment-actions/core
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { attemptKey, actionsDomain } from './domain.ts'
import type {
  ActionAttempt, ActionBudget, ActionCheckpoint, ActionClaim, ActionId, ActionIntent, ActionOutbox, CheckpointInput,
  ClaimActionInput, JournalResolution, JournalState,
  ReconcileActionInput, ReserveActionInput, ReserveActionResult, SettleActionInput,
} from './types.ts'

/** Core construction options. */
export interface ActionCoreOptions {
  /** Clock in epoch milliseconds; defaults to `Date.now`. */
  readonly now?: () => number
}

const HASH = /^[a-f0-9]{64}$/u

/** Validate one action's immutable binding before any write. */
function validateReserve(input: ReserveActionInput): void {
  if (input.idempotencyKey.trim().length === 0) throw new Error('an action needs a non-empty idempotency key')
  if (!HASH.test(input.payloadSha256)) throw new Error('payloadSha256 must be a lowercase SHA-256')
  for (const hash of input.attachmentSha256s ?? []) {
    if (!HASH.test(hash)) throw new Error('attachment hashes must be lowercase SHA-256 values')
  }
  const target = input.target
  switch (input.kind) {
    case 'apply_submission':
      if (target.roleId === undefined || target.origin === undefined) {
        throw new Error('an apply submission needs the exact roleId and origin')
      }
      break
    case 'outbound_send':
      if (target.recipient === undefined || target.accountId === undefined) {
        throw new Error('an outbound send needs the exact recipient and accountId')
      }
      break
    case 'account_create':
      if (target.origin === undefined) throw new Error('account creation needs the exact origin')
      break
    default:
      throw new Error(`unknown action kind ${String(input.kind)}`)
  }
}

/** Durable actions over one open domain. */
export class ActionCore {
  private readonly now: () => number

  /**
   * @param domain - open `employment_actions` domain.
   * @param options - clock override for lease tests.
   */
  constructor(private readonly domain: Domain<typeof actionsDomain>, options: ActionCoreOptions = {}) {
    this.now = options.now ?? Date.now
  }

  /**
   * Create or read one reservation budget.
   * @param id - budget identity.
   * @param limit - maximum confirmed plus reserved actions.
   * @returns the durable budget.
   */
  async ensureBudget(id: string, limit: number | null): Promise<ActionBudget> {
    if (id.trim().length === 0) throw new Error('a budget needs a non-empty id')
    if (limit !== null && (!Number.isInteger(limit) || limit < 0)) throw new Error('a budget limit must be a non-negative integer or null')
    const existing = this.getBudget(id)
    if (existing !== undefined) return existing
    const now = this.now()
    const budget: ActionBudget = { id, limit, reserved: 0, confirmed: 0, revision: 1, updatedAt: now }
    const applied = await this.domain.applyMutation({
      conditions: [{ table: 'budgets', key: id, value: null }],
      writes: [{ table: 'budgets', key: id, value: budget }],
    })
    if (applied) return budget
    const raced = this.getBudget(id)
    if (raced === undefined) throw new Error(`budget ${id} disappeared while creating it`)
    return raced
  }

  /**
   * Reserve one action against a budget.
   *
   * The intent, budget reservation, outbox record and idempotency key are one
   * atomic mutation. A duplicate business key returns the existing intent and
   * never reserves twice.
   * @param input - exact binding, budget and idempotency key.
   * @returns the reservation result.
   */
  async reserve(input: ReserveActionInput): Promise<ReserveActionResult> {
    validateReserve(input)
    const actionId = input.actionId ?? brandString<ActionId>(randomUUID())
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const idempotent = this.domain.table('idempotency').get(input.idempotencyKey)
      if (idempotent !== undefined) {
        const existing = this.getIntent(idempotent.actionId)
        if (existing === undefined) throw new Error(`idempotency key ${input.idempotencyKey} names a missing action`)
        return { kind: 'existing', intent: existing }
      }
      if (this.getIntent(actionId) !== undefined) throw new Error(`action ${actionId} already exists`)
      const budget = this.getBudget(input.budgetId)
      if (budget === undefined) throw new Error(`unknown action budget ${input.budgetId}`)
      if (budget.limit !== null && budget.reserved + budget.confirmed >= budget.limit) return { kind: 'cap-reached', budget }
      const now = this.now()
      const intent: ActionIntent = {
        id: actionId,
        idempotencyKey: input.idempotencyKey,
        kind: input.kind,
        state: 'reserved',
        target: input.target,
        budgetId: budget.id,
        payloadSha256: input.payloadSha256,
        attachmentSha256s: [...input.attachmentSha256s ?? []],
        ...input.taskId === undefined ? {} : { taskId: input.taskId },
        ...input.grantRevision === undefined ? {} : { grantRevision: input.grantRevision },
        attemptCount: 0,
        fencingToken: 0,
        createdAt: now,
        updatedAt: now,
        revision: 1,
      }
      const outbox: ActionOutbox = {
        actionId,
        kind: input.kind,
        payloadSha256: input.payloadSha256,
        state: 'pending',
        createdAt: now,
        updatedAt: now,
      }
      const applied = await this.domain.applyMutation({
        conditions: [
          { table: 'idempotency', key: input.idempotencyKey, value: null },
          { table: 'budgets', key: budget.id, value: budget },
          { table: 'intents', key: actionId, value: null },
        ],
        writes: [
          { table: 'idempotency', key: input.idempotencyKey, value: { key: input.idempotencyKey, actionId, createdAt: now } },
          { table: 'budgets', key: budget.id, value: {
            ...budget,
            reserved: budget.reserved + 1,
            revision: budget.revision + 1,
            updatedAt: now,
          } },
          { table: 'intents', key: actionId, value: intent },
          { table: 'outbox', key: actionId, value: outbox },
        ],
      })
      if (applied) return { kind: 'reserved', intent }
    }
    return { kind: 'conflict' }
  }

  /**
   * Claim a reserved action or reclaim one whose lease expired.
   * @param input - action, owner and lease length.
   * @returns the updated intent and started attempt.
   */
  async claim(input: ClaimActionInput): Promise<ActionClaim> {
    if (input.owner.trim().length === 0) throw new Error('an action claim needs a non-empty owner')
    if (!Number.isInteger(input.leaseMs) || input.leaseMs <= 0) throw new Error('an action lease must be a positive integer')
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const intent = this.requireIntent(input.actionId)
      if (intent.state !== 'reserved' && intent.state !== 'dispatched') {
        throw new Error(`action ${intent.id} is ${intent.state}, not claimable`)
      }
      const now = this.now()
      if (intent.state === 'dispatched' && intent.leaseExpiresAt !== undefined && intent.leaseExpiresAt > now) {
        throw new Error(`action ${intent.id} is leased by ${intent.leaseOwner ?? 'another worker'}`)
      }
      const outbox = this.domain.table('outbox').get(intent.id)
      if (outbox === undefined) throw new Error(`action ${intent.id} has no outbox record`)
      const number = intent.attemptCount + 1
      const fencingToken = intent.fencingToken + 1
      const attemptRecord: ActionAttempt = {
        actionId: intent.id,
        attempt: number,
        state: 'dispatched',
        fencingToken,
        owner: input.owner,
        dispatchedAt: now,
        revision: 1,
      }
      const updated: ActionIntent = {
        ...intent,
        state: 'dispatched',
        attemptCount: number,
        fencingToken,
        leaseOwner: input.owner,
        leaseExpiresAt: now + input.leaseMs,
        updatedAt: now,
        revision: intent.revision + 1,
      }
      const applied = await this.domain.applyMutation({
        conditions: [
          { table: 'intents', key: intent.id, value: intent },
          { table: 'outbox', key: intent.id, value: outbox },
        ],
        writes: [
          { table: 'intents', key: intent.id, value: updated },
          { table: 'attempts', key: attemptKey(intent.id, number), value: attemptRecord },
          { table: 'outbox', key: intent.id, value: { ...outbox, state: 'dispatched', updatedAt: now } },
        ],
      })
      if (applied) return { intent: updated, attempt: attemptRecord }
    }
    throw new Error(`action ${input.actionId} changed repeatedly while claiming it`)
  }

  /**
   * Settle one claimed action with its observed outcome.
   * @param input - action, fence and outcome evidence.
   * @returns the settled intent.
   */
  async settle(input: SettleActionInput): Promise<ActionIntent> {
    if (input.outcome === 'dispatched') throw new Error('settlement requires confirmed, failed or unknown')
    if (input.outcome === 'confirmed' && input.providerId === undefined && input.receipt === undefined) {
      throw new Error('a confirmed action needs a provider identity or receipt')
    }
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const intent = this.requireIntent(input.actionId)
      if (intent.state !== 'dispatched') throw new Error(`action ${intent.id} is ${intent.state}, not dispatched`)
      if (intent.leaseOwner !== input.owner || intent.fencingToken !== input.fencingToken) {
        throw new Error(`action ${intent.id} is owned by a newer attempt`)
      }
      const attemptNumber = intent.attemptCount
      const attemptRecord = this.domain.table('attempts').get(attemptKey(intent.id, attemptNumber))
      if (attemptRecord === undefined) throw new Error(`action ${intent.id} has no attempt ${String(attemptNumber)}`)
      const outbox = this.domain.table('outbox').get(intent.id)
      if (outbox === undefined) throw new Error(`action ${intent.id} has no outbox record`)
      const now = this.now()
      const settledAttempt: ActionAttempt = {
        ...attemptRecord,
        state: input.outcome,
        settledAt: now,
        ...input.providerId === undefined ? {} : { providerId: input.providerId },
        ...input.receipt === undefined ? {} : { receipt: input.receipt },
        ...input.error === undefined ? {} : { error: input.error },
        revision: attemptRecord.revision + 1,
      }
      const updated: ActionIntent = {
        ...intent,
        state: input.outcome,
        ...input.providerId === undefined ? {} : { providerId: input.providerId },
        ...input.receipt === undefined ? {} : { receipt: input.receipt },
        ...input.error === undefined ? {} : { error: input.error },
        updatedAt: now,
        revision: intent.revision + 1,
      }
      if (input.outcome === 'unknown') {
        const applied = await this.domain.applyMutation({
          conditions: [
            { table: 'intents', key: intent.id, value: intent },
            { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: attemptRecord },
            { table: 'outbox', key: intent.id, value: outbox },
          ],
          writes: [
            { table: 'intents', key: intent.id, value: updated },
            { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: settledAttempt },
            { table: 'outbox', key: intent.id, value: { ...outbox, state: 'unknown', updatedAt: now } },
          ],
        })
        if (applied) return updated
        continue
      }
      const budget = this.getBudget(intent.budgetId)
      if (budget === undefined) throw new Error(`action ${intent.id} names a missing budget ${intent.budgetId}`)
      if (budget.reserved <= 0) throw new Error(`budget ${budget.id} has no reservation to settle`)
      const nextBudget: ActionBudget = {
        ...budget,
        reserved: budget.reserved - 1,
        confirmed: input.outcome === 'confirmed' ? budget.confirmed + 1 : budget.confirmed,
        revision: budget.revision + 1,
        updatedAt: now,
      }
      const applied = await this.domain.applyMutation({
        conditions: [
          { table: 'intents', key: intent.id, value: intent },
          { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: attemptRecord },
          { table: 'budgets', key: budget.id, value: budget },
          { table: 'outbox', key: intent.id, value: outbox },
        ],
        writes: [
          { table: 'intents', key: intent.id, value: updated },
          { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: settledAttempt },
          { table: 'budgets', key: budget.id, value: nextBudget },
          { table: 'outbox', key: intent.id, value: null },
        ],
      })
      if (applied) return updated
    }
    throw new Error(`action ${input.actionId} changed repeatedly while settling it`)
  }

  /**
   * Reconcile an unknown action into a confirmed or failed outcome.
   * @param input - action and resolved evidence.
   * @returns the reconciled intent.
   */
  async reconcile(input: ReconcileActionInput): Promise<ActionIntent> {
    if (input.outcome === 'confirmed' && input.providerId === undefined && input.receipt === undefined) {
      throw new Error('a confirmed action needs a provider identity or receipt')
    }
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const intent = this.requireIntent(input.actionId)
      if (intent.state !== 'unknown') throw new Error(`action ${intent.id} is ${intent.state}, not unknown`)
      const budget = this.getBudget(intent.budgetId)
      if (budget === undefined) throw new Error(`action ${intent.id} names a missing budget ${intent.budgetId}`)
      if (budget.reserved <= 0) throw new Error(`budget ${budget.id} has no reservation to reconcile`)
      const attemptNumber = intent.attemptCount
      const attemptRecord = this.domain.table('attempts').get(attemptKey(intent.id, attemptNumber))
      if (attemptRecord === undefined) throw new Error(`action ${intent.id} has no attempt ${String(attemptNumber)}`)
      const outbox = this.domain.table('outbox').get(intent.id)
      if (outbox === undefined) throw new Error(`action ${intent.id} has no outbox record`)
      const now = this.now()
      const updated: ActionIntent = {
        ...intent,
        state: input.outcome,
        ...input.providerId === undefined ? {} : { providerId: input.providerId },
        ...input.receipt === undefined ? {} : { receipt: input.receipt },
        ...input.error === undefined ? {} : { error: input.error },
        updatedAt: now,
        revision: intent.revision + 1,
      }
      const nextBudget: ActionBudget = {
        ...budget,
        reserved: budget.reserved - 1,
        confirmed: input.outcome === 'confirmed' ? budget.confirmed + 1 : budget.confirmed,
        revision: budget.revision + 1,
        updatedAt: now,
      }
      const applied = await this.domain.applyMutation({
        conditions: [
          { table: 'intents', key: intent.id, value: intent },
          { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: attemptRecord },
          { table: 'budgets', key: budget.id, value: budget },
          { table: 'outbox', key: intent.id, value: outbox },
        ],
        writes: [
          { table: 'intents', key: intent.id, value: updated },
          { table: 'attempts', key: attemptKey(intent.id, attemptNumber), value: {
            ...attemptRecord,
            state: input.outcome,
            settledAt: now,
            ...input.providerId === undefined ? {} : { providerId: input.providerId },
            ...input.receipt === undefined ? {} : { receipt: input.receipt },
            ...input.error === undefined ? {} : { error: input.error },
            revision: attemptRecord.revision + 1,
          } },
          { table: 'budgets', key: budget.id, value: nextBudget },
          { table: 'outbox', key: intent.id, value: null },
        ],
      })
      if (applied) return updated
    }
    throw new Error(`action ${input.actionId} changed repeatedly while reconciling it`)
  }

  /**
   * Save or advance one task checkpoint.
   * @param input - task, phase and blocked state.
   * @returns the durable checkpoint.
   */
  async saveCheckpoint(input: CheckpointInput): Promise<ActionCheckpoint> {
    if (input.taskId.trim().length === 0) throw new Error('a checkpoint needs a non-empty taskId')
    if (input.phase.trim().length === 0) throw new Error('a checkpoint needs a non-empty phase')
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const existing = this.getCheckpoint(input.taskId)
      const now = this.now()
      const checkpoint: ActionCheckpoint = {
        taskId: input.taskId,
        phase: input.phase,
        state: input.state ?? 'active',
        ...input.blockedReason === undefined ? {} : { blockedReason: input.blockedReason },
        ...input.unblockCondition === undefined ? {} : { unblockCondition: input.unblockCondition },
        updatedAt: now,
        revision: (existing?.revision ?? 0) + 1,
      }
      const applied = await this.domain.applyMutation({
        conditions: [{ table: 'checkpoints', key: input.taskId, value: existing ?? null }],
        writes: [{ table: 'checkpoints', key: input.taskId, value: checkpoint }],
      })
      if (applied) return checkpoint
    }
    throw new Error(`task ${input.taskId} changed repeatedly while saving its checkpoint`)
  }

  /**
   * Read one task checkpoint.
   * @param taskId - task identity.
   * @returns the checkpoint or undefined.
   */
  getCheckpoint(taskId: string): ActionCheckpoint | undefined {
    return this.domain.table('checkpoints').get(taskId)
  }

  /**
   * List task checkpoints, newest first.
   * @returns every checkpoint.
   */
  listCheckpoints(): ActionCheckpoint[] {
    return [...this.domain.table('checkpoints').entries()]
      .map(([, checkpoint]) => checkpoint)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * List intents needing recovery: unknown outcomes and expired dispatch leases.
   * @param now - current epoch milliseconds.
   * @returns recoverable intents, oldest first.
   */
  recoverableActions(now: number = this.now()): ActionIntent[] {
    return this.listIntents().filter(intent => intent.state === 'unknown'
      || (intent.state === 'dispatched' && intent.leaseExpiresAt !== undefined && intent.leaseExpiresAt <= now))
      .reverse()
  }

  /**
   * Reconcile an unknown action against the native dispatcher's journal.
   *
   * Only a Main cancellation acknowledgement releases the reservation. A
   * missing record is not proof that no dispatch can still arrive; a recorded
   * dispatch leaves the action unknown.
   * @param actionId - action identity.
   * @param journalState - state reported by the native dispatcher.
   * @returns resolved intent, or the still-unresolved intent and journal state.
   */
  async resolveWithJournal(actionId: ActionId, journalState: JournalState): Promise<JournalResolution> {
    const intent = this.requireIntent(actionId)
    if (intent.state !== 'unknown') throw new Error(`action ${intent.id} is ${intent.state}, not unknown`)
    if (journalState === 'cancelled') {
      return { kind: 'resolved', intent: await this.reconcile({
        actionId,
        outcome: 'failed',
        error: 'the native dispatcher cancelled the undispatched action',
      }) }
    }
    return { kind: 'unresolved', intent, journalState }
  }

  /**
   * Read one action intent.
   * @param id - action identity.
   * @returns the intent or undefined.
   */
  getIntent(id: ActionId): ActionIntent | undefined {
    return this.domain.table('intents').get(id)
  }

  /**
   * Read one budget.
   * @param id - budget identity.
   * @returns the budget or undefined.
   */
  getBudget(id: string): ActionBudget | undefined {
    return this.domain.table('budgets').get(id)
  }

  /**
   * Read the outbox record for one action.
   * @param id - action identity.
   * @returns the record or undefined.
   */
  getOutbox(id: ActionId): ActionOutbox | undefined {
    return this.domain.table('outbox').get(id)
  }

  /**
   * List attempts for one action, oldest first.
   * @param id - action identity.
   * @returns stored attempts.
   */
  listAttempts(id: ActionId): ActionAttempt[] {
    return [...this.domain.table('attempts').entries()]
      .map(([, attempt]) => attempt)
      .filter(attempt => attempt.actionId === id)
      .sort((left, right) => left.attempt - right.attempt)
  }

  /**
   * Count local outbox records, including in-doubt ones.
   * @returns stored outbox records.
   */
  outboxCount(): number {
    return this.domain.table('outbox').size
  }

  /**
   * Count claimed idempotency keys.
   * @returns stored idempotency keys.
   */
  idempotencyKeyCount(): number {
    return this.domain.table('idempotency').size
  }

  /**
   * List action intents, newest first.
   * @param state - optional exact state filter.
   * @returns matching intents.
   */
  listIntents(state?: ActionIntent['state']): ActionIntent[] {
    return [...this.domain.table('intents').entries()]
      .map(([, intent]) => intent)
      .filter(intent => state === undefined || intent.state === state)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /** Require one intent or fail loud. */
  private requireIntent(id: ActionId): ActionIntent {
    const intent = this.getIntent(id)
    if (intent === undefined) throw new Error(`unknown action ${id}`)
    return intent
  }
}

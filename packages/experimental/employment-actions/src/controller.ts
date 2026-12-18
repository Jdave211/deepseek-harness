/**
 * Restart recovery over durable action state.
 *
 * The controller consults the native dispatcher's journal before treating an
 * expired or unknown action as retryable. A missing journal record releases the
 * reservation; any recorded dispatch keeps the action in doubt.
 * @module @deepseek-ai/dsh-employment-actions/controller
 */

import type { ActionCore } from './core.ts'
import type { ActionId, ActionIntent, JournalResolution, JournalState } from './types.ts'

/** Query one Host action's native journal state. */
export type JournalReader = (actionId: ActionId) => Promise<JournalState>

/** Outcome of recovering one action. */
export interface RecoveryOutcome {
  /** Action examined. */
  readonly actionId: ActionId
  /** Journal state reported by the native dispatcher, or undefined when the action needed no query. */
  readonly journalState?: JournalState | undefined
  /** Whether the action was released, left unresolved, or skipped. */
  readonly resolution: 'failed' | 'unresolved' | 'skipped'
  /** Current intent after recovery. */
  readonly intent: ActionIntent
}

/** Coordinates restart recovery between durable actions and the native journal. */
export class ActionController {
  /**
   * @param core - durable action state.
   * @param journal - native journal reader.
   * @param now - clock in epoch milliseconds.
   */
  constructor(
    private readonly core: ActionCore,
    private readonly journal: JournalReader,
    private readonly now: () => number = Date.now,
  ) {}

  /**
   * Recover one unknown or expired-dispatched action.
   * @param actionId - action identity.
   * @returns the recovery outcome.
   */
  async recover(actionId: ActionId): Promise<RecoveryOutcome> {
    const intent = this.core.getIntent(actionId)
    if (intent === undefined) throw new Error(`unknown action ${actionId}`)
    if (intent.state === 'unknown') return await this.resolve(intent)
    if (intent.state !== 'dispatched') return { actionId, resolution: 'skipped', intent }
    if (intent.leaseExpiresAt === undefined || intent.leaseExpiresAt > this.now()) {
      return { actionId, resolution: 'skipped', intent }
    }
    if (intent.leaseOwner === undefined) throw new Error(`action ${actionId} has an expired lease without an owner`)
    const unknown = await this.core.settle({
      actionId,
      owner: intent.leaseOwner,
      fencingToken: intent.fencingToken,
      outcome: 'unknown',
      error: 'dispatch lease expired before settlement',
    })
    return await this.resolve(unknown)
  }

  /**
   * Recover every unknown or expired-dispatched action.
   * @returns one outcome per recoverable action.
   */
  async recoverAll(): Promise<RecoveryOutcome[]> {
    const recoverable = this.core.recoverableActions(this.now())
    const outcomes: RecoveryOutcome[] = []
    for (const intent of recoverable) outcomes.push(await this.recover(intent.id))
    return outcomes
  }

  /** Query the journal and resolve a missing record or retain an existing one. */
  private async resolve(intent: ActionIntent): Promise<RecoveryOutcome> {
    const journalState = await this.journal(intent.id)
    const result: JournalResolution = await this.core.resolveWithJournal(intent.id, journalState)
    return {
      actionId: intent.id,
      journalState,
      resolution: result.kind === 'resolved' ? 'failed' : 'unresolved',
      intent: result.intent,
    }
  }
}

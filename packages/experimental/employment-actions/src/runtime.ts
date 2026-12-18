/**
 * One claim → dispatch → settle execution path over durable actions.
 *
 * A thrown dispatch settles the action unknown and consults the native journal
 * before the caller may retry. A missing journal record releases the
 * reservation; a recorded dispatch leaves the action in doubt.
 * @module @deepseek-ai/dsh-employment-actions/runtime
 */

import type { ActionCore } from './core.ts'
import type { JournalReader } from './controller.ts'
import type { ActionAttempt, ActionId, ActionIntent } from './types.ts'

/** Outcome reported by one dispatch attempt. Confirmed requires provider evidence. */
export interface DispatchResult {
  /** Observed outcome. */
  readonly outcome: 'confirmed' | 'failed' | 'unknown'
  /** Provider identity, when one exists. */
  readonly providerId?: string | undefined
  /** Provider receipt or response reference. */
  readonly receipt?: string | undefined
  /** Failure or unknown-outcome explanation. */
  readonly error?: string | undefined
}

/** Executes one claimed action in the native dispatcher. */
export type ActionExecutor = (intent: ActionIntent, attempt: ActionAttempt) => Promise<DispatchResult>

/** Run one action through claim, dispatch and settlement. */
export class ActionRuntime {
  /**
   * @param core - durable action state.
   * @param execute - native dispatch.
   * @param journal - native journal reader used after an exception.
   */
  constructor(
    private readonly core: ActionCore,
    private readonly execute: ActionExecutor,
    private readonly journal?: JournalReader,
  ) {}

  /**
   * Claim and execute one action.
   * @param actionId - action identity.
   * @param owner - worker or Host identity.
   * @param leaseMs - lease duration.
   * @returns the settled intent.
   */
  async run(actionId: ActionId, owner: string, leaseMs: number): Promise<ActionIntent> {
    const pending = this.core.getIntent(actionId)
    if (pending === undefined) throw new Error(`unknown action ${actionId}`)
    if (pending.taskId !== undefined) {
      const checkpoint = this.core.getCheckpoint(pending.taskId)
      if (checkpoint?.state === 'blocked') {
        throw new Error(`task ${pending.taskId} is blocked: ${checkpoint.blockedReason ?? 'no reason recorded'}`)
      }
    }
    const claim = await this.core.claim({ actionId, owner, leaseMs })
    try {
      const result = await this.execute(claim.intent, claim.attempt)
      return await this.core.settle({
        actionId,
        owner,
        fencingToken: claim.attempt.fencingToken,
        outcome: result.outcome,
        ...result.providerId === undefined ? {} : { providerId: result.providerId },
        ...result.receipt === undefined ? {} : { receipt: result.receipt },
        ...result.error === undefined ? {} : { error: result.error },
      })
    } catch (error) {
      const unknown = await this.core.settle({
        actionId,
        owner,
        fencingToken: claim.attempt.fencingToken,
        outcome: 'unknown',
        error: error instanceof Error ? error.message : String(error),
      })
      if (this.journal === undefined) return unknown
      const journalState = await this.journal(actionId)
      const resolution = await this.core.resolveWithJournal(actionId, journalState)
      return resolution.intent
    }
  }
}

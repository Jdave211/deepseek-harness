/**
 * Host adapter that joins durable actions to Electron Main's dispatch journal.
 *
 * The service attaches a journal reader to `employmentActions`, runs recovery
 * at startup and through durable Schedule wakeups with exponential backoff so
 * a restart or machine wake resolves unknown actions before any retry. Query
 * failures are logged and leave actions unresolved rather than guessing.
 * @module @deepseek-ai/dsh-employment-apply/journal
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { RecoveryWakeup } from '@deepseek-ai/dsh-employment-actions/wakeup'
import type { JournalState } from '@deepseek-ai/dsh-employment-actions'
import type { EmploymentActions } from '@deepseek-ai/dsh-employment-actions'
import Schema from '@deepseek-ai/schemastery'
import { z } from 'zod'
import { ApplyNativeClient } from './native-client.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Main-backed journal reader for durable Employment actions. */
    applyActionJournal: ApplyActionJournal
  }
}

/** Durable Schedule wakeup title owned by the Apply journal service. */
export const APPLY_RECOVERY_TITLE = 'Apply action recovery'

/**
 * Build the instruction delivered by an Apply recovery wakeup.
 * @returns model-facing reconciliation instruction that does not assume completion.
 */
export function applyRecoveryPrompt(): string {
  return 'Employment Apply recovery wakeup. Do not assume any earlier submission completed. Call apply_submit with operation {op: recover} to reconcile undispatched Main journal entries, list uncertain submissions with {op: list}, reconcile them only from portal receipt evidence, and inspect blocked task checkpoints with {op: checkpoints} before retrying dependent work.'
}

/** Recovery wakeup configuration. */
export interface Config {
  /** Milliseconds before the first scheduled recovery wakeup becomes due. */
  recoveryIntervalMs: number
  /** Maximum milliseconds between follow-up wakeups. */
  recoveryMaxDelayMs: number
  /** Maximum Schedule wakeups in one pending recovery episode. */
  recoveryMaxDeliveries: number
}

/** Loader validation for the recovery cadence, backoff cap and attempt cap. */
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  recoveryIntervalMs: Schema.number().step(1).min(1_000).max(86_400_000).default(60_000),
  recoveryMaxDelayMs: Schema.number().step(1).min(1_000).max(86_400_000).default(3_600_000),
  recoveryMaxDeliveries: Schema.number().step(1).min(1).max(20).default(3),
})

const journalReply = z.object({
  actionId: z.string().min(1),
  state: z.enum(['missing', 'reserved', 'dispatched', 'unknown', 'cancelled']),
}).strict()

/** The `applyActionJournal` service. */
export class ApplyActionJournal extends Service {
  static inject = ['employmentActions']
  static Config = Config

  private readonly client: ApplyNativeClient
  private readonly delaySeconds: number
  private readonly maxDelaySeconds: number
  private readonly maxDeliveries: number

  /**
   * @param ctx - Host services carrying durable actions.
   * @param config - recovery cadence, backoff cap and attempt cap.
   */
  constructor(ctx: Context, config: Config = {
    recoveryIntervalMs: 60_000,
    recoveryMaxDelayMs: 3_600_000,
    recoveryMaxDeliveries: 3,
  }) {
    super(ctx, 'applyActionJournal')
    this.client = new ApplyNativeClient(ctx)
    const resolved = Config(config)
    this.delaySeconds = Math.max(1, Math.ceil(resolved.recoveryIntervalMs / 1_000))
    this.maxDelaySeconds = Math.max(this.delaySeconds, Math.ceil(resolved.recoveryMaxDelayMs / 1_000))
    this.maxDeliveries = resolved.recoveryMaxDeliveries
  }

  protected [Service.init](): void {
    const actions: EmploymentActions = this.ctx.employmentActions
    const detach = actions.attachJournal(async actionId => await this.state(actionId))
    const wakeup = new RecoveryWakeup(this.ctx, actions.core, {
      key: 'apply',
      title: APPLY_RECOVERY_TITLE,
      prompt: applyRecoveryPrompt(),
      delaySeconds: this.delaySeconds,
      maxDelaySeconds: this.maxDelaySeconds,
      maxDeliveries: this.maxDeliveries,
      preset: 'apply',
      hasPending: () => this.ctx.employmentActions.core.recoverableActions().length > 0,
      recover: async () => { await this.recover() },
    })
    this.ctx.effect(() => {
      wakeup.start()
      void this.recover().then(() => wakeup.refresh())
      return () => { wakeup.stop(); detach() }
    }, 'employment-apply: action recovery')
  }

  /**
   * Read one action's Main journal state.
   * @param actionId - Host action identity.
   * @returns the durable Main journal state.
   */
  async state(actionId: string): Promise<JournalState> {
    const value = await this.client.request({ op: 'reconcile', actionId }, AbortSignal.timeout(30_000))
    return journalReply.parse(value).state
  }

  /** Run one recovery pass, containing a Main or recovery failure. */
  private async recover(): Promise<void> {
    try {
      await this.ctx.employmentActions.recoverAll()
    } catch (error) {
      this.ctx.logger.warn(`employment-apply: action recovery failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

export default ApplyActionJournal

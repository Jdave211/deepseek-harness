/**
 * Host adapter that joins durable actions to Electron Main's dispatch journal.
 *
 * The service attaches a journal reader to `employmentActions`, runs recovery
 * at startup and periodically so a restart or machine wake resolves unknown
 * actions before any retry. Query failures are logged and leave actions
 * unresolved rather than guessing.
 * @module @deepseek-ai/dsh-employment-apply/journal
 */

import { Service, type Context } from '@deepseek-ai/cordis'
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

/** Recovery cadence configuration. */
export interface Config {
  /** Milliseconds between automatic recovery passes. */
  recoveryIntervalMs: number
}

/** Loader validation for the recovery cadence. */
export const Config: Schema<Config> = Schema.object({
  recoveryIntervalMs: Schema.number().step(1).min(1_000).max(86_400_000).default(60_000),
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
  private readonly intervalMs: number

  /**
   * @param ctx - Host services carrying durable actions.
   * @param config - recovery cadence.
   */
  constructor(ctx: Context, config: Config = { recoveryIntervalMs: 60_000 }) {
    super(ctx, 'applyActionJournal')
    this.client = new ApplyNativeClient(ctx)
    this.intervalMs = Config(config).recoveryIntervalMs
  }

  protected [Service.init](): void {
    const actions: EmploymentActions = this.ctx.employmentActions
    const detach = actions.attachJournal(async actionId => await this.state(actionId))
    const timer = setInterval(() => { void this.recover() }, this.intervalMs)
    timer.unref()
    this.ctx.effect(() => () => {
      clearInterval(timer)
      detach()
    }, 'employment-apply: action recovery')
    void this.recover()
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

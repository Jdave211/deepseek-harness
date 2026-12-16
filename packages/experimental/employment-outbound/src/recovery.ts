/**
 * Host-level recovery for in-doubt outbound sends through Schedule wakeups.
 *
 * The service runs one contained recovery pass at startup, keeps a durable
 * one-shot Schedule wakeup while recoverable outbound work exists, and repairs
 * messages only from provider or ledger evidence.
 * @module @deepseek-ai/dsh-employment-outbound/recovery
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { RecoveryWakeup } from '@deepseek-ai/dsh-employment-actions/wakeup'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import Schema from '@deepseek-ai/schemastery'
import type {} from './store/index.ts'
import type {} from './index.ts'
import { recoverOutbound } from './recover.ts'

/** Durable Schedule wakeup title owned by the outbound recovery service. */
export const OUTBOUND_RECOVERY_TITLE = 'Outbound delivery recovery'

/**
 * Build the instruction delivered by an outbound recovery wakeup.
 * @returns model-facing reconciliation instruction that does not assume completion.
 */
export function outboundRecoveryPrompt(): string {
  return 'Employment Outbound recovery wakeup. Do not assume an earlier send completed. Call outbound_send with operation {op: recover} to reconcile in-doubt sends from provider evidence before retrying.'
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

/** Loader validation for the recovery wakeup delay, backoff cap and attempt cap. */
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  recoveryIntervalMs: Schema.number().step(1).min(1_000).max(3_600_000).default(60_000),
  recoveryMaxDelayMs: Schema.number().step(1).min(1_000).max(86_400_000).default(3_600_000),
  recoveryMaxDeliveries: Schema.number().step(1).min(1).max(20).default(3),
})

/**
 * Whether any outbound message or action still needs reconciliation.
 * @param ctx - Host services carrying the outbound store and action ledger.
 * @returns true when a recovery pass has something to inspect.
 */
export function hasPendingOutboundRecovery(ctx: Context): boolean {
  const core = ctx.outboundStore.core
  const actions = ctx.employmentActions.core
  if (actions.recoverableActions().some(intent => intent.kind === 'outbound_send')) return true
  for (const message of core.listMessages()) {
    if (message.actionId === undefined || message.status === 'draft' || message.status === 'suppressed') continue
    const intent = actions.getIntent(brandString<ActionId>(message.actionId))
    if (intent === undefined) continue
    if ((message.status === 'sent' || message.status === 'failed')
      && (intent.state === 'unknown' || intent.state === 'dispatched')) return true
    if (intent.state === 'confirmed' && intent.providerId !== undefined && message.status !== 'sent') return true
    if (intent.state === 'failed' && message.status !== 'failed') return true
  }
  return false
}

/** The `outboundRecovery` Host service. */
export class OutboundRecovery extends Service {
  static inject = ['employmentActions', 'outboundStore']
  static Config = Config

  private readonly delaySeconds: number
  private readonly maxDelaySeconds: number
  private readonly maxDeliveries: number

  /** @param ctx - Host services carrying the outbound store and action ledger. */
  constructor(ctx: Context, config: Config = {
    recoveryIntervalMs: 60_000,
    recoveryMaxDelayMs: 3_600_000,
    recoveryMaxDeliveries: 3,
  }) {
    super(ctx, 'outboundRecovery')
    const resolved = Config(config)
    this.delaySeconds = Math.max(1, Math.ceil(resolved.recoveryIntervalMs / 1_000))
    this.maxDelaySeconds = Math.max(this.delaySeconds, Math.ceil(resolved.recoveryMaxDelayMs / 1_000))
    this.maxDeliveries = resolved.recoveryMaxDeliveries
  }

  protected [Service.init](): void {
    const wakeup = new RecoveryWakeup(this.ctx, this.ctx.employmentActions.core, {
      key: 'outbound',
      title: OUTBOUND_RECOVERY_TITLE,
      prompt: outboundRecoveryPrompt(),
      delaySeconds: this.delaySeconds,
      maxDelaySeconds: this.maxDelaySeconds,
      maxDeliveries: this.maxDeliveries,
      preset: 'outbound',
      hasPending: () => hasPendingOutboundRecovery(this.ctx),
      recover: async () => { await this.recover() },
      observe: change => (change.domain === 'employment_actions' && change.table === 'intents')
        || (change.domain === 'employment_outbound' && change.table === 'messages'),
    })
    this.ctx.effect(() => {
      wakeup.start()
      void this.recover().then(() => wakeup.refresh())
      return () => { wakeup.stop() }
    }, 'employment-outbound: recovery')
  }

  /** Run one recovery pass, containing a provider or store failure. */
  private async recover(): Promise<void> {
    try {
      await recoverOutbound(this.ctx)
    } catch (error) {
      this.ctx.logger.warn(`employment-outbound: recovery failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host-level recovery wakeups for in-doubt outbound sends. */
    outboundRecovery: OutboundRecovery
  }
}

export default OutboundRecovery

/**
 * Durable Schedule wakeups for action recovery.
 *
 * One owned one-shot Schedule task wakes recovery when actions are in doubt,
 * survives restarts, and is removed once recovery reports no pending work.
 * Delivery is only a wakeup, never proof that external work completed.
 * @module @deepseek-ai/dsh-employment-actions/wakeup
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type {} from '@deepseek-ai/dsh-schedule'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/src/types.ts'
import type { DomainChanged } from '@deepseek-ai/dsh-storage-domain'
import type { ActionCore } from './core.ts'

/** Configuration of one recovery wakeup owner. */
export interface RecoveryWakeupOptions {
  /** Durable ownership key, such as `apply` or `outbound`. */
  readonly key: string
  /** Schedule task title. */
  readonly title: string
  /** Instruction delivered by the wakeup; it must not claim work completed. */
  readonly prompt: string
  /** Delay before the first one-shot wakeup becomes due. */
  readonly delaySeconds: number
  /** Upper bound for the exponential delay between wakeups. */
  readonly maxDelaySeconds: number
  /** Maximum deliveries allowed in one pending recovery episode. */
  readonly maxDeliveries: number
  /** Agent preset used when the wakeup creates its session. */
  readonly preset: string
  /** Whether recoverable work still exists. */
  readonly hasPending: () => boolean
  /** Run one contained recovery pass. */
  readonly recover: () => Promise<unknown>
  /** Select durable changes that can affect pending work; defaults to action intents. */
  readonly observe?: (change: DomainChanged) => boolean
}

/**
 * Keep one Schedule wakeup in step with recoverable actions.
 */
export class RecoveryWakeup {
  private tail: Promise<void> = Promise.resolve()
  private stopped = false
  private readonly disposers: (() => void)[] = []

  /**
   * @param ctx - Host context carrying the optional Schedule service and logger.
   * @param core - action core that stores wakeup ownership.
   * @param options - wakeup identity, prompt, target preset and recovery callbacks.
   */
  constructor(
    private readonly ctx: Context,
    private readonly core: ActionCore,
    private readonly options: RecoveryWakeupOptions,
  ) {}

  /** Subscribe to action and Schedule changes and reconcile once. */
  start(): void {
    const observe = this.options.observe ?? ((change: DomainChanged): boolean =>
      change.domain === 'employment_actions' && change.table === 'intents')
    this.disposers.push(
      this.ctx.on('domain/changed', (change) => {
        if (observe(change)) void this.refresh()
      }),
      this.ctx.on('schedule/changed', () => { void this.onScheduleChanged() }),
    )
    void this.refresh()
  }

  /** Stop observing events and prevent later writes. */
  stop(): void {
    this.stopped = true
    for (const dispose of this.disposers.splice(0)) dispose()
  }

  /**
   * Reconcile one observed delivery and create or remove the waking task for
   * the current pending state.
   * @returns resolution after one serialized pass settles.
   */
  refresh(): Promise<void> {
    return this.serial(() => this.reconcile())
  }

  /**
   * Handle one Schedule catalog change, running recovery once per new delivery.
   * @returns resolution after one serialized pass settles.
   */
  onScheduleChanged(): Promise<void> {
    return this.refresh()
  }

  /** Consume any unhandled delivery, then align the task with pending work. */
  private async reconcile(): Promise<void> {
    await this.consumeDelivery()
    await this.sync()
  }

  /** Run recovery once when the owned task has a delivery not yet handled. */
  private async consumeDelivery(): Promise<void> {
    const schedule = this.ctx.get('schedule')
    const record = this.core.getWakeup(this.options.key)
    if (schedule === undefined || record === undefined) return
    const view = await schedule.view({ id: brandString<ScheduleId>(record.scheduleId) })
    if ('code' in view || view.lastDelivery === undefined) return
    if (view.lastDelivery.deliveredAt === record.lastDeliveryAt) return
    await this.options.recover()
    await this.core.saveWakeup(
      this.options.key,
      record.scheduleId,
      view.lastDelivery.deliveredAt,
      (record.handledDeliveries ?? 0) + 1,
    )
  }

  /** Create or remove the wakeup task from the current pending state. */
  private async sync(): Promise<void> {
    const schedule = this.ctx.get('schedule')
    if (schedule === undefined) return
    const pending = this.options.hasPending()
    const record = this.core.getWakeup(this.options.key)
    if (!pending) {
      if (record !== undefined) {
        await schedule.edit({ id: brandString<ScheduleId>(record.scheduleId), action: 'delete' })
        await this.core.deleteWakeup(this.options.key)
      }
      return
    }
    let handled = 0
    let lastDeliveryAt: string | undefined
    if (record !== undefined) {
      const view = await schedule.view({ id: brandString<ScheduleId>(record.scheduleId) })
      if (!('code' in view) && view.status !== 'ended') return
      if (!('code' in view)) {
        await schedule.edit({ id: brandString<ScheduleId>(record.scheduleId), action: 'delete' })
      }
      handled = record.handledDeliveries ?? 0
      lastDeliveryAt = record.lastDeliveryAt
      if (handled >= this.options.maxDeliveries) return
      await this.core.deleteWakeup(this.options.key)
    }
    const created = await schedule.create({
      title: this.options.title,
      prompt: this.options.prompt,
      timing: { kind: 'after', after_seconds: this.nextDelaySeconds(handled) },
      target: { kind: 'new', create: { agentPreset: this.options.preset } },
    })
    await this.core.saveWakeup(this.options.key, created.id, lastDeliveryAt, handled)
  }

  /** Exponential delay for the next delivery, capped by the configured maximum. */
  private nextDelaySeconds(handled: number): number {
    const maximum = Math.max(1, Math.floor(this.options.maxDelaySeconds))
    const base = Math.max(1, Math.min(Math.floor(this.options.delaySeconds), maximum))
    return Math.max(1, Math.min(maximum, base * 2 ** Math.min(handled, 30)))
  }

  /** Run one pass after earlier passes settle, containing observer failures. */
  private serial(work: () => Promise<void>): Promise<void> {
    const task = this.tail.then(async () => {
      if (this.stopped) return
      try {
        await work()
      } catch (error) {
        this.ctx.logger.warn(
          `employment-actions: recovery wakeup ${this.options.key} failed: ${error instanceof Error ? error.message : String(error)}`,
        )
      }
    })
    this.tail = task
    return task
  }
}

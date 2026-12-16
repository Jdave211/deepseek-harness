/**
 * Durable Career Harness notifications and their client delivery stream.
 *
 * Host services emit typed events with severity and a structured deep link.
 * Deterministic ids deduplicate by business key across restarts; acknowledgement
 * is durable. `in-app` feeds the client inbox/toast surface and `desktop` feeds
 * optional operating-system notifications. Disabled channels receive no
 * delivery and create no record.
 * @module @deepseek-ai/dsh-employment-notifications
 */
import { addAbortListener } from 'node:events'
import { Service, type Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import Schema from '@deepseek-ai/schemastery'
import { z } from 'zod'
import { NotificationCore } from './core.ts'
import { notificationInputSchema, notificationsDomain } from './domain.ts'
import type {
  EmploymentNotification, NotificationChannel, NotificationEmitResult, NotificationId, NotificationInput,
  NotificationSnapshot,
} from './types.ts'

export type * from './types.ts'
export { NotificationCore } from './core.ts'
export { notificationInputSchema, notificationsDomain } from './domain.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Durable Career Harness notifications and acknowledgement state. */
    employmentNotifications: EmploymentNotifications
  }
}

/** Notification channel configuration. */
export interface Config {
  /** Deliver notifications to the in-app inbox and toast surface. */
  readonly inApp: boolean
  /** Deliver notifications as desktop OS notifications where the client supports them. */
  readonly desktop: boolean
}

/** Loader validation for notification channels. */
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  inApp: Schema.boolean().default(true),
  desktop: Schema.boolean().default(false),
})

/** The `employmentNotifications` Host service. */
export class EmploymentNotifications extends TypertRemoteService {
  static inject = ['storageDomain']
  static Config = Config

  private readonly settings: Config
  private readonly lifetime = new AbortController()
  private readonly listeners = new Set<() => void>()
  private instance: NotificationCore | undefined

  /**
   * @param ctx - Host services carrying the storage domain facility.
   * @param config - enabled notification channels.
   */
  constructor(ctx: Context, config: Config = { inApp: true, desktop: false }) {
    super(ctx, 'employmentNotifications', { namespace: 'notifications' })
    this.settings = Config(config)
    ctx.effect(() => () => { this.lifetime.abort(new Error('employmentNotifications: Remote withdrawn')) }, 'employment-notifications: streams')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(notificationsDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-notifications: domain')
    this.instance = new NotificationCore(domain)
  }

  /** The notification core over the open domain. */
  get core(): NotificationCore {
    if (this.instance === undefined) throw new Error('employment-notifications: the store is not open yet')
    return this.instance
  }

  /** Enabled channels for new notifications. */
  get channels(): readonly NotificationChannel[] {
    return [
      ...this.settings.inApp ? ['in-app' as const] : [],
      ...this.settings.desktop ? ['desktop' as const] : [],
    ]
  }

  /**
   * Emit one notification for enabled channels.
   * @param input - typed event kind, severity, dedupe key and deep link.
   * @returns the created or existing notification and channels delivered now.
   */
  async emit(input: NotificationInput): Promise<NotificationEmitResult> {
    const result = await this.core.emit(input, this.channels)
    if (result.deliveredChannels.length > 0) this.changed()
    return result
  }

  /**
   * Publish one notification from a trusted browser surface.
   * @param input - event kind, severity, dedupe key and deep link.
   * @returns the created or existing notification and channels delivered now.
   */
  @Remote('publish')
  async publish(input: NotificationInput): Promise<NotificationEmitResult> {
    return await this.emit(notificationInputSchema.parse(input))
  }

  /**
   * Read every unacknowledged notification in creation order.
   * @returns durable unacknowledged notifications.
   */
  @Remote('list')
  // oxlint-disable-next-line typescript/require-await -- Remote callers expect a promise result
  async list(): Promise<EmploymentNotification[]> {
    return this.core.list()
  }

  /**
   * Acknowledge one notification; repeated calls preserve the first acknowledgement.
   * @param id - notification identity.
   * @returns the acknowledged notification, or null when absent.
   */
  @Remote('acknowledge')
  async acknowledge(id: string): Promise<EmploymentNotification | null> {
    const parsed = z.string().min(1).max(200).parse(id)
    const existing = this.core.get(brandString<NotificationId>(parsed))
    const acknowledged = await this.core.acknowledge(brandString<NotificationId>(parsed))
    if (acknowledged !== null && existing?.acknowledgedAt === undefined) this.changed()
    return acknowledged
  }

  /**
   * Follow unacknowledged notifications, yielding a baseline then each change.
   * @param signal - Client observation lifetime.
   * @returns current notifications and every later change, coalesced before the next read.
   */
  @Remote({ mode: 'stream' })
  async *watch(signal: AbortSignal): AsyncIterable<NotificationSnapshot> {
    const combined = AbortSignal.any([signal, this.lifetime.signal])
    let wake = Promise.withResolvers<void>()
    let changed = true
    const notify = (): void => { changed = true; wake.resolve() }
    this.listeners.add(notify)
    using _listener = addAbortListener(combined, notify)
    try {
      for (;;) {
        if (!changed) await wake.promise
        if (combined.aborted) return
        wake = Promise.withResolvers<void>()
        changed = false
        yield { notifications: this.core.list() }
      }
    } finally {
      this.listeners.delete(notify)
    }
  }

  /** Wake every open notification stream after a durable change. */
  private changed(): void {
    for (const listener of [...this.listeners]) listener()
  }
}

/**
 * Emit a host-produced notification when the notification service is mounted.
 * A missing service is allowed for compositions without the notification row;
 * a store failure is logged and never converts the completed operation into an error.
 * @param ctx - Host context that may provide `employmentNotifications`.
 * @param input - typed event kind, severity, dedupe key and deep link.
 * @returns the emit result, or undefined when the service is absent or the write failed.
 */
export async function emitNotification(
  ctx: Context,
  input: NotificationInput,
): Promise<NotificationEmitResult | undefined> {
  const service = ctx.get('employmentNotifications')
  if (service === undefined) return undefined
  try {
    return await service.emit(input)
  } catch (error) {
    ctx.logger.warn(`employment-notifications: could not emit ${input.kind}`, error)
    return undefined
  }
}

export default EmploymentNotifications

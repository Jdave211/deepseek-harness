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
import { CLIENT_NOTIFICATION_KINDS } from './types.ts'
import type {
  EmploymentNotification, NotificationChannel, NotificationEmitResult, NotificationId, NotificationInput,
  NotificationKind, NotificationSnapshot,
} from './types.ts'

export type * from './types.ts'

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
  /** Kinds that emit no record and deliver no channel while muted. */
  readonly mutedKinds: NotificationKind[]
}

function isClientNotificationKind(kind: NotificationKind): boolean {
  return (CLIENT_NOTIFICATION_KINDS as readonly NotificationKind[]).includes(kind)
}

const NOTIFICATION_KINDS: readonly NotificationKind[] = [
  'scheduled_run_delivered', 'scheduled_run_completed', 'scheduled_run_failed', 'scheduled_run_blocked',
  'apply_submission_unknown', 'outbound_send_unknown', 'draft_blocked', 'captcha_budget_exhausted',
  'interview_recording_completed', 'interview_transcription_completed',
]

/** Loader validation for notification channels and per-kind mutes. */
const ConfigSchema: Schema<Partial<Config>, Config> = Schema.object({
  inApp: Schema.boolean().default(true),
  desktop: Schema.boolean().default(false),
  mutedKinds: Schema.array(Schema.union(NOTIFICATION_KINDS)).default([]),
})

/** The `employmentNotifications` Host service. */
export class EmploymentNotifications extends TypertRemoteService {
  static inject = ['storageDomain']
  static Config = ConfigSchema

  private readonly settings: Config
  private readonly lifetime = new AbortController()
  private readonly listeners = new Set<() => void>()
  private instance: NotificationCore | undefined

  /**
   * @param ctx - Host services carrying the storage domain facility.
   * @param config - enabled notification channels.
   */
  constructor(ctx: Context, config: Config = { inApp: true, desktop: false, mutedKinds: [] }) {
    super(ctx, 'employmentNotifications', { namespace: 'notifications' })
    this.settings = ConfigSchema(config)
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
    if (this.settings.mutedKinds.includes(input.kind)) {
      return { notification: null, duplicate: false, deliveredChannels: [] }
    }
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
    const parsed = notificationInputSchema.parse(input)
    if (!isClientNotificationKind(parsed.kind)) {
      throw new Error('client notifications may publish only client-owned interview completion kinds')
    }
    return await this.emit(parsed)
  }

  /**
   * Read every unacknowledged notification in creation order.
   * @returns durable unacknowledged notifications.
   */
  @Remote('list')
  list(): Promise<EmploymentNotification[]> {
    return Promise.resolve(this.core.list())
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

export default EmploymentNotifications

/** Notification deduplication, durable acknowledgement and ordered listing. @module */
import { createHash } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { notificationsDomain } from './domain.ts'
import type {
  EmploymentNotification, NotificationChannel, NotificationEmitResult, NotificationId, NotificationInput,
} from './types.ts'

/** Core construction options. */
export interface NotificationCoreOptions {
  /** Clock in epoch milliseconds; defaults to `Date.now`. */
  readonly now?: () => number
}

/** Durable notifications over one open domain. */
export class NotificationCore {
  private readonly now: () => number

  /**
   * @param domain - open `employment_notifications` domain.
   * @param options - clock override for deterministic tests.
   */
  constructor(private readonly domain: Domain<typeof notificationsDomain>, options: NotificationCoreOptions = {}) {
    this.now = options.now ?? Date.now
  }

  /**
   * Derive the stable notification identity for one dedupe key.
   * @param dedupeKey - business identity of the event.
   * @returns the deterministic notification identity.
   */
  static idFor(dedupeKey: string): NotificationId {
    return brandString<NotificationId>(`notification-${createHash('sha256').update(dedupeKey).digest('hex').slice(0, 24)}`)
  }

  /**
   * Read one notification.
   * @param id - notification identity.
   * @returns the notification, or undefined when absent.
   */
  get(id: NotificationId): EmploymentNotification | undefined {
    return this.domain.table('notifications').get(id)
  }

  /**
   * List notifications in creation order.
   * @param options - include acknowledged records when true.
   * @returns notifications oldest first.
   */
  list(options: { readonly includeAcknowledged?: boolean } = {}): EmploymentNotification[] {
    return [...this.domain.table('notifications').entries()]
      .map(([, notification]) => notification)
      .filter(notification => options.includeAcknowledged === true || notification.acknowledgedAt === undefined)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
  }

  /**
   * Emit one notification, deduplicating by business key and enabled channels.
   * @param input - event kind, severity, dedupe key and deep link.
   * @param channels - enabled delivery channels for this emission.
   * @returns the created or existing notification and channels delivered now.
   */
  async emit(input: NotificationInput, channels: readonly NotificationChannel[]): Promise<NotificationEmitResult> {
    if (input.dedupeKey.trim().length === 0) throw new Error('a notification needs a non-empty dedupeKey')
    if (channels.length === 0) return { notification: null, duplicate: false, deliveredChannels: [] }
    const id = NotificationCore.idFor(input.dedupeKey)
    const existing = this.get(id)
    if (existing !== undefined) return { notification: existing, duplicate: true, deliveredChannels: [] }
    const record: EmploymentNotification = {
      id,
      kind: input.kind,
      severity: input.severity,
      dedupeKey: input.dedupeKey,
      deepLink: { ...input.deepLink },
      channels: [...new Set(channels)],
      createdAt: this.now(),
    }
    await this.domain.table('notifications').put(id, record)
    return { notification: record, duplicate: false, deliveredChannels: [...record.channels] }
  }

  /**
   * Acknowledge one notification; a repeated acknowledgement keeps the first time.
   * @param id - notification identity.
   * @returns the acknowledged notification, or null when absent.
   */
  async acknowledge(id: NotificationId): Promise<EmploymentNotification | null> {
    const existing = this.get(id)
    if (existing === undefined) return null
    if (existing.acknowledgedAt !== undefined) return existing
    const updated: EmploymentNotification = { ...existing, acknowledgedAt: this.now() }
    await this.domain.table('notifications').put(id, updated)
    return updated
  }
}

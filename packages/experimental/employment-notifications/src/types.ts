/** Durable Career Harness notifications: event kinds, severities, channels and deep links. @module */
import type { Branded } from '@deepseek-ai/dsh-brand'

/** Stable notification identity derived from the dedupe key. */
export type NotificationId = Branded<'EmploymentNotificationId'>

/** Event kind this notification reports. */
export type NotificationKind =
  | 'scheduled_run_delivered'
  | 'scheduled_run_completed'
  | 'scheduled_run_failed'
  | 'scheduled_run_blocked'
  | 'apply_submission_unknown'
  | 'outbound_send_unknown'
  | 'draft_blocked'
  | 'captcha_budget_exhausted'
  | 'interview_recording_completed'
  | 'interview_transcription_completed'

/** Kinds a browser client may publish through the Remote; Host producers use the service. */
export const CLIENT_NOTIFICATION_KINDS = [
  'interview_recording_completed', 'interview_transcription_completed',
] as const satisfies readonly NotificationKind[]

/** User attention severity. */
export type NotificationSeverity = 'info' | 'warning' | 'error'

/** Delivery channel enabled for a notification when it was created. */
export type NotificationChannel = 'in-app' | 'desktop'

/** Record class a notification links to. */
export type NotificationRecordKind =
  | 'application'
  | 'submission'
  | 'posting'
  | 'draft'
  | 'outbound_message'
  | 'outbound_contact'
  | 'schedule_task'
  | 'interview_recording'
  | 'interview_transcription'

/** Structured link to the owning Session, task or record. */
export interface NotificationDeepLink {
  /** Owning Session identity, when one exists. */
  readonly sessionId?: string | undefined
  /** Owning Schedule task identity, when one exists. */
  readonly taskId?: string | undefined
  /** Owning record class, when one exists. */
  readonly recordKind?: NotificationRecordKind | undefined
  /** Owning record identity, when one exists. */
  readonly recordId?: string | undefined
}

/** Input that creates or deduplicates one notification. */
export interface NotificationInput {
  /** Event kind. */
  readonly kind: NotificationKind
  /** User attention severity. */
  readonly severity: NotificationSeverity
  /** Stable business key; a repeated key returns the existing notification. */
  readonly dedupeKey: string
  /** Structured link to the owning Session, task or record. */
  readonly deepLink: NotificationDeepLink
}

/** One durable notification record. */
export interface EmploymentNotification {
  /** Stable identity derived from the dedupe key. */
  readonly id: NotificationId
  /** Event kind. */
  readonly kind: NotificationKind
  /** User attention severity. */
  readonly severity: NotificationSeverity
  /** Stable business key. */
  readonly dedupeKey: string
  /** Structured link to the owning Session, task or record. */
  readonly deepLink: NotificationDeepLink
  /** Delivery channels enabled when the notification was created. */
  readonly channels: readonly NotificationChannel[]
  /** Creation time in epoch milliseconds. */
  readonly createdAt: number
  /** Acknowledgement time in epoch milliseconds, when acknowledged. */
  readonly acknowledgedAt?: number | undefined
}

/** Result of emitting one notification. */
export interface NotificationEmitResult {
  /** New or existing notification, or null when no channel is enabled. */
  readonly notification: EmploymentNotification | null
  /** Whether the dedupe key already existed. */
  readonly duplicate: boolean
  /** Channels that received this delivery on this call. */
  readonly deliveredChannels: readonly NotificationChannel[]
}

/** Complete unacknowledged notification state published to clients. */
export interface NotificationSnapshot {
  /** Unacknowledged notifications in creation order. */
  readonly notifications: readonly EmploymentNotification[]
}

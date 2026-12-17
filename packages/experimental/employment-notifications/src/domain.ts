/** Durable notification storage domain. @module */
import { brandString } from '@deepseek-ai/dsh-brand'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import z from 'zod'
import type {
  EmploymentNotification, NotificationChannel, NotificationDeepLink, NotificationId, NotificationKind,
  NotificationRecordKind, NotificationSeverity,
} from './types.ts'

const notificationId = z.string().min(1).transform(value => brandString<NotificationId>(value))
const channelSchema = z.enum(['in-app', 'desktop'])
const kindSchema = z.enum([
  'scheduled_run_delivered', 'scheduled_run_completed', 'scheduled_run_failed', 'scheduled_run_blocked',
  'apply_submission_unknown', 'outbound_send_unknown', 'draft_blocked', 'captcha_budget_exhausted',
  'interview_recording_completed', 'interview_transcription_completed',
])
const severitySchema = z.enum(['info', 'warning', 'error'])
const recordKindSchema = z.enum([
  'application', 'submission', 'posting', 'draft', 'outbound_message', 'outbound_contact', 'schedule_task',
  'interview_recording', 'interview_transcription',
])

/** Zod schema for one structured deep link. */
export const deepLinkSchema: z.ZodType<NotificationDeepLink> = z.object({
  sessionId: z.string().min(1).max(200).optional(),
  taskId: z.string().min(1).max(200).optional(),
  recordKind: recordKindSchema.optional(),
  recordId: z.string().min(1).max(300).optional(),
}).strict()

/** Zod schema for one notification input. */
export const notificationInputSchema: z.ZodType<{
  kind: NotificationKind
  severity: NotificationSeverity
  dedupeKey: string
  deepLink: NotificationDeepLink
}> = z.object({
  kind: kindSchema,
  severity: severitySchema,
  dedupeKey: z.string().min(1).max(500),
  deepLink: deepLinkSchema,
}).strict()

const notificationSchema: z.ZodType<EmploymentNotification> = z.object({
  id: notificationId,
  kind: kindSchema,
  severity: severitySchema,
  dedupeKey: z.string().min(1).max(500),
  deepLink: deepLinkSchema,
  channels: z.array(channelSchema).min(1),
  createdAt: z.number().int().nonnegative(),
  acknowledgedAt: z.number().int().nonnegative().optional(),
}).strict()

/** Durable notifications owned by the Employment Host. */
export const notificationsDomain = defineDomain({
  name: 'employment_notifications',
  version: 1,
  tables: {
    notifications: domainTable<string, EmploymentNotification>(notificationSchema),
  },
})

export type { NotificationChannel, NotificationKind, NotificationRecordKind, NotificationSeverity }

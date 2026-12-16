/** Career Harness notification copy keyed by notification kind. @module */
import type { NotificationKind } from '../types.ts'

/** English Career Harness notification copy. */
export const en = {
  open: 'Open',
  acknowledge: 'Acknowledge',
  'scheduled_run_delivered.title': 'Scheduled Apply run started',
  'scheduled_run_delivered.body': 'A scheduled Apply run was delivered to a new session.',
  'apply_submission_unknown.title': 'Application submission needs reconciliation',
  'apply_submission_unknown.body': 'A submission outcome is unknown. Reconcile it from portal receipt evidence before retrying.',
  'outbound_send_unknown.title': 'Outbound message needs reconciliation',
  'outbound_send_unknown.body': 'A send outcome is unknown. Check provider evidence before retrying.',
  'draft_blocked.title': 'Application draft blocked',
  'draft_blocked.body': 'A saved draft is missing an answer required before submission.',
  'captcha_budget_exhausted.title': 'CAPTCHA budget exhausted',
  'captcha_budget_exhausted.body': 'No CAPTCHA attempt was started because this week’s budget is used up.',
  'interview_recording_completed.title': 'Interview recording saved',
  'interview_recording_completed.body': 'A local interview recording is ready for playback.',
  'interview_transcription_completed.title': 'Interview transcription ready',
  'interview_transcription_completed.body': 'The transcript is saved beside the interview recording.',
} as const

/** Chinese notification copy with the same keys as English. */
export const zh: Record<keyof typeof en, string> = {
  open: '打开',
  acknowledge: '确认',
  'scheduled_run_delivered.title': '定时申请运行已启动',
  'scheduled_run_delivered.body': '一次定时申请运行已投递到新会话。',
  'apply_submission_unknown.title': '申请提交需要核对',
  'apply_submission_unknown.body': '提交结果未知。请先根据招聘网站回执证据核对，再决定是否重试。',
  'outbound_send_unknown.title': '外联消息需要核对',
  'outbound_send_unknown.body': '发送结果未知。请先检查服务商证据再重试。',
  'draft_blocked.title': '申请草稿已阻塞',
  'draft_blocked.body': '已保存的草稿缺少提交前必须回答的问题。',
  'captcha_budget_exhausted.title': '验证码预算已用尽',
  'captcha_budget_exhausted.body': '本周验证码预算已用尽，因此没有开始新的验证码尝试。',
  'interview_recording_completed.title': '面试录音已保存',
  'interview_recording_completed.body': '本地面试录音已可回放。',
  'interview_transcription_completed.title': '面试转录已就绪',
  'interview_transcription_completed.body': '转录文本已保存到面试录音旁边。',
}

/** Locale keys used by the notification client. */
export type NotificationLocaleKey = keyof typeof en

/** Title and body locale keys for each notification kind. */
export const notificationCopy: Readonly<Record<NotificationKind, {
  readonly title: NotificationLocaleKey
  readonly body: NotificationLocaleKey
}>> = {
  scheduled_run_delivered: { title: 'scheduled_run_delivered.title', body: 'scheduled_run_delivered.body' },
  apply_submission_unknown: { title: 'apply_submission_unknown.title', body: 'apply_submission_unknown.body' },
  outbound_send_unknown: { title: 'outbound_send_unknown.title', body: 'outbound_send_unknown.body' },
  draft_blocked: { title: 'draft_blocked.title', body: 'draft_blocked.body' },
  captcha_budget_exhausted: { title: 'captcha_budget_exhausted.title', body: 'captcha_budget_exhausted.body' },
  interview_recording_completed: {
    title: 'interview_recording_completed.title',
    body: 'interview_recording_completed.body',
  },
  interview_transcription_completed: {
    title: 'interview_transcription_completed.title',
    body: 'interview_transcription_completed.body',
  },
}

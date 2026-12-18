/** Notification inputs for completed interview recordings and saved transcripts. @module */
import type { NotificationInput } from '@deepseek-ai/dsh-employment-notifications/types'
import type { InterviewEntry } from '../types.ts'
import type { InterviewNotifications } from './controller.ts'

/**
 * Build the notification payload for a saved local recording.
 * @param entry - finished recording metadata.
 * @returns the typed notification input linking to the recording record.
 */
export function interviewRecordingNotification(entry: InterviewEntry): NotificationInput {
  return {
    kind: 'interview_recording_completed',
    severity: 'info',
    dedupeKey: `interview:recording-completed:${entry.id}:${String(entry.createdAt)}`,
    deepLink: { recordKind: 'interview_recording', recordId: entry.id },
  }
}

/**
 * Build the notification payload for a saved timestamped transcript.
 * @param entry - recording metadata carrying the saved transcript.
 * @returns the typed notification input linking to the interview transcription record.
 */
export function interviewTranscriptionNotification(entry: InterviewEntry): NotificationInput {
  return {
    kind: 'interview_transcription_completed',
    severity: 'info',
    dedupeKey: `interview:transcription-completed:${entry.id}:${String(entry.transcript?.createdAt ?? entry.durationMs)}`,
    deepLink: { recordKind: 'interview_transcription', recordId: entry.id },
  }
}

/**
 * Bridge controller completion callbacks to the notification publisher.
 * @param report - publishes one durable notification input.
 * @returns recording and transcription callbacks for `InterviewController`.
 */
export function createInterviewNotifications(
  report: (input: NotificationInput) => void,
): InterviewNotifications {
  return {
    recordingCompleted: (entry) => { report(interviewRecordingNotification(entry)) },
    transcriptionCompleted: (entry) => { report(interviewTranscriptionNotification(entry)) },
  }
}

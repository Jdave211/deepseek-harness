/** Provider readiness copy shared by the practice surfaces. */
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InterviewSpeechState } from './controller.ts'
import type { InterviewLocaleKey } from './locales.ts'

/** Locale key for every readiness phase without progress data. */
const PHASE_COPY: Record<Exclude<InterviewSpeechState['phase'], 'downloading'>, InterviewLocaleKey> = {
  ready: 'speechReady',
  standby: 'speechStandby',
  waking: 'speechStandby',
  unprepared: 'speechUnprepared',
  cancelled: 'speechUnprepared',
  checking: 'speechLoading',
  loading: 'speechLoading',
  cancelling: 'speechLoading',
  failed: 'speechFailed',
  unavailable: 'speechUnavailable',
}

function megabytes(bytes: number): string {
  return (bytes / (1024 * 1024)).toFixed(1)
}

/**
 * Describe the transcription provider's current readiness.
 * @param speech - mirrored provider state, absent before the first catalog read.
 * @param t - locale seat.
 * @returns user-facing readiness text.
 */
export function speechLabel(speech: InterviewSpeechState | undefined, t: PropsLocale<'employment.interview'>['t']): string {
  if (speech === undefined) return t('speechUnprepared')
  if (speech.phase === 'downloading') {
    return t('speechDownloading', {
      completed: megabytes(speech.completedBytes ?? 0),
      total: speech.totalBytes === undefined ? '?' : megabytes(speech.totalBytes),
    })
  }
  return t(PHASE_COPY[speech.phase])
}

/**
 * Decide whether readiness invites an explicit preparation request.
 * @param speech - current speech readiness, or undefined before it is known.
 * @returns true when the local model is unprepared or cancelled.
 */
export function needsPreparation(speech: InterviewSpeechState | undefined): boolean {
  return speech !== undefined && (speech.phase === 'unprepared' || speech.phase === 'cancelled')
}

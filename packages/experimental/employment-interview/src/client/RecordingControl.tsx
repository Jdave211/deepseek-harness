/** Reusable record/stop control with elapsed capture time. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Compact control passes current controller callbacks. */
import { useEffect, useState } from 'react'
import { Button, IconMicrophoneOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InterviewController, InterviewState } from './controller.ts'
import type { InterviewLocaleKey } from './locales.ts'
import css from './Interview.module.css'

/** Shared props of the inline capture control. */
export interface RecordingControlProps {
  readonly controller: InterviewController
  readonly state: InterviewState
  readonly t: PropsLocale<'employment.interview'>['t']
}

/** Elapsed capture time, recomputed from the stored start. */
export function elapsed(startedAt: number | undefined, now: number): string {
  const total = Math.max(0, Math.floor((now - (startedAt ?? now)) / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Show the current capture state and one start/stop action.
 * @param props - shared controller, its snapshot and the locale seat.
 */
export function RecordingControl({ controller, state, t }: RecordingControlProps) {
  const [now, setNow] = useState(() => Date.now())
  const busy = state.phase === 'recording' || state.phase === 'requesting' || state.phase === 'saving'
  useEffect(() => {
    if (!busy) return undefined
    const timer = setInterval(() => { setNow(Date.now()) }, 1000)
    return () => { clearInterval(timer) }
  }, [busy])
  const idle = state.phase === 'idle'
  const recordLabel = idle
    ? <><IconMicrophoneOutlineRegular /><span>{t('record')}</span></>
    : <span>{t('starting')}</span>
  const action = state.phase === 'recording'
    ? <><span className={css.timer} aria-live="off">{elapsed(state.startedAt, now)}</span>
      <Button aria-label={t('stop')} onClick={() => { void controller.stop() }}><IconStopFillRegular /></Button></>
    : <Button disabled={!idle} onClick={() => { void controller.start('') }}>{recordLabel}</Button>
  const failure = state.failure === undefined
    ? null
    : <span className={css.failure} role="alert">{failureText(state.failure, t)}</span>
  return <div className={css.dock} role="group" aria-label={t('recording')}>
    {action}
    {failure}
  </div>
}

/** Locale key for each failure class. */
const FAILURE_COPY: Record<NonNullable<InterviewState['failure']>, InterviewLocaleKey> = {
  permission: 'permission',
  unavailable: 'unavailable',
  save: 'saveFailed',
  delete: 'deleteFailed',
  transcribe: 'transcriptFailed',
  debrief: 'debriefHint',
}

/**
 * Localized guidance for one capture or transcription failure.
 * @param failure - current failure class.
 * @param t - locale seat.
 * @returns user-facing guidance.
 */
export function failureText(failure: NonNullable<InterviewState['failure']>, t: RecordingControlProps['t']): string {
  return t(FAILURE_COPY[failure])
}

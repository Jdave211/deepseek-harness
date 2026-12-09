/** Composer control that records an interview locally; the library lives on the Plugins page. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Compact control passes current controller callbacks. */
import { useEffect, useState } from 'react'
import { Button, IconMicrophoneOutlineRegular, IconStopFillRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface RecorderInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = Pick<PropsRuntime<'conversation.composer.dock'>, 'sessionId'> & PropsLocale<'employment.interview'> & InjectFace<RecorderInjected>

/** Elapsed capture time, recomputed from the stored start. */
function elapsed(startedAt: number | undefined, now: number): string {
  const total = Math.max(0, Math.floor((now - (startedAt ?? now)) / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Show one ambient dock entry: start, elapsed time, and stop.
 * @param props - slot props with the shared controller.
 */
export function InterviewRecorder({ controller, useInterview, t }: Props) {
  const state = useInterview(value => value)
  const [now, setNow] = useState(() => Date.now())
  const recording = state.phase === 'recording' || state.phase === 'requesting' || state.phase === 'saving'
  useEffect(() => {
    if (!recording) return undefined
    const timer = setInterval(() => { setNow(Date.now()) }, 1000)
    return () => { clearInterval(timer) }
  }, [recording])
  return <div className={css.dock} role="group" aria-label={t('recording')}>
    {state.phase === 'recording'
      ? <><span className={css.timer} aria-live="off">{elapsed(state.startedAt, now)}</span>
        <Button aria-label={t('stop')} onClick={() => { void controller.stop() }}><IconStopFillRegular /></Button></>
      : <Button disabled={state.phase !== 'idle'} onClick={() => { void controller.start('') }}>
        {state.phase === 'idle' ? <IconMicrophoneOutlineRegular /> : null}<span>{state.phase === 'idle' ? t('record') : t('starting')}</span>
      </Button>}
    {state.failure === undefined ? null
      : <span className={css.failure} role="alert">{t(state.failure === 'delete' ? 'deleteFailed' : state.failure === 'permission' ? 'permission' : state.failure === 'unavailable' ? 'unavailable' : 'saveFailed')}</span>}
  </div>
}

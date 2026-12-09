/** Ambient practice status below the composer for Interviewing Sessions. */
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { useNoPartition } from './partition-fallback.ts'
import { RecordingControl } from './RecordingControl.tsx'
import { speechLabel } from './readiness.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface PracticeDockInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'conversation.composer.dock'>
  & PropsLocale<'employment.interview'>
  & InjectFace<PracticeDockInjected>

/**
 * Show the practice state and, once the blank home is gone, the capture control.
 * @param props - Session partition, shared controller and locale seat.
 */
export function PracticeDock({ controller, useInterview, useSession, useSessionPartition, t }: Props) {
  const partition = (useSessionPartition ?? useNoPartition)(value => value)
  const state = useInterview(value => value)
  const blank = useSession(snapshot => snapshot.blank)
  if (partition?.preset !== 'interviewing') return null
  return <div className={css.dock} role="group" aria-label={t('practiceTitle')}>
    {blank ? null : <RecordingControl controller={controller} state={state} t={t} />}
    <span className={css.practiceHint}>{t('savedCount', { count: state.recordings.length })}</span>
    <span className={css.practiceHint}>{speechLabel(state.speech, t)}</span>
    {blank ? null : <span className={css.practiceHint}>{t('oneAtATime')}</span>}
  </div>
}

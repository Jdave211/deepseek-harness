/** Interviewing Session panel: readiness and the recording library instead of application state. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Preparation action uses the current controller. */
import { useEffect } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { useNoPartition } from './partition-fallback.ts'
import { ContextDrawer } from './ContextDrawer.tsx'
import { RecordingLibrary } from './RecordingLibrary.tsx'
import { needsPreparation, speechLabel } from './readiness.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface PracticeSidebarInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'conversation.session.panel.section'>
  & PropsLocale<'employment.interview'>
  & InjectFace<PracticeSidebarInjected>

/**
 * Render practice readiness and the saved recordings for an Interviewing Session.
 * @param props - Session partition, shared controller and locale seat.
 */
export function PracticeSidebar({ controller, useInterview, useSessionPartition, t }: Props) {
  const partition = (useSessionPartition ?? useNoPartition)(value => value)
  const state = useInterview(value => value)
  useEffect(() => { void controller.refresh() }, [controller])
  if (partition?.preset !== 'interviewing') return null
  return <div className={css.practiceSidebar}>
    <p>{speechLabel(state.speech, t)}</p>
    {needsPreparation(state.speech)
      ? <Button onClick={() => { void controller.prepareSpeech() }}>{t('prepare')}</Button>
      : null}
    <p className={css.practiceHint}>{t('recordStatus')}</p>
    <ContextDrawer context={state.context} failed={state.contextFailure} t={t} />
    <RecordingLibrary recordings={state.recordings} controller={controller} t={t}
      transcribing={state.transcribing} analyzing={state.analyzing} />
    {state.failure === 'transcribe' ? <p role="alert">{t('transcriptFailed')}</p> : null}
  </div>
}

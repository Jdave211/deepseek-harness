/** Plugins section: saved interview recordings with playback, transcription and deletion. */
import { useEffect } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { RecordingLibrary } from './RecordingLibrary.tsx'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface LibraryInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'plugins.detail.section'> & PropsLocale<'employment.interview'> & InjectFace<LibraryInjected>

/**
 * Render the saved recording library for this package's Plugins page.
 * @param props - slot props with the shared controller.
 */
export function InterviewLibrary({ subject, controller, useInterview, t }: Props) {
  const state = useInterview(value => value)
  useEffect(() => { void controller.refresh() }, [controller])
  if (subject.kind === 'item' || subject.pkg.name !== '@deepseek-ai/dsh-employment-interview') return null
  return <div className={css.library}>
    <h3>{t('library')}</h3>
    {state.recordings.length === 0 ? <p>{t('empty')}</p>
      : <RecordingLibrary recordings={state.recordings} controller={controller} t={t}
        transcribing={state.transcribing} analyzing={state.analyzing} />}
    {state.failure === 'delete' ? <p role="alert">{t('deleteFailed')}</p> : null}
  </div>
}

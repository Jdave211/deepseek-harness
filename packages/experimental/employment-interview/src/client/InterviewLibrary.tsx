/** Plugins section: saved interview recordings with playback and deletion. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Small list uses current entry handlers. */
import { useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type { InterviewEntry } from '../types.ts'
import type { InterviewController, InterviewState } from './controller.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface LibraryInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'plugins.detail.section'> & PropsLocale<'employment.interview'> & InjectFace<LibraryInjected>

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${String(seconds)} s` : `${String(Math.floor(seconds / 60))} min`
}

function size(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function EntryRow({ entry, controller, t }: { readonly entry: InterviewEntry; readonly controller: InterviewController; readonly t: Props['t'] }) {
  const [url, setUrl] = useState<string | undefined>(undefined)
  useEffect(() => () => { if (url !== undefined) URL.revokeObjectURL(url) }, [url])
  return <div className={css.row}>
    <span><strong>{entry.title}</strong>
      <small>{new Date(entry.createdAt).toLocaleString()} · {duration(entry.durationMs)} · {size(entry.bytes)}</small></span>
    <span className={css.actions}>
      {url === undefined
        ? <Button onClick={() => { void controller.playback(entry.id).then((blob) => { if (blob !== undefined) setUrl(URL.createObjectURL(blob)) }) }}>{t('play')}</Button>
        : <audio controls autoPlay src={url} aria-label={entry.title} />}
      <Button onClick={() => { void controller.remove(entry.id) }}>{t('delete')}</Button>
    </span>
  </div>
}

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
      : state.recordings.map(entry => <EntryRow key={entry.id} entry={entry} controller={controller} t={t} />)}
    {state.failure === 'delete' ? <p role="alert">{t('deleteFailed')}</p> : null}
  </div>
}

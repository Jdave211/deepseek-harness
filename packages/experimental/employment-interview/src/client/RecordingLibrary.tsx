/** Saved-recording rows with playback, transcription, debrief and deletion. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Small list uses current entry handlers. */
import { useEffect, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InterviewEntry } from '../types.ts'
import type { InterviewController } from './controller.ts'
import css from './Interview.module.css'

/** Shared props of the recording library. */
export interface RecordingLibraryProps {
  readonly recordings: readonly InterviewEntry[]
  readonly controller: InterviewController
  readonly t: PropsLocale<'employment.interview'>['t']
  /** Recording whose transcription is in flight, if any. */
  readonly transcribing?: string | undefined
  readonly analyzing?: string | undefined
}

function duration(ms: number): string {
  const seconds = Math.round(ms / 1000)
  return seconds < 60 ? `${String(seconds)} s` : `${String(Math.floor(seconds / 60))} min`
}

function size(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function EntryRow({ entry, controller, t, transcribing, analyzing }: {
  readonly entry: InterviewEntry
  readonly controller: InterviewController
  readonly t: RecordingLibraryProps['t']
  readonly transcribing?: string | undefined
  readonly analyzing?: string | undefined
}) {
  const [url, setUrl] = useState<string | undefined>(undefined)
  useEffect(() => () => { if (url !== undefined) URL.revokeObjectURL(url) }, [url])
  const busy = transcribing === entry.id || analyzing === entry.id
  const player = entry.kind === 'video'
    ? <video controls autoPlay src={url} aria-label={entry.title} />
    : <audio controls autoPlay src={url} aria-label={entry.title} />
  const playback = url === undefined
    ? <Button onClick={() => { void controller.playback(entry.id).then((blob) => { if (blob !== undefined) setUrl(URL.createObjectURL(blob)) }) }}>{t('play')}</Button>
    : player
  const transcribeLabel = busy ? t('transcribing') : t('transcribe')
  const debriefLabel = analyzing === entry.id ? t('analyzing') : t('debrief')
  const transcript = entry.transcript === undefined
    ? <Button disabled={busy || transcribing !== undefined || analyzing !== undefined}
      onClick={() => { void controller.transcribe(entry.id) }}>
      {transcribeLabel}</Button>
    : <Button disabled={busy || analyzing !== undefined || transcribing !== undefined}
      onClick={() => { void controller.debrief(entry) }}>{debriefLabel}</Button>
  const transcriptSummary = entry.transcript === undefined
    ? t('transcriptMissing')
    : t('transcriptReady', { count: entry.transcript.segments.length })
  return <div className={css.row}>
    <span><strong>{entry.title}</strong>
      <small>{new Date(entry.createdAt).toLocaleString()} · {duration(entry.durationMs)} · {size(entry.bytes)}</small>
      <small>{transcriptSummary}</small></span>
    <span className={css.actions}>
      {playback}
      {transcript}
      <Button onClick={() => { void controller.remove(entry.id) }}>{t('delete')}</Button>
    </span>
  </div>
}

/**
 * Render saved recordings for the Plugins page and the Interviewing Session panel.
 * @param props - current library, shared controller and locale seat.
 */
export function RecordingLibrary({ recordings, controller, t, transcribing, analyzing }: RecordingLibraryProps) {
  if (recordings.length === 0) return <p>{t('empty')}</p>
  return <div className={css.library}>
    {recordings.map(entry => <EntryRow key={entry.id} entry={entry} controller={controller} t={t}
      transcribing={transcribing} analyzing={analyzing} />)}
  </div>
}

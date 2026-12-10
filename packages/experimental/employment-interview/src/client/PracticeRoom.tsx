/** Interviewing blank home: the studio launcher for video or voice practice. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Mode actions use the current controller. */
import { useEffect, useRef } from 'react'
import {
  Button, IconMicrophoneOutlineRegular, IconScreenshotOutlineRegular, IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import type { InterviewKind } from '../types.ts'
import { elapsed } from './RecordingControl.tsx'
import { speechLabel } from './readiness.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface PracticeRoomInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'conversation.hero.home'>
  & { matched: { readonly preset: string } }
  & PropsLocale<'employment.interview'>
  & InjectFace<PracticeRoomInjected>

const SUGGESTED: Readonly<Record<InterviewKind, readonly { readonly name: string; readonly provider: string }[]>> = {
  video: [{ name: 'Gemini Live', provider: 'Google' }, { name: 'OpenAI Realtime', provider: 'OpenAI' }],
  audio: [{ name: 'OpenAI Realtime audio', provider: 'OpenAI' }, { name: 'Gemini Live audio', provider: 'Google' }],
}

/**
 * Replace the blank home for Interviewing Sessions with the studio launcher.
 * @param props - chain result, shared controller and locale seat.
 */
export function PracticeRoom({ controller, useInterview, t }: Props) {
  const state = useInterview(value => value)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const recording = state.phase === 'recording'
  const videoCapture = recording && state.recordingKind === 'video'
  useEffect(() => {
    const element = videoRef.current
    if (element === null) return undefined
    element.srcObject = videoCapture ? controller.liveStream ?? null : null
    return () => { element.srcObject = null }
  }, [controller, videoCapture])
  const start = (kind: InterviewKind): void => {
    void controller.start(kind === 'video' ? 'Video interview' : 'Voice interview', kind)
  }
  return <section className={css.studioHero} aria-label={t('studioTitle')}>
    <header className={css.studioHeader}>
      <h1>{t('studioTitle')}</h1>
      <p>{t('studioIntro')}</p>
    </header>
    <div className={css.modeGrid}>
      <section className={css.modeCard} aria-label={t('videoMode')} data-active={state.recordingKind === 'video' || undefined}>
        <span className={css.modeIcon}><IconScreenshotOutlineRegular /></span>
        <h2>{t('videoMode')}</h2>
        <p>{t('videoModeHint')}</p>
        <div className={css.modelRow}>
          {SUGGESTED.video.map(model => <span key={model.name} className={css.modelChip} data-suggested>
            {model.name}<small>{model.provider}</small></span>)}
        </div>
        <Button disabled={state.phase !== 'idle'} onClick={() => { start('video') }}>{t('startVideo')}</Button>
      </section>
      <section className={css.modeCard} aria-label={t('voiceMode')} data-active={state.recordingKind === 'audio' || undefined}>
        <span className={css.modeIcon}><IconMicrophoneOutlineRegular /></span>
        <h2>{t('voiceMode')}</h2>
        <p>{t('voiceModeHint')}</p>
        <div className={css.modelRow}>
          {SUGGESTED.audio.map(model => <span key={model.name} className={css.modelChip} data-suggested>
            {model.name}<small>{model.provider}</small></span>)}
        </div>
        <Button disabled={state.phase !== 'idle'} onClick={() => { start('audio') }}>{t('startVoice')}</Button>
      </section>
    </div>
    <div className={css.stage}>
      {videoCapture
        ? <video ref={videoRef} className={css.preview} muted autoPlay playsInline aria-label={t('videoMode')} />
        : <div className={css.stagePlaceholder}>
          <span className={css.modeIcon}>{state.recordingKind === 'audio' ? <IconMicrophoneOutlineRegular /> : <IconScreenshotOutlineRegular />}</span>
          <p>{recording ? t('recordingLive') : t('stageIdle')}</p>
        </div>}
      <div className={css.stageControls}>
        {recording && state.startedAt !== undefined
          ? <><span className={css.timer}>{elapsed(state.startedAt, Date.now())}</span>
            <Button aria-label={t('stop')} onClick={() => { void controller.stop() }}><IconStopFillRegular /></Button></>
          : <span className={css.practiceHint}>{t('savedCount', { count: state.recordings.length })}</span>}
        <span className={css.practiceHint}>{speechLabel(state.speech, t)}</span>
      </div>
    </div>
    <p className={css.practiceHint}>{t('oneAtATime')}</p>
  </section>
}

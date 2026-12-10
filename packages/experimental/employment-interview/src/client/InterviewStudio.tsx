/** Interviewing Session surface: video/voice studio with the conversation as a sidebar. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Studio actions use current controller and model callbacks. */
import { useEffect, useMemo, useRef } from 'react'
import {
  Button, IconMicrophoneOutlineRegular, IconScreenshotOutlineRegular, IconStopFillRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import type { InterviewKind } from '../types.ts'
import { elapsed } from './RecordingControl.tsx'
import { speechLabel } from './readiness.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface InterviewStudioInjected {
  readonly controller: InterviewController
  readonly chooseModel: (provider: string, model: string) => void
  readonly hooks: {
    readonly interview: HostObservable<InterviewState>
    readonly models: HostObservable<ModelDirectoryState>
  }
}

type Props = PropsRuntime<'conversation.view'> & PropsLocale<'employment.interview'> & InjectFace<InterviewStudioInjected>

interface SuggestedModel {
  readonly provider: string
  readonly providerName: string
  readonly model: string
  readonly name: string
}

/** Flatten the provider catalog into one selectable list. */
function suggestions(models: ModelDirectoryState, mode: InterviewKind): readonly SuggestedModel[] {
  const all = models.groups.flatMap(group => group.models.map(model => ({
    provider: group.id, providerName: group.name, model: model.id, name: model.name,
    text: `${model.name} ${model.description ?? ''}`,
  })))
  const pattern = mode === 'video' ? /video|vision|multimodal|omni|realtime|live/iu : /audio|voice|realtime|live|speech/iu
  const matched = all.filter(candidate => pattern.test(candidate.text))
  return (matched.length > 0 ? matched : all).slice(0, 3)
}

/** Extract the last visible user and Assistant lines from the Chat snapshot. */
function transcript(chat: { readonly order: readonly string[]; readonly nodes: { get(key: string): unknown } }): readonly {
  readonly role: 'user' | 'assistant'
  readonly text: string
}[] {
  const result: { role: 'user' | 'assistant'; text: string }[] = []
  for (const key of chat.order) {
    const node = chat.nodes.get(key) as ChatNode | undefined
    if (node === undefined) continue
    if (node.kind === 'user') {
      const text = node.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join(' ').trim()
      if (text !== '') result.push({ role: 'user', text })
    } else if (node.kind === 'assistant-step') {
      const text = node.data.blocks.flatMap(block => block.kind === 'text' ? [block.text] : []).join(' ').trim()
      if (text !== '') result.push({ role: 'assistant', text })
    }
  }
  return result.slice(-8)
}

/**
 * Render the Interviewing studio: two capture modes, suggested models and the conversation sidebar.
 * @param props - Session view props plus the capture and model faces.
 */
export function InterviewStudio({ controller, chooseModel, useInterview, useModels, useChat, t }: Props) {
  const state = useInterview(value => value)
  const models = useModels(value => value)
  const chat = useChat(value => value)
  const messages = useMemo(() => transcript(chat), [chat])
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const recording = state.phase === 'recording'
  const videoCapture = recording && state.recordingKind === 'video'
  useEffect(() => {
    const element = videoRef.current
    if (element === null) return undefined
    element.srcObject = videoCapture ? controller.liveStream ?? null : null
    return () => { element.srcObject = null }
  }, [controller, videoCapture])
  const start = (kind: InterviewKind): void => { void controller.start(kind === 'video' ? 'Video interview' : 'Voice interview', kind) }
  const videoModels = suggestions(models, 'video')
  const voiceModels = suggestions(models, 'audio')
  const currentModel = models.current
  const selected = (candidate: SuggestedModel): boolean => currentModel !== null
    && currentModel.provider === candidate.provider && currentModel.model === candidate.model
  return <div className={css.studio}>
    <div className={css.studioMain}>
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
            {videoModels.map(candidate => <button key={`${candidate.provider}/${candidate.model}`} type="button"
              className={css.modelChip} data-selected={selected(candidate) || undefined}
              onClick={() => { chooseModel(candidate.provider, candidate.model) }}>
              {candidate.name}<small>{candidate.providerName}</small>
            </button>)}
            {videoModels.length === 0 ? <small>{t('noModels')}</small> : null}
          </div>
          <Button disabled={state.phase !== 'idle'} onClick={() => { start('video') }}>{t('startVideo')}</Button>
        </section>
        <section className={css.modeCard} aria-label={t('voiceMode')} data-active={state.recordingKind === 'audio' || undefined}>
          <span className={css.modeIcon}><IconMicrophoneOutlineRegular /></span>
          <h2>{t('voiceMode')}</h2>
          <p>{t('voiceModeHint')}</p>
          <div className={css.modelRow}>
            {voiceModels.map(candidate => <button key={`${candidate.provider}/${candidate.model}`} type="button"
              className={css.modelChip} data-selected={selected(candidate) || undefined}
              onClick={() => { chooseModel(candidate.provider, candidate.model) }}>
              {candidate.name}<small>{candidate.providerName}</small>
            </button>)}
            {voiceModels.length === 0 ? <small>{t('noModels')}</small> : null}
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
    </div>
    <aside className={css.chatRail} aria-label={t('chatRail')}>
      <header className={css.chatRailHeader}><h2>{t('chatRail')}</h2><span>{t('savedCount', { count: state.recordings.length })}</span></header>
      <div className={css.chatMessages}>
        {messages.length === 0 ? <p className={css.practiceHint}>{t('chatEmpty')}</p>
          : messages.map((message, index) => <p key={`${message.role}-${index}`} className={css.chatMessage} data-role={message.role}>{message.text}</p>)}
      </div>
      <p className={css.practiceHint}>{t('chatHint')}</p>
      <p className={css.practiceHint}>{speechLabel(state.speech, t)}</p>
    </aside>
  </div>
}

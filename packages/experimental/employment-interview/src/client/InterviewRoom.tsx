/** Meet-style interview room shared by the blank home and the active Session studio. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Room actions use the current capture and device state. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Button, IconMicrophoneOutlineRegular, IconScreenshotOutlineRegular, IconUserOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { captureFailure, type InterviewController, type InterviewState } from './controller.ts'
import type { InterviewKind } from '../types.ts'
import { elapsed } from './RecordingControl.tsx'
import css from './Interview.module.css'

/** One visible conversation turn in the studio rail. */
export interface RoomMessage {
  readonly role: 'user' | 'assistant'
  readonly text: string
}

/** Props shared by the blank-home and active-Session room surfaces. */
export interface InterviewRoomProps {
  readonly controller: InterviewController
  readonly state: InterviewState
  readonly messages?: readonly RoomMessage[] | undefined
  readonly variant: 'home' | 'session'
  readonly t: PropsLocale<'employment.interview'>['t']
}

/** Device lists for the two capture inputs. */
interface RoomDevices {
  readonly audio: readonly MediaDeviceInfo[]
  readonly video: readonly MediaDeviceInfo[]
}

/** Browser media operations, absent in tests and unsupported shells. */
function mediaDevices(): MediaDevices | undefined {
  return (navigator as Partial<Navigator>).mediaDevices
}

/** One round call control. */
function RoundControl({ label, pressed, muted, disabled, onClick, children }: {
  readonly label: string
  readonly pressed?: boolean | undefined
  readonly muted?: boolean | undefined
  readonly disabled?: boolean | undefined
  readonly onClick: () => void
  readonly children: ReactNode
}) {
  return <button
    type="button"
    className={css.roundControl}
    aria-label={label}
    aria-pressed={pressed}
    data-pressed={pressed}
    data-muted={muted}
    title={label}
    disabled={disabled}
    onClick={onClick}
  >{children}</button>
}

/**
 * Render the pre-join tile, call controls and the optional conversation rail.
 * @param props - capture controller, current state, transcript and locale seat.
 */
export function InterviewRoom({ controller, state, messages = [], variant, t }: InterviewRoomProps) {
  const [preview, setPreview] = useState<MediaStream | null>(null)
  const previewRef = useRef<MediaStream | null>(null)
  const [cameraOn, setCameraOn] = useState(false)
  const [cameraRequesting, setCameraRequesting] = useState(false)
  const [cameraFailure, setCameraFailure] = useState<'permission' | 'unavailable' | null>(null)
  const [muted, setMuted] = useState(false)
  const [audioDeviceId, setAudioDeviceId] = useState('')
  const [videoDeviceId, setVideoDeviceId] = useState('')
  const [devices, setDevices] = useState<RoomDevices>({ audio: [], video: [] })
  const videoRef = useRef<HTMLVideoElement | null>(null)

  const recording = state.phase === 'recording'
  const saving = state.phase === 'saving'
  const requesting = state.phase === 'requesting'
  const kind: InterviewKind = state.recordingKind ?? (cameraOn ? 'video' : 'audio')

  const replacePreview = useCallback((stream: MediaStream | null): void => {
    for (const track of previewRef.current?.getTracks() ?? []) track.stop()
    previewRef.current = stream
    setPreview(stream)
  }, [])

  useEffect(() => () => { for (const track of previewRef.current?.getTracks() ?? []) track.stop() }, [])

  useEffect(() => {
    const element = videoRef.current
    if (element === null) return undefined
    const live = recording && state.recordingKind === 'video' ? controller.liveStream ?? null : preview
    element.srcObject = live
    return () => { element.srcObject = null }
  }, [controller, preview, recording, state.recordingKind])

  useEffect(() => {
    const md = mediaDevices()
    if (md === undefined) return undefined
    let active = true
    const load = async (): Promise<void> => {
      try {
        const list = await md.enumerateDevices()
        if (active) setDevices({
          audio: list.filter(device => device.kind === 'audioinput'),
          video: list.filter(device => device.kind === 'videoinput'),
        })
      } catch (_error) { if (active) setDevices({ audio: [], video: [] }) }
    }
    const onChange = (): void => { void load() }
    void load()
    if (typeof md.addEventListener === 'function') md.addEventListener('devicechange', onChange)
    return () => {
      active = false
      if (typeof md.removeEventListener === 'function') md.removeEventListener('devicechange', onChange)
    }
  }, [])

  const openCamera = useCallback(async (deviceId: string): Promise<void> => {
    const md = mediaDevices()
    if (md === undefined) { setCameraFailure('unavailable'); return }
    setCameraRequesting(true)
    setCameraFailure(null)
    try {
      replacePreview(await md.getUserMedia({ video: deviceId === '' ? true : { deviceId: { exact: deviceId } } }))
      setCameraOn(true)
      const list = await md.enumerateDevices()
      setDevices({
        audio: list.filter(device => device.kind === 'audioinput'),
        video: list.filter(device => device.kind === 'videoinput'),
      })
    } catch (error) {
      setCameraOn(false)
      setCameraFailure(captureFailure(error))
    } finally { setCameraRequesting(false) }
  }, [replacePreview])

  const toggleCamera = (): void => {
    if (recording || saving || cameraRequesting) return
    if (cameraOn) {
      replacePreview(null)
      setCameraOn(false)
      setCameraFailure(null)
      return
    }
    void openCamera(videoDeviceId)
  }

  const pickCamera = (deviceId: string): void => {
    setVideoDeviceId(deviceId)
    if (cameraOn) {
      replacePreview(null)
      setCameraOn(false)
      void openCamera(deviceId)
    }
  }

  const toggleMute = (): void => {
    const next = !muted
    setMuted(next)
    for (const track of controller.liveStream?.getAudioTracks() ?? []) track.enabled = !next
  }

  const start = (override?: InterviewKind): void => {
    if (state.phase !== 'idle' || cameraRequesting) return
    const nextKind: InterviewKind = override ?? (cameraOn ? 'video' : 'audio')
    replacePreview(null)
    setCameraOn(false)
    void controller.start(nextKind === 'video' ? 'Video interview' : 'Voice interview', nextKind, {
      ...audioDeviceId === '' ? {} : { audioDeviceId },
      ...videoDeviceId === '' ? {} : { videoDeviceId },
      muted,
    })
  }

  const stop = (): void => {
    setMuted(false)
    void controller.stop()
  }

  const showVideo = recording ? state.recordingKind === 'video' && controller.liveStream !== undefined : cameraOn && preview !== null
  const placeholder = ((): { readonly title: string; readonly hint: string } => {
    if (saving) return { title: t('saving'), hint: t('recordingHint') }
    if (requesting) return { title: t('starting'), hint: '' }
    if (cameraRequesting) return { title: t('startingCamera'), hint: '' }
    if (cameraFailure !== null) return { title: t('cameraOff'), hint: t(cameraFailure === 'permission' ? 'cameraDenied' : 'cameraUnavailable') }
    if (recording) return { title: t('voiceInProgress'), hint: t('recordingHint') }
    return { title: t('cameraOff'), hint: t('cameraOffHint') }
  })()
  const startLabel = requesting ? t('starting') : cameraOn ? t('startVideo') : t('startVoice')
  const status = t(cameraOn ? 'readyVideoStatus' : 'readyVoiceStatus')

  const previewTile = <div className={css.previewTile}>
    {showVideo
      ? <video ref={videoRef} className={css.preview} muted autoPlay playsInline aria-label={t('camera')} />
      : <div className={css.previewPlaceholder}>
        <span className={css.avatar}>{recording && kind === 'audio' ? <IconMicrophoneOutlineRegular size={34} /> : <IconUserOutlineRegular size={34} />}</span>
        <strong>{placeholder.title}</strong>
        {placeholder.hint === '' ? null : <span>{placeholder.hint}</span>}
      </div>}
    <span className={css.participantName}>{t('you')}</span>
    <div className={css.tileControls}>
      <RoundControl label={muted ? t('unmute') : t('mute')} pressed={muted} muted={muted} onClick={toggleMute}>
        <IconMicrophoneOutlineRegular size={18} />
      </RoundControl>
      <RoundControl label={t('camera')} pressed={cameraOn || (recording && state.recordingKind === 'video')}
        disabled={recording || saving} onClick={toggleCamera}>
        <IconScreenshotOutlineRegular size={18} />
      </RoundControl>
    </div>
  </div>

  const deviceBar = <div className={css.deviceBar}>
    <label className={css.devicePill}>
      <IconMicrophoneOutlineRegular size={14} />
      <select aria-label={t('microphone')} value={audioDeviceId} onChange={(event) => { setAudioDeviceId(event.target.value) }}>
        <option value="">{t('defaultDevice')}</option>
        {devices.audio.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label === '' ? `${t('microphone')} ${String(index + 1)}` : device.label}
        </option>)}
      </select>
    </label>
    <label className={css.devicePill}>
      <IconScreenshotOutlineRegular size={14} />
      <select aria-label={t('camera')} value={videoDeviceId} onChange={(event) => { pickCamera(event.target.value) }}>
        <option value="">{t('defaultDevice')}</option>
        {devices.video.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label === '' ? `${t('camera')} ${String(index + 1)}` : device.label}
        </option>)}
      </select>
    </label>
  </div>

  const warnings = <>
    {muted ? <p className={css.joinWarning}>{t('mutedHint')}</p> : null}
    {cameraFailure !== null
      ? <p className={css.joinWarning}>{t(cameraFailure === 'permission' ? 'cameraDenied' : 'cameraUnavailable')}</p>
      : null}
  </>

  if (variant === 'home') {
    return <div className={css.meetRoom}>
      <div className={css.meetLeft}>{previewTile}{deviceBar}</div>
      <aside className={css.joinPanel}>
        <h2>{t('readyTitle')}</h2>
        <p className={css.joinStatus}>{status}</p>
        {cameraOn ? <p className={css.joinCost}>{t('videoCost')}</p> : null}
        {warnings}
        <Button variant="primary" className={css.joinButton} disabled={requesting || cameraRequesting}
          onClick={() => { start() }}>
          {startLabel}
        </Button>
        <Button variant="outline" className={css.joinSecondary} disabled={requesting || cameraRequesting}
          onClick={cameraOn ? () => { start('audio') } : toggleCamera}>
          {cameraOn ? t('startVoiceOnly') : t('turnOnCamera')}
        </Button>
        <p className={css.joinFootnote}>{t('recordingHint')}</p>
      </aside>
    </div>
  }

  return <div className={css.studio}>
    <div className={css.studioMain}>
      {previewTile}
      {deviceBar}
      {recording || saving
        ? <div className={css.callBar}>
          <div>
            <strong>{t(kind === 'video' ? 'videoMode' : 'voiceMode')}</strong>
            <span>{saving ? t('saving') : `${elapsed(state.startedAt, Date.now())} · ${t('recordingLive')}`}</span>
          </div>
          <Button variant="outline" disabled={saving} onClick={stop}>{t('stop')}</Button>
        </div>
        : <div className={css.callBar}>
          <div>
            <strong>{t(cameraOn ? 'videoMode' : 'voiceMode')}</strong>
            <span>{status}</span>
          </div>
          <Button variant="primary" disabled={requesting || cameraRequesting} onClick={() => { start() }}>
            {startLabel}
          </Button>
        </div>}
    </div>
    <aside className={css.chatRail} aria-label={t('chatRail')}>
      <header className={css.chatRailHeader}><h2>{t('chatRail')}</h2><span>{t('savedCount', { count: state.recordings.length })}</span></header>
      <div className={css.chatMessages}>
        {messages.length === 0 ? <p className={css.practiceHint}>{t('chatEmpty')}</p>
          : messages.map((message, index) => <p key={`${message.role}-${String(index)}`} className={css.chatMessage} data-role={message.role}>{message.text}</p>)}
      </div>
      <p className={css.practiceHint}>{t('chatHint')}</p>
    </aside>
  </div>
}

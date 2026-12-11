/** Meet-style interview room shared by the blank home and the active Session studio. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Room actions use the current capture and device state. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import {
  Button, IconAppsAddOutlineRegular, IconChevronDownOutlineRegular, IconEllipsisOutlineRegular,
  IconMicrophoneOutlineRegular, IconPlusOutlineRegular, IconSpeakerOutlineRegular, IconUserOutlineRegular,
  IconUsersOutlineRegular,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { captureFailure, type InterviewController, type InterviewState } from './controller.ts'
import type { InterviewKind } from '../types.ts'
import { InterviewerPicker, type InterviewerChoice } from './InterviewerPicker.tsx'
import { STAGE_LABEL_KEYS } from './interviewers.ts'
import { CameraMark, MeetMark } from './RoomIcons.tsx'
import { elapsed } from './RecordingControl.tsx'
import roomTemplate from './assets/interview-room.svg'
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

/** Device lists for the capture inputs and the output picker. */
interface RoomDevices {
  readonly audio: readonly MediaDeviceInfo[]
  readonly video: readonly MediaDeviceInfo[]
  readonly output: readonly MediaDeviceInfo[]
}

/** Background shown behind a camera-off tile. */
type RoomBackground = 'room' | 'soft' | 'grid' | 'none'

/** Background choices in display order. */
const BACKGROUNDS: readonly RoomBackground[] = ['room', 'soft', 'grid', 'none']

/** Locale key for each background choice. */
const BACKGROUND_LABELS: Readonly<Record<RoomBackground,
  'backgroundRoom' | 'backgroundNone' | 'backgroundSoft' | 'backgroundGrid'>> = {
  room: 'backgroundRoom', none: 'backgroundNone', soft: 'backgroundSoft', grid: 'backgroundGrid',
}

/** Locale key for each interviewer role. */
const ROLE_LABELS = {
  hiringManager: 'interviewerHiringManager', technicalLead: 'interviewerTechnicalLead', recruiter: 'interviewerRecruiter',
} as const

/** Read the selectable devices from the browser. */
async function readDevices(md: MediaDevices): Promise<RoomDevices> {
  const list = await md.enumerateDevices()
  return {
    audio: list.filter(device => device.kind === 'audioinput'),
    video: list.filter(device => device.kind === 'videoinput'),
    output: list.filter(device => device.kind === 'audiooutput'),
  }
}

/** Browser media operations, absent in tests and unsupported shells. */
function mediaDevices(): MediaDevices | undefined {
  return (navigator as Partial<Navigator>).mediaDevices
}

/** Trim the browser's default-device prefix and technical suffix for a device pill. */
function deviceLabel(label: string): string {
  return label.replace(/^Default - /, '').replace(/\s+\([^)]*\)$/, '')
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
  const [speakerDeviceId, setSpeakerDeviceId] = useState('')
  const [background, setBackground] = useState<RoomBackground>('room')
  const [choice, setChoice] = useState<InterviewerChoice | undefined>(undefined)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [devices, setDevices] = useState<RoomDevices>({ audio: [], video: [], output: [] })
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const autoPreviewStarted = useRef(false)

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

  const refreshDevices = useCallback((): void => {
    const md = mediaDevices()
    if (md === undefined) return
    void readDevices(md).then(setDevices).catch(() => { setDevices({ audio: [], video: [], output: [] }) })
  }, [])

  useEffect(() => {
    const md = mediaDevices()
    if (md === undefined) return undefined
    let active = true
    const load = async (): Promise<void> => {
      try {
        const next = await readDevices(md)
        if (active) setDevices(next)
      } catch (_error) { if (active) setDevices({ audio: [], video: [], output: [] }) }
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
      setDevices(await readDevices(md))
    } catch (error) {
      setCameraOn(false)
      setCameraFailure(captureFailure(error))
    } finally { setCameraRequesting(false) }
  }, [replacePreview])

  useEffect(() => {
    if (autoPreviewStarted.current || state.phase !== 'idle') return
    autoPreviewStarted.current = true
    void openCamera('')
  }, [openCamera, state.phase])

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

  const cycleBackground = (): void => {
    setBackground(current => current === 'none' ? 'soft' : current === 'soft' ? 'grid' : 'none')
  }

  const start = (override?: InterviewKind): void => {
    if (state.phase !== 'idle' || cameraRequesting) return
    const nextKind: InterviewKind = override ?? (cameraOn ? 'video' : 'audio')
    const modeTitle = nextKind === 'video' ? 'Video interview' : 'Voice interview'
    const title = choice === undefined
      ? modeTitle
      : choice.job === undefined
        ? `${choice.interviewer.name} · ${modeTitle}`
        : `${choice.interviewer.name} · ${choice.job.role} at ${choice.job.company}`
    replacePreview(null)
    setCameraOn(false)
    void controller.start(title, nextKind, {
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

  const previewTile = <div className={css.previewTile} data-background={background}
    style={background === 'room' ? { backgroundImage: `url(${roomTemplate})` } : undefined}>
    {showVideo
      ? <video ref={videoRef} className={css.preview} muted autoPlay playsInline aria-label={t('camera')} />
      : <div className={css.previewPlaceholder}>
        <span className={css.avatar}>
          <span className={css.avatarCore}>{recording && kind === 'audio' ? <IconMicrophoneOutlineRegular size={34} /> : <IconUserOutlineRegular size={34} />}</span>
        </span>
        <strong>{placeholder.title}</strong>
        {placeholder.hint === '' ? null : <span>{placeholder.hint}</span>}
        {cameraFailure === null ? null : <button type="button" className={css.retryCamera}
          onClick={() => { void openCamera(videoDeviceId) }}>{t('tryCamera')}</button>}
      </div>}
    <span className={css.participantName}>{t('you')}</span>
    <details className={css.tileMenu}>
      <summary aria-label={t('more')} title={t('more')}><IconEllipsisOutlineRegular size={18} /></summary>
      <div className={css.menuList}>
        <button type="button" onClick={toggleCamera}>{cameraOn ? t('turnOffCamera') : t('turnOnCamera')}</button>
        <button type="button" onClick={refreshDevices}>{t('reloadDevices')}</button>
      </div>
    </details>
    <button type="button" className={css.tileAddInterviewer} aria-label={t('addInterviewer')} title={t('addInterviewer')}
      onClick={() => { setPickerOpen(true) }}>
      <IconUsersOutlineRegular size={18} />
    </button>
    <div className={css.tileControls}>
      <RoundControl label={muted ? t('unmute') : t('mute')} pressed={muted} muted={muted} onClick={toggleMute}>
        <IconMicrophoneOutlineRegular size={20} />
      </RoundControl>
      <RoundControl label={t('camera')} pressed={cameraOn || (recording && state.recordingKind === 'video')}
        muted={!cameraOn && !recording} disabled={recording || saving} onClick={toggleCamera}>
        <CameraMark size={20} />
      </RoundControl>
      <RoundControl label={t('backgrounds')} onClick={cycleBackground}>
        <IconAppsAddOutlineRegular size={20} />
      </RoundControl>
    </div>
  </div>

  const deviceBar = <div className={css.deviceBar}>
    <label className={css.devicePill}>
      <IconMicrophoneOutlineRegular size={14} />
      <select aria-label={t('microphone')} value={audioDeviceId} onChange={(event) => { setAudioDeviceId(event.target.value) }}>
        <option value="">{devices.audio[0]?.label === undefined || devices.audio[0].label === '' ? t('defaultDevice') : deviceLabel(devices.audio[0].label)}</option>
        {devices.audio.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label === '' ? `${t('microphone')} ${String(index + 1)}` : deviceLabel(device.label)}
        </option>)}
      </select>
      <IconChevronDownOutlineRegular size={12} />
    </label>
    <label className={css.devicePill}>
      <IconSpeakerOutlineRegular size={14} />
      <select aria-label={t('speaker')} value={speakerDeviceId} onChange={(event) => { setSpeakerDeviceId(event.target.value) }}>
        <option value="">{devices.output[0]?.label === undefined || devices.output[0].label === '' ? t('defaultDevice') : deviceLabel(devices.output[0].label)}</option>
        {devices.output.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label === '' ? `${t('speaker')} ${String(index + 1)}` : deviceLabel(device.label)}
        </option>)}
      </select>
      <IconChevronDownOutlineRegular size={12} />
    </label>
    <label className={css.devicePill}>
      <CameraMark size={14} />
      <select aria-label={t('camera')} value={videoDeviceId} onChange={(event) => { pickCamera(event.target.value) }}>
        <option value="">{devices.video[0]?.label === undefined || devices.video[0].label === '' ? t('defaultDevice') : deviceLabel(devices.video[0].label)}</option>
        {devices.video.map((device, index) => <option key={device.deviceId} value={device.deviceId}>
          {device.label === '' ? `${t('camera')} ${String(index + 1)}` : deviceLabel(device.label)}
        </option>)}
      </select>
      <IconChevronDownOutlineRegular size={12} />
    </label>
    <details className={css.deviceMenu}>
      <summary><IconAppsAddOutlineRegular size={14} />{t('backgrounds')}<IconChevronDownOutlineRegular size={12} /></summary>
      <div className={css.menuList}>
        {BACKGROUNDS.map(value => <button key={value} type="button"
          data-active={background === value || undefined}
          onClick={() => { setBackground(value) }}>
          {t(BACKGROUND_LABELS[value])}
        </button>)}
      </div>
    </details>
  </div>

  const warnings = <>
    {muted ? <p className={css.joinWarning}>{t('mutedHint')}</p> : null}
  </>

  if (variant === 'home') {
    return <div className={css.meetRoom}>
      <header className={css.meetHeader}>
        <MeetMark size={32} />
        <span className={css.meetWordmark}>{t('brand')}</span>
      </header>
      <div className={css.meetBody}>
        <div className={css.meetLeft}>
          {previewTile}
          {deviceBar}
        </div>
        <aside className={css.joinPanel}>
          <h2>{t('readyTitle')}</h2>
          {choice === undefined
            ? <>
              <p className={css.joinStatus}>{t('readyNoOne')}</p>
              <button type="button" className={css.addInterviewer} onClick={() => { setPickerOpen(true) }}>
                <IconPlusOutlineRegular size={14} />{t('addInterviewer')}
              </button>
            </>
            : <>
              <div className={css.participantRow}>
                <img className={css.participantAvatar} src={choice.interviewer.avatar} alt="" />
                <span className={css.participantMeta}>
                  <strong>{choice.interviewer.name}</strong>
                  <span>{t(ROLE_LABELS[choice.interviewer.role])} · {t(choice.interviewer.medium === 'video' ? 'agentVideo' : 'agentVoice')}</span>
                </span>
                <span className={css.participantState}>{t('inTheMeeting')}</span>
              </div>
              <div className={css.applicationCard}>
                <span className={css.applicationLabel}>
                  {choice.job === undefined ? t('noApplication') : t('linkedApplication')}
                </span>
                {choice.job === undefined ? null : <span className={css.applicationBody}>
                  <strong>{choice.job.role}</strong>
                  <span>{choice.job.company} · {t(STAGE_LABEL_KEYS[choice.job.stage])}</span>
                </span>}
                <span className={css.applicationActions}>
                  <button type="button" onClick={() => { setPickerOpen(true) }}>{t('changeInterviewer')}</button>
                  <button type="button" onClick={() => { setChoice(undefined) }}>{t('removeInterviewer')}</button>
                </span>
              </div>
            </>}
          {warnings}
          <button type="button" className={css.joinButton} disabled={requesting || cameraRequesting}
            onClick={() => { start() }}>
            {t('joinNow')}
          </button>
        </aside>
      </div>
      <p className={css.pageFootnote}>{t('recordingHint')}</p>
      <InterviewerPicker open={pickerOpen} selected={choice} t={t}
        onClose={() => { setPickerOpen(false) }}
        onConfirm={(next) => { setChoice(next); setPickerOpen(false) }} />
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
            <span>{t('readyNoOne')}</span>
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

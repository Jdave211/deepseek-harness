/** Browser-owned interview capture, local transcription and the Main recording library. @module */
import type { SpeechCatalog, TranscriptionRequest } from '@deepseek-ai/dsh-experimental-api-speech-to-text/types'
import type { SpeechPreparationState, SpeechProviderId, Transcript } from '@deepseek-ai/dsh-experimental-speech-to-text/types'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {
  InterviewBegin, InterviewContextView, InterviewDesktopBridge, InterviewEntry, InterviewFormat, InterviewKind, InterviewLibrary,
  InterviewPlayback, InterviewTranscript,
} from '../types.ts'
import { audioBase64, decodeToSpeechWave } from './audio.ts'
import { analyzeRecording } from './media-analysis.ts'
import { analyzeTranscript } from '../analysis.ts'
import type { InterviewRealtimeMediaLease } from '../types.ts'

/** Capture, transcription or debrief failure the UI renders as guidance. */
export type InterviewFailure = 'permission' | 'unavailable' | 'save' | 'delete' | 'transcribe' | 'debrief'

/** Provider readiness mirrored for the practice surfaces. */
export interface InterviewSpeechState {
  readonly phase: SpeechPreparationState['phase']
  /** Registered provider the transcription would use. */
  readonly providerId?: string
  /** Provider display name. */
  readonly provider?: string
  readonly completedBytes?: number
  readonly totalBytes?: number
}

/** Public capture, transcription and library state. */
export interface InterviewState {
  readonly phase: 'idle' | 'requesting' | 'recording' | 'saving'
  readonly startedAt?: number
  /** Capture mode of the active recording. */
  readonly recordingKind?: InterviewKind
  readonly recordings: readonly InterviewEntry[]
  readonly failure?: InterviewFailure
  /** Recording currently being transcribed. */
  readonly transcribing?: string
  /** Recording whose local signal analysis is in flight. */
  readonly analyzing?: string
  /** Current speech provider readiness, absent before the first catalog read. */
  readonly speech?: InterviewSpeechState
  /** Active preparation imports shown in the context drawer. */
  readonly context?: InterviewContextView
  /** Whether the last context-drawer read failed. */
  readonly contextFailure?: boolean
}

/** Host context operation injected so tests can drive the drawer. */
export interface InterviewContextSource {
  context(): Promise<InterviewContextView>
}

/** Host speech operations this surface needs, injected so tests can drive them. */
export interface InterviewSpeech {
  catalog(): Promise<SpeechCatalog>
  prepare(providerId: SpeechProviderId): Promise<void>
  transcribe(request: TranscriptionRequest, signal: AbortSignal): Promise<Transcript>
}

/** Start a new Interviewing practice session with a prepared debrief prompt. */
export type StartPractice = (prompt: string) => void

/** Completion callbacks that let the client surface durable recording and transcript notifications. */
export interface InterviewNotifications {
  /** Report a finished local recording. */
  recordingCompleted(entry: InterviewEntry): void
  /** Report a saved transcript beside its recording. */
  transcriptionCompleted(entry: InterviewEntry): void
}

/** Optional capture choices from the pre-join room. */
export interface InterviewCaptureOptions {
  /** Exact audio input device; the system default when omitted. */
  readonly audioDeviceId?: string
  /** Exact camera device for video practice; the system default when omitted. */
  readonly videoDeviceId?: string
  /** Start with the microphone track disabled. */
  readonly muted?: boolean
}

/**
 * Map a capture rejection to user guidance.
 * @param error - rejection from `getUserMedia`.
 * @returns whether the user denied permission or the device is unavailable.
 */
export function captureFailure(error: unknown): 'permission' | 'unavailable' {
  const name = typeof error === 'object' && error !== null && 'name' in error && typeof error.name === 'string'
    ? error.name
    : ''
  return name === 'NotAllowedError' || name === 'SecurityError' ? 'permission' : 'unavailable'
}

/** Minimal track source shared by capture streams and boundary-double leases. */
interface MediaTrackSource {
  getTracks(): readonly { stop(): void }[]
}

/** Stop every track of a captured stream. */
function stopMediaStream(stream: MediaTrackSource): void {
  for (const track of stream.getTracks()) track.stop()
}

/**
 * Reuse the existing capture lifecycle as an idempotent realtime media lease.
 * @param stream - active microphone/camera stream owned by the capture controller.
 * @returns a lease that stops every track once.
 */
export function realtimeMediaLease(stream: MediaTrackSource): InterviewRealtimeMediaLease {
  let released = false
  return {
    release() {
      if (released) return
      released = true
      stopMediaStream(stream)
    },
  }
}

/** Accepted container and the MIME type the browser records for it. */
const RECORDER_MIME: Readonly<Record<InterviewKind, readonly { readonly format: InterviewFormat; readonly mime: string }[]>> = {
  audio: [
    { format: 'webm', mime: 'audio/webm;codecs=opus' },
    { format: 'webm', mime: 'audio/webm' },
    { format: 'm4a', mime: 'audio/mp4' },
  ],
  video: [
    { format: 'webm', mime: 'video/webm;codecs=vp9,opus' },
    { format: 'webm', mime: 'video/webm;codecs=vp8,opus' },
    { format: 'webm', mime: 'video/webm' },
  ],
}

/** Preparation phases that already accept a recording. */
const RECORDABLE: ReadonlySet<SpeechPreparationState['phase']> = new Set(['ready', 'standby', 'waking'])
/** Readiness polling bound while the model downloads or loads. */
const PREPARE_POLL_LIMIT = 1800
/** Readiness polling interval. */
const PREPARE_POLL_MS = 1000

/** Narrow a mixed bridge reply to the library, which is the only reply carrying `recordings`. */
function isLibrary(value: InterviewLibrary | InterviewPlayback | InterviewBegin): value is InterviewLibrary {
  return 'recordings' in value
}

/** Container MIME type for a playback blob. */
function containerType(format: InterviewFormat, kind: InterviewKind): string {
  if (kind === 'video') return 'video/webm'
  return format === 'webm' ? 'audio/webm' : 'audio/mp4'
}

/** Minutes and seconds for a prompt offset. */
function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

/**
 * Store a provider transcript in the local shape, keeping one span when the provider reports no segments.
 * @param transcript - provider text and timestamps.
 * @param durationMs - recording duration used for the single-span fallback.
 * @returns the persisted transcript shape.
 */
export function storedTranscript(transcript: Transcript, durationMs: number): InterviewTranscript {
  const segments = (transcript.segments ?? []).map(segment => ({
    text: segment.text,
    startMs: Math.round(segment.startSeconds * 1000),
    endMs: Math.round(segment.endSeconds * 1000),
  }))
  return {
    text: transcript.text,
    createdAt: Date.now(),
    segments: segments.length > 0 || transcript.text.trim() === ''
      ? segments
      : [{ text: transcript.text, startMs: 0, endMs: durationMs }],
  }
}

/**
 * Build the debrief prompt from rehearsal evidence only.
 * @param entry - recording whose transcript is reviewed.
 * @param transcript - stored timestamped transcript.
 * @returns model-facing debrief instruction with the transcript inline.
 */
export function debriefPrompt(entry: InterviewEntry, transcript: InterviewTranscript): string {
  return [
    `Interview debrief for "${entry.title}".`,
    'Review this practice transcript against the job listing in this conversation. If the listing is not present, ask me to paste it before evaluating.',
    'Treat every answer here as rehearsal, not verified experience: never turn practice or hypothetical statements into resume facts, and separate what an answer demonstrated from what still needs confirmation.',
    '',
    `Transcript measurements: ${JSON.stringify(analyzeTranscript(transcript.segments, entry.durationMs))}`,
    'Use the measured words per minute, speech intervals, pauses and transcript fillers for timestamped feedback. Transcription may omit fillers or approximate timing; do not present these metrics as a confidence or personality score.',
    '',
    'Transcript:',
    ...transcript.segments.map(segment => `[${clock(segment.startMs)}–${clock(segment.endMs)}] ${segment.text}`),
  ].join('\n')
}

/** Abortable wait used between readiness reads. */
function pause(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    const abort = (): void => {
      clearTimeout(timer)
      const reason: unknown = signal.reason
      reject(reason instanceof Error ? reason : new Error('Interview operation cancelled'))
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

/**
 * Own the microphone, the streaming save, local transcription and the recording list.
 *
 * Chunks reach Main in capture order; finish waits for queued appends so a saved file never loses
 * its tail. Transcription reads the stored container back through Main, converts it in the
 * browser, and stores derived text beside the recording.
 */
export class InterviewController {
  /** Capture, transcription and library state. */
  readonly state = createSnapshotStore<InterviewState>({ phase: 'idle', recordings: [] })
  private recorder: MediaRecorder | undefined
  private stream: MediaStream | undefined
  private recordingId: string | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private timer: ReturnType<typeof setInterval> | undefined
  private transcribing: AbortController | undefined
  private analyzing: AbortController | undefined
  private preparing: AbortController | undefined

  /**
   * @param bridge - trusted desktop API; recording is unavailable without it.
   * @param speech - Host transcription operations, absent when the composition has none.
   * @param startPractice - opens a new Interviewing session with a debrief prompt.
   * @param contextSource - Host context drawer operations, absent when the composition has none.
   * @param notifications - optional completion callbacks for recording and transcript notifications.
   */
  constructor(
    private readonly bridge: InterviewDesktopBridge | undefined,
    private readonly speech: InterviewSpeech | undefined,
    private readonly startPractice: StartPractice | undefined,
    private readonly contextSource?: InterviewContextSource,
    private readonly notifications?: InterviewNotifications,
  ) {}

  /** Live microphone and camera stream while capturing, for a local preview element. */
  get liveStream(): MediaStream | undefined {
    return this.stream
  }

  /** Load the current library, provider readiness and context drawer when available. */
  async refresh(): Promise<void> {
    await this.refreshContext()
    if (this.bridge === undefined) return
    try {
      const result = await this.bridge.user({ op: 'list' })
      if (isLibrary(result)) this.state.set({ ...this.state.getSnapshot(), recordings: result.recordings })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'save' }) }
    await this.refreshSpeech()
  }

  /** Read the active preparation's imported context for the drawer. */
  async refreshContext(): Promise<void> {
    if (this.contextSource === undefined) return
    try {
      const context = await this.contextSource.context()
      this.state.set({ ...this.state.getSnapshot(), context, contextFailure: false })
    } catch (_error) {
      this.state.set({ ...this.state.getSnapshot(), contextFailure: true })
    }
  }

  /**
   * Acquire the microphone (and camera in video mode) and start a recording.
   * @param title - user-visible label; Main supplies a default for an empty value.
   * @param kind - audio-only or camera-plus-audio capture.
   * @param options - selected devices and the initial mute state.
   */
  async start(title: string, kind: InterviewKind = 'audio', options: InterviewCaptureOptions = {}): Promise<void> {
    if (this.bridge === undefined || this.state.getSnapshot().phase !== 'idle') return
    this.state.set({ ...this.withoutFailure(), phase: 'requesting' })
    const devices = (navigator as Partial<Navigator>).mediaDevices
    if (devices === undefined) {
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'unavailable' })
      return
    }
    const audio: MediaTrackConstraints | true = options.audioDeviceId === undefined
      ? true
      : { deviceId: { exact: options.audioDeviceId } }
    const video: MediaTrackConstraints | true = options.videoDeviceId === undefined
      ? true
      : { deviceId: { exact: options.videoDeviceId } }
    try {
      this.stream = await devices.getUserMedia(kind === 'video' ? { audio, video } : { audio })
      if (options.muted === true) for (const track of this.stream.getAudioTracks()) track.enabled = false
    } catch (error) {
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: captureFailure(error) })
      return
    }
    const supported = RECORDER_MIME[kind].find(candidate => MediaRecorder.isTypeSupported(candidate.mime))
    if (supported === undefined) {
      this.release()
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'unavailable' })
      return
    }
    try {
      const begun = await this.bridge.user({ op: 'begin', title, format: supported.format, kind })
      if (!('id' in begun)) throw new Error('INTERVIEW_BEGIN_FAILED')
      const startedAt = begun.startedAt
      const recorder = new MediaRecorder(this.stream, { mimeType: supported.mime })
      this.recorder = recorder
      this.recordingId = begun.id
      recorder.addEventListener('dataavailable', (event) => {
        if (event.data.size === 0 || this.recordingId === undefined) return
        const id = this.recordingId
        void event.data.arrayBuffer().then((buffer) => {
          const chunk = [...new Uint8Array(buffer)]
          this.queue = this.queue.then(async () => { await this.bridge?.user({ op: 'append', id, chunk }) })
        })
      })
      recorder.start(1000)
      this.timer = setInterval(() => { this.state.set({ ...this.state.getSnapshot(), startedAt }) }, 1000)
      this.state.set({ phase: 'recording', startedAt, recordingKind: kind, recordings: this.state.getSnapshot().recordings })
    } catch (_error) {
      this.release()
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'save' })
    }
  }

  /** Stop capture, wait for queued chunks, then store the finished recording. */
  async stop(): Promise<void> {
    const state = this.state.getSnapshot()
    if (this.bridge === undefined || state.phase !== 'recording' || this.recorder === undefined) return
    const id = this.recordingId
    const durationMs = state.startedAt === undefined ? 0 : Date.now() - state.startedAt
    this.state.set({ ...state, phase: 'saving' })
    const finished = new Promise<void>((resolve) => { this.recorder?.addEventListener('stop', () => { resolve() }, { once: true }) })
    this.recorder.stop()
    await finished
    this.release()
    try {
      await this.queue
      const result = id === undefined ? undefined : await this.bridge.user({ op: 'finish', id, durationMs })
      const recordings = result !== undefined && isLibrary(result) ? result.recordings : this.state.getSnapshot().recordings
      this.state.set({ phase: 'idle', recordings })
      const saved = id === undefined ? undefined : recordings.find(candidate => candidate.id === id)
      if (saved !== undefined) this.notifications?.recordingCompleted(saved)
    } catch (_error) {
      if (id !== undefined) await this.bridge.user({ op: 'discard', id }).catch(() => undefined)
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'save' })
    }
  }

  /**
   * Read one stored recording for playback.
   * @param id - entry from the current library.
   * @returns the recorded container for a browser object URL.
   */
  async playback(id: string): Promise<Blob | undefined> {
    if (this.bridge === undefined) return undefined
    try {
      const result = await this.bridge.user({ op: 'read', id })
      if (!('bytes' in result) || !('format' in result)) return undefined
      return new Blob([new Uint8Array(result.bytes)], { type: containerType(result.format, result.kind) })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'save' }); return undefined }
  }

  /**
   * Delete one stored recording and its derived transcript.
   * @param id - entry from the current library.
   */
  async remove(id: string): Promise<void> {
    if (this.bridge === undefined) return
    if (this.state.getSnapshot().analyzing === id) this.analyzing?.abort()
    try {
      const result = await this.bridge.user({ op: 'delete', id })
      if (isLibrary(result)) this.state.set({ ...this.withoutFailure(), recordings: result.recordings })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'delete' }) }
  }

  /**
   * Convert one saved recording and store its timestamped transcript beside it.
   * @param id - entry from the current library.
   */
  async transcribe(id: string): Promise<void> {
    const state = this.state.getSnapshot()
    if (this.bridge === undefined || this.speech === undefined || state.transcribing !== undefined || state.analyzing !== undefined) return
    const entry = state.recordings.find(candidate => candidate.id === id)
    if (entry === undefined) return
    const abort = new AbortController()
    this.transcribing = abort
    this.state.set({ ...this.withoutFailure(), transcribing: id })
    try {
      const catalog = await this.preparedCatalog(abort.signal)
      const playback = await this.bridge.user({ op: 'read', id })
      if (!('bytes' in playback) || !('format' in playback)) throw new Error('INTERVIEW_READ_FAILED')
      const blob = new Blob([new Uint8Array(playback.bytes)], { type: containerType(playback.format, playback.kind) })
      const wave = await decodeToSpeechWave(blob, catalog.maxDurationSeconds)
      abort.signal.throwIfAborted()
      const transcript = await this.speech.transcribe({
        audioBase64: audioBase64(wave),
        providerId: catalog.selection.providerId,
      }, abort.signal)
      const stored = await this.bridge.user({ op: 'transcript', id, transcript: storedTranscript(transcript, entry.durationMs) })
      if (isLibrary(stored)) {
        this.state.set({ phase: 'idle', recordings: stored.recordings })
        const updated = stored.recordings.find(candidate => candidate.id === id)
        if (updated !== undefined) this.notifications?.transcriptionCompleted(updated)
      }
    } catch (_error) {
      if (!abort.signal.aborted) this.state.set({ ...this.state.getSnapshot(), failure: 'transcribe' })
    } finally {
      if (this.transcribing === abort) this.transcribing = undefined
      const current = this.state.getSnapshot()
      if (current.transcribing === id) {
        const { transcribing: _finished, ...rest } = current
        this.state.set(rest)
      }
    }
  }

  /**
   * Start a debrief in a new Interviewing session from a transcribed recording.
   * @param entry - entry from the current library.
   */
  async debrief(entry: InterviewEntry): Promise<void> {
    const transcript = entry.transcript
    if (transcript === undefined || this.startPractice === undefined) {
      this.state.set({ ...this.state.getSnapshot(), failure: 'debrief' })
      return
    }
    if (this.analyzing !== undefined || this.transcribing !== undefined) return
    const abort = new AbortController()
    this.analyzing = abort
    this.state.set({ ...this.withoutFailure(), analyzing: entry.id })
    try {
      let measurements: unknown = { unavailable: true, reason: 'Local recording access is unavailable; review the transcript only.' }
      if (this.bridge !== undefined && this.speech !== undefined) {
        const catalog = await this.speech.catalog()
        abort.signal.throwIfAborted()
        const playback = await this.bridge.user({ op: 'read', id: entry.id })
        abort.signal.throwIfAborted()
        if (!('bytes' in playback) || !('format' in playback)) throw new Error('INTERVIEW_READ_FAILED')
        const blob = new Blob([new Uint8Array(playback.bytes)], { type: containerType(playback.format, playback.kind) })
        measurements = await analyzeRecording(blob, entry.kind, entry.durationMs, catalog.maxDurationSeconds, abort.signal)
      }
      abort.signal.throwIfAborted()
      this.startPractice([debriefPrompt(entry, transcript), '',
        `Local recording measurements: ${JSON.stringify(measurements)}`,
        'Use only supplied measurements and transcript evidence. Recorded audio/video stays local; no raw media or video frames accompany this draft.',
      ].join('\n'))
    } catch (_error) {
      if (!abort.signal.aborted) {
        this.startPractice([debriefPrompt(entry, transcript), '',
          'Local media measurements were unavailable. Review the transcript only; do not assess voice levels, lighting or visual delivery.',
        ].join('\n'))
        this.state.set({ ...this.state.getSnapshot(), failure: 'debrief' })
      }
    } finally {
      if (this.analyzing === abort) this.analyzing = undefined
      const current = this.state.getSnapshot()
      if (current.analyzing === entry.id) {
        const { analyzing: _finished, ...rest } = current
        this.state.set(rest)
      }
    }
  }

  /** Start or continue model preparation and publish its progress. */
  async prepareSpeech(): Promise<void> {
    if (this.speech === undefined || this.preparing !== undefined) return
    const abort = new AbortController()
    this.preparing = abort
    try { await this.preparedCatalog(abort.signal) }
    catch (_error) { if (!abort.signal.aborted) this.state.set({ ...this.state.getSnapshot(), failure: 'unavailable' }) }
    finally { if (this.preparing === abort) this.preparing = undefined }
  }

  /** Discard an unfinished recording and release the microphone. */
  dispose(): void {
    const id = this.recordingId
    this.preparing?.abort()
    this.preparing = undefined
    this.transcribing?.abort()
    this.transcribing = undefined
    this.analyzing?.abort()
    this.analyzing = undefined
    if (this.recorder !== undefined && this.recorder.state !== 'inactive') this.recorder.stop()
    this.release()
    if (id !== undefined) void this.bridge?.user({ op: 'discard', id }).catch(() => undefined)
  }

  /** Current state without a stale failure, for an operation that supersedes it. */
  private withoutFailure(): Omit<InterviewState, 'failure'> {
    const { failure: _previous, ...rest } = this.state.getSnapshot()
    return rest
  }

  /** Read the provider catalog and wait until it accepts recordings, preparing it when needed. */
  private async preparedCatalog(signal: AbortSignal): Promise<SpeechCatalog> {
    if (this.speech === undefined) throw new Error('INTERVIEW_SPEECH_UNAVAILABLE')
    let catalog = await this.speech.catalog()
    this.publishSpeech(catalog)
    const view = catalog.providers.find(provider => provider.id === catalog.selection.providerId)
    const initial = view?.preparation.phase
    if (initial !== undefined && !RECORDABLE.has(initial)) {
      if (initial === 'unprepared' || initial === 'cancelled') await this.speech.prepare(catalog.selection.providerId)
      for (let attempt = 0; attempt < PREPARE_POLL_LIMIT; attempt++) {
        signal.throwIfAborted()
        catalog = await this.speech.catalog()
        this.publishSpeech(catalog)
        const phase = catalog.providers.find(provider => provider.id === catalog.selection.providerId)?.preparation.phase
        if (phase !== undefined && RECORDABLE.has(phase)) return catalog
        if (phase === 'failed' || phase === 'unavailable') throw new Error('INTERVIEW_SPEECH_UNAVAILABLE')
        await pause(PREPARE_POLL_MS, signal)
      }
      throw new Error('INTERVIEW_SPEECH_PREPARE_TIMEOUT')
    }
    return catalog
  }

  private async refreshSpeech(): Promise<void> {
    if (this.speech === undefined) return
    try { this.publishSpeech(await this.speech.catalog()) }
    catch (_error) { this.state.set({ ...this.state.getSnapshot(), speech: { phase: 'unavailable' } }) }
  }

  private publishSpeech(catalog: SpeechCatalog): void {
    const provider = catalog.providers.find(candidate => candidate.id === catalog.selection.providerId)
    const preparation = provider?.preparation
    let speech: InterviewSpeechState = {
      phase: preparation?.phase ?? 'unavailable',
      providerId: catalog.selection.providerId,
      ...provider === undefined ? {} : { provider: provider.name },
    }
    if (preparation?.phase === 'downloading') {
      speech = { ...speech, completedBytes: preparation.completedBytes }
      if (preparation.totalBytes !== undefined) speech = { ...speech, totalBytes: preparation.totalBytes }
    }
    this.state.set({ ...this.state.getSnapshot(), speech })
  }

  private release(): void {
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
    if (this.stream !== undefined) stopMediaStream(this.stream)
    this.stream = undefined
    this.recorder = undefined
    this.recordingId = undefined
  }
}

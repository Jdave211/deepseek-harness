/** Browser-owned interview capture and the Main recording library. @module */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { InterviewBegin, InterviewDesktopBridge, InterviewEntry, InterviewFormat, InterviewLibrary, InterviewPlayback } from '../types.ts'

/** Capture failure the composer control renders as guidance. */
export type InterviewFailure = 'permission' | 'unavailable' | 'save' | 'delete'

/** Public capture and library state. */
export interface InterviewState {
  readonly phase: 'idle' | 'requesting' | 'recording' | 'saving'
  readonly startedAt?: number
  readonly recordings: readonly InterviewEntry[]
  readonly failure?: InterviewFailure
}

/** Accepted container and the MIME type the browser records for it. */
const RECORDER_MIME: readonly { readonly format: InterviewFormat; readonly mime: string }[] = [
  { format: 'webm', mime: 'audio/webm;codecs=opus' },
  { format: 'webm', mime: 'audio/webm' },
  { format: 'm4a', mime: 'audio/mp4' },
]

/** Narrow a mixed bridge reply to the library, which is the only reply carrying `recordings`. */
function isLibrary(value: InterviewLibrary | InterviewPlayback | InterviewBegin): value is InterviewLibrary {
  return 'recordings' in value
}

/**
 * Own the microphone, the streaming save and the local recording list.
 *
 * Chunks reach Main in capture order; finish waits for queued appends so a saved file never loses
 * its tail. The raw audio never leaves Main for a model request.
 */
export class InterviewController {
  /** Capture state and the saved recordings. */
  readonly state = createSnapshotStore<InterviewState>({ phase: 'idle', recordings: [] })
  private recorder: MediaRecorder | undefined
  private stream: MediaStream | undefined
  private recordingId: string | undefined
  private queue: Promise<unknown> = Promise.resolve()
  private timer: ReturnType<typeof setInterval> | undefined

  /** @param bridge - trusted desktop API; recording is unavailable without it. */
  constructor(private readonly bridge: InterviewDesktopBridge | undefined) {}

  /** Load the current library when a desktop bridge exists. */
  async refresh(): Promise<void> {
    if (this.bridge === undefined) return
    try {
      const result = await this.bridge.user({ op: 'list' })
      if (isLibrary(result)) this.state.set({ ...this.state.getSnapshot(), recordings: result.recordings })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'save' }) }
  }

  /**
   * Acquire the microphone and start a recording.
   * @param title - user-visible label; Main supplies a default for an empty value.
   */
  async start(title: string): Promise<void> {
    if (this.bridge === undefined || this.state.getSnapshot().phase !== 'idle') return
    this.state.set({ ...this.withoutFailure(), phase: 'requesting' })
    const devices = (navigator as Partial<Navigator>).mediaDevices
    if (devices === undefined) {
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'unavailable' })
      return
    }
    try {
      this.stream = await devices.getUserMedia({ audio: true })
    } catch (_error) {
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'permission' })
      return
    }
    const supported = RECORDER_MIME.find(candidate => MediaRecorder.isTypeSupported(candidate.mime))
    if (supported === undefined) {
      this.release()
      this.state.set({ ...this.state.getSnapshot(), phase: 'idle', failure: 'unavailable' })
      return
    }
    try {
      const begun = await this.bridge.user({ op: 'begin', title, format: supported.format })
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
      this.state.set({ phase: 'recording', startedAt, recordings: this.state.getSnapshot().recordings })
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
      this.state.set({ phase: 'idle', recordings: result !== undefined && isLibrary(result) ? result.recordings : this.state.getSnapshot().recordings })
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
      return new Blob([new Uint8Array(result.bytes)], { type: result.format === 'webm' ? 'audio/webm' : 'audio/mp4' })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'save' }); return undefined }
  }

  /**
   * Delete one stored recording.
   * @param id - entry from the current library.
   */
  async remove(id: string): Promise<void> {
    if (this.bridge === undefined) return
    try {
      const result = await this.bridge.user({ op: 'delete', id })
      if (isLibrary(result)) this.state.set({ ...this.withoutFailure(), recordings: result.recordings })
    } catch (_error) { this.state.set({ ...this.state.getSnapshot(), failure: 'delete' }) }
  }

  /** Discard an unfinished recording and release the microphone. */
  dispose(): void {
    const id = this.recordingId
    if (this.recorder !== undefined && this.recorder.state !== 'inactive') this.recorder.stop()
    this.release()
    if (id !== undefined) void this.bridge?.user({ op: 'discard', id }).catch(() => undefined)
  }

  /** Current state without a stale failure, for an operation that supersedes it. */
  private withoutFailure(): Omit<InterviewState, 'failure'> {
    const { failure: _previous, ...rest } = this.state.getSnapshot()
    return rest
  }

  private release(): void {
    if (this.timer !== undefined) clearInterval(this.timer)
    this.timer = undefined
    for (const track of this.stream?.getTracks() ?? []) track.stop()
    this.stream = undefined
    this.recorder = undefined
    this.recordingId = undefined
  }
}

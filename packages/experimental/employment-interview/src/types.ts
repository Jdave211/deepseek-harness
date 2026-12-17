/** Desktop bridge and public recording types for local interview capture. @module */

/** Container written by the renderer's MediaRecorder. */
export type InterviewFormat = 'webm' | 'm4a'

/** Capture mode: audio only or camera plus audio. */
export type InterviewKind = 'audio' | 'video'

/** One VAD-delimited phrase with its offset in the recording. */
export interface InterviewTranscriptSegment {
  /** Recognized text for this interval. */
  readonly text: string
  /** Interval start in milliseconds from the recording start. */
  readonly startMs: number
  /** Interval end in milliseconds from the recording start. */
  readonly endMs: number
}

/** Derived transcription of one recording; deleting the recording removes it. */
export interface InterviewTranscript {
  /** Complete recognized text in segment order. */
  readonly text: string
  /** When the transcript was produced. */
  readonly createdAt: number
  /** Timestamped phrases; a debrief needs these offsets. */
  readonly segments: readonly InterviewTranscriptSegment[]
}

/** One completed local recording; metadata only. */
export interface InterviewEntry {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly durationMs: number
  readonly bytes: number
  readonly sha256: string
  readonly format: InterviewFormat
  /** Whether the recording carries camera video as well as audio. */
  readonly kind: InterviewKind
  /** Derived transcript, present after transcription and removed with the recording. */
  readonly transcript?: InterviewTranscript
}

/** Public recording library owned by Main. */
export interface InterviewLibrary {
  readonly recordings: readonly InterviewEntry[]
}

/** New recording identity returned by `begin`. */
export interface InterviewBegin {
  readonly id: string
  readonly startedAt: number
}

/** Trusted product-UI operations; no operation returns another session's path. */
export type InterviewUserRequest =
  | { readonly op: 'list' }
  | { readonly op: 'begin'; readonly title: string; readonly format: InterviewFormat; readonly kind: InterviewKind }
  | { readonly op: 'append'; readonly id: string; readonly chunk: readonly number[] }
  | { readonly op: 'finish'; readonly id: string; readonly durationMs: number }
  | { readonly op: 'discard'; readonly id: string }
  | { readonly op: 'read'; readonly id: string }
  | { readonly op: 'delete'; readonly id: string }
  | { readonly op: 'transcript'; readonly id: string; readonly transcript: InterviewTranscript }

/** Stored bytes returned for playback in the recording's original container. */
export interface InterviewPlayback {
  readonly bytes: readonly number[]
  readonly format: InterviewFormat
  readonly kind: InterviewKind
}

/** Desktop methods available only to the application's trusted top-level renderer. */
export interface InterviewDesktopBridge {
  user(request: InterviewUserRequest): Promise<InterviewLibrary | InterviewPlayback | InterviewBegin>
}


/** Media lease owned by the existing capture lifecycle; release stops every track once. */
export interface InterviewRealtimeMediaLease {
  /** Stop all captured tracks; repeated calls are no-ops. */
  release(): void | Promise<void>
}

/** One immutable import summary shown in the Interview context drawer. */
export interface InterviewContextImport {
  readonly id: string
  readonly kind: 'fact' | 'role' | 'company' | 'resume' | 'correspondence'
  readonly sourceId: string
  readonly version: number
  readonly title: string
  readonly summary: string
  readonly importedAt: number
  readonly stale: boolean
  readonly inScope: boolean
}

/** Active preparation and its imported snapshots for the context drawer. */
export interface InterviewContextView {
  readonly preparation?: {
    readonly id: string
    readonly roleId?: string | undefined
    readonly companyId?: string | undefined
    readonly revision: number
    readonly updatedAt: number
  } | undefined
  readonly imports: readonly InterviewContextImport[]
}

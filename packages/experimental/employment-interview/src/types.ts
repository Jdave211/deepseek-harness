/** Desktop bridge and public recording types for local interview capture. @module */

/** Container written by the renderer's MediaRecorder. */
export type InterviewFormat = 'webm' | 'm4a'

/** One completed local recording; metadata only. */
export interface InterviewEntry {
  readonly id: string
  readonly title: string
  readonly createdAt: number
  readonly durationMs: number
  readonly bytes: number
  readonly sha256: string
  readonly format: InterviewFormat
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
  | { readonly op: 'begin'; readonly title: string; readonly format: InterviewFormat }
  | { readonly op: 'append'; readonly id: string; readonly chunk: readonly number[] }
  | { readonly op: 'finish'; readonly id: string; readonly durationMs: number }
  | { readonly op: 'discard'; readonly id: string }
  | { readonly op: 'read'; readonly id: string }
  | { readonly op: 'delete'; readonly id: string }

/** Stored bytes returned for playback in the recording's original container. */
export interface InterviewPlayback {
  readonly bytes: readonly number[]
  readonly format: InterviewFormat
}

/** Desktop methods available only to the application's trusted top-level renderer. */
export interface InterviewDesktopBridge {
  user(request: InterviewUserRequest): Promise<InterviewLibrary | InterviewPlayback | InterviewBegin>
}

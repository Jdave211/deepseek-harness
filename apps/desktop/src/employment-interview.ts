/** Main-only interview recording store. Recorded bytes never enter a model request or the clipboard. @module */
import { createHash, randomUUID } from 'node:crypto'
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import type { WriteStream } from 'node:fs'
import { join } from 'node:path'
import { z } from 'zod'
import type { InterviewBegin, InterviewEntry, InterviewLibrary, InterviewPlayback, InterviewTranscript } from '@deepseek-ai/dsh-employment-interview/types'

function defaultRecordingTitle(kind: 'audio' | 'video'): string {
  return kind === 'video' ? 'Video interview' : 'Interview recording'
}

/** Largest single recording accepted from the renderer. */
const MAX_RECORDING_BYTES = 512 * 1024 * 1024
/** Largest streamed chunk accepted from one renderer message. */
const MAX_CHUNK_BYTES = 8 * 1024 * 1024
/** Largest recording returned for playback. */
const MAX_PLAYBACK_BYTES = 256 * 1024 * 1024
/** Longest declared recording duration. */
const MAX_DURATION_MS = 6 * 60 * 60 * 1000
/** Largest transcript text accepted from the renderer. */
const MAX_TRANSCRIPT_CHARS = 1_000_000
/** Most timestamped phrases retained from one transcript. */
const MAX_TRANSCRIPT_SEGMENTS = 10_000
/** Container extension owned by each accepted recorder MIME type. */
const FORMAT_FILE = { webm: 'recording.webm', m4a: 'recording.m4a' } as const

const recordingId = z.uuid()
const format = z.enum(['webm', 'm4a'])
const kind = z.enum(['audio', 'video'])
const transcriptSegment = z.object({
  text: z.string().max(MAX_TRANSCRIPT_CHARS),
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
}).strict().refine(segment => segment.endMs >= segment.startMs, { message: 'segment end precedes its start' })
const transcriptFields = {
  text: z.string().max(MAX_TRANSCRIPT_CHARS),
  createdAt: z.number().int().nonnegative(),
  segments: z.array(transcriptSegment).max(MAX_TRANSCRIPT_SEGMENTS),
}
const transcriptInput = z.object(transcriptFields).strict()
const transcriptRecord = z.object({ version: z.literal(1), ...transcriptFields }).strict()
const entryRecord = z.object({
  version: z.literal(1),
  id: recordingId,
  title: z.string().max(200),
  createdAt: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/u),
  format,
  kind: kind.default('audio'),
})
const userRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('list') }).strict(),
  z.object({ op: z.literal('begin'), title: z.string().max(200), format, kind }).strict(),
  z.object({ op: z.literal('append'), id: recordingId,
    chunk: z.array(z.number().int().min(0).max(255)).max(MAX_CHUNK_BYTES) }).strict(),
  z.object({ op: z.literal('finish'), id: recordingId, durationMs: z.number().int().nonnegative().max(MAX_DURATION_MS) }).strict(),
  z.object({ op: z.literal('discard'), id: recordingId }).strict(),
  z.object({ op: z.literal('read'), id: recordingId }).strict(),
  z.object({ op: z.literal('delete'), id: recordingId }).strict(),
  z.object({ op: z.literal('transcript'), id: recordingId, transcript: transcriptInput }).strict(),
])

/** A recording being written; Main owns its file handle until finish or discard. */
interface ActiveRecording {
  readonly id: string
  readonly title: string
  readonly format: keyof typeof FORMAT_FILE
  readonly kind: 'audio' | 'video'
  readonly createdAt: number
  readonly stream: WriteStream
  readonly sha256: ReturnType<typeof createHash>
  bytes: number
  failed: boolean
}

/**
 * Store interview recordings under Main's application data.
 *
 * The renderer streams captured chunks; it never receives another session's file path and no
 * operation returns audio to a model. A recording that fails before finish is removed rather than
 * left as an unreadable directory.
 */
export class DesktopEmploymentInterview {
  private active: ActiveRecording | undefined

  /** @param root - directory that owns recording subdirectories. */
  constructor(private readonly root: string) {
    // A recording interrupted by a crash or quit never finished; its directory is unreadable.
    if (!existsSync(root)) return
    for (const item of readdirSync(root, { withFileTypes: true })) {
      if (item.isDirectory() && !existsSync(join(root, item.name, 'recording.json'))) rmSync(join(root, item.name), { recursive: true, force: true })
    }
  }

  /**
   * Apply one trusted renderer operation.
   * @param request - untrusted renderer message.
   * @returns current recording library, or the requested bytes.
   * @throws Error with a stable code when the operation is rejected.
   */
  async user(request: unknown): Promise<InterviewLibrary | InterviewBegin | InterviewPlayback> {
    const parsed = userRequest.safeParse(request)
    if (!parsed.success) throw new Error('INTERVIEW_INVALID_REQUEST')
    switch (parsed.data.op) {
      case 'list': return { recordings: this.list() }
      case 'begin': return this.begin(parsed.data.title, parsed.data.format, parsed.data.kind)
      case 'append': return this.append(parsed.data.id, parsed.data.chunk)
      case 'finish': return await this.finish(parsed.data.id, parsed.data.durationMs)
      case 'discard': this.discard(parsed.data.id); return { recordings: this.list() }
      case 'read': return this.read(parsed.data.id)
      case 'delete': this.delete(parsed.data.id); return { recordings: this.list() }
      case 'transcript': return this.writeTranscript(parsed.data.id, parsed.data.transcript)
      default: throw new Error('INTERVIEW_UNKNOWN_OPERATION')
    }
  }

  /** Release an unfinished recording when the application quits. */
  dispose(): void {
    const active = this.active
    if (active === undefined) return
    this.active = undefined
    active.stream.destroy()
    this.removeDirectory(active.id)
  }

  private begin(title: string, container: keyof typeof FORMAT_FILE, kind: 'audio' | 'video'): InterviewBegin {
    if (this.active !== undefined) throw new Error('INTERVIEW_ALREADY_RECORDING')
    const id = randomUUID()
    const directory = this.directory(id)
    mkdirSync(directory, { recursive: true })
    const createdAt = Date.now()
    const active: ActiveRecording = {
      id,
      title: title.trim() === '' ? defaultRecordingTitle(kind) : title.trim(),
      format: container,
      kind,
      createdAt,
      stream: createWriteStream(join(directory, FORMAT_FILE[container])),
      sha256: createHash('sha256'),
      bytes: 0,
      failed: false,
    }
    active.stream.on('error', () => { active.failed = true })
    this.active = active
    return { id, startedAt: createdAt }
  }

  private append(id: string, chunk: readonly number[]): InterviewLibrary {
    const active = this.requireActive(id)
    const bytes = Buffer.from(chunk)
    if (active.failed || bytes.length > MAX_CHUNK_BYTES || active.bytes + bytes.length > MAX_RECORDING_BYTES) {
      this.abort(active)
      throw new Error(bytes.length > MAX_CHUNK_BYTES || active.bytes + bytes.length > MAX_RECORDING_BYTES
        ? 'INTERVIEW_TOO_LARGE' : 'INTERVIEW_WRITE_FAILED')
    }
    active.sha256.update(bytes)
    active.bytes += bytes.length
    active.stream.write(bytes)
    return { recordings: this.list() }
  }

  private async finish(id: string, durationMs: number): Promise<InterviewLibrary> {
    const active = this.requireActive(id)
    if (active.failed) {
      this.abort(active)
      throw new Error('INTERVIEW_WRITE_FAILED')
    }
    this.active = undefined
    const entry: InterviewEntry = {
      id: active.id,
      title: active.title,
      createdAt: active.createdAt,
      durationMs,
      bytes: active.bytes,
      sha256: active.sha256.digest('hex'),
      format: active.format,
      kind: active.kind,
    }
    await new Promise<void>((resolve, reject) => { active.stream.once('error', reject); active.stream.end(() => { resolve() }) })
    writeFileSync(join(this.directory(active.id), 'recording.json'), JSON.stringify({ version: 1, ...entry }), { mode: 0o600 })
    return { recordings: this.list() }
  }

  private discard(id: string): void {
    const active = this.requireActive(id)
    this.abort(active)
  }

  private read(id: string): InterviewPlayback {
    const entry = this.entries().find(candidate => candidate.id === id)
    if (entry === undefined) throw new Error('INTERVIEW_UNKNOWN_RECORDING')
    if (entry.bytes > MAX_PLAYBACK_BYTES) throw new Error('INTERVIEW_PLAYBACK_TOO_LARGE')
    return {
      bytes: [...readFileSync(join(this.directory(id), FORMAT_FILE[entry.format]))],
      format: entry.format,
      kind: entry.kind,
    }
  }

  private delete(id: string): void {
    if (this.active?.id === id) throw new Error('INTERVIEW_ALREADY_RECORDING')
    if (!existsSync(this.directory(id))) throw new Error('INTERVIEW_UNKNOWN_RECORDING')
    this.removeDirectory(id)
  }

  /** Store derived text beside the recording it describes; the recording must still exist. */
  private writeTranscript(id: string, transcript: InterviewTranscript): InterviewLibrary {
    const entry = this.entries().find(candidate => candidate.id === id)
    if (entry === undefined) throw new Error('INTERVIEW_UNKNOWN_RECORDING')
    writeFileSync(join(this.directory(id), 'transcript.json'),
      JSON.stringify({ version: 1, ...transcript }), { mode: 0o600 })
    return { recordings: this.list() }
  }

  private requireActive(id: string): ActiveRecording {
    const active = this.active
    if (active === undefined || active.id !== id) throw new Error('INTERVIEW_NOT_RECORDING')
    return active
  }

  private abort(active: ActiveRecording): void {
    this.active = undefined
    active.stream.destroy()
    this.removeDirectory(active.id)
  }

  private removeDirectory(id: string): void {
    rmSync(this.directory(id), { recursive: true, force: true })
  }

  private directory(id: string): string {
    return join(this.root, recordingId.parse(id))
  }

  private list(): readonly InterviewEntry[] {
    return this.entries()
  }

  /** Read the optional derived transcript; an unreadable file is treated as absent. */
  private transcript(id: string): InterviewTranscript | undefined {
    const file = join(this.directory(id), 'transcript.json')
    if (!existsSync(file)) return undefined
    try {
      const parsed = transcriptRecord.parse(JSON.parse(readFileSync(file, 'utf8')))
      return { text: parsed.text, createdAt: parsed.createdAt, segments: parsed.segments }
    } catch (_error) { return undefined /* Derived data never blocks listing the recording. */ }
  }

  private entries(): readonly InterviewEntry[] {
    if (!existsSync(this.root)) return []
    return readdirSync(this.root, { withFileTypes: true })
      .flatMap((item) => {
        if (!item.isDirectory() || !recordingId.safeParse(item.name).success) return []
        try {
          const parsed = entryRecord.safeParse(JSON.parse(readFileSync(join(this.root, item.name, 'recording.json'), 'utf8')))
          if (!parsed.success || parsed.data.id !== item.name) return []
          const { version: _version, ...entry } = parsed.data
          const transcript = this.transcript(item.name)
          return [transcript === undefined ? entry : { ...entry, transcript }]
        } catch (_error) { return [] /* An unreadable entry stays hidden rather than failing the library. */ }
      })
      .sort((left, right) => right.createdAt - left.createdAt)
  }
}

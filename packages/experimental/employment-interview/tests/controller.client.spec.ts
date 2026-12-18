// @vitest-environment jsdom
/** Interview practice helpers: transcript persistence shape, debrief grounding and readiness copy. */
import { describe, expect, it, vi } from 'vitest'
import { InterviewController, debriefPrompt, realtimeMediaLease, storedTranscript, type InterviewSpeechState } from '../src/client/controller.ts'
import { elapsed } from '../src/client/RecordingControl.tsx'
import { needsPreparation, speechLabel } from '../src/client/readiness.ts'
import { en } from '../src/client/locales.ts'
import type { InterviewEntry } from '../src/types.ts'

const entry: InterviewEntry = {
  id: 'r1', title: 'Panel', createdAt: 1, durationMs: 4_000, bytes: 10, sha256: 'a'.repeat(64), format: 'webm', kind: 'audio',
}
const t = (key: keyof typeof en, params?: Record<string, unknown>): string => (en[key] as string)
  .replace(/\{(\w+)\}/gu, (_match: string, name: string) => {
    const value = params?.[name]
    return typeof value === 'string' || typeof value === 'number' ? String(value) : `{${name}}`
  })

describe('stored transcripts', () => {
  it('keeps provider offsets in milliseconds', () => {
    expect(storedTranscript({ text: 'hello', audioSeconds: 4, inferenceSeconds: 0, segments: [
      { text: 'hello', startSeconds: 0.5, endSeconds: 2.25 },
    ] }, 4_000)).toMatchObject({ text: 'hello', segments: [{ text: 'hello', startMs: 500, endMs: 2250 }] })
  })

  it('gives an unsegmented transcript one recording-wide span and keeps empty speech segment-free', () => {
    expect(storedTranscript({ text: 'hello', audioSeconds: 4, inferenceSeconds: 0 }, 4_000).segments)
      .toEqual([{ text: 'hello', startMs: 0, endMs: 4_000 }])
    expect(storedTranscript({ text: '  ', audioSeconds: 4, inferenceSeconds: 0 }, 4_000).segments).toEqual([])
  })
})

describe('debrief prompt', () => {
  it('carries timestamped rehearsal evidence and the grounding rule', () => {
    const prompt = debriefPrompt(entry, {
      text: 'hello', createdAt: 1, segments: [{ text: 'hello', startMs: 5_000, endMs: 65_000 }],
    })
    expect(prompt).toContain('[00:05–01:05] hello')
    expect(prompt).toContain('rehearsal, not verified experience')
    expect(prompt).toContain('job listing')
  })
})

describe('capture clock', () => {
  it('reads elapsed seconds without a stored start', () => {
    expect(elapsed(undefined, 1_000)).toBe('00:00')
    expect(elapsed(0, 65_000)).toBe('01:05')
  })
})

describe('speech readiness copy', () => {
  const readiness = (speech: InterviewSpeechState | undefined): string => speechLabel(speech, t)
  it('names every phase and download progress', () => {
    expect(readiness(undefined)).toBe(en.speechUnprepared)
    expect(readiness({ phase: 'ready' })).toBe(en.speechReady)
    expect(readiness({ phase: 'standby' })).toBe(en.speechStandby)
    expect(readiness({ phase: 'checking' })).toBe(en.speechLoading)
    expect(readiness({ phase: 'failed' })).toBe(en.speechFailed)
    expect(readiness({ phase: 'unavailable' })).toBe(en.speechUnavailable)
    expect(readiness({ phase: 'downloading', completedBytes: 1024 * 1024, totalBytes: 2 * 1024 * 1024 }))
      .toContain('1.0')
  })
  it('offers preparation only while unprepared or cancelled', () => {
    expect(needsPreparation({ phase: 'unprepared' })).toBe(true)
    expect(needsPreparation({ phase: 'cancelled' })).toBe(true)
    expect(needsPreparation({ phase: 'ready' })).toBe(false)
    expect(needsPreparation(undefined)).toBe(false)
  })
})

it('prepares a transcript-only debrief draft when local media access is unavailable', async () => {
  const drafts: string[] = []
  const controller = new InterviewController(undefined, undefined, (prompt) => { drafts.push(prompt) })
  await controller.debrief({ ...entry, transcript: { text: 'Um I used SQL', createdAt: 1,
    segments: [{ text: 'Um I used SQL', startMs: 500, endMs: 3000 }] } })
  expect(drafts).toHaveLength(1)
  expect(drafts[0]).toContain('overallWordsPerMinute')
  expect(drafts[0]).toContain('Local recording access is unavailable')
  expect(controller.state.getSnapshot().analyzing).toBeUndefined()
  controller.dispose()
})

it('cancels a pending debrief on disposal without reading media or opening a draft', async () => {
  let rejectCatalog: ((error: Error) => void) | undefined
  let reads = 0, drafts = 0
  const controller = new InterviewController({ user: async () => { reads++; return { recordings: [] } } }, {
    catalog: () => new Promise((_resolve, reject) => { rejectCatalog = reject }),
    prepare: async () => {}, transcribe: async () => { throw new Error('Unused transcription') },
  }, () => { drafts++ })
  const pending = controller.debrief({ ...entry, transcript: { text: 'SQL', createdAt: 1,
    segments: [{ text: 'SQL', startMs: 0, endMs: 1000 }] } })
  expect(controller.state.getSnapshot().analyzing).toBe(entry.id)
  controller.dispose()
  rejectCatalog?.(new Error('Disposed request'))
  await pending
  expect(reads).toBe(0)
  expect(drafts).toBe(0)
  expect(controller.state.getSnapshot().analyzing).toBeUndefined()
})


it('wraps captured media tracks as a release-once realtime lease', () => {
  const first = vi.fn()
  const second = vi.fn()
  const lease = realtimeMediaLease({ getTracks: () => [{ stop: first }, { stop: second }] })
  void lease.release()
  void lease.release()
  expect(first).toHaveBeenCalledTimes(1)
  expect(second).toHaveBeenCalledTimes(1)
})

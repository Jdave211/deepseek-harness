// @vitest-environment jsdom
/** Interview practice helpers: transcript persistence shape, debrief grounding and readiness copy. */
import { describe, expect, it } from 'vitest'
import { debriefPrompt, storedTranscript, type InterviewSpeechState } from '../src/client/controller.ts'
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

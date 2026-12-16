// @vitest-environment jsdom
/** Interview recording and transcription completion notifications. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SpeechCatalog } from '@deepseek-ai/dsh-experimental-api-speech-to-text/types'
import type { SpeechProviderId } from '@deepseek-ai/dsh-experimental-speech-to-text/types'
import type { NotificationInput } from '@deepseek-ai/dsh-employment-notifications/types'
import type { InterviewEntry, InterviewTranscript, InterviewUserRequest } from '../src/types.ts'
import { InterviewController, type InterviewNotifications, type InterviewSpeech } from '../src/client/controller.ts'
import {
  createInterviewNotifications, interviewRecordingNotification, interviewTranscriptionNotification,
} from '../src/client/notifications.ts'

vi.mock('../src/client/audio.ts', () => ({
  audioBase64: () => 'audio',
  decodeToSpeechWave: async () => ({}),
}))

afterEach(() => {
  vi.unstubAllGlobals()
})

const recording: InterviewEntry = {
  id: 'r1',
  title: 'Practice',
  createdAt: 7,
  durationMs: 2_000,
  bytes: 12,
  sha256: 'a'.repeat(64),
  format: 'webm',
  kind: 'audio',
}

const transcript: InterviewTranscript = {
  text: 'Hello',
  createdAt: 99,
  segments: [{ text: 'Hello', startMs: 0, endMs: 2_000 }],
}

describe('interview notification inputs', () => {
  it('links recording and transcript completions to their records', () => {
    expect(interviewRecordingNotification(recording)).toEqual({
      kind: 'interview_recording_completed',
      severity: 'info',
      dedupeKey: 'interview:recording-completed:r1:7',
      deepLink: { recordKind: 'interview_recording', recordId: 'r1' },
    })
    expect(interviewTranscriptionNotification({
      ...recording,
      transcript: { ...transcript, createdAt: 99 },
    })).toEqual({
      kind: 'interview_transcription_completed',
      severity: 'info',
      dedupeKey: 'interview:transcription-completed:r1:99',
      deepLink: { recordKind: 'interview_transcription', recordId: 'r1' },
    })
    expect(interviewTranscriptionNotification(recording).dedupeKey).toBe('interview:transcription-completed:r1:2000')
  })

  it('reports callbacks to the sink', () => {
    const report = vi.fn<(input: NotificationInput) => void>()
    const notifications = createInterviewNotifications(report)
    notifications.recordingCompleted(recording)
    notifications.transcriptionCompleted({ ...recording, transcript })
    expect(report.mock.calls.map(call => call[0])).toEqual([
      interviewRecordingNotification(recording),
      interviewTranscriptionNotification({ ...recording, transcript }),
    ])
  })
})

describe('InterviewController completion callbacks', () => {
  it('reports a finished recording once', async () => {
    class FakeMediaRecorder {
      static isTypeSupported(): boolean { return true }
      private readonly listeners = new Map<string, Set<() => void>>()
      state = 'inactive'
      addEventListener(type: string, listener: () => void): void {
        const set = this.listeners.get(type) ?? new Set()
        set.add(listener)
        this.listeners.set(type, set)
      }
      start(): void { this.state = 'recording' }
      stop(): void {
        this.state = 'inactive'
        for (const listener of this.listeners.get('stop') ?? []) listener()
      }
    }
    vi.stubGlobal('MediaRecorder', FakeMediaRecorder)
    vi.stubGlobal('navigator', {
      mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) },
    })
    const recordingCompleted = vi.fn<(entry: InterviewEntry) => void>()
    const saved: InterviewNotifications = {
      recordingCompleted,
      transcriptionCompleted: vi.fn(),
    }
    const controller = new InterviewController({
      async user(request) {
        if (request.op === 'begin') return { id: 'r1', startedAt: 1 }
        if (request.op === 'finish') return { recordings: [recording] }
        return { recordings: [] }
      },
    }, undefined, undefined, undefined, saved)
    await controller.start('Practice')
    await controller.stop()
    expect(recordingCompleted).toHaveBeenCalledExactlyOnceWith(recording)
    expect(controller.state.getSnapshot()).toMatchObject({ phase: 'idle', recordings: [recording] })
    controller.dispose()
  })

  it('reports a saved transcript once', async () => {
    const catalog: SpeechCatalog = {
      providers: [],
      selection: { mode: 'explicit', providerId: 'local' as SpeechProviderId, language: 'auto' },
      maxAudioBytes: 100,
      maxDurationSeconds: 120,
    }
    let library: InterviewEntry[] = [recording]
    const bridge = {
      async user(request: InterviewUserRequest) {
        if (request.op === 'begin') return { id: 'r1', startedAt: 1 }
        if (request.op === 'finish') return { recordings: library }
        if (request.op === 'list') return { recordings: library }
        if (request.op === 'read') return { bytes: [1, 2], format: 'webm' as const, kind: 'audio' as const }
        if (request.op === 'transcript') {
          const updated: InterviewEntry = { ...recording, transcript: request.transcript }
          library = [updated]
          return { recordings: library }
        }
        return { recordings: library }
      },
    }
    const speech: InterviewSpeech = {
      catalog: async () => catalog,
      prepare: async () => undefined,
      transcribe: async () => ({ text: 'Hello', audioSeconds: 2, inferenceSeconds: 0 }),
    }
    const transcriptionCompleted = vi.fn<(entry: InterviewEntry) => void>()
    const saved: InterviewNotifications = {
      recordingCompleted: vi.fn(),
      transcriptionCompleted,
    }
    const controller = new InterviewController(bridge, speech, undefined, undefined, saved)
    await controller.refresh()
    await controller.transcribe('r1')
    expect(transcriptionCompleted).toHaveBeenCalledOnce()
    const updated: InterviewEntry | undefined = transcriptionCompleted.mock.calls[0]?.[0]
    expect(updated).toMatchObject({ id: 'r1', transcript: { text: 'Hello' } })
    expect(controller.state.getSnapshot()).toMatchObject({ phase: 'idle' })
    controller.dispose()
  })
})

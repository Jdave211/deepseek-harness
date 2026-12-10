// @vitest-environment jsdom
/** Interview room: camera-off pre-join, preview toggle and start-mode handoff. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { InterviewController, InterviewState } from '../src/client/controller.ts'
import { InterviewRoom } from '../src/client/InterviewRoom.tsx'
import { recommendedModels } from '../src/client/suggestions.ts'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en): string => en[key]

function mediaStream(): MediaStream {
  return { getTracks: () => [], getAudioTracks: () => [], getVideoTracks: () => [] } as unknown as MediaStream
}

const idle: InterviewState = { phase: 'idle', recordings: [] }

function room(): {
  readonly start: ReturnType<typeof vi.fn>
  readonly stop: ReturnType<typeof vi.fn>
  readonly view: ReturnType<typeof render>
} {
  const start = vi.fn(async () => {})
  const stop = vi.fn(async () => {})
  const controller = { start, stop, liveStream: undefined } as unknown as InterviewController
  const view = render(<InterviewRoom controller={controller} state={idle} variant="home" t={t} />)
  return { start, stop, view }
}

beforeEach(() => {
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => mediaStream()),
      enumerateDevices: vi.fn(async () => []),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    },
  })
})
afterEach(cleanup)

it('opens with the camera off and requests no media on mount', () => {
  const { view } = room()
  const media = navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
  expect(media.getUserMedia).not.toHaveBeenCalled()
  expect(screen.getAllByText(en.cameraOff).length).toBeGreaterThan(0)
  expect(view.container.textContent).toContain(en.startVoice)
})

it('turns the preview on and hands video mode to capture', async () => {
  const { start } = room()
  const media = navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
  fireEvent.click(screen.getByRole('button', { name: en.camera }))
  await waitFor(() => { expect(screen.getByRole('button', { name: en.startVideo })).toBeTruthy() })
  expect(media.getUserMedia).toHaveBeenCalledWith({ video: true })
  fireEvent.click(screen.getByRole('button', { name: en.startVideo }))
  expect(start).toHaveBeenCalledWith('Video interview', 'video', { muted: false })
})

it('starts voice mode without the camera', () => {
  const { start } = room()
  fireEvent.click(screen.getByRole('button', { name: en.startVoice }))
  expect(start).toHaveBeenCalledWith('Voice interview', 'audio', { muted: false })
})

it('reports denied camera access and stays on voice', async () => {
  const media = navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
  media.getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  room()
  fireEvent.click(screen.getByRole('button', { name: en.camera }))
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  expect(screen.getByRole('button', { name: en.startVoice })).toBeTruthy()
})

it('renders the conversation rail in a session room', () => {
  const controller = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}), liveStream: undefined } as unknown as InterviewController
  render(<InterviewRoom controller={controller} state={idle} variant="session"
    messages={[{ role: 'assistant', text: 'Tell me about yourself.' }]} t={t} />)
  expect(screen.getByText(en.chatRail)).toBeTruthy()
  expect(screen.getByText('Tell me about yourself.')).toBeTruthy()
})

it('recommends a live video model first and a live audio model first', () => {
  expect(recommendedModels(undefined, 'video')[0]).toMatchObject({ name: 'Gemini Live', recommended: true })
  expect(recommendedModels(undefined, 'audio')[0]).toMatchObject({ name: 'OpenAI Realtime audio', recommended: true })
  const models = {
    groups: [
      { id: 'google', name: 'Google', models: [{ id: 'gemini-live', name: 'Gemini Live', description: 'real-time video and audio' }] },
      { id: 'openai', name: 'OpenAI', models: [{ id: 'realtime', name: 'OpenAI Realtime audio', description: 'voice conversation' }] },
      { id: 'text', name: 'Text only', models: [{ id: 'chat', name: 'Chat model', description: 'text' }] },
    ],
  } as unknown as ModelDirectoryState
  expect(recommendedModels(models, 'video')[0]).toMatchObject({ name: 'Gemini Live', recommended: true })
  expect(recommendedModels(models, 'audio')[0]).toMatchObject({ name: 'OpenAI Realtime audio', recommended: true })
})

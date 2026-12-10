// @vitest-environment jsdom
/** Interview room: camera-off pre-join, preview toggle and start-mode handoff. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { InterviewController, InterviewState } from '../src/client/controller.ts'
import { InterviewRoom } from '../src/client/InterviewRoom.tsx'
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
  expect(view.container.textContent).toContain(en.joinNow)
})

it('turns the preview on and hands video mode to capture', async () => {
  const { start } = room()
  const media = navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
  fireEvent.click(screen.getByRole('button', { name: en.camera }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  expect(media.getUserMedia).toHaveBeenCalledWith({ video: true })
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Video interview', 'video', { muted: false })
})

it('starts voice mode without the camera', () => {
  const { start } = room()
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Voice interview', 'audio', { muted: false })
})

it('reports denied camera access and stays on voice', async () => {
  const media = navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
  media.getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  room()
  fireEvent.click(screen.getByRole('button', { name: en.camera }))
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  expect(screen.getByRole('button', { name: en.joinNow })).toBeTruthy()
})

it('renders the conversation rail in a session room', () => {
  const controller = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}), liveStream: undefined } as unknown as InterviewController
  render(<InterviewRoom controller={controller} state={idle} variant="session"
    messages={[{ role: 'assistant', text: 'Tell me about yourself.' }]} t={t} />)
  expect(screen.getByText(en.chatRail)).toBeTruthy()
  expect(screen.getByText('Tell me about yourself.')).toBeTruthy()
})

// @vitest-environment jsdom
/** Interview room: Meet-style auto camera, join modes, backgrounds and the interviewer picker. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

function media(): { getUserMedia: ReturnType<typeof vi.fn> } {
  return navigator.mediaDevices as unknown as { getUserMedia: ReturnType<typeof vi.fn> }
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

it('launches the camera preview when the room opens', async () => {
  const { view } = room()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  expect(media().getUserMedia).toHaveBeenCalledWith({ video: true })
  expect(view.container.textContent).toContain(en.joinNow)
})

it('hands video mode to capture after the preview starts', async () => {
  const { start } = room()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Video interview', 'video', { muted: false })
})

it('joins with voice after the camera is turned off', async () => {
  const { start } = room()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  fireEvent.click(screen.getByRole('button', { name: en.camera }))
  expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('false')
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Voice interview', 'audio', { muted: false })
})

it('keeps the studio template and joins with voice when camera access is denied', async () => {
  media().getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  const { start, view } = room()
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  expect(view.container.querySelector('[data-background="studio"]')).not.toBeNull()
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Voice interview', 'audio', { muted: false })
})

it('retries the camera from the studio template after a denial', async () => {
  media().getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  room()
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  fireEvent.click(screen.getByRole('button', { name: en.tryCamera }))
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  expect(media().getUserMedia).toHaveBeenCalledTimes(2)
})

it('adds an interviewer, links an interview application and removes the interviewer', async () => {
  const { start, view } = room()
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })

  fireEvent.click(screen.getByRole('button', { name: en.addInterviewer }))
  const picker = screen.getByRole('dialog', { name: en.addInterviewerTitle })
  fireEvent.click(within(picker).getByRole('radio', { name: /Daniel Okafor/ }))
  fireEvent.click(within(picker).getByRole('radio', { name: /Stripe/ }))
  fireEvent.click(within(picker).getByRole('button', { name: en.addInterviewerConfirm }))
  expect(screen.queryByRole('dialog')).toBeNull()

  expect(view.container.textContent).toContain('Daniel Okafor')
  expect(view.container.textContent).toContain('Stripe')
  expect(view.container.textContent).toContain('Product Engineer')
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Daniel Okafor · Product Engineer at Stripe', 'video', { muted: false })

  fireEvent.click(screen.getByRole('button', { name: en.changeInterviewer }))
  const editor = screen.getByRole('dialog', { name: en.addInterviewerTitle })
  expect(within(editor).getByRole('button', { name: en.saveInterviewerConfirm })).toBeTruthy()
  fireEvent.click(within(editor).getByRole('radio', { name: /Priya Raman/ }))
  fireEvent.click(within(editor).getByRole('radio', { name: /Supabase/ }))
  fireEvent.click(within(editor).getByRole('radio', { name: new RegExp(en.noJobOption) }))
  fireEvent.click(within(editor).getByRole('button', { name: en.saveInterviewerConfirm }))
  expect(view.container.textContent).toContain('Priya Raman')
  expect(view.container.textContent).toContain(en.noApplication)

  fireEvent.click(screen.getByRole('button', { name: en.removeInterviewer }))
  expect(screen.getByRole('button', { name: en.addInterviewer })).toBeTruthy()
})

it('switches the camera-off template background', async () => {
  const { view } = room()
  const tile = (): Element | null => view.container.querySelector('[data-background]')
  expect(tile()?.getAttribute('data-background')).toBe('studio')
  fireEvent.click(screen.getByText(en.backgrounds))
  const choices = [
    [en.backgroundNone, 'none'],
    [en.backgroundSoft, 'soft'],
    [en.backgroundGrid, 'grid'],
    [en.backgroundStudio, 'studio'],
  ] as const
  for (const [label, value] of choices) {
    fireEvent.click(screen.getByRole('button', { name: label }))
    expect(tile()?.getAttribute('data-background')).toBe(value)
  }
})

it('renders the conversation rail in a session room', () => {
  const controller = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}), liveStream: undefined } as unknown as InterviewController
  render(<InterviewRoom controller={controller} state={idle} variant="session"
    messages={[{ role: 'assistant', text: 'Tell me about yourself.' }]} t={t} />)
  expect(screen.getByText(en.chatRail)).toBeTruthy()
  expect(screen.getByText('Tell me about yourself.')).toBeTruthy()
})

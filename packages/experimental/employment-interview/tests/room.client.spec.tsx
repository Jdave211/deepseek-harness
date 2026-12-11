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

/** One enumerated device with the fields the room reads. */
function device(kind: MediaDeviceKind, deviceId: string, label: string): MediaDeviceInfo {
  return { kind, deviceId, label, groupId: '', toJSON: () => ({}) }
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

it('shortens device labels and passes the chosen camera to capture', async () => {
  const enumerated = navigator.mediaDevices as unknown as { enumerateDevices: ReturnType<typeof vi.fn> }
  enumerated.enumerateDevices.mockResolvedValue([
    device('audioinput', 'mic-1', 'Default - AirPods (Bluetooth)'),
    device('videoinput', 'cam-1', 'EMEET SmartCam Nova 4K (328f:00af)'),
    device('videoinput', 'cam-2', ''),
    device('videoinput', 'cam-3', 'Dave’s iPhone Microphone'),
    device('audiooutput', 'spk-1', 'Mac mini Speakers (Built-in)'),
  ])
  const { start } = room()
  await waitFor(() => {
    expect(screen.getAllByRole('option', { name: 'AirPods' }).length).toBeGreaterThan(0)
  })
  expect(screen.getAllByRole('option', { name: 'EMEET SmartCam Nova 4K' }).length).toBeGreaterThan(0)
  expect(screen.getAllByRole('option', { name: 'Mac mini Speakers' }).length).toBeGreaterThan(0)
  expect(screen.getByRole('option', { name: 'Camera 2' })).toBeTruthy()
  expect(screen.getByRole('option', { name: 'Dave’s iPhone Microphone' })).toBeTruthy()
  fireEvent.change(screen.getByRole('combobox', { name: en.camera }), { target: { value: 'cam-1' } })
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Video interview', 'video', { videoDeviceId: 'cam-1', muted: false })
})

it('keeps the room template and joins with voice when camera access is denied', async () => {
  media().getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  const { start, view } = room()
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  expect(view.container.querySelector('[data-background="room"]')).not.toBeNull()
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

  fireEvent.click(screen.getAllByRole('button', { name: en.addInterviewer })[0]!)
  const picker = screen.getByRole('dialog', { name: en.addInterviewerTitle })
  fireEvent.click(within(picker).getByRole('radio', { name: /Daniel Okafor/ }))
  fireEvent.click(within(picker).getByRole('radio', { name: /Stripe/ }))
  fireEvent.click(within(picker).getByRole('button', { name: en.addInterviewerConfirm }))
  expect(screen.queryByRole('dialog')).toBeNull()

  expect(view.container.textContent).toContain('Daniel Okafor')
  expect(view.container.textContent).toContain(en.inTheMeeting)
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
  expect(screen.getAllByRole('button', { name: en.addInterviewer }).length).toBeGreaterThan(0)
})

it('switches the camera-off template background', async () => {
  const { view } = room()
  const tile = (): Element | null => view.container.querySelector('[data-background]')
  expect(tile()?.getAttribute('data-background')).toBe('room')
  fireEvent.click(screen.getByText(en.backgrounds))
  const choices = [
    [en.backgroundSoft, 'soft'],
    [en.backgroundGrid, 'grid'],
    [en.backgroundNone, 'none'],
    [en.backgroundRoom, 'room'],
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

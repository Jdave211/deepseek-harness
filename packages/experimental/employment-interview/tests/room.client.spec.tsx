// @vitest-environment jsdom
/** Interview room: Meet-style auto camera, join modes and the interviewer picker. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { InterviewController, InterviewState } from '../src/client/controller.ts'
import { InterviewRoom } from '../src/client/InterviewRoom.tsx'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en): string => en[key]

type RoomController = Pick<InterviewController, 'liveStream' | 'start' | 'stop'>

function mediaStream(): MediaStream {
  const stream = Object.assign(new EventTarget(), {
    active: true,
    id: 'test-stream',
    onaddtrack: null,
    onremovetrack: null,
    addTrack: () => {},
    removeTrack: () => {},
    clone: () => mediaStream(),
    getAudioTracks: () => [],
    getVideoTracks: () => [],
    getTracks: () => [],
    getTrackById: () => null,
  })
  return stream
}

const idle: InterviewState = { phase: 'idle', recordings: [] }

function room(): {
  readonly controller: RoomController
  readonly start: ReturnType<typeof vi.fn>
  readonly stop: ReturnType<typeof vi.fn>
  readonly view: ReturnType<typeof render>
} {
  const start = vi.fn(async () => {})
  const stop = vi.fn(async () => {})
  const controller: RoomController = { start, stop, liveStream: undefined }
  const view = render(<InterviewRoom controller={controller} state={idle} variant="home" t={t} />)
  return { controller, start, stop, view }
}

let mediaDevices: {
  getUserMedia: ReturnType<typeof vi.fn>
  enumerateDevices: ReturnType<typeof vi.fn>
}

function media(): typeof mediaDevices {
  return mediaDevices
}

/** One enumerated device with the fields the room reads. */
function device(kind: MediaDeviceKind, deviceId: string, label: string): MediaDeviceInfo {
  return { kind, deviceId, label, groupId: '', toJSON: () => ({}) }
}

beforeEach(() => {
  mediaDevices = {
    getUserMedia: vi.fn(async () => mediaStream()),
    enumerateDevices: vi.fn(async () => []),
  }
  Object.defineProperty(navigator, 'mediaDevices', {
    configurable: true,
    value: {
      ...mediaDevices,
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

it('offers microphone and camera picks and hands both to capture', async () => {
  const enumerated = media().enumerateDevices
  enumerated.mockResolvedValue([
    device('audioinput', 'mic-1', 'Default - AirPods (Bluetooth)'),
    device('videoinput', 'cam-1', 'EMEET SmartCam Nova 4K (328f:00af)'),
    device('audiooutput', 'spk-1', 'Mac mini Speakers (Built-in)'),
  ])
  const { start } = room()
  await waitFor(() => {
    expect(screen.getAllByRole('option', { name: 'AirPods' }).length).toBeGreaterThan(0)
  })
  expect(screen.getAllByRole('combobox')).toHaveLength(2)
  expect(screen.getAllByRole('option', { name: 'EMEET SmartCam Nova 4K' }).length).toBeGreaterThan(0)
  expect(screen.queryByText('Mac mini Speakers')).toBeNull()
  fireEvent.change(screen.getByRole('combobox', { name: en.camera }), { target: { value: 'cam-1' } })
  await waitFor(() => {
    expect(screen.getByRole('button', { name: en.camera }).getAttribute('aria-pressed')).toBe('true')
  })
  fireEvent.change(screen.getByRole('combobox', { name: en.microphone }), { target: { value: 'mic-1' } })
  fireEvent.click(screen.getByRole('button', { name: en.joinNow }))
  expect(start).toHaveBeenCalledWith('Video interview', 'video',
    { audioDeviceId: 'mic-1', videoDeviceId: 'cam-1', muted: false })
})

it('keeps the room template and joins with voice when camera access is denied', async () => {
  media().getUserMedia.mockRejectedValueOnce(new DOMException('denied', 'NotAllowedError'))
  const { start, view } = room()
  await waitFor(() => { expect(screen.getAllByText(en.cameraDenied).length).toBeGreaterThan(0) })
  const tile = view.container.querySelector<HTMLElement>('[class*="previewTile"]')
  expect(tile?.style.backgroundImage).toContain('.svg')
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
  expect(view.container.textContent).toContain(en.inTheMeeting)
  expect(view.container.textContent).toContain('Stripe')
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
  expect(view.container.textContent).toContain(en.interviewerRecruiter)
})


it('renders the conversation rail during an active session recording', () => {
  const controller: RoomController = { start: vi.fn(async () => {}), stop: vi.fn(async () => {}), liveStream: undefined }
  render(<InterviewRoom controller={controller} state={{ ...idle, phase: 'recording', recordingKind: 'audio', startedAt: 0 }} variant="session"
    messages={[{ role: 'assistant', text: 'Tell me about yourself.' }]} t={t} />)
  expect(screen.getByText(en.chatRail)).toBeTruthy()
  expect(screen.getByText('Tell me about yourself.')).toBeTruthy()
})


it('restores the Meet pre-join screen for an existing interview session before recording', () => {
  const { controller, view } = room()
  view.rerender(<InterviewRoom controller={controller} state={idle} variant="session" t={t} />)
  expect(screen.getByText(en.readyTitle)).toBeTruthy()
  expect(screen.getByRole('button', { name: en.addInterviewer })).toBeTruthy()
})

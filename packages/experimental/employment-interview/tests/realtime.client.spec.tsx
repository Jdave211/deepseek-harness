// @vitest-environment jsdom
/** Realtime interview preferences: consent, provider/model, caps, retention and fallback. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import { RealtimeSection, RealtimeSectionView, type RealtimeInjected } from '../src/client/RealtimeSection.tsx'
import { en } from '../src/client/realtime-locales.ts'
import { DEFAULT_INTERVIEW_REALTIME_SETTINGS, type InterviewRealtimeSettings } from '../src/realtime-settings.ts'

const t: TranslateNS<'employment.interview.realtime'> = key => (en as Record<string, string>)[key] ?? key
type Save = RealtimeInjected['save']
afterEach(cleanup)

function view(settings: Partial<InterviewRealtimeSettings> = {}, save = vi.fn<Save>(async () => true)) {
  render(<RealtimeSectionView settings={{ ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, ...settings }} save={save} t={t} />)
  return { save }
}

it('requires consent before enabling and withdraws enabled when consent turns off', async () => {
  const { save } = view()
  const enabled = screen.getByRole('switch', { name: en.realtimeEnabled }) as HTMLButtonElement
  expect(enabled.disabled).toBe(true)
  fireEvent.click(screen.getByLabelText(en.realtimeConsent))
  await waitFor(() => { expect(save).toHaveBeenCalledWith('consentAcknowledged', true) })
  expect(screen.getByRole<HTMLButtonElement>('switch', { name: en.realtimeEnabled }).disabled).toBe(false)
  fireEvent.click(screen.getByRole('switch', { name: en.realtimeEnabled }))
  expect(save).toHaveBeenCalledWith('enabled', true)
  cleanup()
  const enabledSave = vi.fn<Save>(async () => true)
  view({ consentAcknowledged: true, enabled: true }, enabledSave)
  fireEvent.click(screen.getByLabelText(en.realtimeConsent))
  await waitFor(() => { expect(enabledSave).toHaveBeenCalledWith('consentAcknowledged', false) })
  expect(enabledSave).toHaveBeenCalledWith('enabled', false)
})

it('switches provider with default model sync and preserves a custom model', async () => {
  const { save } = view({ providerId: 'gemini-live', model: DEFAULT_INTERVIEW_REALTIME_SETTINGS.model })
  fireEvent.change(screen.getByRole('combobox', { name: en.realtimeProvider }), { target: { value: 'openai-realtime' } })
  await waitFor(() => {
    expect(save).toHaveBeenCalledWith('providerId', 'openai-realtime')
    expect(save).toHaveBeenCalledWith('model', 'gpt-realtime-2.1')
  })
  expect(screen.getByLabelText<HTMLInputElement>(en.realtimeModel).value).toBe('gpt-realtime-2.1')
  cleanup()
  const customSave = vi.fn<Save>(async () => true)
  view({ providerId: 'openai-realtime', model: 'custom-model' }, customSave)
  fireEvent.change(screen.getByRole('combobox', { name: en.realtimeProvider }), { target: { value: 'gemini-live' } })
  expect(customSave).toHaveBeenCalledWith('providerId', 'gemini-live')
  expect(customSave).not.toHaveBeenCalledWith('model', expect.anything())
  cleanup()
  const backSave = vi.fn<Save>(async () => true)
  view({ providerId: 'gemini-live', model: DEFAULT_INTERVIEW_REALTIME_SETTINGS.model }, backSave)
  fireEvent.change(screen.getByRole('combobox', { name: en.realtimeProvider }), { target: { value: 'gemini-live' } })
  await waitFor(() => { expect(backSave).toHaveBeenCalledWith('model', DEFAULT_INTERVIEW_REALTIME_SETTINGS.model) })
})

it('saves text fields on blur and numeric caps within range only', () => {
  const { save } = view()
  const model = screen.getByLabelText(en.realtimeModel)
  fireEvent.change(model, { target: { value: ' custom ' } })
  fireEvent.blur(model)
  expect(save).toHaveBeenCalledWith('model', 'custom')
  const credential = screen.getByLabelText(en.realtimeCredentialRef)
  fireEvent.change(credential, { target: { value: ' OPENAI_API_KEY ' } })
  fireEvent.blur(credential)
  expect(save).toHaveBeenCalledWith('credentialRef', 'OPENAI_API_KEY')
  const source = screen.getByLabelText(en.realtimePriceSource)
  fireEvent.change(source, { target: { value: ' list ' } })
  fireEvent.blur(source)
  expect(save).toHaveBeenCalledWith('priceSource', 'list')
  const version = screen.getByLabelText(en.realtimePriceVersion)
  fireEvent.change(version, { target: { value: ' v1 ' } })
  fireEvent.blur(version)
  expect(save).toHaveBeenCalledWith('priceVersion', 'v1')

  const seconds = screen.getByLabelText(en.realtimeMaxSession)
  fireEvent.change(seconds, { target: { value: '0' } })
  fireEvent.blur(seconds)
  expect(save).not.toHaveBeenCalledWith('maxSessionSeconds', 0)
  fireEvent.change(seconds, { target: { value: '120' } })
  fireEvent.blur(seconds)
  expect(save).toHaveBeenCalledWith('maxSessionSeconds', 120)
  const spend = screen.getByLabelText(en.realtimeMaxSpend)
  fireEvent.change(spend, { target: { value: '-1' } })
  fireEvent.blur(spend)
  expect(save).not.toHaveBeenCalledWith('maxSpendUSD', -1)
  fireEvent.change(spend, { target: { value: '2.5' } })
  fireEvent.blur(spend)
  expect(save).toHaveBeenCalledWith('maxSpendUSD', 2.5)
  const rate = screen.getByLabelText(en.realtimePricePerMinute)
  fireEvent.change(rate, { target: { value: 'nan' } })
  fireEvent.blur(rate)
  expect(save).not.toHaveBeenCalledWith('usdPerMinute', Number.NaN)
  fireEvent.change(rate, { target: { value: '0.5' } })
  fireEvent.blur(rate)
  expect(save).toHaveBeenCalledWith('usdPerMinute', 0.5)
})

it('updates retention with recording, camera switch and disconnect fallback', async () => {
  const { save } = view()
  fireEvent.change(screen.getByRole('combobox', { name: en.realtimeRetention }), { target: { value: 'transcript-and-recording' } })
  await waitFor(() => {
    expect(save).toHaveBeenCalledWith('retentionMode', 'transcript-and-recording')
    expect(save).toHaveBeenCalledWith('recording', true)
  })
  expect((screen.getByRole('switch', { name: en.realtimeRecording })).getAttribute('aria-checked')).toBe('true')
  fireEvent.click(screen.getByRole('switch', { name: en.realtimeCamera }))
  expect(save).toHaveBeenCalledWith('camera', true)
  fireEvent.change(screen.getByRole('combobox', { name: en.realtimeFallback }), { target: { value: 'text' } })
  expect(save).toHaveBeenCalledWith('disconnectFallback', 'text')
})

it('shows retention labels for ephemeral, transcript and recording modes', () => {
  view({ retentionMode: 'ephemeral' })
  expect(screen.getAllByText(en.realtimeRetentionEphemeral).length).toBeGreaterThan(0)
  cleanup()
  view({ retentionMode: 'transcript-and-recording' })
  expect(screen.getAllByText(en.realtimeRetentionRecording).length).toBeGreaterThan(0)
  cleanup()
  view({ retentionMode: 'transcript' })
  expect(screen.getAllByText(en.realtimeRetentionTranscript).length).toBeGreaterThan(0)
})

it('toggles recording through the retention choice and renders blank numeric values as zero', async () => {
  const { save } = view({ retentionMode: 'transcript' })
  fireEvent.click(screen.getByRole('switch', { name: en.realtimeRecording }))
  await waitFor(() => {
    expect(save).toHaveBeenCalledWith('retentionMode', 'transcript-and-recording')
    expect(save).toHaveBeenCalledWith('recording', true)
  })
  cleanup()
  view({ retentionMode: 'transcript-and-recording' })
  const recording = screen.getByRole('switch', { name: en.realtimeRecording })
  fireEvent.click(recording)
  expect(screen.getByText(en.realtimeEffectiveCap.replace('{seconds}', '600'))).toBeTruthy()
  const seconds = screen.getByLabelText(en.realtimeMaxSession)
  fireEvent.change(seconds, { target: { value: 'abc' } })
  expect(screen.getByText(en.realtimeEffectiveCap.replace('{seconds}', '0'))).toBeTruthy()
})

it('shows effective caps from duration, spend and price and reports save failures', async () => {
  view({ maxSessionSeconds: 900, maxSpendUSD: 3, usdPerMinute: 2, priceSource: 'list', priceVersion: 'v1' })
  expect(screen.getByText(en.realtimeEffectiveCap.replace('{seconds}', '90'))).toBeTruthy()
  cleanup()
  view({ maxSessionSeconds: 600, maxSpendUSD: 0, usdPerMinute: 5 })
  expect(screen.getByText(en.realtimeEffectiveCap.replace('{seconds}', '600'))).toBeTruthy()
  cleanup()
  const save = vi.fn<Save>(async () => false)
  view({ consentAcknowledged: true }, save)
  fireEvent.click(screen.getByRole('switch', { name: en.realtimeEnabled }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en.realtimeSaveFailed) })
  cleanup()
  const okSave = vi.fn<Save>(async () => true)
  view({ consentAcknowledged: true }, okSave)
  fireEvent.click(screen.getByRole('switch', { name: en.realtimeEnabled }))
  await waitFor(() => { expect(screen.getByRole('status').textContent).toBe(en.realtimeSaved) })
})

it('binds the settings hook snapshot for the preferences section', () => {
  const settings: InterviewRealtimeSettings = { ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, consentAcknowledged: true }
  const snapshot: ConfigFormSnapshot<InterviewRealtimeSettings> = {
    status: 'ready', value: settings, base: undefined, user: undefined, revision: 1, writable: true,
  }
  const useRealtime = <Selected,>(selector: (value: ConfigFormSnapshot<InterviewRealtimeSettings>) => Selected): Selected =>
    selector(snapshot)
  render(<RealtimeSection useRealtime={useRealtime} save={vi.fn<Save>(async () => true)} t={t} />)
  expect(screen.getByLabelText<HTMLInputElement>(en.realtimeConsent).checked).toBe(true)
})

// @vitest-environment jsdom
/** Apply automation settings: a full-send switch, its fixed powers, and the run limits. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi, type Mock } from 'vitest'
import { AutomationSectionView } from '../src/client/AutomationSection.tsx'
import { en, zh, type AutomationLocaleKey } from '../src/client/locales.ts'
import { DEFAULT_APPLY_AUTOMATION, type ApplyAutomationSettings } from '../src/automation-settings.ts'

const t = (key: AutomationLocaleKey): string => en[key]
type Save = (field: keyof ApplyAutomationSettings, value: ApplyAutomationSettings[keyof ApplyAutomationSettings]) => Promise<boolean>

function view(settings: ApplyAutomationSettings = DEFAULT_APPLY_AUTOMATION, save = vi.fn<Save>(async () => true)): { save: Mock<Save> } {
  render(<AutomationSectionView settings={settings} save={save} t={t} />)
  return { save }
}

afterEach(cleanup)

it('turns full send on together with its powers', async () => {
  const { save } = view()
  expect(screen.getByText(en.automationPermissions)).toBeTruthy()
  const fullSend = screen.getByRole('switch', { name: en.automationFullSend })
  expect(fullSend.getAttribute('aria-checked')).toBe('false')
  fireEvent.click(fullSend)
  await waitFor(() => {
    expect(save.mock.calls).toEqual([
      ['accountCreation', true],
      ['captcha', true],
      ['mode', 'full-send'],
    ])
  })
})

it('fixes the powers on while full send is enabled', () => {
  view({ ...DEFAULT_APPLY_AUTOMATION, mode: 'full-send', accountCreation: false, captcha: false })
  for (const name of [en.automationAccountCreation, en.automationCaptcha]) {
    const power = screen.getByRole('switch', { name })
    expect(power.getAttribute('aria-checked')).toBe('true')
    expect((power as HTMLButtonElement).disabled).toBe(true)
  }
})

it('lets review mode choose each power', () => {
  const { save } = view()
  fireEvent.click(screen.getByRole('switch', { name: en.automationAccountCreation }))
  expect(save).toHaveBeenCalledWith('accountCreation', true)
  fireEvent.click(screen.getByRole('switch', { name: en.automationCaptcha }))
  expect(save).toHaveBeenCalledWith('captcha', true)
})

it('saves each limit from its row', () => {
  const { save } = view()
  fireEvent.change(screen.getByLabelText(en.automationCadence), { target: { value: '7' } })
  expect(save).toHaveBeenCalledWith('cadenceDays', 7)
  fireEvent.change(screen.getByLabelText(en.automationPerRun), { target: { value: '4' } })
  expect(save).toHaveBeenCalledWith('perRun', 4)
  fireEvent.change(screen.getByLabelText(en.automationWeeklyCap), { target: { value: '12' } })
  expect(save).toHaveBeenCalledWith('weeklyCap', 12)
  fireEvent.change(screen.getByLabelText(en.automationCaptchaBudget), { target: { value: '10' } })
  expect(save).toHaveBeenCalledWith('captchaBudget', 10)
})

it('ignores a limit outside its range', () => {
  const { save } = view()
  fireEvent.change(screen.getByLabelText(en.automationPerRun), { target: { value: '40' } })
  expect(save).not.toHaveBeenCalled()
})

it('describes weekly limits as UTC weeks rather than rolling seven days', () => {
  expect(en.automationWeeklyCapHint).toContain('UTC week')
  expect(en.automationCaptchaBudgetHint).toContain('UTC week')
  expect(en.automationWeeklyCapHint).not.toContain('any seven days')
  expect(zh.automationWeeklyCapHint).toContain('UTC 周')
  expect(zh.automationCaptchaBudgetHint).toContain('UTC 周')
})

it('reports a failed save', async () => {
  const save = vi.fn<Save>(async () => false)
  view(DEFAULT_APPLY_AUTOMATION, save)
  fireEvent.click(screen.getByRole('switch', { name: en.automationFullSend }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en.automationSaveFailed) })
})

it('saves CAPTCHA solver, spend basis and rejects out-of-range decimals', () => {
  const { save } = view()
  fireEvent.change(screen.getByLabelText(en.automationCaptchaSolver), { target: { value: 'twocaptcha' } })
  expect(save).toHaveBeenCalledWith('captchaSolver', 'twocaptcha')
  fireEvent.change(screen.getByLabelText(en.automationCaptchaSpendCap), { target: { value: '4.5' } })
  expect(save).toHaveBeenCalledWith('captchaSpendCapUSD', 4.5)
  fireEvent.change(screen.getByLabelText(en.automationCaptchaAttemptPrice), { target: { value: '0.002' } })
  expect(save).toHaveBeenCalledWith('captchaAttemptPriceUSD', 0.002)
  const calls = save.mock.calls.length
  fireEvent.change(screen.getByLabelText(en.automationCaptchaSpendCap), { target: { value: '-1' } })
  fireEvent.change(screen.getByLabelText(en.automationCaptchaAttemptPrice), { target: { value: '2000' } })
  expect(save).toHaveBeenCalledTimes(calls)
  const source = screen.getByLabelText(en.automationCaptchaPriceSource)
  fireEvent.change(source, { target: { value: ' provider-list ' } })
  fireEvent.blur(source)
  expect(save).toHaveBeenCalledWith('captchaPriceSource', 'provider-list')
  const version = screen.getByLabelText(en.automationCaptchaPriceVersion)
  fireEvent.change(version, { target: { value: ' 2026-12-17 ' } })
  fireEvent.blur(version)
  expect(save).toHaveBeenCalledWith('captchaPriceVersion', '2026-12-17')
})

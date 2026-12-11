// @vitest-environment jsdom
/** Apply automation settings: modes, powers, limits and save feedback. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi, type Mock } from 'vitest'
import { AutomationSectionView } from '../src/client/AutomationSection.tsx'
import { en, type AutomationLocaleKey } from '../src/client/locales.ts'
import { DEFAULT_APPLY_AUTOMATION, type ApplyAutomationSettings } from '../src/automation-settings.ts'

const t = (key: AutomationLocaleKey): string => en[key]
type Save = (field: keyof ApplyAutomationSettings, value: ApplyAutomationSettings[keyof ApplyAutomationSettings]) => Promise<boolean>

function view(settings: ApplyAutomationSettings = DEFAULT_APPLY_AUTOMATION): { save: Mock<Save> } {
  const save = vi.fn<Save>(async () => true)
  render(<AutomationSectionView settings={settings} save={save} t={t} />)
  return { save }
}

afterEach(cleanup)

it('shows the review mode and saves a full-send choice', () => {
  const { save } = view()
  expect(screen.getByText(en.automationTitle)).toBeTruthy()
  expect(screen.getByRole('tab', { name: en.automationReview }).getAttribute('aria-selected')).toBe('true')
  fireEvent.click(screen.getByRole('tab', { name: en.automationFullSend }))
  expect(save).toHaveBeenCalledWith('mode', 'full-send')
})

it('saves account creation, CAPTCHA and run limits', () => {
  const { save } = view()
  fireEvent.click(screen.getByLabelText(en.automationAccountCreation))
  expect(save).toHaveBeenCalledWith('accountCreation', true)
  fireEvent.click(screen.getByLabelText(en.automationCaptcha))
  expect(save).toHaveBeenCalledWith('captcha', true)
  fireEvent.change(screen.getByLabelText(en.automationPerRun), { target: { value: '4' } })
  expect(save).toHaveBeenCalledWith('perRun', 4)
  fireEvent.change(screen.getByLabelText(en.automationCaptchaBudget), { target: { value: '10' } })
  expect(save).toHaveBeenCalledWith('captchaBudget', 10)
})

it('reports a failed save', async () => {
  const save = vi.fn<Save>(async () => false)
  render(<AutomationSectionView settings={DEFAULT_APPLY_AUTOMATION} save={save} t={t} />)
  fireEvent.click(screen.getByRole('tab', { name: en.automationFullSend }))
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en.automationSaveFailed) })
})

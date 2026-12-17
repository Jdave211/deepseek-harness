// @vitest-environment jsdom
/** Mail settings section: provider selection, account identity, credential status and save failures. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { TranslateNS } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConfigFormSnapshot } from '@deepseek-ai/dsh-client-ui-settings/client'
import '../src/client/index.ts'
import { MailSection, MailSectionView, type MailInjected } from '../src/client/MailSection.tsx'
import { en, zh } from '../src/client/locales.ts'
import { DEFAULT_MAIL_SETTINGS, type MailSettings } from '../src/mail-settings.ts'

const t: TranslateNS<'employment.mail'> = key => (en as Record<string, string>)[key] ?? key
type Save = MailInjected['save']

afterEach(cleanup)

function view(settings: Partial<MailSettings> = {}, options: {
  readonly credentialConfigured?: boolean
  readonly save?: ReturnType<typeof vi.fn<Save>>
  readonly saveCredential?: ReturnType<typeof vi.fn<(ref: string, value: string) => Promise<boolean>>>
} = {}) {
  const save = options.save ?? vi.fn<Save>(async () => true)
  const saveCredential = options.saveCredential ?? vi.fn(async () => true)
  render(<MailSectionView settings={{ ...DEFAULT_MAIL_SETTINGS, ...settings }} credentialConfigured={options.credentialConfigured}
    save={save} saveCredential={saveCredential} t={t} />)
  return { save, saveCredential }
}

it('shows disabled state and switches provider selection', async () => {
  const { save } = view()
  expect(screen.getByText(en.mailDisabledNotice)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(en.mailProvider), { target: { value: 'agentmail' } })
  await waitFor(() => { expect(save).toHaveBeenCalledWith('provider', 'agentmail') })
  expect(screen.getByLabelText(en.mailAuthMode)).toBeTruthy()
  fireEvent.change(screen.getByLabelText(en.mailProvider), { target: { value: 'gmail' } })
  expect(screen.getByText(en.mailGmailNotice)).toBeTruthy()
  expect(screen.queryByLabelText(en.mailAuthMode)).toBeNull()
})

it('saves account, auth mode and credential reference on change or blur', async () => {
  const { save } = view({ provider: 'agentmail' })
  const account = screen.getByLabelText(en.mailAccount)
  fireEvent.change(account, { target: { value: ' Inbox@Example.Test ' } })
  fireEvent.blur(account)
  await waitFor(() => { expect(save).toHaveBeenCalledWith('accountId', 'Inbox@Example.Test') })
  fireEvent.change(screen.getByLabelText(en.mailAuthMode), { target: { value: 'oauth' } })
  expect(save).toHaveBeenCalledWith('authMode', 'oauth')
  const ref = screen.getByLabelText(en.mailCredentialRef)
  fireEvent.change(ref, { target: { value: 'CUSTOM_KEY' } })
  fireEvent.blur(ref)
  expect(save).toHaveBeenCalledWith('credentialRef', 'CUSTOM_KEY')
})

it('reports credential configuration state and saves a new API key without echoing it', async () => {
  const saveCredential = vi.fn(async () => true)
  view({ provider: 'agentmail', credentialRef: 'AGENTMAIL_API_KEY' }, { credentialConfigured: true, saveCredential })
  expect(screen.getByText(en.mailStatusConnected)).toBeTruthy()
  const key = screen.getByLabelText(en.mailApiKey)
  const button = screen.getByRole('button', { name: en.mailSaveKey }) as HTMLButtonElement
  expect(button.disabled).toBe(true)
  fireEvent.change(key, { target: { value: 'secret-value' } })
  expect(button.disabled).toBe(false)
  fireEvent.click(button)
  await waitFor(() => { expect(saveCredential).toHaveBeenCalledWith('AGENTMAIL_API_KEY', 'secret-value') })
  await waitFor(() => { expect((key as HTMLInputElement).value).toBe('') })
  cleanup()
  view({ provider: 'agentmail' }, { credentialConfigured: false })
  expect(screen.getByText(en.mailStatusNotConnected)).toBeTruthy()
})

it('reports failed provider and credential saves in localized alerts', async () => {
  const save = vi.fn<Save>(async () => false)
  const saveCredential = vi.fn(async () => false)
  view({ provider: 'agentmail' }, { save, saveCredential })
  fireEvent.change(screen.getByLabelText(en.mailAuthMode), { target: { value: 'api-key' } })
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en.mailSaveFailed) })
  fireEvent.change(screen.getByLabelText(en.mailApiKey), { target: { value: 'key' } })
  fireEvent.click(screen.getByRole('button', { name: en.mailSaveKey }))
  await waitFor(() => {
    expect(screen.getAllByRole('alert').some(node => node.textContent === en.mailSaveFailed)).toBe(true)
  })
})

it('handles rejected save and credential promises and blank key clicks', async () => {
  const save = vi.fn<Save>(async () => { throw new Error('offline') })
  const saveCredential = vi.fn(async () => { throw new Error('offline') })
  view({ provider: 'agentmail' }, { save, saveCredential })
  fireEvent.change(screen.getByLabelText(en.mailAuthMode), { target: { value: 'oauth' } })
  await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(en.mailSaveFailed) })
  fireEvent.click(screen.getByRole('button', { name: en.mailSaveKey }))
  fireEvent.change(screen.getByLabelText(en.mailApiKey), { target: { value: 'key' } })
  fireEvent.click(screen.getByRole('button', { name: en.mailSaveKey }))
  await waitFor(() => { expect(saveCredential).toHaveBeenCalled() })
})

it('loads credential status through the bound settings hook and handles failed status reads', async () => {
  const settings: MailSettings = { ...DEFAULT_MAIL_SETTINGS, provider: 'agentmail', credentialRef: 'MY_KEY' }
  const snapshot: ConfigFormSnapshot<MailSettings> = {
    status: 'ready', value: settings, base: undefined, user: undefined, revision: 1, writable: true,
  }
  const useMail = <Selected,>(selector: (value: ConfigFormSnapshot<MailSettings>) => Selected): Selected => selector(snapshot)
  const save = vi.fn<Save>(async () => true)
  const describeCredential = vi.fn(async () => true)
  const { rerender } = render(<MailSection useMail={useMail} save={save} describeCredential={describeCredential}
    saveCredential={async () => true} t={t} />)
  await waitFor(() => { expect(screen.getByText(en.mailStatusConnected)).toBeTruthy() })
  expect(describeCredential).toHaveBeenCalledWith('MY_KEY')

  const failing = vi.fn(async () => { throw new Error('unavailable') })
  rerender(<MailSection useMail={useMail} save={save} describeCredential={failing} saveCredential={async () => true} t={t} />)
  await waitFor(() => { expect(failing).toHaveBeenCalled() })
  expect(screen.queryByText(en.mailStatusConnected)).toBeNull()
  expect(screen.queryByText(en.mailStatusNotConnected)).toBeNull()
})

it('keeps every translation key in sync', () => {
  expect(Object.keys(zh).sort()).toEqual(Object.keys(en).sort())
  expect(en.mailDisabledNotice).toContain('refuse')
})

it('ignores credential status results after unmount and clamps a blank credential reference', async () => {
  const settings: MailSettings = { ...DEFAULT_MAIL_SETTINGS, provider: 'agentmail', credentialRef: '   ' }
  const snapshot: ConfigFormSnapshot<MailSettings> = {
    status: 'ready', value: settings, base: undefined, user: undefined, revision: 1, writable: true,
  }
  const useMail = <Selected,>(selector: (value: ConfigFormSnapshot<MailSettings>) => Selected): Selected => selector(snapshot)
  let resolveStatus: ((value: boolean) => void) | undefined
  const describeCredential = vi.fn(async () => await new Promise<boolean>((resolve) => { resolveStatus = resolve }))
  const saveCredential = vi.fn(async () => true)
  const { unmount } = render(<MailSection useMail={useMail} save={async () => true} describeCredential={describeCredential}
    saveCredential={saveCredential} t={t} />)
  unmount()
  resolveStatus?.(true)
  await Promise.resolve()
  render(<MailSectionView settings={settings} save={async () => true} saveCredential={saveCredential} t={t} />)
  fireEvent.change(screen.getByLabelText(en.mailApiKey), { target: { value: 'key' } })
  fireEvent.click(screen.getByRole('button', { name: en.mailSaveKey }))
  expect(saveCredential).not.toHaveBeenCalled()
})

it('handles a rejected status read while mounted and after unmount', async () => {
  const settings: MailSettings = { ...DEFAULT_MAIL_SETTINGS, provider: 'agentmail', credentialRef: 'KEY' }
  const snapshot: ConfigFormSnapshot<MailSettings> = {
    status: 'ready', value: settings, base: undefined, user: undefined, revision: 1, writable: true,
  }
  const useMail = <Selected,>(selector: (value: ConfigFormSnapshot<MailSettings>) => Selected): Selected => selector(snapshot)
  let rejectStatus: ((error: Error) => void) | undefined
  const describeCredential = vi.fn(async () => await new Promise<boolean>((_resolve, reject) => { rejectStatus = reject }))
  const { unmount } = render(<MailSection useMail={useMail} save={async () => true} describeCredential={describeCredential}
    saveCredential={async () => true} t={t} />)
  rejectStatus?.(new Error('unavailable'))
  await waitFor(() => { expect(describeCredential).toHaveBeenCalled() })
  unmount()
  cleanup()
  const second = render(<MailSection useMail={useMail} save={async () => true} describeCredential={describeCredential}
    saveCredential={async () => true} t={t} />)
  second.unmount()
  rejectStatus?.(new Error('late'))
  await Promise.resolve()
})

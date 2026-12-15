// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { IntegrationConnection, type IntegrationConnectionProps } from '../src/client/IntegrationConnection.tsx'
import type { IntegrationId } from '../src/client/integration-artwork.ts'
import { presetDraft } from '../src/client/integration-presets.ts'
import { entryFromDraft } from '../src/server-form.ts'
import type { CustomServersState } from '../src/client/custom-servers-store.ts'
import type { ConnectorsState } from '../src/client/connectors-store.ts'
import type { SignInState } from '../src/client/integration-sign-in-store.ts'
import type { LocalIntegration } from '../src/types.ts'
import { en, type ConnectorsLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

function setup(integration: IntegrationId, configured = false) {
  const local = integration === 'microsoft-365' || integration === 'google-workspace'
  const custom = createSnapshotStore<CustomServersState>({ status: 'ready', revision: 'r1', saving: false, failure: undefined, probes: {},
    servers: configured && local ? [{ id: `server-${integration}`, name: integration, state: 'on', inherited: false,
      raw: entryFromDraft(presetDraft(integration)).entry }] : [],
  })
  const bundles = createSnapshotStore<ConnectorsState>({ status: 'ready', connectors: { '@deepseek-ai/dsh-notion': 'enabled', '@deepseek-ai/dsh-linear': 'missing' }, busy: [], failed: null })
  const accounts = createSnapshotStore<Readonly<Partial<Record<LocalIntegration, SignInState>>>>({})
  const actions = { ensure: vi.fn(), retry: vi.fn(), save: vi.fn(async () => true), remove: vi.fn(), setEnabled: vi.fn(), probe: vi.fn(),
    dismissFailure: vi.fn(),
    signIn: vi.fn(), resetSignIn: vi.fn(), ensureBundles: vi.fn(), retryBundles: vi.fn(), enableBundle: vi.fn(),
    install: vi.fn(), openPackage: vi.fn(), setView: vi.fn(),
    renderFactorySlot: vi.fn(() => <button type="button">Provider sign-in</button>) }
  const props = { ...actions, integration, version: '1.2.3', useCustomServers: bindSnapshotSelector(custom), useConnectors: bindSnapshotSelector(bundles),
    useIntegrationSignIn: bindSnapshotSelector(accounts),
    t: ((key: ConnectorsLocaleKey, params?: Record<string, string>) => Object.entries(params ?? {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), en[key])) as IntegrationConnectionProps['t'],
  } as IntegrationConnectionProps
  render(<IntegrationConnection {...props} />)
  return { actions, custom, bundles, accounts }
}

it.each(['apollo', 'firecrawl', 'hunter', 'calendly'] as const)('prepares %s account sign-in without server fields', (id) => {
  const { actions, custom } = setup(id)
  expect(screen.queryByRole('textbox')).toBeNull()
  expect(screen.queryByText('Add an MCP server')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: `Enable ${en[`${id}.title`]}` }))
  expect(actions.save).toHaveBeenCalledExactlyOnceWith(presetDraft(id))
  act(() => { custom.set({ ...custom.getSnapshot(), servers: [{ id: 'saved', name: id, state: 'on', inherited: false, raw: entryFromDraft(presetDraft(id)).entry }] }) })
  expect(actions.renderFactorySlot).toHaveBeenLastCalledWith('connector.account', { account: `mcp:${id}`, presentation: 'section' })
  fireEvent.click(screen.getByRole('button', { name: 'Advanced settings' }))
  expect(actions.setView).toHaveBeenCalledExactlyOnceWith({ kind: 'server', id: 'saved' })
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
  expect(actions.probe).toHaveBeenCalledExactlyOnceWith(id)
})

it.each(['perplexity', 'github'] as const)('asks only for the %s key and clears it after saving', async (id) => {
  const { actions } = setup(id)
  expect(screen.queryByRole('textbox', { name: 'URL' })).toBeNull()
  const key = screen.getByLabelText('API key or access token')
  expect(key.getAttribute('type')).toBe('password')
  expect(screen.getByRole('button', { name: 'Save key' }).hasAttribute('disabled')).toBe(true)
  fireEvent.change(key, { target: { value: 'synthetic-api-key' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save key' }))
  expect(actions.save).toHaveBeenCalledExactlyOnceWith({ ...presetDraft(id), token: 'synthetic-api-key' }, undefined)
  await waitFor(() => { expect((key as HTMLInputElement).value).toBe('') })
})

it('keeps Google app registration behind a single setup section and protects its secret', () => {
  const { actions } = setup('google-workspace')
  expect(document.querySelector('details')?.open).toBe(false)
  expect(screen.queryByRole('textbox', { name: 'URL' })).toBeNull()
  fireEvent.click(screen.getByText('Google app setup (one time)'))
  fireEvent.change(screen.getByLabelText('Google client ID'), { target: { value: 'client.apps.googleusercontent.com' } })
  fireEvent.change(screen.getByLabelText('Google client secret'), { target: { value: 'synthetic-client-secret' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save connection' }))
  const draft = presetDraft('google-workspace')
  expect(actions.save).toHaveBeenCalledExactlyOnceWith({ ...draft, env: [
    { key: 'GOOGLE_OAUTH_CLIENT_ID', value: 'client.apps.googleusercontent.com', secret: false },
    { key: 'GOOGLE_OAUTH_CLIENT_SECRET', value: 'synthetic-client-secret', secret: true },
  ] }, undefined)
})

it.each(['google-workspace', 'microsoft-365'] as const)('starts and checks %s account sign-in through the helper', (id) => {
  const { actions, accounts } = setup(id, true)
  if (id === 'google-workspace') fireEvent.change(screen.getByRole('textbox', { name: 'Google email' }), { target: { value: 'person@example.test' } })
  fireEvent.click(screen.getByRole('button', { name: `Sign in to ${en[`${id}.title`]}` }))
  expect(actions.signIn).toHaveBeenCalledWith(id, 'begin', id === 'google-workspace' ? 'person@example.test' : '')
  act(() => { accounts.set({ [id]: { busy: false, failed: false, result: { phase: 'waiting', url: id === 'google-workspace' ? 'https://accounts.google.com/o/oauth2/auth' : 'https://microsoft.com/devicelogin',
    ...id === 'microsoft-365' ? { code: 'TEST-CODE' } : {} } } }) })
  expect(screen.getByRole('link', { name: 'Open sign-in page' })).toBeTruthy()
  if (id === 'microsoft-365') expect(screen.getByText('TEST-CODE')).toBeTruthy()
  expect(screen.queryByText('Account connected')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Check account' }))
  expect(actions.signIn).toHaveBeenLastCalledWith(id, 'check', id === 'google-workspace' ? 'person@example.test' : '')
  act(() => { accounts.set({ [id]: { busy: false, failed: false, result: { phase: 'connected' } } }) })
  expect(screen.getByText('Account connected')).toBeTruthy()
})

it('installs a supported bundle from setup and shows existing bundles’ account controls directly', () => {
  const { actions } = setup('linear')
  fireEvent.click(screen.getByRole('button', { name: 'Enable Linear' }))
  expect(actions.install).toHaveBeenCalledExactlyOnceWith({ spec: '@deepseek-ai/dsh-linear@1.2.3', title: 'Linear', version: '1.2.3' })
  cleanup()
  const notion = setup('notion')
  expect(notion.actions.renderFactorySlot).toHaveBeenCalledWith('connector.account', { account: 'mcp:notion', presentation: 'section' })
  fireEvent.click(screen.getByRole('button', { name: 'Advanced settings' }))
  expect(notion.actions.openPackage).toHaveBeenCalledExactlyOnceWith('@deepseek-ai/dsh-notion')
})

// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { LinkedInConnection, type LinkedInConnectionProps } from '../src/client/LinkedInConnection.tsx'
import type { CustomServer, CustomServersState } from '../src/client/custom-servers-store.ts'
import { en, type ConnectorsLocaleKey } from '../src/client/locales.ts'
import { presetDraft } from '../src/client/integration-presets.ts'

afterEach(cleanup)

function setup(server?: CustomServer) {
  const store = createSnapshotStore<CustomServersState>({ status: 'ready', revision: 'r1', servers: server === undefined ? [] : [server],
    saving: false, failure: undefined, probes: {} })
  const actions = { ensure: vi.fn(), retry: vi.fn(), save: vi.fn(async () => true), remove: vi.fn(), setEnabled: vi.fn(),
    probe: vi.fn(), dismissFailure: vi.fn(), setView: vi.fn(), renderFactorySlot: vi.fn(() => <div data-account-controls />) }
  const props = { ...actions, useCustomServers: bindSnapshotSelector(store),
    t: ((key: ConnectorsLocaleKey, params?: Record<string, string>) => Object.entries(params ?? {}).reduce((text, [name, value]) => text.replaceAll(`{${name}}`, value), en[key])) as LinkedInConnectionProps['t'],
  } as LinkedInConnectionProps
  render(<LinkedInConnection {...props} />)
  return { actions, store }
}

const SERVER: CustomServer = { id: 'mcp-server-linkedin', name: 'linkedin', state: 'on', inherited: false,
  raw: { serverName: 'linkedin', url: 'https://api.unipile.com/mcp', transport: 'streamable-http', oauth: { credentialKey: 'mcp-client/linkedin' } } }

it('enables the OAuth server without requesting API keys or claiming a LinkedIn account is linked', () => {
  const { actions, store } = setup()
  expect(actions.ensure).toHaveBeenCalledOnce()
  expect(screen.getByText(en['linkedin.linkInstructions'])).toBeTruthy()
  expect(screen.getByRole('link', { name: en['linkedin.dashboard'] }).getAttribute('href')).toBe('https://dashboardv2.unipile.com')
  expect(screen.getByRole('link', { name: en['linkedin.guide'] }).getAttribute('href')).toBe('https://developer.unipile.com/v2.0/docs/user-mcp')
  expect(screen.queryByRole('textbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Enable LinkedIn' }))
  expect(actions.save).toHaveBeenCalledExactlyOnceWith(presetDraft('linkedin'))
  expect(actions.renderFactorySlot).not.toHaveBeenCalled()
  act(() => { store.set({ ...store.getSnapshot(), saving: true }) })
  expect(screen.getByRole('button', { name: 'Enable LinkedIn' }).hasAttribute('disabled')).toBe(true)
  act(() => { store.set({ ...store.getSnapshot(), saving: false, servers: [SERVER] }) })
  expect(screen.queryByRole('button', { name: 'Enable LinkedIn' })).toBeNull()
  expect(actions.renderFactorySlot).toHaveBeenLastCalledWith('connector.account', { account: 'mcp:linkedin', presentation: 'section' })
  fireEvent.click(screen.getByRole('button', { name: 'Connection settings' }))
  expect(actions.setView).toHaveBeenCalledExactlyOnceWith({ kind: 'server', id: SERVER.id })
})

it('re-enables a saved disabled connection instead of creating another', () => {
  const { actions } = setup({ ...SERVER, state: 'off' })
  fireEvent.click(screen.getByRole('button', { name: 'Re-enable connection' }))
  expect(actions.setEnabled).toHaveBeenCalledExactlyOnceWith(SERVER.id, true)
  expect(actions.save).not.toHaveBeenCalled()
  expect(actions.renderFactorySlot).not.toHaveBeenCalled()
})

it('shows a server startup failure and keeps settings reachable', () => {
  const { actions } = setup({ ...SERVER, state: 'failed', error: 'Transport unavailable' })
  expect(screen.getByRole('alert').textContent).toContain('Transport unavailable')
  expect(screen.queryByRole('button', { name: 'Re-enable connection' })).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Connection settings' }))
  expect(actions.setView).toHaveBeenCalled()
})

it('keeps setup failures visible and offers retry for unavailable state', () => {
  const { actions, store } = setup()
  act(() => { store.set({ ...store.getSnapshot(), status: 'error', failure: { kind: 'refused', message: 'Could not save' } }) })
  expect(screen.getAllByRole('alert').map(node => node.textContent).join(' ')).toContain('Could not save')
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }))
  fireEvent.click(screen.getByRole('button', { name: 'Close' }))
  expect(actions.retry).toHaveBeenCalledOnce()
  expect(actions.dismissFailure).toHaveBeenCalledOnce()
  expect(screen.getByRole('button', { name: 'Enable LinkedIn' }).hasAttribute('disabled')).toBe(true)
  act(() => { store.set({ ...store.getSnapshot(), status: 'unavailable', failure: { kind: 'conflict', message: '' } }) })
  expect(screen.getByText(en['custom.conflict'])).toBeTruthy()
})

it('shows transport test progress and outcomes without claiming a linked account', () => {
  const { actions, store } = setup(SERVER)
  fireEvent.click(screen.getByRole('button', { name: 'Test connection' }))
  expect(actions.probe).toHaveBeenCalledExactlyOnceWith('linkedin')
  act(() => { store.set({ ...store.getSnapshot(), probes: { linkedin: { status: 'running' } } }) })
  expect(screen.getByRole('status').textContent).toBe(en['custom.probing'])
  expect(screen.getByRole('button', { name: 'Test connection' }).hasAttribute('disabled')).toBe(true)
  act(() => { store.set({ ...store.getSnapshot(), probes: { linkedin: { status: 'passed', tools: 4, truncated: false } } }) })
  expect(screen.getByRole('status').textContent).toContain('4')
  act(() => { store.set({ ...store.getSnapshot(), probes: { linkedin: { status: 'failed', message: 'Sign in required' } } }) })
  expect(screen.getByRole('alert').textContent).toContain('Sign in required')
})

it('reports a saved connection without OAuth and leaves its settings reachable', () => {
  const { actions } = setup({ ...SERVER, raw: { transport: 'streamable-http' } })
  expect(screen.getByRole('alert').textContent).toBe(en['linkedin.needsOAuth'])
  expect(actions.renderFactorySlot).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Connection settings' }))
  expect(actions.setView).toHaveBeenCalled()
})

it.each(['idle', 'loading'] as const)('shows pending setup while the server list is %s', (status) => {
  const { store } = setup()
  act(() => { store.set({ ...store.getSnapshot(), status }) })
  expect(screen.getByRole('status').textContent).toBe(en['catalogue.loading'])
  expect(screen.getByRole('button', { name: 'Enable LinkedIn' }).hasAttribute('disabled')).toBe(true)
})

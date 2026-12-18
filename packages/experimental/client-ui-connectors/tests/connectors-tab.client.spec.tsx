// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState, type ReactNode } from 'react'
import { afterEach, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { ConnectorsTab, type ConnectorsTabProps } from '../src/client/ConnectorsTab.tsx'
import type { ConnectorsState } from '../src/client/connectors-store.ts'
import type { CustomServersState } from '../src/client/custom-servers-store.ts'
import type { ConnectorsActionOwnerProps, IntegrationConnectionOwnerProps } from '../src/client/ConnectorsTab.tsx'
import type { CustomServersOwnerProps } from '../src/client/CustomServersSection.tsx'
import { en, type ConnectorsLocaleKey } from '../src/client/locales.ts'

afterEach(cleanup)

function renderCatalogue(status: ConnectorsState['status'] = 'ready', version: string | null = '1.2.3') {
  const store = createSnapshotStore<ConnectorsState>({ status, connectors: {
    '@deepseek-ai/dsh-notion': 'enabled', '@deepseek-ai/dsh-linear': 'missing',
  }, busy: [], failed: null })
  const custom = createSnapshotStore<CustomServersState>({ status: 'ready', revision: 'r1', servers: [], saving: false, failure: undefined, probes: {} })
  const actions = {
    ensure: vi.fn(), retry: vi.fn(), install: vi.fn(), openPackage: vi.fn(), setEnabled: vi.fn(),
    ensureCustom: vi.fn(), retryCustom: vi.fn(), refresh: vi.fn(), openAdvanced: vi.fn(), addPlugin: vi.fn(), update: vi.fn(),
    openPage: vi.fn(), closePage: vi.fn(),
  }
  const props = {
    ...actions, version: version ?? undefined, installed: [{ name: 'my-plugin', title: 'My plugin' },
      { name: '@deepseek-ai/dsh-employment-apply', title: 'Apply capabilities' },
      { name: '@deepseek-ai/dsh-employment-resume', title: 'Resume PDF tools' },
      ...['Feishu', 'WeCom', 'DingTalk'].map(title => ({ name: `@deepseek-ai/dsh-${title.toLowerCase()}`, title }))], refreshing: false,
    t: ((key: ConnectorsLocaleKey, params?: Record<string, string>) => Object.entries(params ?? {}).reduce((text, [key, value]) => text.replaceAll(`{${key}}`, value), en[key])) as ConnectorsTabProps['t'],
    useConnectors: bindSnapshotSelector(store), useCustomServers: bindSnapshotSelector(custom),
    renderSlot: vi.fn((name: string, owner: CustomServersOwnerProps | ConnectorsActionOwnerProps | IntegrationConnectionOwnerProps) => {
      if (name === 'connectors.integration') {
        const integration = 'integration' in owner ? owner.integration : ''
        return <div data-integration-connection={integration}><button type="button" onClick={() => { owner.setView({ kind: 'list' }) }}>Done</button></div>
      }
      const view = 'view' in owner ? owner.view : undefined
      return (
        <div data-server-view={JSON.stringify(view)}>
          <button type="button" onClick={() => { owner.setView({ kind: 'list' }) }}>Done</button>
        </div>
      )
    }),
  } as ConnectorsTabProps
  function Page(): ReactNode {
    const [page, setPage] = useState<string>()
    return <ConnectorsTab {...props} page={page}
      openPage={(key) => { actions.openPage(key); setPage(key) }}
      closePage={() => { actions.closePage(); setPage(undefined) }} />
  }
  render(<Page />)
  return { actions, props, store, custom }
}

it('combines integrations and plugins with brand artwork and no built-in configuration or tab split', () => {
  const { actions } = renderCatalogue()
  expect(screen.getByRole('heading', { name: 'Plugins' })).toBeTruthy()
  expect(screen.getByRole('navigation', { name: 'Installed' }).textContent).toContain('Notion')
  expect(screen.getByRole('navigation', { name: 'Installed' }).textContent).toContain('My plugin')
  expect(screen.queryByRole('tab')).toBeNull()
  expect(screen.queryByText('Apply capabilities')).toBeNull()
  expect(screen.queryByText('Resume PDF tools')).toBeNull()
  expect(screen.queryByRole('heading', { name: 'Popular' })).toBeNull()
  expect(within(screen.getByRole('region', { name: 'Documents & trackers' })).getByText('Google Workspace')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Contacts & outreach' })).getByText('Apollo')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Contacts & outreach' })).getByText('LinkedIn')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Research & portfolio' })).getByText('GitHub')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Interviews & scheduling' })).getByText('Calendly')).toBeTruthy()
  for (const name of ['Team communication', 'Feishu', 'WeCom', 'DingTalk']) expect(screen.queryByText(name)).toBeNull()
  expect(document.querySelectorAll('[data-connector] [data-brand-logo]')).toHaveLength(document.querySelectorAll('[data-connector]').length)
  expect(actions.ensure).toHaveBeenCalledOnce()
  expect(actions.ensureCustom).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Advanced plugin settings' }))
  expect(actions.openAdvanced).toHaveBeenCalledOnce()
})

it('searches tools and plugins, including an empty result', () => {
  renderCatalogue()
  const search = screen.getByRole('searchbox', { name: 'Search plugins' })
  fireEvent.change(search, { target: { value: 'perplexity' } })
  expect(document.querySelectorAll('[data-connector]')).toHaveLength(1)
  expect(screen.queryByText('Gmail')).toBeNull()
  fireEvent.change(search, { target: { value: 'not a tool' } })
  expect(screen.getByRole('status').textContent).toBe('No matching plugins.')
})

it('opens guided setup for missing and installed bundles without changing their state', () => {
  const { actions } = renderCatalogue()
  fireEvent.click(screen.getByRole('button', { name: 'Connect Linear' }))
  expect(actions.openPage).toHaveBeenCalledWith('integration:linear')
  expect(actions.install).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  fireEvent.click(screen.getByRole('button', { name: 'Open Notion' }))
  expect(actions.openPage).toHaveBeenLastCalledWith('integration:notion')
  expect(actions.openPackage).not.toHaveBeenCalled()
  expect(actions.setEnabled).not.toHaveBeenCalled()
})

it.each(['Apollo', 'Perplexity', 'Firecrawl', 'GitHub', 'Hunter', 'Calendly'])('opens the editable official %s connection and returns to the catalogue', (name) => {
  const { actions } = renderCatalogue()
  fireEvent.click(screen.getByRole('button', { name: `Connect ${name}` }))
  expect(actions.openPage).toHaveBeenCalledWith(`integration:${name.toLowerCase()}`)
  expect(document.querySelector('[data-integration-connection]')?.getAttribute('data-integration-connection')).toBe(name.toLowerCase())
  expect(screen.queryByRole('searchbox')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByRole('searchbox')).toBeTruthy()
})

it('offers both plugin installation and a custom connection through Add', () => {
  const { actions } = renderCatalogue()
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  fireEvent.click(screen.getByRole('menuitem', { name: 'Install a plugin' }))
  expect(actions.addPlugin).toHaveBeenCalledOnce()
  fireEvent.click(screen.getByRole('button', { name: 'Add' }))
  fireEvent.click(screen.getByRole('menuitem', { name: en['custom.add'] }))
  expect(actions.openPage).toHaveBeenCalledWith('new')
})

it('opens the LinkedIn connection page from the catalogue and installed sidebar', () => {
  const { actions, custom } = renderCatalogue()
  expect(document.querySelector('[data-connector="linkedin"]')?.tagName).toBe('LI')
  fireEvent.click(screen.getByRole('button', { name: 'Connect LinkedIn' }))
  expect(actions.openPage).toHaveBeenCalledWith('integration:linkedin')
  expect(document.querySelector('[data-integration-connection="linkedin"]')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Done' }))
  act(() => { custom.set({ ...custom.getSnapshot(), servers: [{ id: 'mcp-server-linkedin', name: 'linkedin', state: 'on', inherited: false }] }) })
  expect(document.querySelectorAll('[data-connector="linkedin"]')).toHaveLength(1)
  fireEvent.click(within(screen.getByRole('navigation', { name: 'Installed' })).getByRole('button', { name: 'LinkedIn' }))
  expect(actions.openPage).toHaveBeenLastCalledWith('integration:linkedin')
})

it('shows loading and recoverable read failures, while preventing installs without a build version', () => {
  const { actions, store } = renderCatalogue('loading', null)
  expect(screen.getByRole('status').textContent).toContain('Loading')
  expect(screen.getByRole('button', { name: 'Connect Linear' }).hasAttribute('disabled')).toBe(true)
  act(() => { store.set({ ...store.getSnapshot(), status: 'error' }) })
  expect(screen.getByRole('alert').textContent).toContain(en.loadFailed)
  fireEvent.click(screen.getByRole('button', { name: en.retry }))
  expect(actions.retry).toHaveBeenCalledOnce()
  expect(actions.retryCustom).toHaveBeenCalledOnce()
  act(() => { store.set({ ...store.getSnapshot(), status: 'ready' }) })
  expect(screen.queryByRole('alert')).toBeNull()
})


it.each([['Google Workspace', 'google-workspace'], ['Microsoft 365', 'microsoft-365']])('opens the %s local adapter setup', (title, id) => {
  const { actions } = renderCatalogue()
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: title } })
  expect(screen.queryByText('No matching plugins.')).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: `Connect ${title}` }))
  expect(actions.openPage).toHaveBeenCalledWith(`integration:${id}`)
  expect(document.querySelector('[data-integration-connection]')?.getAttribute('data-integration-connection')).toBe(id)
})

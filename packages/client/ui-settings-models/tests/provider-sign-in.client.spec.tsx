// @vitest-environment jsdom
/** Provider account setup renders safe prompts, enables the route after commitment and cancels on unmount. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { ProviderSignInId, ProviderSignInPromptId, ProviderSignInView } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { SettingsNamespaceView } from '@deepseek-ai/dsh-api-remotes/client'
import { ProviderSignIn } from '../src/client/ProviderSignIn.tsx'
import type { ModelsOperations } from '../src/client/operations.ts'
import type { ProviderRow } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const row: ProviderRow = {
  entry: {
    provider: 'claude-agent', displayName: 'Claude Agent', settingsNs: 'llm-pi-ai',
    settingsPath: ['providers', 'claude-agent'], active: false,
  },
  configured: false, removable: false, adapterNs: 'llm-pi-ai', apiKeyEnv: undefined, credential: undefined,
}
const id = 'fixture-attempt' as ProviderSignInId
const prompt = 'fixture-question' as ProviderSignInPromptId

/** A controlled Host signing in to `claude-agent`, with any flow overrides per case. */
function operationsWith(
  signIn: NonNullable<ModelsOperations['providerSignIn']>,
  overrides: Partial<ModelsOperations> = {},
): ModelsOperations {
  return {
    providerSignIn: signIn,
    storeCredential: async () => undefined,
    removeCredential: async () => undefined,
    writeSettings: async () => ({ kind: 'refused', message: 'unexpected write' }),
    discoverModels: async () => ({ kind: 'found', models: [] }),
    ...overrides,
  }
}

/** The stored namespace a written first authorization answers with. */
const writtenView: SettingsNamespaceView = {
  ns: 'llm-pi-ai', schema: {}, value: {}, base: {}, user: {},
  autoGenerate: false, applies: 'live', secrets: [], revision: 1,
}

/** Render one account dialog over the given operations. */
function renderSignIn(
  operations: ModelsOperations,
  props: { configured?: boolean; onAuthorized?: () => void; onClose?: () => void } = {},
): ReturnType<typeof render> {
  return render(<ProviderSignIn
    row={{ ...row, configured: props.configured ?? false }}
    operations={operations}
    t={key => en[key]}
    onClose={props.onClose ?? vi.fn()}
    onAuthorized={props.onAuthorized ?? vi.fn()}
  />)
}

it('keeps a refused profile write visible after account authorization without announcing a connection', async () => {
  let current: ProviderSignInView = { id, status: 'pending', notice: { message: 'Open Claude', url: 'https://example.test/oauth' },
    prompt: { id: prompt, kind: 'secret', message: 'Callback code' } }
  const cancel = vi.fn(async () => {})
  const answer = vi.fn(async () => { current = { id, status: 'authorized' } })
  const writeSettings: ModelsOperations['writeSettings'] = vi.fn(async () => ({ kind: 'refused' as const, message: 'fixture has no writable settings' }))
  const operations: ModelsOperations = {
    providerSignIn: { begin: vi.fn(async () => current), read: vi.fn(async () => current), answer, cancel },
    storeCredential: async () => undefined, removeCredential: async () => undefined,
    writeSettings, discoverModels: async () => ({ kind: 'found', models: [] }),
  }
  const onAuthorized = vi.fn()
  const view = render(<ProviderSignIn row={row} operations={operations} t={key => en[key]} onClose={vi.fn()} onAuthorized={onAuthorized} />)
  const field = await screen.findByLabelText('Callback code')
  expect(field.getAttribute('type')).toBe('password')
  expect(screen.getByRole('link', { name: en['provider.signIn.open'] }).getAttribute('href')).toBe('https://example.test/oauth')
  fireEvent.change(field, { target: { value: 'synthetic-code' } })
  fireEvent.click(screen.getByRole('button', { name: en['provider.signIn.continue'] }))
  await waitFor(() => { expect(answer).toHaveBeenCalledWith(id, prompt, 'synthetic-code') })
  expect(document.body.textContent).not.toContain('synthetic-code')
  await waitFor(() => { expect(writeSettings).toHaveBeenCalledWith('llm-pi-ai', [{ op: 'set', path: ['providers', 'claude-agent'], value: {} }], undefined) })
  // A refused settings write must not announce a connected provider.
  expect(onAuthorized).not.toHaveBeenCalled()
  expect(await screen.findByRole('alert')).toBeTruthy()
  view.unmount()
  expect(cancel).toHaveBeenCalledWith(id)
})

it('reports a host that mounts no sign-in implementation', async () => {
  render(<ProviderSignIn row={row} operations={{
    storeCredential: async () => undefined, removeCredential: async () => undefined,
    writeSettings: async () => ({ kind: 'refused', message: 'unexpected write' }),
    discoverModels: async () => ({ kind: 'found', models: [] }),
  }} t={key => en[key]} onClose={vi.fn()} onAuthorized={vi.fn()} />)
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', en['provider.signIn.failed'])
})

it('announces an already-configured route and shows the notice code', async () => {
  const view: ProviderSignInView = { id, status: 'authorized', notice: { message: 'Sign in', code: 'ABCD-1234' } }
  const writeSettings = vi.fn(async () => ({ kind: 'refused' as const, message: 'unused' }))
  const onAuthorized = vi.fn()
  renderSignIn(operationsWith({
    begin: async () => view, read: async () => view, answer: async () => {}, cancel: async () => {},
  }, { writeSettings }), { configured: true, onAuthorized })
  expect(await screen.findByText('ABCD-1234')).toBeTruthy()
  await waitFor(() => { expect(onAuthorized).toHaveBeenCalledTimes(1) })
  expect(writeSettings).not.toHaveBeenCalled()
})

it('writes the route profile and announces a first authorization', async () => {
  let current: ProviderSignInView = {
    id, status: 'pending',
    prompt: { id: prompt, kind: 'text', message: 'Paste the code', placeholder: 'code-here' },
  }
  const answer = vi.fn(async () => { current = { id, status: 'authorized' } })
  const writeSettings = vi.fn(async () => ({ kind: 'written' as const, view: writtenView }))
  const onAuthorized = vi.fn()
  renderSignIn(operationsWith({
    begin: async () => current, read: async () => current, answer, cancel: async () => {},
  }, { writeSettings }), { onAuthorized })
  const field = await screen.findByLabelText('Paste the code') as HTMLInputElement
  expect(field.getAttribute('type')).toBe('text')
  expect(field.getAttribute('placeholder')).toBe('code-here')
  fireEvent.change(field, { target: { value: 'synthetic-code' } })
  fireEvent.click(screen.getByRole('button', { name: en['provider.signIn.continue'] }))
  await waitFor(() => { expect(answer).toHaveBeenCalledWith(id, prompt, 'synthetic-code') })
  await waitFor(() => { expect(onAuthorized).toHaveBeenCalledTimes(1) }, { timeout: 3000 })
  expect(writeSettings).toHaveBeenCalledWith(
    'llm-pi-ai', [{ op: 'set', path: ['providers', 'claude-agent'], value: {} }], undefined,
  )
})

it('submits the option chosen in a select prompt', async () => {
  const view: ProviderSignInView = {
    id, status: 'pending',
    prompt: {
      id: prompt, kind: 'select', message: 'Choose the account',
      options: [{ id: 'personal', label: 'Personal' }, { id: 'work', label: 'Work' }],
    },
  }
  const answer = vi.fn(async () => {})
  renderSignIn(operationsWith({
    begin: async () => view, read: async () => view, answer, cancel: async () => {},
  }))
  const select = await screen.findByLabelText('Choose the account')
  fireEvent.change(select, { target: { value: 'work' } })
  fireEvent.click(screen.getByRole('button', { name: en['provider.signIn.continue'] }))
  await waitFor(() => { expect(answer).toHaveBeenCalledWith(id, prompt, 'work') })
})

it('reports an attempt the provider marked failed', async () => {
  const view: ProviderSignInView = { id, status: 'failed' }
  renderSignIn(operationsWith({
    begin: async () => view, read: async () => view, answer: async () => {}, cancel: async () => {},
  }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', en['provider.signIn.failed'])
})

it('reports a refused sign-in start', async () => {
  renderSignIn(operationsWith({
    begin: async () => { throw new Error('refused') }, read: async () => { throw new Error('refused') },
    answer: async () => {}, cancel: async () => {},
  }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', en['provider.signIn.failed'])
})

it('reports a refused status poll', async () => {
  const view: ProviderSignInView = { id, status: 'pending' }
  renderSignIn(operationsWith({
    begin: async () => view, read: async () => { throw new Error('refused') },
    answer: async () => {}, cancel: async () => {},
  }))
  expect(await screen.findByRole('alert', {}, { timeout: 3000 })).toHaveProperty('textContent', en['provider.signIn.failed'])
})

it('cancels a start that answers after the dialog closed', async () => {
  const started = Promise.withResolvers<ProviderSignInView>()
  const cancel = vi.fn(async () => {})
  const view = renderSignIn(operationsWith({
    begin: () => started.promise, read: async () => { throw new Error('unused') },
    answer: async () => {}, cancel,
  }))
  view.unmount()
  started.resolve({ id, status: 'pending' })
  await waitFor(() => { expect(cancel).toHaveBeenCalledWith(id) })
})

it('keeps a write that finishes after closing from announcing a connection', async () => {
  const written = Promise.withResolvers<Awaited<ReturnType<ModelsOperations['writeSettings']>>>()
  const onAuthorized = vi.fn()
  const writeSettings = vi.fn(() => written.promise)
  const view = renderSignIn(operationsWith({
    begin: async () => ({ id, status: 'authorized' }), read: async () => ({ id, status: 'authorized' }),
    answer: async () => {}, cancel: async () => {},
  }, { writeSettings }), { onAuthorized })
  await waitFor(() => { expect(writeSettings).toHaveBeenCalled() })
  view.unmount()
  written.resolve({ kind: 'written', view: writtenView })
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(onAuthorized).not.toHaveBeenCalled()
})

it('ignores a refused cancel while closing', async () => {
  const view: ProviderSignInView = { id, status: 'pending' }
  const cancel = vi.fn(async () => { throw new Error('already expired') })
  const rendered = renderSignIn(operationsWith({
    begin: async () => view, read: async () => view, answer: async () => {}, cancel,
  }))
  await screen.findByText(en['provider.signIn.waiting'])
  rendered.unmount()
  await waitFor(() => { expect(cancel).toHaveBeenCalledWith(id) })
})

it('reports a refused prompt answer', async () => {
  const view: ProviderSignInView = {
    id, status: 'pending',
    prompt: { id: prompt, kind: 'secret', message: 'Callback code' },
  }
  renderSignIn(operationsWith({
    begin: async () => view, read: async () => view,
    answer: async () => { throw new Error('refused') }, cancel: async () => {},
  }))
  const field = await screen.findByLabelText('Callback code')
  fireEvent.change(field, { target: { value: 'synthetic-code' } })
  fireEvent.click(screen.getByRole('button', { name: en['provider.signIn.continue'] }))
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', en['provider.signIn.failed'])
})

it('stops polling a status read that rejects after closing', async () => {
  const pending = Promise.withResolvers<ProviderSignInView>()
  const view: ProviderSignInView = { id, status: 'pending' }
  const read = vi.fn(() => pending.promise)
  const rendered = renderSignIn(operationsWith({
    begin: async () => view, read, answer: async () => {}, cancel: async () => {},
  }))
  await waitFor(() => { expect(read).toHaveBeenCalled() }, { timeout: 3000 })
  rendered.unmount()
  pending.reject(new Error('expired'))
  await waitFor(() => { expect(read).toHaveBeenCalledWith(id) })
  expect(screen.queryByRole('alert')).toBeNull()
})


it('ignores a refused start that answers after the dialog closed', async () => {
  const started = Promise.withResolvers<ProviderSignInView>()
  const rendered = renderSignIn(operationsWith({
    begin: () => started.promise, read: async () => { throw new Error('unused') },
    answer: async () => {}, cancel: async () => {},
  }))
  rendered.unmount()
  started.reject(new Error('refused'))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(screen.queryByRole('alert')).toBeNull()
})

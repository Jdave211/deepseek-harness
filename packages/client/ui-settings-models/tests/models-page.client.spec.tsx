// @vitest-environment jsdom
import Schema from '@deepseek-ai/schemastery'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { createModelVisibilitySource } from '@deepseek-ai/dsh-util-model-visibility'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { ModelsSection } from '../src/client/ModelsSection.tsx'
import type { ModelsSectionProps } from '../src/client/ModelsSection.tsx'
import type { ModelsSettingsState, ProviderRow } from '../src/client/store.ts'
import { en } from '../src/client/locales.ts'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const t = (key: keyof typeof en): string => en[key]

function row(provider: string, displayName: string, configured = true): ProviderRow {
  return {
    entry: { provider, displayName, settingsNs: 'llm-pi-ai', settingsPath: ['providers', provider], active: true },
    configured,
    removable: false,
    adapterNs: 'llm-pi-ai',
    apiKeyEnv: undefined,
    credential: undefined,
  }
}

function state(): ModelsSettingsState {
  return {
    status: 'ready',
    error: null,
    credentialError: null,
    writable: true,
    rows: [
      row('openai', 'OpenAI'),
      row('anthropic', 'Anthropic'),
      { ...row('dormant', 'Dormant', false), entry: { ...row('dormant', 'Dormant', false).entry, active: false } },
      row('deepseek-account', 'DeepSeek Account'),
      row('envroute', 'Env route', false),
      row('missing', 'Missing'),
      row('empty-provider', 'Empty'),
    ],
    groups: [
      {
        id: 'openai',
        name: 'OpenAI',
        models: [
          { id: 'gpt-5', name: 'GPT-5', description: 'Flagship model' },
          { id: 'gpt-5-mini', name: 'GPT-5 mini' },
        ],
      },
      { id: 'anthropic', name: 'Anthropic', models: [{ id: 'claude', name: 'Claude' }] },
      { id: 'dormant', name: 'Dormant', models: [{ id: 'hidden', name: 'Hidden' }] },
      { id: 'deepseek-account', name: 'DeepSeek Account', models: [{ id: 'account-model', name: 'Account model' }] },
      { id: 'envroute', name: 'Env route', models: [{ id: 'env-model', name: 'Env model' }] },
      { id: 'empty-provider', name: 'Empty', models: [] },
    ],
    namespaces: new Map([['llm-pi-ai', {
      ns: 'llm-pi-ai',
      schema: JSON.parse(JSON.stringify(Schema.object({}).toJSON())) as JsonValue,
      value: {},
      autoGenerate: true,
      applies: 'live',
      secrets: [],
      revision: 0,
    }]]),
  }
}

function mount(overrides: Partial<ModelsSettingsState> = {}, load = async () => {}) {
  const store = createSnapshotStore({ ...state(), ...overrides })
  const visibility = createModelVisibilitySource()
  const props: ModelsSectionProps = {
    controller: { store, load } as never,
    useSnapshot: bindSnapshotSelector(store),
    useVisibility: bindSnapshotSelector(visibility),
    setModelEnabled: (provider, model, enabled, allModelIds) => {
      visibility.setModelEnabled(provider, model, enabled, allModelIds)
    },
    t,
  }
  render(<ModelsSection {...props} />)
  return { store, visibility }
}

describe('ModelsSection', () => {
  it('renders nothing before the shell injects', () => {
    const { container } = render(<ModelsSection />)
    expect(container.textContent).toBe('')
  })

  it('loads an idle page and shows the title while it waits', () => {
    const load = vi.fn(async () => {})
    mount({ status: 'idle' }, load)
    expect(load).toHaveBeenCalledOnce()
    expect(screen.getByRole('heading', { name: en.modelsTitle })).toBeTruthy()
  })

  it('reports a load failure and retries', () => {
    const load = vi.fn(async () => {})
    mount({ status: 'error', error: 'offline' }, load)
    expect(screen.getByText(`${en.loadFailed}: offline`)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en.retry }))
    expect(load).toHaveBeenCalledOnce()
  })

  it('lists each connected provider catalog and toggles one model without touching the others', () => {
    const { visibility } = mount()
    expect(screen.getByRole('heading', { name: en.modelsTitle })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'OpenAI' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Anthropic' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Dormant' })).toBeNull()
    expect(screen.getAllByRole('switch')).toHaveLength(5)
    expect(screen.getByRole('button', { name: 'DeepSeek Account' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Env route' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Missing' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Empty' })).toBeNull()

    const mini = screen.getByRole('switch', { name: 'OpenAI: GPT-5 mini' })
    expect(mini.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(mini)
    expect(mini.getAttribute('aria-checked')).toBe('false')
    expect(visibility.getSnapshot()).toEqual({ openai: ['gpt-5'] })
    expect(screen.getByRole('switch', { name: 'OpenAI: GPT-5' }).getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText('1 of 2 enabled')).toBeTruthy()
    visibility.dispose()
  })

  it('keeps a background refresh visible and hides a page with no connected provider', () => {
    const { store } = mount({ status: 'error', error: 'offline' })
    act(() => { store.update((value) => { value.status = 'ready'; value.error = null }) })
    expect(screen.getByRole('heading', { name: en.modelsTitle })).toBeTruthy()
    act(() => { store.update((value) => { value.status = 'error'; value.error = 'again' }) })
    expect(screen.getByText(`${en.loadFailed}: again`)).toBeTruthy()
  })

  it('names the empty page when no provider is connected', () => {
    const { visibility } = mount({
      rows: [row('dormant', 'Dormant', false)],
      groups: [],
    })
    expect(screen.getByText(en.modelsNoProviders)).toBeTruthy()
    visibility.dispose()
  })

  it('filters models and providers through the search field', () => {
    const { visibility } = mount()
    const search = screen.getByRole('searchbox', { name: en.modelSearch })
    fireEvent.change(search, { target: { value: 'claude' } })
    expect(screen.getByRole('button', { name: 'Anthropic' })).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'OpenAI' })).toBeNull()
    fireEvent.change(search, { target: { value: 'flagship' } })
    expect(screen.getByRole('switch', { name: 'OpenAI: GPT-5' })).toBeTruthy()
    expect(screen.queryByRole('switch', { name: 'OpenAI: GPT-5 mini' })).toBeNull()
    fireEvent.change(search, { target: { value: 'nothing-matches' } })
    expect(screen.getByText(en.modelSearchEmpty)).toBeTruthy()
    visibility.dispose()
  })

  it('keeps the last enabled model of a provider and folds a provider group', () => {
    const { visibility } = mount()
    const claude = screen.getByRole('switch', { name: 'Anthropic: Claude' })
    expect(claude).toHaveProperty('disabled', true)
    fireEvent.click(claude)
    expect(claude.getAttribute('aria-checked')).toBe('true')

    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
    expect(screen.getByRole('button', { name: 'OpenAI' }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('switch', { name: 'OpenAI: GPT-5' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'OpenAI' }))
    expect(screen.getByRole('button', { name: 'OpenAI' }).getAttribute('aria-expanded')).toBe('true')
    visibility.dispose()
  })
})

// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ModelCatalog } from '@deepseek-ai/dsh-api-settings-controller/types'
import { createModelVisibilitySource } from '@deepseek-ai/dsh-util-model-visibility'
import { ModelDirectory } from '../src/client/directory.ts'

afterEach(() => { localStorage.clear() })

function catalog(): ModelCatalog {
  return {
    default: { provider: 'provider', model: 'one' },
    routableProviders: ['provider'],
    groups: [{
      id: 'provider',
      name: 'Provider',
      models: [{ id: 'one', name: 'One' }, { id: 'two', name: 'Two' }],
    }],
    failures: [],
  }
}

function directory(visibility: ReturnType<typeof createModelVisibilitySource>, selection: Record<string, string>) {
  const catalogDirectory = {
    store: createSnapshotStore({ value: catalog(), status: 'ready' as const, error: null }),
    reasoningFor: () => undefined,
  }
  const selectModel = vi.fn(async () => ({ ok: true as const, value: undefined as never }))
  const subject = new ModelDirectory(
    selectModel,
    'session' as never,
    () => undefined,
    catalogDirectory as never,
    visibility,
    { getSnapshot: () => ({ next: selection }), subscribe: () => () => {} },
    () => false,
  )
  return { subject, selectModel }
}

describe('ModelDirectory picker visibility', () => {
  it('hides disabled models while keeping the saved selection visible', async () => {
    const visibility = createModelVisibilitySource()
    const shown = directory(visibility, { provider: 'provider', model: 'one' })
    expect(shown.subject.store.getSnapshot().groups[0]!.models.map(model => model.id)).toEqual(['one', 'two'])

    visibility.setModelEnabled('provider', 'two', false, ['one', 'two'])
    expect(shown.subject.store.getSnapshot().groups[0]!.models.map(model => model.id)).toEqual(['one'])

    const savedDisabled = directory(visibility, { provider: 'provider', model: 'two' })
    expect(savedDisabled.subject.store.getSnapshot().groups[0]!.models.map(model => model.id)).toEqual(['one', 'two'])
    expect(savedDisabled.subject.store.getSnapshot().routable).toBe(true)

    visibility.dispose()
    shown.subject.dispose()
    savedDisabled.subject.dispose()
  })

  it('keeps submitting exactly one model after filtering', async () => {
    const visibility = createModelVisibilitySource()
    visibility.setModelEnabled('provider', 'two', false, ['one', 'two'])
    const { subject, selectModel } = directory(visibility, { provider: 'provider', model: 'one' })
    await subject.select({ provider: 'provider', model: 'one' })
    expect(selectModel).toHaveBeenCalledWith({ provider: 'provider', model: 'one' })
    const groups = subject.store.getSnapshot().groups
    expect(groups.flatMap(group => group.models)).toHaveLength(1)
    visibility.dispose()
    subject.dispose()
  })
})

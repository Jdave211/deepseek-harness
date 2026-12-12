// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MODEL_VISIBILITY_STORAGE_KEY, createModelVisibilitySource, enabledModelIds, modelEnabled,
} from '../src/index.ts'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  localStorage.clear()
})

describe('model visibility record', () => {
  it('treats an absent, corrupt, or foreign record as every model enabled', () => {
    expect(modelEnabled({}, 'provider', 'model')).toBe(true)
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, '{not json')
    const corrupt = createModelVisibilitySource()
    expect(corrupt.getSnapshot()).toEqual({})
    expect(modelEnabled(corrupt.getSnapshot(), 'provider', 'model')).toBe(true)
    corrupt.dispose()
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify(['not', 'a', 'record']))
    const foreign = createModelVisibilitySource()
    expect(foreign.getSnapshot()).toEqual({})
    foreign.dispose()
  })

  it('drops unusable provider values when reading', () => {
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify({
      empty: [],
      invalid: ['ok', '', 4, 'ok', null],
      scalar: 'nope',
      '': ['orphan'],
    }))
    const source = createModelVisibilitySource()
    expect(source.getSnapshot()).toEqual({ invalid: ['ok'] })
    source.dispose()
  })

  it('seeds an explicit selection from the catalog and normalizes a fully enabled provider away', () => {
    const source = createModelVisibilitySource()
    const all = ['one', 'two', 'three']
    source.setModelEnabled('provider', 'two', false, all)
    expect(source.getSnapshot()).toEqual({ provider: ['one', 'three'] })
    expect(JSON.parse(localStorage.getItem(MODEL_VISIBILITY_STORAGE_KEY) ?? 'null')).toEqual({ provider: ['one', 'three'] })
    source.setModelEnabled('provider', 'two', true, all)
    expect(source.getSnapshot()).toEqual({})
    expect(localStorage.getItem(MODEL_VISIBILITY_STORAGE_KEY)).toBe('{}')
    source.dispose()
  })

  it('keeps at least one enabled model and ignores ids outside the catalog', () => {
    const source = createModelVisibilitySource()
    source.setModelEnabled('single', 'only', false, ['only'])
    expect(source.getSnapshot()).toEqual({})
    expect(localStorage.getItem(MODEL_VISIBILITY_STORAGE_KEY)).toBeNull()
    source.setModelEnabled('provider', 'missing', false, ['one'])
    expect(source.getSnapshot()).toEqual({})
    source.dispose()
  })

  it('resolves enabled ids in catalog order and tolerates catalog churn', () => {
    const source = createModelVisibilitySource()
    source.setModelEnabled('provider', 'two', false, ['one', 'two', 'three'])
    expect(enabledModelIds(source.getSnapshot(), 'provider', ['three', 'one', 'two'])).toEqual(['three', 'one'])
    expect(enabledModelIds({}, 'provider', ['one', 'two'])).toEqual(['one', 'two'])
    source.setModelEnabled('provider', 'three', false, ['one', 'three'])
    expect(source.getSnapshot()).toEqual({ provider: ['one'] })
    source.dispose()
  })

  it('keeps other providers and ignores a request that changes nothing', () => {
    const source = createModelVisibilitySource()
    source.setModelEnabled('one', 'b', false, ['a', 'b'])
    source.setModelEnabled('two', 'd', false, ['c', 'd'])
    expect(source.getSnapshot()).toEqual({ one: ['a'], two: ['c'] })
    source.setModelEnabled('one', 'a', true, ['a', 'b'])
    expect(source.getSnapshot()).toEqual({ one: ['a'], two: ['c'] })
    source.dispose()
    source.dispose()
  })

  it('works without a window object', () => {
    vi.stubGlobal('window', undefined)
    const source = createModelVisibilitySource()
    source.setModelEnabled('provider', 'b', false, ['a', 'b'])
    expect(source.getSnapshot()).toEqual({ provider: ['a'] })
    source.dispose()
  })

  it('notifies every bundled copy in the same tab', () => {
    const first = createModelVisibilitySource()
    const second = createModelVisibilitySource()
    const listener = vi.fn()
    const unsubscribe = second.subscribe(listener)
    first.setModelEnabled('provider', 'hidden', false, ['shown', 'hidden'])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(second.getSnapshot()).toEqual({ provider: ['shown'] })
    expect(modelEnabled(second.getSnapshot(), 'provider', 'hidden')).toBe(false)
    unsubscribe()
    first.setModelEnabled('provider', 'shown', false, ['shown'])
    expect(listener).toHaveBeenCalledTimes(1)
    first.dispose()
    second.dispose()
  })

  it('follows another tab through a storage event', () => {
    const source = createModelVisibilitySource()
    const listener = vi.fn()
    source.subscribe(listener)
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify({ provider: ['kept'] }))
    window.dispatchEvent(new StorageEvent('storage', { key: MODEL_VISIBILITY_STORAGE_KEY }))
    expect(listener).toHaveBeenCalledTimes(1)
    expect(source.getSnapshot()).toEqual({ provider: ['kept'] })
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify({ provider: ['both'] }))
    window.dispatchEvent(new StorageEvent('storage', { key: null }))
    expect(source.getSnapshot()).toEqual({ provider: ['both'] })
    localStorage.setItem(MODEL_VISIBILITY_STORAGE_KEY, JSON.stringify({ provider: ['ignored'] }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'another-key' }))
    expect(source.getSnapshot()).toEqual({ provider: ['both'] })
    expect(listener).toHaveBeenCalledTimes(2)
    source.dispose()
  })

  it('works without storage and keeps a refused write local', () => {
    vi.stubGlobal('localStorage', undefined)
    const source = createModelVisibilitySource()
    source.setModelEnabled('provider', 'b', false, ['a', 'b'])
    expect(source.getSnapshot()).toEqual({ provider: ['a'] })
    source.dispose()
    vi.unstubAllGlobals()

    const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() { throw new Error('storage denied') },
    })
    try {
      const denied = createModelVisibilitySource()
      denied.setModelEnabled('provider', 'b', false, ['a', 'b'])
      expect(denied.getSnapshot()).toEqual({ provider: ['a'] })
      denied.dispose()
    } finally {
      if (descriptor === undefined) Reflect.deleteProperty(globalThis, 'localStorage')
      else Object.defineProperty(globalThis, 'localStorage', descriptor)
    }
  })

  it('stops notifying and writing after disposal', () => {
    const source = createModelVisibilitySource()
    const listener = vi.fn()
    source.subscribe(listener)
    source.dispose()
    source.setModelEnabled('provider', 'b', false, ['a', 'b'])
    expect(source.getSnapshot()).toEqual({})
    expect(listener).not.toHaveBeenCalled()
    expect(localStorage.getItem(MODEL_VISIBILITY_STORAGE_KEY)).toBeNull()
  })
})

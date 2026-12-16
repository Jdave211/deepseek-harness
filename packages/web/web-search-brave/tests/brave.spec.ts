/** Brave Search provider registration, credentials, request mapping and failures. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import WebRuntime, { WebError } from '@deepseek-ai/dsh-web'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import * as BravePlugin from '../src/index.ts'
import {
  BRAVE_SEARCH_DEFAULT_API_KEY_ENV,
  BRAVE_SEARCH_DEFAULT_BASE_URL,
  BRAVE_SEARCH_DEFAULT_COUNT,
  BRAVE_SEARCH_PROVIDER_ID,
  BraveSearchProvider,
  braveBaseURL,
  mapBraveResponse,
  validBraveCount,
  type BraveSearchProviderOptions,
} from '../src/provider.ts'

const KEY_ENV = 'BRAVE_SEARCH_API_KEY'
const REF = credentialRef(KEY_ENV)
const previousKey = process.env[KEY_ENV]

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  if (previousKey === undefined) Reflect.deleteProperty(process.env, KEY_ENV)
  else process.env[KEY_ENV] = previousKey
})

/** Mount the real web seam and Brave plugin with an optional memory credential store. */
async function boot(
  config: Record<string, unknown> = {},
  seed: Record<string, string> | null = { [KEY_ENV]: 'brave-key' },
): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(WebRuntime, { searchProvider: BRAVE_SEARCH_PROVIDER_ID })
  if (seed !== null) await ctx.plugin(MemoryCredentials, seed)
  await ctx.plugin(BravePlugin, config)
  return ctx
}

/** Return a JSON response. */
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

/** Build options for one direct provider operation. */
function options(overrides: Partial<BraveSearchProviderOptions> = {}): BraveSearchProviderOptions {
  return {
    apiKeyEnv: REF,
    baseURL: BRAVE_SEARCH_DEFAULT_BASE_URL,
    count: BRAVE_SEARCH_DEFAULT_COUNT,
    safesearch: 'moderate',
    resolveApiKey: async () => 'brave-key',
    ...overrides,
  }
}

describe('Brave Search provider', () => {
  it('registers beside the DeepSeek providers with a title and localized description', async () => {
    const ctx = await boot()
    try {
      expect(ctx.web.listProviders().search).toEqual([
        expect.objectContaining({
          id: 'brave-search',
          title: 'Brave Search',
          description: expect.objectContaining({
            en: expect.any(String) as string,
            zh: expect.any(String) as string,
          }) as { en: string; zh: string },
        }),
      ])
      expect(await ctx.web.searchReady()).toBe(true)
    } finally { await ctx.fiber.dispose() }
  })

  it('sends the documented request and maps Brave web results into sources', async () => {
    const fetchMock = vi.fn(async (_input: URL, _init: RequestInit) => jsonResponse({
      web: {
        results: [
          { url: 'https://a.test', title: 'A result', description: 'Snippet A', page_age: '2026-01-02T00:00:00Z' },
          { url: 'https://b.test', description: 'Snippet B' },
          { url: 'https://empty.test', title: '', description: '', page_age: '' },
          { url: 'https://a.test', title: 'Duplicate' },
        ],
      },
    }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = await boot()
    try {
      const result = await ctx.web.search({ query: 'platform engineer', maxResults: 3 })
      expect(result).toEqual({
        truncated: false,
        sources: [
          { url: 'https://a.test', title: 'A result', snippet: 'Snippet A', publishedAt: '2026-01-02T00:00:00Z' },
          { url: 'https://b.test', snippet: 'Snippet B' },
          { url: 'https://empty.test' },
        ],
      })
      const firstCall = fetchMock.mock.calls[0]
      if (firstCall === undefined) throw new Error('fetch was not called')
      const [url, init] = firstCall
      expect(url.origin).toBe('https://api.search.brave.com')
      expect(url.pathname).toBe('/res/v1/web/search')
      expect(url.searchParams.get('q')).toBe('platform engineer')
      expect(url.searchParams.get('count')).toBe('3')
      expect(url.searchParams.get('safesearch')).toBe('moderate')
      expect(init).toMatchObject({
        method: 'GET', redirect: 'error',
        headers: { accept: 'application/json', 'x-subscription-token': 'brave-key' },
      })
      await ctx.web.search({ query: 'no bound' })
      const secondCall = fetchMock.mock.calls[1]
      if (secondCall === undefined) throw new Error('fetch was not called twice')
      expect(secondCall[0].searchParams.get('count')).toBe('10')
    } finally { await ctx.fiber.dispose() }
  })

  it('reads live base URL, safe search, count and credential reference from config', async () => {
    const fetchMock = vi.fn(async (_input: URL, _init: RequestInit) => jsonResponse({ web: { results: [] } }))
    vi.stubGlobal('fetch', fetchMock)
    const ctx = await boot({
      baseURL: 'https://brave.example.test/api/',
      count: 5,
      safesearch: 'strict',
      apiKeyEnv: 'CUSTOM_BRAVE_KEY',
    }, { CUSTOM_BRAVE_KEY: 'custom-key' })
    try {
      await ctx.web.search({ query: 'q' })
      const call = fetchMock.mock.calls[0]
      if (call === undefined) throw new Error('fetch was not called')
      const [url, init] = call
      expect(url.toString()).toContain('https://brave.example.test/api/web/search')
      expect(url.searchParams.get('count')).toBe('5')
      expect(url.searchParams.get('safesearch')).toBe('strict')
      expect((init.headers as Record<string, string>)['x-subscription-token']).toBe('custom-key')
    } finally { await ctx.fiber.dispose() }
  })

  it('reports missing, blank, invalid and unreadable credentials before contacting the network', async () => {
    Reflect.deleteProperty(process.env, KEY_ENV)
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const ctx = await boot({}, null)
    try {
      expect(await ctx.web.searchReady()).toBe(false)
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({
        code: 'WEB_PROVIDER_CREDENTIAL_MISSING',
        message: expect.stringContaining('BRAVE_SEARCH_API_KEY') as string,
      })
      expect(fetchMock).not.toHaveBeenCalled()
    } finally { await ctx.fiber.dispose() }
    const blank = new BraveSearchProvider(() => options({ resolveApiKey: async () => '  ' }))
    await expect(blank.search({ query: 'q' })).rejects.toMatchObject({
      code: 'WEB_PROVIDER_CREDENTIAL_MISSING',
      message: expect.stringContaining('is empty') as string,
    })
    const malformed = new BraveSearchProvider(() => options({ resolveApiKey: async () => 'bad key\n' }))
    await expect(malformed.search({ query: 'q' })).rejects.toMatchObject({
      code: 'WEB_PROVIDER_ERROR',
      message: expect.stringContaining('not a valid HTTP header value') as string,
    })
    const failedResolve = new BraveSearchProvider(() => options({
      resolveApiKey: async () => { throw new Error('store locked') },
    }))
    await expect(failedResolve.search({ query: 'q' })).rejects.toMatchObject({
      code: 'WEB_PROVIDER_ERROR',
      message: 'Brave Search credential resolution failed',
    })
    const locked = new Context()
    try {
      await locked.plugin(WebRuntime, { searchProvider: BRAVE_SEARCH_PROVIDER_ID })
      locked.provide('credentials', {
        resolve: () => Promise.reject(new Error('store locked')),
        describe: () => Promise.reject(new Error('store locked')),
      } as never)
      await locked.plugin(BravePlugin, {})
      expect(await locked.web.searchReady()).toBe(false)
      await expect(locked.web.search({ query: 'q' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })
    } finally { await locked.fiber.dispose() }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('maps auth, status, malformed-body, transport and abort failures without contacting another source', async () => {
    const ctx = await boot()
    try {
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'denied' }, 401)))
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({
        code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('HTTP 401') as string,
      })
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ error: 'unavailable' }, 503)))
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({
        code: 'WEB_PROVIDER_ERROR', message: expect.stringContaining('HTTP 503') as string,
      })
      vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', { status: 200 })))
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })
      vi.stubGlobal('fetch', vi.fn(async () => jsonResponse({ web: { results: [{ title: 'missing url' }] } })))
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR' })
      vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('network down') }))
      await expect(ctx.web.search({ query: 'q' })).rejects.toMatchObject({
        code: 'WEB_PROVIDER_ERROR', message: 'Brave Search request failed', cause: expect.any(Error) as Error,
      })
      const abort = new AbortController()
      abort.abort(new Error('cancelled'))
      const fetchSpy = vi.fn()
      vi.stubGlobal('fetch', fetchSpy)
      await expect(ctx.web.search({ query: 'q' }, abort.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })
      expect(fetchSpy).not.toHaveBeenCalled()
      vi.stubGlobal('fetch', vi.fn(async (_url: URL, init: RequestInit) => {
        expect(init.signal).toBeDefined()
        throw new DOMException('aborted', 'AbortError')
      }))
      const liveAbort = new AbortController()
      const pending = ctx.web.search({ query: 'q' }, liveAbort.signal)
      liveAbort.abort(new Error('caller stopped'))
      await expect(pending).rejects.toMatchObject({ code: 'WEB_ABORTED' })
      const midFetchAbort = new AbortController()
      vi.stubGlobal('fetch', vi.fn(async () => {
        midFetchAbort.abort(new Error('socket closed'))
        throw new Error('socket closed')
      }))
      await expect(ctx.web.search({ query: 'q' }, midFetchAbort.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })
      const lateAbort = new AbortController()
      vi.stubGlobal('fetch', vi.fn(async () => Object.assign(new Response('{}'), {
        json: async () => {
          lateAbort.abort(new Error('aborted after headers'))
          return { web: { results: [] } }
        },
      })))
      await expect(ctx.web.search({ query: 'q' }, lateAbort.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })
      const bodyAbort = new AbortController()
      vi.stubGlobal('fetch', vi.fn(async () => Object.assign(new Response('{}'), {
        json: async () => {
          const failure = new Error('body cancelled')
          bodyAbort.abort(failure)
          throw failure
        },
      })))
      await expect(ctx.web.search({ query: 'q' }, bodyAbort.signal)).rejects.toMatchObject({ code: 'WEB_ABORTED' })
    } finally { await ctx.fiber.dispose() }
  })

  it('rejects invalid base URLs and invalid option values', async () => {
    expect(braveBaseURL(undefined)).toBeInstanceOf(URL)
    expect(braveBaseURL('')).toBeInstanceOf(URL)
    expect(braveBaseURL('http://plain.test/')).toBeInstanceOf(URL)
    expect(braveBaseURL('not a url')).toBeUndefined()
    expect(braveBaseURL('ftp://brave.test')).toBeUndefined()
    expect(braveBaseURL('https://user:pass@brave.test')).toBeUndefined()
    expect(braveBaseURL('https://:pass@brave.test')).toBeUndefined()
    expect(validBraveCount(0)).toBe(false)
    expect(validBraveCount(1)).toBe(true)
    expect(validBraveCount(1.5)).toBe(false)
    expect(validBraveCount(21)).toBe(false)
    expect(validBraveCount(20)).toBe(true)
    const valid = options()
    const provider = new BraveSearchProvider(() => valid)
    expect(provider.id).toBe('brave-search')
    expect(provider.available()).toBe(true)
    expect(new BraveSearchProvider(() => options({ baseURL: 'not a url' })).available()).toBe(false)
    expect(new BraveSearchProvider(() => options({ count: 0 })).available()).toBe(false)
    expect(new BraveSearchProvider(() => { throw new Error('bad options') }).available()).toBe(false)
    await expect(new BraveSearchProvider(() => options({ baseURL: 'not a url' })).search({ query: 'q' }))
      .rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: 'Brave Search base URL is invalid' })
    await expect(new BraveSearchProvider(() => options({ count: 0 })).search({ query: 'q' }))
      .rejects.toMatchObject({ code: 'WEB_PROVIDER_ERROR', message: 'Brave Search count must be between 1 and 20' })
    const queryBase = new BraveSearchProvider(() => options({ baseURL: 'https://brave.test/base?ignored=1' }))
    const fetchMock = vi.fn(async (_input: URL, _init: RequestInit) => jsonResponse({ web: { results: [] } }))
    vi.stubGlobal('fetch', fetchMock)
    await queryBase.search({ query: 'q' })
    const queryCall = fetchMock.mock.calls[0]
    if (queryCall === undefined) throw new Error('fetch was not called')
    expect(queryCall[0].toString()).toBe('https://brave.test/base/web/search?q=q&count=10&safesearch=moderate')
  })

  it('rejects malformed response envelopes and tolerates empty result lists', () => {
    expect(mapBraveResponse({ web: { results: [] } })).toEqual({ sources: [], truncated: false })
    for (const payload of [
      null, [], {}, { web: null }, { web: {} }, { web: { results: [null] } },
      { web: { results: [{ url: 1 }] } }, { web: { results: [{ url: '' }] } },
      { web: { results: [{ url: 'https://a.test', title: 1 }] } },
      { web: { results: [{ url: 'https://a.test', description: 1 }] } },
      { web: { results: [{ url: 'https://a.test', page_age: 1 }] } },
    ]) expect(() => mapBraveResponse(payload), JSON.stringify(payload)).toThrow(WebError)
    expect(BRAVE_SEARCH_DEFAULT_API_KEY_ENV).toBe('BRAVE_SEARCH_API_KEY')
  })
})

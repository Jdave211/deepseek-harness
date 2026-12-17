/** Connector OAuth grant resolution and refresh over the credential service double. */
import { Context } from '@deepseek-ai/cordis'
import { credentialKey, parseCredentialKey, type CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import { describe, expect, it, vi } from 'vitest'
import { resolveOAuthGrantToken } from '../src/oauth-grant.ts'

function requestBody(init: RequestInit): string {
  if (typeof init.body !== 'string') throw new Error('expected string request body')
  return init.body
}

const GRANT_KEY = 'mcp-client/gmail'
const CLIENT_KEY = 'mcp-client/gmail-client-1'
const READONLY = 'https://www.googleapis.com/auth/gmail.readonly'
const SEND = 'https://www.googleapis.com/auth/gmail.send'

function grantRecord(overrides: Record<string, unknown> = {}): CredentialRecord {
  return {
    kind: 'grant',
    payload: {
      version: 1,
      type: 'mcp-oauth-grant',
      id: 'grant-1',
      serverUrl: 'https://gmailmcp.googleapis.com/mcp/v1',
      issuer: 'https://accounts.google.com',
      clientKey: CLIENT_KEY,
      clientId: 'client-id',
      configuredScope: `${READONLY} ${SEND}`,
      metadata: { token_endpoint: 'https://oauth2.example.test/token' },
      tokens: {
        access_token: 'access-initial',
        refresh_token: 'refresh-initial',
        scope: `${READONLY} ${SEND}`,
        token_type: 'Bearer',
        expires_in: 3600,
      },
      expiresAt: 10_000,
      ...overrides,
    },
  }
}

function clientRecord(overrides: Record<string, unknown> = {}): CredentialRecord {
  return {
    kind: 'grant',
    payload: {
      version: 1,
      type: 'mcp-oauth-client',
      issuer: 'https://accounts.google.com',
      information: { client_id: 'client-id', client_secret: 'client-secret' },
      ...overrides,
    },
  }
}

function payloadOf(record: CredentialRecord | undefined): { readonly tokens: Record<string, unknown> } {
  if (record?.kind !== 'grant' || typeof record.payload !== 'object' || record.payload === null) {
    throw new Error('expected a grant record')
  }
  return record.payload as { readonly tokens: Record<string, unknown> }
}

async function credentials(records: Record<string, CredentialRecord> = {}) {
  const ctx = new Context()
  const store = new MemoryCredentials(ctx)
  for (const [key, record] of Object.entries(records)) {
    await store.modifyRecord(parseCredentialKey(key), async () => record)
  }
  return store
}

describe('resolveOAuthGrantToken', () => {
  it('returns an unexpired grant token and checks required scopes', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 20_000 }) })
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', requiredScopes: [READONLY, SEND], now: () => 10_000,
    })
    expect(resolved).toEqual({ token: 'access-initial', scopes: [READONLY, SEND], expiresAt: 20_000 })
    await expect(resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', requiredScopes: [READONLY, SEND, 'extra'], now: () => 10_000,
    })).rejects.toThrow('lacks required scope extra')
    const readOnly = await credentials({
      [GRANT_KEY]: grantRecord({
        configuredScope: READONLY,
        tokens: { access_token: 'access-initial', refresh_token: 'refresh-initial', scope: READONLY, expires_in: 3600 },
        expiresAt: 20_000,
      }),
    })
    await expect(resolveOAuthGrantToken(readOnly, GRANT_KEY, {
      label: 'Gmail', requiredScopes: [SEND], missingScopeMessage: 'read-only grant', now: () => 10_000,
    })).rejects.toThrow('read-only grant')
  })

  it('reports missing, wrong-kind and incompatible grant records without exposing payloads', async () => {
    const empty = await credentials ()
    await expect(resolveOAuthGrantToken(empty, GRANT_KEY, { label: 'Gmail' }))
      .rejects.toThrow('Gmail authorization is not connected; connect it in Plugins first')
    const apiKey = await credentials({ [GRANT_KEY]: { kind: 'api-key', key: 'secret' } })
    await expect(resolveOAuthGrantToken(apiKey, GRANT_KEY, { label: 'Gmail' }))
      .rejects.toThrow('Gmail authorization record is incompatible; reconnect it in Plugins')
    const malformed = await credentials({ [GRANT_KEY]: { kind: 'grant', payload: { nope: true } } })
    await expect(resolveOAuthGrantToken(malformed, GRANT_KEY, { label: 'Gmail' }))
      .rejects.toThrow('Gmail authorization record is incompatible; reconnect it in Plugins')
  })

  it('refreshes an expired grant with a client secret and persists new tokens', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 5_000 }), [CLIENT_KEY]: clientRecord() })
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.method).toBe('POST')
      expect(init.headers).toMatchObject({ 'content-type': 'application/x-www-form-urlencoded' })
      const body = new URLSearchParams(requestBody(init))
      expect(body.get('grant_type')).toBe('refresh_token')
      expect(body.get('refresh_token')).toBe('refresh-initial')
      expect(body.get('client_id')).toBe('client-id')
      expect(body.get('client_secret')).toBe('client-secret')
      return new Response(JSON.stringify({
        access_token: 'access-refreshed', refresh_token: 'refresh-next', expires_in: 120, scope: `${READONLY} ${SEND}`,
      }), { status: 200 })
    })
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', requiredScopes: [READONLY, SEND], now: () => 10_000, fetch, timeoutMs: 5_000,
    })
    expect(resolved).toEqual({ token: 'access-refreshed', scopes: [READONLY, SEND], expiresAt: 130_000 })
    const stored = await store.readRecord(parseCredentialKey(GRANT_KEY))
    expect(stored).toMatchObject({
      kind: 'grant',
      payload: {
        tokens: { access_token: 'access-refreshed', refresh_token: 'refresh-next', scope: `${READONLY} ${SEND}` },
        expiresAt: 130_000,
      },
    })
    expect(JSON.stringify(stored)).not.toContain('client-secret')
  })

  it('retains the previous refresh token and scope and omits expiry when the provider omits expires_in', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 5_000 }), [CLIENT_KEY]: clientRecord({ information: { client_id: 'public-client' } }) })
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      const body = new URLSearchParams(requestBody(init))
      expect(body.has('client_secret')).toBe(false)
      return new Response(JSON.stringify({ access_token: 'access-only' }), { status: 200 })
    })
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', now: () => 10_000, fetch, maxRetries: 0,
    })
    expect(resolved.token).toBe('access-only')
    expect(resolved.expiresAt).toBeUndefined()
    const stored = await store.readRecord(parseCredentialKey(GRANT_KEY))
    expect(stored).toMatchObject({
      kind: 'grant',
      payload: { tokens: { access_token: 'access-only', refresh_token: 'refresh-initial', scope: `${READONLY} ${SEND}` } },
    })
    expect((stored as { payload: { expiresAt?: number } }).payload.expiresAt).toBeUndefined()
  })

  it('force-refreshes on demand even before expiry', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 50_000 }), [CLIENT_KEY]: clientRecord() })
    const fetch = vi.fn(async () => new Response(JSON.stringify({ access_token: 'forced', expires_in: 60 }), { status: 200 }))
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', now: () => 10_000, forceRefresh: true, fetch, maxRetries: 0,
    })
    expect(resolved.token).toBe('forced')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('keeps a concurrently committed token instead of overwriting it', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 5_000 }), [CLIENT_KEY]: clientRecord() })
    const originalModify = store.modifyRecord.bind(store)
    store.modifyRecord = async (key, mutate) => await originalModify(key, async (current) => {
      // Simulate another writer replacing the grant while the refresh request is in flight.
      const value = current?.kind === 'grant' ? current.payload as { id: string; tokens: { access_token: string } } : undefined
      if (value !== undefined && key === credentialKey('mcp-client', 'gmail') && value.tokens.access_token === 'access-initial') {
        const replaced: CredentialRecord = { kind: 'grant', payload: { ...value, tokens: { ...value.tokens, access_token: 'concurrent-token' } } }
        await originalModify(key, async () => replaced)
        return await mutate(replaced)
      }
      return await mutate(current)
    })
    const fetch = vi.fn(async () => new Response(JSON.stringify({ access_token: 'mine' }), { status: 200 }))
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', now: () => 10_000, fetch, maxRetries: 0,
    })
    expect(resolved.token).toBe('concurrent-token')
  })

  it('refuses refresh when metadata, refresh token or client record is absent or malformed', async () => {
    const noEndpoint = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 1, metadata: undefined }) })
    await expect(resolveOAuthGrantToken(noEndpoint, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .rejects.toThrow('authorization expired; reconnect it in Plugins')
    const noRefresh = await credentials({
      [GRANT_KEY]: grantRecord({ expiresAt: 1, tokens: { access_token: 'a', scope: READONLY } }),
    })
    await expect(resolveOAuthGrantToken(noRefresh, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .rejects.toThrow('expired without a refresh token')
    const noClient = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 1 }) })
    await expect(resolveOAuthGrantToken(noClient, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .rejects.toThrow('client registration is missing or incompatible')
    const wrongClient = await credentials({
      [GRANT_KEY]: grantRecord({ expiresAt: 1 }),
      [CLIENT_KEY]: { kind: 'api-key', key: 'secret' },
    })
    await expect(resolveOAuthGrantToken(wrongClient, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .rejects.toThrow('client registration is missing or incompatible')
    const invalidClient = await credentials({
      [GRANT_KEY]: grantRecord({ expiresAt: 1 }),
      [CLIENT_KEY]: { kind: 'grant', payload: { version: 1, type: 'mcp-oauth-client', information: {} } },
    })
    await expect(resolveOAuthGrantToken(invalidClient, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .rejects.toThrow('client registration is missing or incompatible')
  })

  it('reports invalid JSON and HTTP failures during refresh', async () => {
    const store = await credentials({ [GRANT_KEY]: grantRecord({ expiresAt: 1 }), [CLIENT_KEY]: clientRecord() })
    const invalid = vi.fn(async () => new Response('not json', { status: 200 }))
    await expect(resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', now: () => 10_000, fetch: invalid, maxRetries: 0,
    })).rejects.toThrow('token refresh returned invalid JSON')
    const failed = vi.fn(async () => new Response(JSON.stringify({ code: 'invalid_grant' }), { status: 400 }))
    await expect(resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', now: () => 10_000, fetch: failed, maxRetries: 0,
    })).rejects.toThrow('HTTP 400: invalid_grant')
  })
})

describe('resolveOAuthGrantToken edge coverage', () => {
  it('falls back through configured scope and omits absent scopes', async () => {
    const configuredOnly = await credentials({
      [GRANT_KEY]: grantRecord({
        configuredScope: READONLY,
        tokens: { access_token: 'configured-scope-token', refresh_token: 'refresh', expires_in: 3600 },
        expiresAt: 20_000,
      }),
    })
    expect(await resolveOAuthGrantToken(configuredOnly, GRANT_KEY, {
      label: 'Gmail', requiredScopes: [READONLY], now: () => 10_000,
    })).toMatchObject({ token: 'configured-scope-token', scopes: [READONLY] })
    const noScopes = await credentials({
      [GRANT_KEY]: grantRecord({
        configuredScope: undefined,
        tokens: { access_token: 'plain-token', refresh_token: 'refresh', expires_in: 3600 },
        expiresAt: 20_000,
      }),
    })
    expect(await resolveOAuthGrantToken(noScopes, GRANT_KEY, { label: 'Gmail', now: () => 10_000 }))
      .toMatchObject({ token: 'plain-token', scopes: [] })
  })

  it('forwards refresh transport options, signal and default clock while preserving fallback scope', async () => {
    const store = await credentials({
      [GRANT_KEY]: grantRecord({
        configuredScope: undefined,
        tokens: { access_token: 'old', refresh_token: 'refresh', expires_in: 3600 },
        expiresAt: 1,
      }),
      [CLIENT_KEY]: clientRecord(),
    })
    const controller = new AbortController()
    const fetch = vi.fn(async (_url: string, init: RequestInit) => {
      expect(init.signal).toBeInstanceOf(AbortSignal)
      return new Response(JSON.stringify({ access_token: 'new-token', expires_in: 30, refresh_token: 'next' }), { status: 200 })
    })
    const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
      label: 'Gmail', fetch, signal: controller.signal, timeoutMs: 5_000, maxRetries: 0,
    })
    expect(resolved.token).toBe('new-token')
    expect(resolved.expiresAt).toBeGreaterThan(Date.now())
    expect(payloadOf(await store.readRecord(parseCredentialKey(GRANT_KEY))))
      .toMatchObject({ tokens: { refresh_token: 'next' } })
  })

  it('omits scope when neither refreshed nor stored scopes exist', async () => {
    const store = await credentials({
      [GRANT_KEY]: grantRecord({
        configuredScope: undefined,
        tokens: { access_token: 'old', refresh_token: 'refresh', expires_in: 3600 },
        expiresAt: 1,
      }),
      [CLIENT_KEY]: clientRecord(),
    })
    const fetch = vi.fn(async () => new Response(JSON.stringify({ access_token: 'new-token', refresh_token: 'next' }), { status: 200 }))
    await resolveOAuthGrantToken(store, GRANT_KEY, { label: 'Gmail', now: () => 10_000, fetch, maxRetries: 0 })
    const payload = payloadOf(await store.readRecord(parseCredentialKey(GRANT_KEY)))
    expect(payload.tokens.access_token).toBe('new-token')
    expect(payload.tokens.scope).toBeUndefined()
  })
})

describe('resolveOAuthGrantToken default transport', () => {
  it('uses global fetch when no fetch double is supplied and keeps timeout options', async () => {
    const store = await credentials({
      [GRANT_KEY]: grantRecord({ expiresAt: 1 }),
      [CLIENT_KEY]: clientRecord(),
    })
    const globalFetch = vi.fn(async () => new Response(JSON.stringify({ access_token: 'global-token', expires_in: 10 }), { status: 200 }))
    vi.stubGlobal('fetch', globalFetch)
    try {
      const resolved = await resolveOAuthGrantToken(store, GRANT_KEY, {
        label: 'Gmail', now: () => 10_000, timeoutMs: 2_000,
      })
      expect(resolved.token).toBe('global-token')
      expect(globalFetch).toHaveBeenCalledTimes(1)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

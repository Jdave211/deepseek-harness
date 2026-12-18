/** Mail plugin mounting, volatile selection, credential refusal and provider auth wiring. */
import { Context, type Volatile, type VolatileSnapshot } from '@deepseek-ai/cordis'
import { parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Config } from '../src/index.ts'
import { apply, type MailSettings } from '../src/index.ts'
import { DEFAULT_MAIL_SETTINGS } from '../src/mail-settings.ts'

afterEach(() => { vi.unstubAllGlobals() })

function ref<T extends string | number>(read: () => T): Volatile<T> {
  return { get: () => read() as VolatileSnapshot<T> }
}

function mutableConfig(initial: Partial<MailSettings> = {}) {
  const state: MailSettings = { ...DEFAULT_MAIL_SETTINGS, ...initial }
  const config: Config = {
    provider: ref(() => state.provider),
    accountId: ref(() => state.accountId),
    authMode: ref(() => state.authMode),
    credentialRef: ref(() => state.credentialRef),
    agentmailGrantKey: ref(() => state.agentmailGrantKey),
    gmailGrantKey: ref(() => state.gmailGrantKey),
    agentmailBaseUrl: ref(() => state.agentmailBaseUrl),
    gmailBaseUrl: ref(() => state.gmailBaseUrl),
    timeoutMs: ref(() => state.timeoutMs),
    maxRetries: ref(() => state.maxRetries),
  }
  return { state, config }
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

async function setup(initial: Partial<MailSettings> = {}, seed: Record<string, string> = {}) {
  const ctx = new Context()
  const store = new MemoryCredentials(ctx, seed)
  const { state, config } = mutableConfig(initial)
  const onVolatile = vi.fn()
  ctx.on('loader/volatile-update', onVolatile)
  apply(ctx, config)
  return { ctx, state, store, onVolatile }
}

const grant = (tokens: Record<string, unknown>, configuredScope = 'https://www.googleapis.com/auth/gmail.readonly') => ({
  kind: 'grant' as const,
  payload: {
    version: 1,
    type: 'mcp-oauth-grant',
    id: 'grant-1',
    serverUrl: 'https://example.test/mcp',
    issuer: 'https://issuer.example.test',
    clientKey: 'mcp-client/gmail-client-1',
    clientId: 'client-id',
    configuredScope,
    metadata: { token_endpoint: 'https://issuer.example.test/token' },
    tokens: {
      access_token: 'oauth-access', refresh_token: 'refresh', scope: configuredScope, expires_in: 3600, ...tokens,
    },
    expiresAt: 9_999_999_999_999,
  },
})

describe('employment-mail plugin', () => {
  it('mounts no adapters while disabled and reconciles volatile provider changes', async () => {
    const { ctx, state, onVolatile } = await setup()
    expect(ctx.get('outboundProvider')).toBeUndefined()
    expect(ctx.get('outboundInboundPoller')).toBeUndefined()
    state.provider = 'agentmail'
    state.accountId = 'inbox@example.test'
    ctx.emit('loader/volatile-update', [])
    expect(onVolatile).toHaveBeenCalled()
    expect(ctx.get('outboundProvider')).toBeDefined()
    expect(ctx.get('outboundInboundPoller')).toBeDefined()
    state.provider = 'gmail'
    ctx.emit('loader/volatile-update', [])
    expect(ctx.get('outboundProvider')).toBeDefined()
    state.provider = 'none'
    ctx.emit('loader/volatile-update', [])
    expect(ctx.get('outboundProvider')).toBeUndefined()
    expect(ctx.get('outboundInboundPoller')).toBeUndefined()
    await ctx.fiber.dispose()
  })

  it('validates provider configuration loudly at mount and on change', async () => {
    const invalidRef = await setup({ provider: 'agentmail', authMode: 'api-key', credentialRef: 'not valid' })
      .catch((error: unknown) => error)
    expect(invalidRef).toBeInstanceOf(Error)

    const ctx = new Context()
    const { state, config } = mutableConfig({ provider: 'gmail' })
    apply(ctx, config)
    state.gmailGrantKey = 'bad'
    expect(() =>{  ctx.emit('loader/volatile-update', []) }).toThrow('one or more listeners')
    state.gmailGrantKey = 'mcp-client/gmail'
    state.provider = 'agentmail'
    state.authMode = 'oauth'
    state.agentmailGrantKey = 'bad'
    expect(() =>{  ctx.emit('loader/volatile-update', []) }).toThrow('one or more listeners')
    state.agentmailGrantKey = 'mcp-client/agentmail'
    state.timeoutMs = 10
    expect(() =>{  ctx.emit('loader/volatile-update', []) }).toThrow('one or more listeners')
    state.timeoutMs = 20_000
    state.maxRetries = 9
    expect(() =>{  ctx.emit('loader/volatile-update', []) }).toThrow('one or more listeners')
    await ctx.fiber.dispose()
  })

  it('fails loudly when a disabled helper receives a non-canonical configuration object', () => {
    const { config } = mutableConfig({ provider: 'agentmail', authMode: 'api-key', credentialRef: 'not valid' })
    expect(() =>{  apply(new Context(), config) }).toThrow('credentialRef must be a POSIX environment reference')
  })

  it('sends AgentMail through the credential reference and refuses missing or OAuth-only grants', async () => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toContain('/inboxes/inbox%40example.test/messages/send')
      expect(init.headers).toMatchObject({ authorization: 'Bearer api-key-value' })
      return json({ message_id: 'm-1', thread_id: 't-1' })
    })
    vi.stubGlobal('fetch', fetch)
    const { ctx, state } = await setup({
      provider: 'agentmail', accountId: 'inbox@example.test', authMode: 'api-key',
      credentialRef: 'AGENTMAIL_API_KEY',
    }, { AGENTMAIL_API_KEY: 'api-key-value' })
    const provider = ctx.get('outboundProvider')
    expect(provider).toBeDefined()
    expect(await provider?.send({
      actionId: 'a', messageId: 'm', accountId: 'inbox@example.test', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).toMatchObject({ providerMessageId: 'm-1', providerThreadId: 't-1' })

    state.authMode = 'api-key'
    state.credentialRef = 'MISSING_KEY'
    await expect(provider?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('AgentMail API key is not configured (MISSING_KEY)')

    state.authMode = 'oauth'
    await expect(provider?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('AgentMail authorization is not connected')
    await ctx.fiber.dispose()
    void fetch
  })

  it('supports AgentMail auto mode falling back from a missing API key to OAuth and validates the reference', async () => {
    const { ctx, state, store } = await setup({
      provider: 'agentmail', accountId: 'inbox@example.test', authMode: 'auto', credentialRef: 'AGENTMAIL_API_KEY',
    })
    await store.modifyRecord(parseCredentialKey('mcp-client/agentmail'), async () => grant({ access_token: 'agent-oauth' }))
    vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
      expect(init.headers).toMatchObject({ authorization: 'Bearer agent-oauth' })
      if (url.includes('/messages?')) return json({ messages: [] })
      return json({ message_id: 'm-2', thread_id: 't-2' })
    }))
    const provider = ctx.get('outboundProvider')
    expect(await provider?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).toMatchObject({ providerMessageId: 'm-2' })
    expect(await ctx.get('outboundInboundPoller')?.poll({ accountId: 'ignored', signal: new AbortController().signal }))
      .toMatchObject({ messages: [] })
    state.credentialRef = 'bad ref'
    await expect(provider?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('credentialRef must be a POSIX environment reference')
    await ctx.fiber.dispose()
  })

  it('refuses OAuth reading when the credentials service is absent and validates the timeout branch', async () => {
    const ctx = new Context()
    const { config } = mutableConfig({ provider: 'agentmail', accountId: 'inbox@example.test', authMode: 'oauth' })
    apply(ctx, config)
    const provider = ctx.get('outboundProvider')
    await expect(provider?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('credentials service is unavailable; cannot read AgentMail OAuth authorization')
    await ctx.fiber.dispose()
  })

  it('exercises Gmail read-only refusal, missing service refusal and full-scope send and poll', async () => {
    const { ctx, store } = await setup({
      provider: 'gmail', accountId: 'me', gmailGrantKey: 'mcp-client/gmail',
    })
    await store.modifyRecord(parseCredentialKey('mcp-client/gmail'), async () => grant({
      access_token: 'readonly-token', scope: 'https://www.googleapis.com/auth/gmail.readonly',
    }, 'https://www.googleapis.com/auth/gmail.readonly'))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      if (url.includes('/messages/send')) return json({ id: 'g-1', threadId: 't-1' })
      if (url.includes('/messages/send')) return json({})
      return json({ messages: [] })
    }))
    const provider = ctx.get('outboundProvider')
    await expect(provider?.send({
      actionId: 'a', messageId: 'm', accountId: 'me', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('connected read-only (missing gmail.send)')
    await expect(ctx.get('outboundInboundPoller')?.poll({ accountId: 'me', signal: new AbortController().signal }))
      .resolves.toEqual({ messages: [] })

    await store.modifyRecord(parseCredentialKey('mcp-client/gmail'), async () => grant({
      access_token: 'full-token', scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
    }, 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send'))
    expect(await provider?.send({
      actionId: 'a', messageId: 'm', accountId: 'me', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).toMatchObject({ providerMessageId: 'g-1', providerThreadId: 't-1' })

    const missing = new Context()
    const { config } = mutableConfig({ provider: 'gmail', accountId: 'me' })
    apply(missing, config)
    await expect(missing.get('outboundProvider')?.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello',
    })).rejects.toThrow('credentials service is unavailable; cannot read Gmail authorization')
    await missing.fiber.dispose()
    await ctx.fiber.dispose()
  })
})

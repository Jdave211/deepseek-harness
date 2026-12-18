/** Realtime plugin configuration, allowance mapping, provider mounting and credential resolution. */
import { Context, type Volatile, type VolatileSnapshot } from '@deepseek-ai/cordis'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { InterviewRealtimeRegistry } from '../src/realtime.ts'
import { apply, type Config } from '../src/realtime-plugin.ts'
import {
  DEFAULT_INTERVIEW_REALTIME_SETTINGS, GEMINI_LIVE_DEFAULT_MODEL, OPENAI_REALTIME_DEFAULT_MODEL,
  realtimeAllowanceFromSettings, realtimeModelsFor, type InterviewRealtimeSettings,
} from '../src/realtime-settings.ts'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { PracticeId } from '../src/practice.ts'
import type { RealtimeSessionId } from '../src/realtime.ts'

afterEach(() => { vi.unstubAllGlobals() })

function ref<T extends string | number | boolean>(read: () => T): Volatile<T> {
  return { get: () => read() as VolatileSnapshot<T> }
}

function mutableConfig(initial: Partial<InterviewRealtimeSettings> = {}) {
  const state: InterviewRealtimeSettings = { ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, ...initial }
  const config: Config = {
    enabled: ref(() => state.enabled),
    consentAcknowledged: ref(() => state.consentAcknowledged),
    providerId: ref(() => state.providerId),
    model: ref(() => state.model),
    credentialRef: ref(() => state.credentialRef),
    transport: ref(() => state.transport),
    maxSessionSeconds: ref(() => state.maxSessionSeconds),
    maxSpendUSD: ref(() => state.maxSpendUSD),
    usdPerMinute: ref(() => state.usdPerMinute),
    priceSource: ref(() => state.priceSource),
    priceVersion: ref(() => state.priceVersion),
    retentionMode: ref(() => state.retentionMode),
    camera: ref(() => state.camera),
    recording: ref(() => state.recording),
    disconnectFallback: ref(() => state.disconnectFallback),
  }
  return { state, config }
}

function enabledState(overrides: Partial<InterviewRealtimeSettings> = {}): Partial<InterviewRealtimeSettings> {
  return {
    enabled: true,
    consentAcknowledged: true,
    providerId: 'gemini-live',
    model: 'gemini-custom',
    credentialRef: 'GEMINI_API_KEY',
    maxSessionSeconds: 120,
    maxSpendUSD: 2,
    usdPerMinute: 1,
    priceSource: 'provider-list',
    priceVersion: 'v1',
    retentionMode: 'transcript',
    camera: false,
    recording: false,
    ...overrides,
  }
}

async function setup(initial: Partial<InterviewRealtimeSettings> = {}, seed: Record<string, string> = {}) {
  const ctx = new Context()
  const credentials = new MemoryCredentials(ctx, seed)
  const registry = new InterviewRealtimeRegistry()
  ctx.provide('interviewStore', { realtime: registry })
  const { state, config } = mutableConfig(initial)
  apply(ctx, config)
  return { ctx, state, credentials, registry }
}

const credentialRequest = (credentialRef = 'GEMINI_API_KEY', signal = new AbortController().signal) => ({
  sessionId: brandString<RealtimeSessionId>('session-1'),
  practiceId: brandString<PracticeId>('practice-1'),
  providerId: 'gemini-live',
  model: 'gemini-custom',
  credentialRef,
  signal,
})

describe('realtime settings conversion', () => {
  it('keeps unset cap, price and consent disabled and preserves configured values', () => {
    const disabled = realtimeAllowanceFromSettings(DEFAULT_INTERVIEW_REALTIME_SETTINGS)
    expect(disabled).toMatchObject({ enabled: false, maxSpendUSD: 5, usdPerMinute: 0.5, priceSource: 'conservative-default', priceVersion: '2026-12' })
    expect(realtimeAllowanceFromSettings({ ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, enabled: true, consentAcknowledged: false }))
      .toMatchObject({ enabled: false })
    expect(realtimeAllowanceFromSettings({
      ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, enabled: true, consentAcknowledged: true, maxSpendUSD: 3, usdPerMinute: 0.5,
      priceSource: 'list', priceVersion: 'v2', recording: true, retentionMode: 'transcript-and-recording',
    })).toMatchObject({
      enabled: true, maxSpendUSD: 3, usdPerMinute: 0.5, priceSource: 'list', priceVersion: 'v2', recording: true,
    })
    expect(realtimeAllowanceFromSettings({
      ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, maxSpendUSD: 0, usdPerMinute: 2, priceSource: '  ', priceVersion: ' ',
    })).toMatchObject({ maxSpendUSD: null, usdPerMinute: 2, priceSource: null, priceVersion: null })
    expect(realtimeAllowanceFromSettings({
      ...DEFAULT_INTERVIEW_REALTIME_SETTINGS, enabled: true, consentAcknowledged: true, credentialRef: 'GEMINI_API_KEY',
    })).toMatchObject({ enabled: true, maxSpendUSD: 5, usdPerMinute: 0.5, priceSource: 'conservative-default', priceVersion: '2026-12' })
  })

  it('builds model catalogs for defaults, provider defaults and custom selections', () => {
    expect(realtimeModelsFor('gemini-live', GEMINI_LIVE_DEFAULT_MODEL)).toEqual([GEMINI_LIVE_DEFAULT_MODEL])
    expect(realtimeModelsFor('openai-realtime', OPENAI_REALTIME_DEFAULT_MODEL)).toEqual(['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'])
    expect(realtimeModelsFor('openai-realtime', 'gpt-realtime-2.1-mini')).toEqual(['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'])
    expect(realtimeModelsFor('gemini-live', 'gemini-custom')).toEqual(['gemini-custom', GEMINI_LIVE_DEFAULT_MODEL])
  })
})

describe('employment-interview-realtime plugin', () => {
  it('mounts no provider while disabled or consent is withheld', async () => {
    const disabled = await setup()
    expect(disabled.registry.list()).toEqual([])
    Object.assign(disabled.state, enabledState())
    disabled.ctx.emit('loader/volatile-update', [])
    expect(disabled.registry.list().map(item => item.providerId)).toEqual(['gemini-live'])
    disabled.state.consentAcknowledged = false
    disabled.ctx.emit('loader/volatile-update', [])
    expect(disabled.registry.list()).toEqual([])
    disabled.state.consentAcknowledged = true
    disabled.state.maxSpendUSD = 0
    disabled.ctx.emit('loader/volatile-update', [])
    expect(disabled.registry.list()).toEqual([])
    disabled.state.maxSpendUSD = 1
    disabled.state.enabled = false
    disabled.ctx.emit('loader/volatile-update', [])
    expect(disabled.registry.list()).toEqual([])
    await disabled.ctx.fiber.dispose()
  })

  it('reconciles provider selection, custom models and disposal on volatile updates', async () => {
    const { ctx, state, registry } = await setup(enabledState())
    expect(registry.list().map(item => item.providerId)).toEqual(['gemini-live'])
    expect(registry.get('gemini-live')?.descriptor.models).toContain('gemini-custom')
    expect(registry.get('gemini-live')?.descriptor.maxSessionSeconds).toBe(120)
    state.providerId = 'openai-realtime'
    state.model = OPENAI_REALTIME_DEFAULT_MODEL
    ctx.emit('loader/volatile-update', [])
    expect(registry.list().map(item => item.providerId)).toEqual(['openai-realtime'])
    expect(registry.get('openai-realtime')?.descriptor.models).toEqual(['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'])
    state.enabled = false
    ctx.emit('loader/volatile-update', [])
    expect(registry.list()).toEqual([])
    state.enabled = true
    ctx.emit('loader/volatile-update', [])
    expect(registry.list().map(item => item.providerId)).toEqual(['openai-realtime'])
    await ctx.fiber.dispose()
    expect(registry.list()).toEqual([])
  })

  it('fails loud on incomplete allowances and mismatched retention choices', async () => {
    const invalidCtx = new Context()
    const invalidRegistry = new InterviewRealtimeRegistry()
    invalidCtx.provide('interviewStore', { realtime: invalidRegistry })
    const invalid = mutableConfig(enabledState({ recording: true }))
    expect(() => { apply(invalidCtx, invalid.config) }).toThrow('recording choice must match')
    expect(invalidRegistry.list()).toEqual([])
    await invalidCtx.fiber.dispose()

    const { ctx, state, registry } = await setup(enabledState())
    expect(registry.list().map(item => item.providerId)).toEqual(['gemini-live'])
    state.retentionMode = 'ephemeral'
    state.maxSpendUSD = 1
    state.usdPerMinute = 0
    expect(() => { ctx.emit('loader/volatile-update', []) }).toThrow('one or more listeners')
    expect(registry.list()).toEqual([])
    await ctx.fiber.dispose()
  })

  it('resolves opaque credential references through the credential service per issuance', async () => {
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(url).toBe('https://generativelanguage.googleapis.com/v1alpha/auth_tokens')
      expect(init.headers).toMatchObject({ 'x-goog-api-key': 'gemini-secret' })
      return new Response(JSON.stringify({ name: 'auth_tokens/live-token' }), { status: 200 })
    })
    vi.stubGlobal('fetch', fetch)
    const { ctx, registry } = await setup(enabledState(), { GEMINI_API_KEY: 'gemini-secret' })
    const adapter = registry.get('gemini-live')?.adapter
    expect(adapter).toBeDefined()
    const issued = await adapter?.issueClientCredential(credentialRequest())
    expect(issued).toMatchObject({ kind: 'ephemeral', token: 'auth_tokens/live-token' })
    expect(issued?.expiresAt).toBeGreaterThan(0)
    await expect(adapter?.issueClientCredential(credentialRequest('bad ref'))).rejects.toThrow('POSIX environment reference')
    await expect(adapter?.issueClientCredential(credentialRequest('MISSING_KEY'))).rejects.toThrow('credential is not configured')
    await ctx.fiber.dispose()
  })

  it('refuses when credentials are unavailable and honors aborted issuance signals', async () => {
    const ctx = new Context()
    const registry = new InterviewRealtimeRegistry()
    ctx.provide('interviewStore', { realtime: registry })
    const { config } = mutableConfig(enabledState())
    apply(ctx, config)
    const adapter = registry.get('gemini-live')?.adapter
    await expect(adapter?.issueClientCredential(credentialRequest())).rejects.toThrow('credentials service is unavailable')
    await ctx.fiber.dispose()

    const withCredentials = await setup(enabledState(), { GEMINI_API_KEY: 'gemini-secret' })
    const aborted = new AbortController()
    aborted.abort(new Error('stopped'))
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ name: 'auth_tokens/never' }), { status: 200 })))
    const active = withCredentials.registry.get('gemini-live')?.adapter
    await expect(active?.issueClientCredential(credentialRequest('GEMINI_API_KEY', aborted.signal))).rejects.toThrow('stopped')
    await withCredentials.ctx.fiber.dispose()
  })
})

/** Provider-agnostic realtime Interview lifecycle tested through boundary doubles only. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import type { ArtifactId, CompanyId, FactId, ImportedContent, RoleId } from '@deepseek-ai/dsh-employment-memory/types'
import OutboundStore from '@deepseek-ai/dsh-employment-outbound/store'
import InterviewStore from '@deepseek-ai/dsh-employment-interview/store'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished, vi } from 'vitest'
import {
  InterviewRealtimeRegistry,
  InterviewRealtimeSessionRuntime,
  resolveRealTimeAllowance,
  type InterviewRealtimeAllowanceConfig,
  type InterviewRealtimeCapabilityDescriptor,
  type InterviewRealtimeClientCredential,
  type InterviewRealtimeConnectRequest,
  type InterviewRealtimeConnection,
  type InterviewRealtimeMediaLease,
  type InterviewRealtimeProviderAdapter,
  type InterviewRealtimeScheduler,
  type InterviewRealtimeTransportEvent,
} from '../src/realtime.ts'
import type { RealtimeSessionId } from '../src/realtime.ts'

async function harness() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(new MemoryMediaPool()))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(MemoryStore)
  await ctx.plugin(OutboundStore)
  await ctx.plugin(InterviewStore)
  const candidate = await ctx.memoryStore.core.ensureCandidate()
  const preparation = await ctx.interviewStore.core.startPreparation(candidate, {})
  const practice = await ctx.interviewStore.core.startPractice(preparation, 'interview-session')
  return { ctx, store: ctx.interviewStore, practice, candidate }
}

async function openPersistentStore(pool: MemoryMediaPool) {
  const ctx = new Context()
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(pool))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(MemoryStore)
  await ctx.plugin(OutboundStore)
  await ctx.plugin(InterviewStore)
  return {
    ctx,
    store: ctx.interviewStore,
    close: async () => { await ctx.fiber.dispose() },
  }
}

class ManualScheduler implements InterviewRealtimeScheduler {
  private current: number
  private nextId = 0
  private readonly timers = new Map<number, { readonly at: number; readonly handler: () => void }>()
  private lastHandler: (() => void) | undefined

  constructor(start = 1_000) { this.current = start }

  now(): number { return this.current }

  setTimeout(handler: () => void, ms: number): unknown {
    const id = ++this.nextId
    this.lastHandler = handler
    this.timers.set(id, { at: this.current + ms, handler })
    return id
  }

  clearTimeout(handle: unknown): void { this.timers.delete(handle as number) }

  advance(ms: number): void {
    this.current += ms
    this.flush()
  }

  jump(ms: number): void { this.current += ms }

  pending(): number { return this.timers.size }

  flush(): void {
    while (true) {
      const due = [...this.timers.entries()].filter(([, timer]) => timer.at <= this.current).sort((left, right) => left[1].at - right[1].at)
      if (due.length === 0) return
      for (const [id, timer] of due) {
        this.timers.delete(id)
        timer.handler()
      }
    }
  }

  fireLastHandler(): void {
    this.lastHandler?.()
  }
}

interface FakeAdapterOptions {
  readonly credential?: () => InterviewRealtimeClientCredential
  readonly scheduler?: ManualScheduler
  readonly disconnectError?: Error
}

function fakeAdapter(options: FakeAdapterOptions = {}) {
  const scheduler = options.scheduler ?? new ManualScheduler()
  const credentialRequests: Parameters<InterviewRealtimeProviderAdapter['issueClientCredential']>[0][] = []
  const connectRequests: InterviewRealtimeConnectRequest[] = []
  const playbackStop = vi.fn(async () => undefined)
  const disconnect = vi.fn(async () => {
    if (options.disconnectError !== undefined) throw options.disconnectError
  })
  const unsubscribe = vi.fn()
  let listener: ((event: InterviewRealtimeTransportEvent) => void) | undefined
  let sequence = 0
  const issueClientCredential: InterviewRealtimeProviderAdapter['issueClientCredential'] = async (request) => {
    credentialRequests.push(request)
    const next = options.credential?.()
    const fallback: InterviewRealtimeClientCredential = {
      kind: 'ephemeral', token: `secret-client-token-${String(++sequence)}`,
      expiresAt: scheduler.now() + 30_000,
    }
    return next ?? fallback
  }
  const connect: InterviewRealtimeProviderAdapter['connect'] = async (request) => {
    connectRequests.push(request)
    const connection: InterviewRealtimeConnection = {
      playback: { stop: playbackStop },
      onEvent: (candidate) => {
        listener = candidate
        return () => {
          unsubscribe()
          if (listener === candidate) listener = undefined
        }
      },
      disconnect: async () => { await disconnect() },
    }
    return connection
  }
  const adapter: InterviewRealtimeProviderAdapter = { issueClientCredential, connect }
  return {
    adapter, scheduler, credentialRequests, connectRequests, playbackStop, disconnect, unsubscribe,
    emit: (event: InterviewRealtimeTransportEvent) => { listener?.(event) },
  }
}

function descriptor(overrides: Partial<InterviewRealtimeCapabilityDescriptor> = {}): InterviewRealtimeCapabilityDescriptor {
  return {
    providerId: 'mock-live',
    displayName: 'Mock live provider',
    models: ['mock-model', 'mock-model-mini'],
    transports: ['webrtc', 'websocket'],
    inputAudio: [{ mimeType: 'audio/pcm;rate=16000', sampleRateHz: 16_000, channels: 1 }],
    outputAudio: [{ mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 }],
    bargeIn: true,
    vad: true,
    transcripts: true,
    functionCalling: true,
    tokenIssuance: 'ephemeral',
    credentialTtlSeconds: 60,
    video: true,
    maxSessionSeconds: 120,
    retentionModes: ['ephemeral', 'transcript', 'transcript-and-recording'],
    ...overrides,
  }
}

function allowConfig(overrides: Partial<InterviewRealtimeAllowanceConfig> = {}): InterviewRealtimeAllowanceConfig {
  return {
    enabled: true,
    providerId: 'mock-live',
    model: 'mock-model',
    credentialRef: 'credential:realtime-opaque',
    transport: 'webrtc',
    maxSessionSeconds: 30,
    maxSpendUSD: 1,
    usdPerMinute: 60,
    priceSource: 'provider-list',
    priceVersion: '2026-12-16',
    retentionMode: 'transcript',
    camera: false,
    recording: false,
    disconnectFallback: 'text',
    ...overrides,
  }
}

function mediaLease(): { readonly lease: InterviewRealtimeMediaLease; readonly release: ReturnType<typeof vi.fn> } {
  const release = vi.fn()
  return { lease: { release }, release }
}

it('resolves allowances, rejects invalid configuration and keeps unset spend caps disabled', () => {
  expect(resolveRealTimeAllowance({ enabled: false })).toEqual({ enabled: false, reason: 'allowance-disabled' })
  expect(resolveRealTimeAllowance({ ...allowConfig(), maxSpendUSD: null })).toEqual({ enabled: false, reason: 'missing-spend-cap' })
  expect(resolveRealTimeAllowance({ ...allowConfig(), maxSpendUSD: undefined })).toEqual({ enabled: false, reason: 'missing-spend-cap' })
  const missingChoices: InterviewRealtimeAllowanceConfig = { ...allowConfig(), camera: null }
  expect(() => resolveRealTimeAllowance(missingChoices)).toThrow('explicit camera and recording')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), recording: null })).toThrow('explicit camera and recording')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), providerId: '  ' })).toThrow('providerId')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), providerId: null })).toThrow('providerId')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), model: '' })).toThrow('model')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), credentialRef: '' })).toThrow('credentialRef')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), credentialRef: 'x'.repeat(257) })).toThrow('too long')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), transport: 'sip' })).toThrow('unsupported transport')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), retentionMode: 'everything' })).toThrow('unsupported retentionMode')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), disconnectFallback: 'email' })).toThrow('unsupported disconnectFallback')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), maxSessionSeconds: 1.5 })).toThrow('positive maxSessionSeconds')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), maxSessionSeconds: null })).toThrow('positive maxSessionSeconds')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), maxSpendUSD: -1 })).toThrow('positive maxSpendUSD')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), usdPerMinute: 0 })).toThrow('positive usdPerMinute')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), priceSource: '' })).toThrow('priceSource')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), priceVersion: ' ' })).toThrow('priceVersion')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), recording: true })).toThrow('recording choice must match')
  expect(() => resolveRealTimeAllowance({ ...allowConfig(), retentionMode: 'transcript-and-recording' })).toThrow('recording choice must match')

  expect(resolveRealTimeAllowance(allowConfig())).toMatchObject({
    enabled: true,
    allowance: { providerId: 'mock-live', model: 'mock-model', credentialRef: 'credential:realtime-opaque',
      transport: 'webrtc', maxSessionSeconds: 30, maxSpendUSD: 1, usdPerMinute: 60, retentionMode: 'transcript' },
  })
  expect(resolveRealTimeAllowance(allowConfig({
    retentionMode: 'transcript-and-recording', recording: true, disconnectFallback: 'record-and-review',
  }))).toMatchObject({ enabled: true, allowance: { recording: true, disconnectFallback: 'record-and-review' } })
})

it('validates, registers and disposes provider descriptors', () => {
  const registry = new InterviewRealtimeRegistry()
  const { adapter } = fakeAdapter()
  const invalidDescriptors: InterviewRealtimeCapabilityDescriptor[] = [
    descriptor({ providerId: ' ' }),
    descriptor({ displayName: '' }),
    descriptor({ models: [] }),
    descriptor({ models: [' '] }),
    descriptor({ transports: [] }),
    descriptor({ retentionModes: [] }),
    descriptor({ credentialTtlSeconds: 0 }),
    descriptor({ credentialTtlSeconds: 1.5 }),
    descriptor({ maxSessionSeconds: 0 }),
    descriptor({ maxSessionSeconds: 1.5 }),
    descriptor({ inputAudio: [] }),
    descriptor({ outputAudio: [] }),
  ]
  for (const candidate of invalidDescriptors) {
    expect(() => registry.register(candidate, adapter)).toThrow(/realtime/)
  }
  const dispose = registry.register(descriptor(), adapter)
  expect(registry.get('mock-live')?.descriptor.providerId).toBe('mock-live')
  expect(registry.list().map(item => item.providerId)).toEqual(['mock-live'])
  expect(() => registry.register(descriptor(), adapter)).toThrow('already registered')
  dispose()
  expect(registry.get('mock-live')).toBeUndefined()
  expect(registry.list()).toEqual([])
  const disposeAgain = registry.register(descriptor(), adapter)
  disposeAgain()
  disposeAgain()
})

it('validates starting constraints and short-lived credential issuance', async () => {
  const { store, practice } = await harness()
  const runtimeDeps = (adapter: InterviewRealtimeProviderAdapter, scheduler: ManualScheduler, registration = descriptor()) => {
    const registry = new InterviewRealtimeRegistry()
    registry.register(registration, adapter)
    return { registry, persistence: store.core, scheduler }
  }
  await expect(InterviewRealtimeSessionRuntime.start(
    runtimeDeps(fakeAdapter().adapter, new ManualScheduler()),
    { practiceId: practice.id, config: { enabled: false } },
  )).rejects.toThrow('realtime allowance is disabled')
  await expect(InterviewRealtimeSessionRuntime.start(
    { registry: new InterviewRealtimeRegistry(), persistence: store.core, scheduler: new ManualScheduler() },
    { practiceId: practice.id, config: allowConfig() },
  )).rejects.toThrow('is not registered')

  const unsupported = [
    { config: allowConfig({ model: 'missing-model' }), error: 'selected model' },
    { config: allowConfig({ transport: 'websocket' }), error: 'selected transport', registration: descriptor({ transports: ['webrtc'] }) },
    { config: allowConfig({ retentionMode: 'ephemeral' }), error: 'selected retentionMode', registration: descriptor({ retentionModes: ['transcript'] }) },
    { config: allowConfig({ camera: true }), error: 'camera capture', registration: descriptor({ video: false }) },
    { config: allowConfig({ maxSessionSeconds: 121 }), error: 'provider session limit', registration: descriptor({ maxSessionSeconds: 120 }) },
  ]
  for (const item of unsupported) {
    const fake = fakeAdapter()
    await expect(InterviewRealtimeSessionRuntime.start(
      runtimeDeps(fake.adapter, fake.scheduler, item.registration ?? descriptor()),
      { practiceId: practice.id, config: item.config },
    )).rejects.toThrow(item.error)
  }
  await expect(InterviewRealtimeSessionRuntime.start(
    runtimeDeps(fakeAdapter().adapter, new ManualScheduler()),
    { practiceId: brandString<typeof practice.id>('missing-practice'), config: allowConfig() },
  )).rejects.toThrow('unknown practice')

  const badCredentials: {
    readonly credential: InterviewRealtimeClientCredential
    readonly error: string
    readonly registration?: InterviewRealtimeCapabilityDescriptor
  }[] = [
    { credential: { kind: 'ephemeral', token: ' ', expiresAt: 31_000 }, error: 'empty client credential' },
    { credential: { kind: 'opaque', token: 'opaque-token', expiresAt: 31_000 }, error: 'credential kind is not allowed' },
    { credential: { kind: 'ephemeral', token: 'expired', expiresAt: 1_000 }, error: 'expired' },
    { credential: { kind: 'ephemeral', token: 'nan-expiry', expiresAt: Number.NaN }, error: 'expired' },
    { credential: { kind: 'ephemeral', token: 'too-long', expiresAt: 62_000 }, error: 'exceeds the provider ttl' },
  ]
  for (const item of badCredentials) {
    const fake = fakeAdapter({ credential: () => item.credential })
    await expect(InterviewRealtimeSessionRuntime.start(
      runtimeDeps(fake.adapter, fake.scheduler, item.registration ?? descriptor()),
      { practiceId: practice.id, config: allowConfig() },
    )).rejects.toThrow(item.error)
    expect(store.core.listRealtimeSessions(practice.id)).toEqual([])
  }

  const opaque = fakeAdapter({
    credential: () => ({ kind: 'opaque', token: 'host-opaque-token', expiresAt: 31_000 }),
  })
  const opaqueRuntime = await InterviewRealtimeSessionRuntime.start(
    runtimeDeps(opaque.adapter, opaque.scheduler, descriptor({ tokenIssuance: 'opaque' })),
    { practiceId: practice.id, config: allowConfig() },
  )
  expect(opaqueRuntime.state.credential.kind).toBe('opaque')
  await opaqueRuntime.exit()
})

it('handles speech turns, interruptions, reconnect checkpoints, fallback and device release', async () => {
  const { store, practice } = await harness()
  const fake = fakeAdapter()
  const scheduler = fake.scheduler
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fake.adapter)
  const media = mediaLease()
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig(), media: media.lease },
  )
  const state = runtime.state
  expect(state.session).toMatchObject({
    practiceId: practice.id, providerId: 'mock-live', model: 'mock-model', transport: 'webrtc',
    status: 'active', retentionMode: 'transcript', maxSessionSeconds: 30, maxSpendUSD: 1,
    startedAt: 1_000, elapsedMs: 0, spentUSD: 0, interruptionCount: 0, lastFinalSeq: 0,
  })
  expect(state.credential).toEqual({ kind: 'ephemeral', expiresAt: 31_000 })
  expect(state.fallback).toBeUndefined()
  expect(JSON.stringify(runtime.state)).not.toContain('secret-client-token')
  expect(JSON.stringify(runtime.state)).not.toContain('credential:realtime-opaque')
  expect(fake.credentialRequests[0]).toMatchObject({
    practiceId: practice.id, providerId: 'mock-live', model: 'mock-model', credentialRef: 'credential:realtime-opaque',
  })
  expect(fake.connectRequests[0]).toMatchObject({
    resumeAfterSeq: 0, transport: 'webrtc', model: 'mock-model',
    credential: { kind: 'ephemeral', token: 'secret-client-token-1' },
    inputAudio: { sampleRateHz: 16_000 },
  })
  expect(runtime.progress.practice).toMatchObject({ answers: 0, results: 0, status: 'active' })

  fake.emit({ type: 'response_started', responseId: 'resp-1' })
  fake.emit({ type: 'turn_started', turnId: 'turn-1', role: 'candidate' })
  await runtime.settled()
  expect(fake.playbackStop).toHaveBeenCalledTimes(1)
  expect(runtime.state.session).toMatchObject({ interruptionCount: 1, lastInterruptReason: 'barge_in', lastInterruptedAt: 1_000 })

  fake.emit({ type: 'response_started', responseId: 'resp-2' })
  await runtime.settled()
  const explicit = await runtime.interrupt()
  expect(explicit).toMatchObject({ interruptionCount: 2, lastInterruptReason: 'user' })
  expect(fake.playbackStop).toHaveBeenCalledTimes(2)

  fake.emit({ type: 'response_completed', responseId: 'resp-2' })
  fake.emit({ type: 'turn_started', turnId: 'turn-2', role: 'candidate' })
  fake.emit({ type: 'turn_started', turnId: 'turn-3', role: 'interviewer' })
  fake.emit({ type: 'function_call', callId: 'call-1', name: 'interview_practice' })
  await runtime.settled()
  expect(fake.playbackStop).toHaveBeenCalledTimes(2)

  fake.emit({ type: 'transcript', segmentId: 'segment-1', seq: 1, role: 'candidate', text: 'Part', startMs: 0, endMs: 500, final: false })
  await runtime.settled()
  expect(store.core.listRealtimeSegments(runtime.state.session.id)).toEqual([
    expect.objectContaining({ seq: 1, text: 'Part', final: false }),
  ])
  expect(runtime.state.session.lastFinalSeq).toBe(0)

  scheduler.jump(100)
  fake.emit({ type: 'transcript', segmentId: 'segment-1', seq: 1, role: 'candidate', text: 'Part one', startMs: 0, endMs: 900, final: true })
  await runtime.settled()
  expect(runtime.state.session.lastFinalSeq).toBe(1)
  expect(store.core.listRealtimeSegments(runtime.state.session.id)).toEqual([
    expect.objectContaining({ seq: 1, text: 'Part one', final: true }),
  ])

  fake.emit({ type: 'transcript', segmentId: 'segment-1', seq: 1, role: 'candidate', text: 'Replayed final', startMs: 0, endMs: 900, final: true })
  fake.emit({ type: 'transcript', segmentId: 'segment-2', seq: 2, role: 'interviewer', text: 'Question two?', startMs: 900, endMs: 1_200, final: true })
  await runtime.settled()
  const beforeDisconnect = runtime.progress
  expect(beforeDisconnect.segments.map(segment => segment.seq)).toEqual([1, 2])
  expect(beforeDisconnect.segments[0]?.text).toBe('Part one')
  expect(beforeDisconnect.session.lastFinalSeq).toBe(2)

  const disconnected = await runtime.disconnect()
  expect(disconnected).toMatchObject({ status: 'disconnected', elapsedMs: 100 })
  expect(runtime.state.fallback).toBe('text')
  expect(media.release).toHaveBeenCalledTimes(1)
  expect(fake.disconnect).toHaveBeenCalledTimes(1)
  expect(fake.unsubscribe).toHaveBeenCalledTimes(1)
  expect(scheduler.pending()).toBe(0)
  expect(runtime.progress.segments).toHaveLength(2)
  expect(await runtime.disconnect()).toBe(disconnected)

  const resumedMedia = mediaLease()
  const resumed = await InterviewRealtimeSessionRuntime.resume(
    { registry, persistence: store.core, scheduler },
    { sessionId: disconnected.id, config: allowConfig(), media: resumedMedia.lease },
  )
  expect(fake.credentialRequests).toHaveLength(2)
  expect(fake.connectRequests[1]).toMatchObject({ resumeAfterSeq: 2, sessionId: disconnected.id })
  expect(resumed.state).toMatchObject({ session: { status: 'active', lastFinalSeq: 2 }, fallback: undefined })
  expect(resumed.state.credential.expiresAt).toBe(31_100)

  fake.emit({ type: 'transcript', segmentId: 'segment-2', seq: 2, role: 'interviewer', text: 'Question two?', startMs: 900, endMs: 1_200, final: true })
  fake.emit({ type: 'transcript', segmentId: 'segment-3', seq: 3, role: 'candidate', text: 'Answer three', startMs: 1_200, endMs: 1_700, final: true })
  await resumed.settled()
  expect(resumed.progress.segments.map(segment => segment.seq)).toEqual([1, 2, 3])
  expect(resumed.progress.session.lastFinalSeq).toBe(3)

  const stopped = await resumed.exit()
  expect(stopped).toMatchObject({ status: 'completed', stopReason: 'completed' })
  expect(resumedMedia.release).toHaveBeenCalledTimes(1)
  expect(fake.disconnect).toHaveBeenCalledTimes(2)
  expect(await resumed.exit('cancelled')).toBe(stopped)
  await expect(resumed.interrupt()).rejects.toThrow('not active')
})

it('preserves progress on provider disconnect events and expires sessions at spend and duration limits', async () => {
  const { store, practice } = await harness()
  const fakeExternal = fakeAdapter({ scheduler: new ManualScheduler() })
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fakeExternal.adapter)
  const media = mediaLease()
  const external = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler: fakeExternal.scheduler },
    { practiceId: practice.id, config: allowConfig(), media: media.lease },
  )
  fakeExternal.emit({ type: 'transcript', segmentId: 'external-1', seq: 1, role: 'candidate', text: 'Saved', startMs: 0, endMs: 100, final: true })
  await external.settled()
  fakeExternal.emit({ type: 'disconnected', reason: 'network' })
  await external.settled()
  expect(external.state.session).toMatchObject({ status: 'disconnected', lastFinalSeq: 1 })
  expect(external.state.fallback).toBe('text')
  expect(media.release).toHaveBeenCalledTimes(1)
  expect(fakeExternal.disconnect).not.toHaveBeenCalled()
  expect(external.progress.segments).toHaveLength(1)
  fakeExternal.scheduler.fireLastHandler()
  await external.settled()
  expect(external.state.session.status).toBe('disconnected')

  const spendFake = fakeAdapter()
  const spendRegistry = new InterviewRealtimeRegistry()
  spendRegistry.register(descriptor(), spendFake.adapter)
  const spendMedia = mediaLease()
  const spend = await InterviewRealtimeSessionRuntime.start(
    { registry: spendRegistry, persistence: store.core, scheduler: spendFake.scheduler },
    { practiceId: practice.id, config: allowConfig(), media: spendMedia.lease },
  )
  spendFake.scheduler.advance(1_000)
  await spend.settled()
  expect(spend.state.session).toMatchObject({ status: 'budget_exhausted', stopReason: 'spend-limit' })
  expect(spend.state.fallback).toBe('text')
  expect(spendMedia.release).toHaveBeenCalledTimes(1)
  expect(spendFake.disconnect).toHaveBeenCalledTimes(1)
  const beforeRefusal = spendFake.credentialRequests.length
  spendFake.emit({ type: 'transcript', segmentId: 'late', seq: 1, role: 'candidate', text: 'late', startMs: 0, endMs: 1, final: true })
  await spend.settled()
  expect(store.core.listRealtimeSegments(spend.state.session.id)).toEqual([])
  await expect(spend.interrupt()).rejects.toThrow('not active')
  expect(await spend.exit()).toMatchObject({ status: 'budget_exhausted' })
  expect(spendFake.credentialRequests).toHaveLength(beforeRefusal)

  const durationFake = fakeAdapter()
  const durationRegistry = new InterviewRealtimeRegistry()
  durationRegistry.register(descriptor(), durationFake.adapter)
  const durationConfig = allowConfig({ maxSessionSeconds: 1, maxSpendUSD: 100, usdPerMinute: 1, retentionMode: 'ephemeral' })
  const duration = await InterviewRealtimeSessionRuntime.start(
    { registry: durationRegistry, persistence: store.core, scheduler: durationFake.scheduler },
    { practiceId: practice.id, config: durationConfig },
  )
  durationFake.emit({ type: 'transcript', segmentId: 'ephemeral', seq: 1, role: 'candidate', text: 'Not kept', startMs: 0, endMs: 1, final: true })
  await duration.settled()
  expect(duration.progress.segments).toEqual([])
  durationFake.scheduler.jump(1_000)
  durationFake.emit({ type: 'transcript', segmentId: 'after-limit', seq: 2, role: 'candidate', text: 'Late', startMs: 1_000, endMs: 1_001, final: true })
  await duration.settled()
  expect(duration.state.session).toMatchObject({ status: 'budget_exhausted', stopReason: 'duration-limit' })

  const resumeFake = fakeAdapter()
  const resumeRegistry = new InterviewRealtimeRegistry()
  resumeRegistry.register(descriptor(), resumeFake.adapter)
  const resumeRuntime = await InterviewRealtimeSessionRuntime.start(
    { registry: resumeRegistry, persistence: store.core, scheduler: resumeFake.scheduler },
    { practiceId: practice.id, config: allowConfig() },
  )
  const disconnectedId = (await resumeRuntime.disconnect()).id
  resumeFake.scheduler.jump(1_000)
  const resumeMedia = mediaLease()
  await expect(InterviewRealtimeSessionRuntime.resume(
    { registry: resumeRegistry, persistence: store.core, scheduler: resumeFake.scheduler },
    { sessionId: disconnectedId, config: allowConfig(), media: resumeMedia.lease },
  )).rejects.toThrow('budget exhausted')
  expect(store.core.getRealtimeSession(disconnectedId)).toMatchObject({ status: 'budget_exhausted', stopReason: 'spend-limit' })
  expect(resumeMedia.release).toHaveBeenCalledTimes(1)
  expect(resumeFake.credentialRequests).toHaveLength(1)
})

it('rejects resume mismatches, validates core segment persistence and saves rubric evidence with dimensions and segments', async () => {
  const { store, practice, candidate } = await harness()
  const fake = fakeAdapter()
  const scheduler = fake.scheduler
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fake.adapter)
  registry.register(descriptor({ providerId: 'other-live' }), fake.adapter)
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig() },
  )
  const sessionId = runtime.state.session.id
  await expect(InterviewRealtimeSessionRuntime.resume(
    { registry, persistence: store.core, scheduler },
    { sessionId, config: allowConfig() },
  )).rejects.toThrow('is active')
  await runtime.disconnect()
  expect(store.core.listRealtimeSessions()).toEqual([expect.objectContaining({ id: sessionId })])
  expect(store.core.listRealtimeSessions(brandString<typeof practice.id>('missing'))).toEqual([])

  const mismatches = [
    { config: allowConfig({ providerId: 'other-live' }), error: 'does not match the session' },
    { config: allowConfig({ model: 'mock-model-mini' }), error: 'does not match the session' },
    { config: allowConfig({ transport: 'websocket' }), error: 'does not match the session' },
    { config: allowConfig({ retentionMode: 'ephemeral' }), error: 'does not match the session' },
    { config: allowConfig({ camera: true }), error: 'does not match the session' },
    { config: allowConfig({ retentionMode: 'transcript-and-recording', recording: true }), error: 'does not match the session' },
    { config: allowConfig({ disconnectFallback: 'record-and-review' }), error: 'does not match the session' },
    { config: allowConfig({ maxSessionSeconds: 31 }), error: 'limits do not match' },
    { config: allowConfig({ maxSpendUSD: 2 }), error: 'limits do not match' },
    { config: allowConfig({ usdPerMinute: 61 }), error: 'limits do not match' },
  ]
  for (const item of mismatches) {
    await expect(InterviewRealtimeSessionRuntime.resume(
      { registry, persistence: store.core, scheduler },
      { sessionId, config: item.config },
    )).rejects.toThrow(item.error)
  }
  await store.core.updateRealtimeSession(sessionId, { recording: true })
  await expect(InterviewRealtimeSessionRuntime.resume(
    { registry, persistence: store.core, scheduler },
    { sessionId, config: allowConfig() },
  )).rejects.toThrow('does not match the session')
  await store.core.updateRealtimeSession(sessionId, { recording: false })
  const tieA = { ...runtime.state.session, id: brandString<RealtimeSessionId>('tie-a'), startedAt: 1_000 }
  const tieB = { ...runtime.state.session, id: brandString<RealtimeSessionId>('tie-b'), startedAt: 1_000 }
  await store.core.createRealtimeSession(tieA)
  await store.core.createRealtimeSession(tieB)
  expect(store.core.listRealtimeSessions(practice.id).map(item => item.id).slice(0, 2)).toEqual(['tie-b', 'tie-a'])
  await expect(InterviewRealtimeSessionRuntime.resume(
    { registry, persistence: store.core, scheduler },
    { sessionId: brandString<RealtimeSessionId>('missing-session'), config: allowConfig() },
  )).rejects.toThrow('unknown realtime session')

  // Core validation covers malformed inputs and idempotent segment updates.
  await expect(store.core.createRealtimeSession(runtime.state.session)).rejects.toThrow('already exists')
  await expect(store.core.createRealtimeSession({
    ...runtime.state.session, id: brandString<RealtimeSessionId>('unknown-practice-session'),
    practiceId: brandString<typeof practice.id>('missing-practice'),
  })).rejects.toThrow('unknown practice')
  await expect(store.core.updateRealtimeSession(
    brandString<RealtimeSessionId>('missing-session'), { updatedAt: 2 },
  )).rejects.toThrow('unknown realtime session')
  await expect(store.core.recordRealtimeSegment(
    brandString<RealtimeSessionId>('missing-session'),
    { id: 'seg', seq: 1, role: 'candidate', text: 'x', startMs: 0, endMs: 1, final: true, at: 2 },
  )).rejects.toThrow('unknown realtime session')
  const invalidSegments = [
    { input: { id: 'seg', seq: 0, role: 'candidate' as const, text: 'x', startMs: 0, endMs: 1, final: true, at: 2 }, error: 'positive integer' },
    { input: { id: ' ', seq: 1, role: 'candidate' as const, text: 'x', startMs: 0, endMs: 1, final: true, at: 2 }, error: 'identity' },
    { input: { id: 'seg', seq: 1, role: 'candidate' as const, text: 'x', startMs: 0.5, endMs: 1, final: true, at: 2 }, error: 'timing' },
    { input: { id: 'seg', seq: 1, role: 'candidate' as const, text: 'x', startMs: -1, endMs: 1, final: true, at: 2 }, error: 'timing' },
    { input: { id: 'seg', seq: 1, role: 'candidate' as const, text: 'x', startMs: 2, endMs: 1, final: true, at: 2 }, error: 'timing' },
    { input: { id: 'seg', seq: 1, role: 'candidate' as const, text: 'x'.repeat(20_001), startMs: 0, endMs: 1, final: true, at: 2 }, error: 'exceeds the limit' },
  ]
  for (const item of invalidSegments) {
    await expect(store.core.recordRealtimeSegment(sessionId, item.input)).rejects.toThrow(item.error)
  }
  const partial = await store.core.recordRealtimeSegment(sessionId, {
    id: 'core-seg-1', seq: 1, role: 'candidate', text: 'Part', startMs: 0, endMs: 100, final: false, at: 2,
  })
  expect(partial.duplicate).toBe(false)
  const partialDuplicate = await store.core.recordRealtimeSegment(sessionId, {
    id: 'core-seg-1', seq: 1, role: 'candidate', text: 'Changed partial ignored', startMs: 0, endMs: 100, final: false, at: 3,
  })
  expect(partialDuplicate.duplicate).toBe(true)
  expect(partialDuplicate.segment.text).toBe('Part')
  const finalized = await store.core.recordRealtimeSegment(sessionId, {
    id: 'core-seg-1', seq: 1, role: 'candidate', text: 'Part one', startMs: 0, endMs: 200, final: true, at: 4,
  })
  expect(finalized).toMatchObject({ duplicate: false, segment: { text: 'Part one', final: true }, session: { lastFinalSeq: 1 } })
  const finalDuplicate = await store.core.recordRealtimeSegment(sessionId, {
    id: 'core-seg-1', seq: 1, role: 'candidate', text: 'Changed final ignored', startMs: 0, endMs: 200, final: true, at: 5,
  })
  expect(finalDuplicate.duplicate).toBe(true)
  await expect(store.core.recordRealtimeSegment(sessionId, {
    id: 'core-seg-1', seq: 2, role: 'candidate', text: 'Collision', startMs: 0, endMs: 200, final: true, at: 6,
  })).rejects.toThrow('belongs to another session or sequence')

  // Score evidence links to an exact answer segment and optional rubric dimension.
  const saved = await store.core.saveRubricResult(practice.id, {
    criterion: 'Specific example', dimension: 'communication', verdict: 'strong',
    segmentId: partial.segment.id, feedback: 'Name the outcome earlier.',
  })
  expect(saved).toMatchObject({
    dimension: 'communication', segmentId: partial.segment.id, verdict: 'strong',
  })
  expect(store.core.listRubricResults(practice.id)).toEqual([saved])
  await expect(store.core.saveRubricResult(practice.id, {
    criterion: 'Bad dimension', dimension: ' ', verdict: 'adequate', evidenceQuote: 'Part one', feedback: 'Fix.',
  })).rejects.toThrow('rubric dimension')
  await expect(store.core.saveRubricResult(practice.id, {
    criterion: 'Long dimension', dimension: 'x'.repeat(201), verdict: 'adequate', evidenceQuote: 'Part one', feedback: 'Fix.',
  })).rejects.toThrow('rubric dimension')
  await expect(store.core.saveRubricResult(practice.id, {
    criterion: 'Missing segment', verdict: 'adequate', segmentId: brandString<typeof partial.segment.id>('missing-seg'),
    feedback: 'Fix.',
  })).rejects.toThrow('another practice')

  const prep2 = await store.core.startPreparation(candidate, {})
  const practice2 = await store.core.startPractice(prep2, 'interview-session-2')
  const otherRuntime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    { practiceId: practice2.id, config: allowConfig() },
  )
  const otherSegment = await store.core.recordRealtimeSegment(otherRuntime.state.session.id, {
    id: 'other-segment', seq: 1, role: 'candidate', text: 'Other', startMs: 0, endMs: 10, final: true, at: 7,
  })
  await expect(store.core.saveRubricResult(practice.id, {
    criterion: 'Wrong practice', verdict: 'adequate', segmentId: otherSegment.segment.id, feedback: 'Fix.',
  })).rejects.toThrow('another practice')
  await otherRuntime.exit()
})

it('cancels an active session and releases devices on exit', async () => {
  const { store, practice } = await harness()
  const fake = fakeAdapter()
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fake.adapter)
  const media = mediaLease()
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler: fake.scheduler },
    { practiceId: practice.id, config: allowConfig(), media: media.lease },
  )
  const cancelled = await runtime.exit('cancelled')
  expect(cancelled).toMatchObject({ status: 'cancelled', stopReason: 'cancelled' })
  expect(media.release).toHaveBeenCalledTimes(1)
  expect(fake.disconnect).toHaveBeenCalledTimes(1)

  const secondFake = fakeAdapter()
  const secondRegistry = new InterviewRealtimeRegistry()
  secondRegistry.register(descriptor(), secondFake.adapter)
  const secondMedia = mediaLease()
  const second = await InterviewRealtimeSessionRuntime.start(
    { registry: secondRegistry, persistence: store.core, scheduler: secondFake.scheduler },
    { practiceId: practice.id, config: allowConfig(), media: secondMedia.lease },
  )
  await second.disconnect()
  const afterDisconnect = await second.exit()
  expect(afterDisconnect).toMatchObject({ status: 'completed', stopReason: 'completed' })
  expect(secondMedia.release).toHaveBeenCalledTimes(1)
})


it('uses the default wall-clock scheduler when no test scheduler is supplied', async () => {
  const { store, practice } = await harness()
  const fake = fakeAdapter({
    credential: () => ({ kind: 'ephemeral', token: 'default-scheduler-token', expiresAt: Date.now() + 10_000 }),
  })
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fake.adapter)
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core },
    { practiceId: practice.id, config: allowConfig() },
  )
  expect(runtime.state.session.status).toBe('active')
  expect((await runtime.exit()).status).toBe('completed')
})

it('ignores queued transport events that resolve after a terminal transition', async () => {
  const { store, practice } = await harness()
  const fake = fakeAdapter()
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), fake.adapter)
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler: fake.scheduler },
    { practiceId: practice.id, config: allowConfig() },
  )
  fake.emit({ type: 'transcript', segmentId: 'late-terminal', seq: 1, role: 'candidate', text: 'Ignored', startMs: 0, endMs: 1, final: true })
  const cancelled = await runtime.exit('cancelled')
  await runtime.settled()
  expect(cancelled.status).toBe('cancelled')
  expect(store.core.listRealtimeSegments(runtime.state.session.id)).toEqual([])
})


it('reopens persisted Interview preparation, practice, rubric and realtime records across a restart', async () => {
  const pool = new MemoryMediaPool()
  const first = await openPersistentStore(pool)
  const candidate = await first.ctx.memoryStore.core.ensureCandidate()
  const roleId = brandString<RoleId>('role-1')
  const companyId = brandString<CompanyId>('company-1')
  const factId = brandString<FactId>('fact-1')
  const artifactId = brandString<ArtifactId>('artifact-1')
  const prep = await first.store.core.startPreparation(candidate, {
    roleId, companyId, categories: ['experience'], from: 0, to: 1_000,
  })
  const imports: ImportedContent[] = [
    { kind: 'fact' as const, factId, version: 1, category: 'experience' as const, key: 'experience.k',
      statement: 'Did work.', status: 'confirmed' as const,
      source: { kind: 'user' as const, quality: 'user_confirmed' as const }, observedAt: 1 },
    { kind: 'role' as const, roleId, revision: 1, companyId, title: 'Engineer', requisition: 'R-1',
      jdSha256: 'a'.repeat(64), jdExcerpt: 'Build things.', jdTruncated: false, jdCapturedAt: 2 },
    { kind: 'company' as const, companyId, revision: 1, name: 'Umbrella' },
    { kind: 'resume' as const, artifactId, revision: 1, roleId, companyId, sha256: 'b'.repeat(64),
      label: 'Resume', factRevisions: [{ factId, version: 1 }], createdAt: 3 },
    { kind: 'correspondence' as const, messageId: 'message-1', revision: 1, threadId: 'thread-1',
      contactName: 'Ada', contactAddress: 'ada@example.test', companyId, roleId,
      subject: 'Role', body: 'Hello', sentAt: 4, providerMessageId: 'provider-message-1',
      providerThreadId: 'provider-thread-1', replyText: 'Interested', replyAt: 5 },
  ]
  for (const content of imports) await first.store.core.recordImport(prep, content)
  const practice = await first.store.core.startPractice(prep, 'restart-session')
  const answer = await first.store.core.recordAnswer(practice.id, {
    question: 'Tell me about work.', answer: 'Did work.', transcriptRef: 'transcript-1', recordingId: 'recording-1',
  })
  const sessionId = brandString<RealtimeSessionId>('restart-session-id')
  await first.store.core.createRealtimeSession({
    id: sessionId, practiceId: practice.id, providerId: 'mock-live', model: 'mock-model',
    transport: 'webrtc', status: 'disconnected', retentionMode: 'transcript', camera: false,
    recording: false, disconnectFallback: 'text', maxSessionSeconds: 30, maxSpendUSD: 1,
    usdPerMinute: 60, priceSource: 'list', priceVersion: '1', startedAt: 1_000, updatedAt: 1_100,
    elapsedMs: 100, spentUSD: 0.1, credentialKind: 'ephemeral', credentialExpiresAt: 31_000,
    lastFinalSeq: 1, interruptionCount: 1, lastInterruptedAt: 1_050, lastInterruptReason: 'barge_in',
  })
  const segment = await first.store.core.recordRealtimeSegment(sessionId, {
    id: 'restart-segment', seq: 1, role: 'candidate', text: 'Did work.', startMs: 0, endMs: 50,
    final: true, at: 1_050,
  })
  const rubric = await first.store.core.saveRubricResult(practice.id, {
    criterion: 'Specific evidence', dimension: 'communication', verdict: 'strong',
    answerId: answer.id, segmentId: segment.segment.id, feedback: 'Good.',
  })
  await first.close()

  const reopened = await openPersistentStore(pool)
  onTestFinished(() => reopened.close())
  expect(reopened.store.core.getPreparation(prep.id)).toMatchObject({ candidateId: candidate, roleId, companyId })
  expect(reopened.store.core.listImports(prep.id)).toHaveLength(5)
  expect(reopened.store.core.getPractice(practice.id)).toMatchObject({ preparationId: prep.id, roleId, companyId })
  expect(reopened.store.core.listAnswers(practice.id)).toEqual([expect.objectContaining({ id: answer.id })])
  expect(reopened.store.core.listRubricResults(practice.id)).toEqual([expect.objectContaining({
    id: rubric.id, dimension: 'communication', segmentId: segment.segment.id, answerId: answer.id,
  })])
  expect(reopened.store.core.getRealtimeSession(sessionId)).toMatchObject({
    id: sessionId, lastFinalSeq: 1, lastInterruptReason: 'barge_in',
  })
  expect(reopened.store.core.listRealtimeSegments(sessionId)).toEqual([expect.objectContaining({ id: 'restart-segment' })])
})

it('sends audio and camera frames under Host caps, exposes remaining time and forwards output audio', async () => {
  const { store, practice } = await harness()
  const scheduler = new ManualScheduler()
  const sentAudio: unknown[] = []
  const sentVideo: unknown[] = []
  let audioListener: ((chunk: { readonly data: string; readonly mimeType: string }) => void) | undefined
  const playbackStop = vi.fn(async () => undefined)
  const disconnect = vi.fn(async () => undefined)
  const adapter: InterviewRealtimeProviderAdapter = {
    issueClientCredential: async () => ({ kind: 'ephemeral', token: 'token', expiresAt: 61_000 }),
    connect: async () => ({
      playback: { stop: playbackStop },
      onEvent: () => () => undefined,
      onAudio: (listener) => {
        audioListener = listener
        return () => { audioListener = undefined }
      },
      sendAudio: async (chunk) => { sentAudio.push(chunk) },
      sendVideoFrame: async (frame) => { sentVideo.push(frame) },
      disconnect,
    }),
  }
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor({ maxSessionSeconds: 60 }), adapter)
  const media = mediaLease()
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    {
      practiceId: practice.id,
      config: allowConfig({ maxSessionSeconds: 30, maxSpendUSD: 1, usdPerMinute: 60, camera: true }), media: media.lease,
    },
  )
  expect(runtime.remainingMs).toBe(1_000)
  scheduler.jump(400)
  expect(runtime.remainingMs).toBe(600)
  const received: unknown[] = []
  const unsubscribe = runtime.onAudio((chunk) => { received.push(chunk) })
  audioListener?.({ data: 'QUJD', mimeType: 'audio/pcm;rate=24000' })
  expect(received).toEqual([{ data: 'QUJD', mimeType: 'audio/pcm;rate=24000' }])
  unsubscribe()
  expect(audioListener).toBeUndefined()
  await runtime.sendAudio({ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' })
  await runtime.sendVideoFrame({ data: 'BBBB', mimeType: 'image/jpeg' })
  expect(sentAudio).toEqual([{ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' }])
  expect(sentVideo).toEqual([{ data: 'BBBB', mimeType: 'image/jpeg' }])

  scheduler.jump(1_000)
  await expect(runtime.sendAudio({ data: 'CCCC', mimeType: 'audio/pcm;rate=16000' })).rejects.toThrow('budget exhausted')
  expect(runtime.state.session).toMatchObject({ status: 'budget_exhausted', stopReason: 'spend-limit' })
  expect(media.release).toHaveBeenCalledTimes(1)
  expect(await disconnect.mock.results[0]?.value).toBeUndefined()
  await expect(runtime.sendAudio({ data: 'DDDD', mimeType: 'audio/pcm;rate=16000' })).rejects.toThrow('session is not active')
  await expect(runtime.sendVideoFrame({ data: 'EEEE', mimeType: 'image/jpeg' })).rejects.toThrow('session is not active')
  runtime.onAudio(() => undefined)()
})

it('rejects camera or audio operations unsupported by the provider and handles duration caps', async () => {
  const { store, practice } = await harness()
  const scheduler = new ManualScheduler()
  const fake = fakeAdapter()
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor({ video: true, maxSessionSeconds: 120 }), fake.adapter)
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig({ camera: true }) },
  )
  await expect(runtime.sendAudio({ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' })).rejects.toThrow('does not accept input audio')
  await expect(runtime.sendVideoFrame({ data: 'BBBB', mimeType: 'image/jpeg' })).rejects.toThrow('does not accept video frames')
  await runtime.exit()
  await expect(runtime.sendAudio({ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' })).rejects.toThrow('session is not active')
  await expect(runtime.sendVideoFrame({ data: 'BBBB', mimeType: 'image/jpeg' })).rejects.toThrow('session is not active')

  const noCameraFake = fakeAdapter()
  const noCameraRegistry = new InterviewRealtimeRegistry()
  noCameraRegistry.register(descriptor({ video: true }), noCameraFake.adapter)
  const noCamera = await InterviewRealtimeSessionRuntime.start(
    { registry: noCameraRegistry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig({ camera: false }) },
  )
  await expect(noCamera.sendVideoFrame({ data: 'BBBB', mimeType: 'image/jpeg' })).rejects.toThrow('camera capture is not enabled')
  await noCamera.exit()

  const noVideoFake = fakeAdapter()
  const noVideoRegistry = new InterviewRealtimeRegistry()
  noVideoRegistry.register(descriptor({ video: false }), noVideoFake.adapter)
  const noVideo = await InterviewRealtimeSessionRuntime.start(
    { registry: noVideoRegistry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig({ camera: false }) },
  )
  await expect(noVideo.sendVideoFrame({ data: 'BBBB', mimeType: 'image/jpeg' })).rejects.toThrow('camera capture is not enabled')
  await noVideo.exit()

  const durationFake = fakeAdapter()
  const durationRegistry = new InterviewRealtimeRegistry()
  durationRegistry.register(descriptor({ maxSessionSeconds: 120 }), durationFake.adapter)
  const duration = await InterviewRealtimeSessionRuntime.start(
    { registry: durationRegistry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig({ maxSessionSeconds: 10, maxSpendUSD: 100, usdPerMinute: 1 }) },
  )
  scheduler.jump(10_000)
  await expect(duration.sendAudio({ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' })).rejects.toThrow('budget exhausted')
  expect(duration.state.session).toMatchObject({ status: 'budget_exhausted', stopReason: 'duration-limit' })
})

it('stops a video frame send when the spend cap is exhausted', async () => {
  const { store, practice } = await harness()
  const scheduler = new ManualScheduler()
  const video: unknown[] = []
  const adapter: InterviewRealtimeProviderAdapter = {
    issueClientCredential: async () => ({ kind: 'ephemeral', token: 'token', expiresAt: 61_000 }),
    connect: async () => ({
      playback: { stop: async () => undefined },
      onEvent: () => () => undefined,
      sendAudio: async () => undefined,
      sendVideoFrame: async (frame) => { video.push(frame) },
      disconnect: async () => undefined,
    }),
  }
  const registry = new InterviewRealtimeRegistry()
  registry.register(descriptor(), adapter)
  const runtime = await InterviewRealtimeSessionRuntime.start(
    { registry, persistence: store.core, scheduler },
    { practiceId: practice.id, config: allowConfig({ camera: true, maxSpendUSD: 1, usdPerMinute: 60 }) },
  )
  scheduler.jump(1_000)
  await expect(runtime.sendVideoFrame({ data: 'AAAA', mimeType: 'image/jpeg' })).rejects.toThrow('budget exhausted')
  expect(video).toEqual([])
})

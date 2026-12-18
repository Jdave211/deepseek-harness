/**
 * Provider-agnostic realtime Interview scaffolding.
 *
 * The package ships capability descriptors, allowance resolution, short-lived
 * client-credential validation, session lifecycle and durable transcript
 * checkpoints. Built-in Gemini Live and OpenAI Realtime adapters register
 * through the registry only when enabled and consented; boundary doubles
 * exercise the lifecycle. Provider secrets stay in the adapter boundary; only
 * credential metadata is persisted.
 * @module @deepseek-ai/dsh-employment-interview/realtime
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { InterviewPractice, InterviewProgress, PracticeId } from './practice.ts'
import type { InterviewRealtimeMediaLease } from './types.ts'

export type { InterviewRealtimeMediaLease } from './types.ts'

/** Durable realtime session identity. */
export type RealtimeSessionId = Branded<'InterviewRealtimeSessionId'>

/** Durable realtime transcript segment identity. */
export type RealtimeSegmentId = Branded<'InterviewRealtimeSegmentId'>

/** Supported realtime transports. */
export const REALTIME_TRANSPORTS = ['webrtc', 'websocket'] as const

/** A transport an adapter may expose. */
export type InterviewRealtimeTransport = typeof REALTIME_TRANSPORTS[number]

/** Supported retention choices. */
export const REALTIME_RETENTION_MODES = ['ephemeral', 'transcript', 'transcript-and-recording'] as const

/** What a realtime session may retain locally. */
export type InterviewRealtimeRetentionMode = typeof REALTIME_RETENTION_MODES[number]

/** Fallback surfaces when a provider disconnects or the allowance expires. */
export const REALTIME_DISCONNECT_FALLBACKS = ['text', 'record-and-review'] as const

/** A fallback surface that stays usable without the realtime provider. */
export type InterviewRealtimeDisconnectFallback = typeof REALTIME_DISCONNECT_FALLBACKS[number]

/** One audio encoding offered by or accepted by a provider. */
export interface InterviewRealtimeAudioFormat {
  /** Container/codec MIME type. */
  readonly mimeType: string
  /** Sample rate in hertz. */
  readonly sampleRateHz: number
  /** Channel count. */
  readonly channels: number
}

/** Capability description an adapter must supply before registration. */
export interface InterviewRealtimeCapabilityDescriptor {
  /** Stable provider identity. */
  readonly providerId: string
  /** Human-readable provider name. */
  readonly displayName: string
  /** Models this adapter can connect to. */
  readonly models: readonly string[]
  /** Supported transports. */
  readonly transports: readonly InterviewRealtimeTransport[]
  /** Accepted input audio formats. */
  readonly inputAudio: readonly InterviewRealtimeAudioFormat[]
  /** Emitted output audio formats. */
  readonly outputAudio: readonly InterviewRealtimeAudioFormat[]
  /** Whether candidate speech can interrupt model playback. */
  readonly bargeIn: boolean
  /** Whether provider-side voice activity detection is available. */
  readonly vad: boolean
  /** Whether transcript events are emitted. */
  readonly transcripts: boolean
  /** Whether function-calling events are emitted. */
  readonly functionCalling: boolean
  /** Whether the provider supports short-lived client credentials or host-held opaque references. */
  readonly tokenIssuance: 'ephemeral' | 'opaque'
  /** Maximum lifetime of one issued client credential in seconds. */
  readonly credentialTtlSeconds: number
  /** Whether video capture is supported. */
  readonly video: boolean
  /** Longest session the provider allows in seconds. */
  readonly maxSessionSeconds: number
  /** Retention modes the provider permits. */
  readonly retentionModes: readonly InterviewRealtimeRetentionMode[]
}

/** Credential returned by a provider adapter for one session connection. */
export interface InterviewRealtimeClientCredential {
  /** Credential issuance kind. */
  readonly kind: 'ephemeral' | 'opaque'
  /** Secret token handed only to the connection boundary; never persisted. */
  readonly token: string
  /** Expiry time in epoch milliseconds. */
  readonly expiresAt: number
}

/** Events a provider connection emits into the Host lifecycle. */
export type InterviewRealtimeTransportEvent =
  | { readonly type: 'turn_started'; readonly turnId: string; readonly role: 'interviewer' | 'candidate' }
  | { readonly type: 'response_started'; readonly responseId: string }
  | { readonly type: 'response_completed'; readonly responseId: string }
  | {
    readonly type: 'transcript'
    readonly segmentId: string
    readonly seq: number
    readonly role: 'interviewer' | 'candidate'
    readonly text: string
    readonly startMs: number
    readonly endMs: number
    readonly final: boolean
  }
  | { readonly type: 'function_call'; readonly callId: string; readonly name: string }
  | { readonly type: 'disconnected'; readonly reason: string }

/** One provider audio chunk exchanged at the connection boundary. */
export interface InterviewRealtimeAudioChunk {
  /** Base64-encoded audio bytes in the negotiated provider format. */
  readonly data: string
  /** MIME type including sample rate, such as `audio/pcm;rate=24000`. */
  readonly mimeType: string
}

/** One provider video frame exchanged at the connection boundary. */
export interface InterviewRealtimeVideoChunk {
  /** Base64-encoded frame bytes. */
  readonly data: string
  /** Frame MIME type, such as `image/jpeg`. */
  readonly mimeType: string
}

/** Playback boundary used to cancel interviewer audio. */
export interface InterviewRealtimePlaybackControl {
  /** Cancel any queued or playing model audio. */
  stop(): Promise<void>
}

/** Live provider connection boundary. */
export interface InterviewRealtimeConnection {
  /** Playback cancellation control. */
  readonly playback: InterviewRealtimePlaybackControl
  /** Subscribe to provider events; returns the unsubscribe function. */
  onEvent(listener: (event: InterviewRealtimeTransportEvent) => void): () => void
  /** Close the provider connection. */
  disconnect(): Promise<void>
  /** Send one input audio chunk to the provider. */
  sendAudio?(chunk: InterviewRealtimeAudioChunk): Promise<void> | void
  /** Send one video frame to the provider when camera capture is enabled. */
  sendVideoFrame?(chunk: InterviewRealtimeVideoChunk): Promise<void> | void
  /** Subscribe to provider audio output for playback; returns the unsubscribe function. */
  onAudio?(listener: (chunk: InterviewRealtimeAudioChunk) => void): () => void
}

/** Request adapter connection handoff after credential issuance. */
export interface InterviewRealtimeConnectRequest {
  readonly sessionId: RealtimeSessionId
  readonly practiceId: PracticeId
  readonly providerId: string
  readonly model: string
  readonly transport: InterviewRealtimeTransport
  readonly credential: InterviewRealtimeClientCredential
  readonly inputAudio: InterviewRealtimeAudioFormat
  readonly outputAudio: InterviewRealtimeAudioFormat
  readonly resumeAfterSeq: number
  readonly signal: AbortSignal
}

/** Provider adapter boundary implemented by a live integration or test double. */
export interface InterviewRealtimeProviderAdapter {
  /** Issue a short-lived or host-held credential for one connection. */
  issueClientCredential(request: {
    readonly sessionId: RealtimeSessionId
    readonly practiceId: PracticeId
    readonly providerId: string
    readonly model: string
    readonly credentialRef: string
    readonly signal: AbortSignal
  }): Promise<InterviewRealtimeClientCredential>
  /** Open a transport connection using the issued credential. */
  connect(request: InterviewRealtimeConnectRequest): Promise<InterviewRealtimeConnection>
}

/** Registered descriptor and adapter pair. */
export interface InterviewRealtimeProviderRegistration {
  readonly descriptor: InterviewRealtimeCapabilityDescriptor
  readonly adapter: InterviewRealtimeProviderAdapter
}

/** Validate and register provider descriptors without shipping a built-in provider. */
export class InterviewRealtimeRegistry {
  private readonly registrations = new Map<string, InterviewRealtimeProviderRegistration>()

  /**
   * Register one provider descriptor and adapter.
   * @param descriptor - provider capabilities.
   * @param adapter - provider credential and connection boundary.
   * @returns a disposer removing this exact registration.
   */
  register(descriptor: InterviewRealtimeCapabilityDescriptor, adapter: InterviewRealtimeProviderAdapter): () => void {
    validateDescriptor(descriptor)
    if (this.registrations.has(descriptor.providerId)) {
      throw new Error(`realtime provider ${descriptor.providerId} is already registered`)
    }
    const registration: InterviewRealtimeProviderRegistration = { descriptor, adapter }
    this.registrations.set(descriptor.providerId, registration)
    return () => {
      if (this.registrations.get(descriptor.providerId) === registration) this.registrations.delete(descriptor.providerId)
    }
  }

  /**
   * Read one registration.
   * @param providerId - provider identity.
   * @returns the registration or undefined.
   */
  get(providerId: string): InterviewRealtimeProviderRegistration | undefined {
    return this.registrations.get(providerId)
  }

  /**
   * List registered provider descriptors.
   * @returns descriptors in registration order.
   */
  list(): InterviewRealtimeCapabilityDescriptor[] {
    return [...this.registrations.values()].map(registration => registration.descriptor)
  }
}

/** Configuration accepted from deployment settings or a caller. */
export interface InterviewRealtimeAllowanceConfig {
  readonly enabled?: boolean | null | undefined
  readonly providerId?: string | null | undefined
  readonly model?: string | null | undefined
  readonly credentialRef?: string | null | undefined
  readonly transport?: string | null | undefined
  readonly maxSessionSeconds?: number | null | undefined
  readonly maxSpendUSD?: number | null | undefined
  readonly usdPerMinute?: number | null | undefined
  readonly priceSource?: string | null | undefined
  readonly priceVersion?: string | null | undefined
  readonly retentionMode?: string | null | undefined
  readonly camera?: boolean | null | undefined
  readonly recording?: boolean | null | undefined
  readonly disconnectFallback?: string | null | undefined
}

/** Host-resolved realtime allowance. */
export interface InterviewRealtimeAllowance {
  readonly providerId: string
  readonly model: string
  readonly credentialRef: string
  readonly transport: InterviewRealtimeTransport
  readonly maxSessionSeconds: number
  readonly maxSpendUSD: number
  readonly usdPerMinute: number
  readonly priceSource: string
  readonly priceVersion: string
  readonly retentionMode: InterviewRealtimeRetentionMode
  readonly camera: boolean
  readonly recording: boolean
  readonly disconnectFallback: InterviewRealtimeDisconnectFallback
}

/** Resolved allowance state; an unset spend cap keeps the feature disabled. */
export type ResolvedInterviewRealtimeAllowance =
  | { readonly enabled: false; readonly reason: string }
  | { readonly enabled: true; readonly allowance: InterviewRealtimeAllowance }

/** Durable realtime session metadata. No credential token is stored. */
export interface InterviewRealtimeSession {
  readonly id: RealtimeSessionId
  readonly practiceId: PracticeId
  readonly providerId: string
  readonly model: string
  readonly transport: InterviewRealtimeTransport
  readonly status: 'active' | 'disconnected' | 'completed' | 'cancelled' | 'budget_exhausted'
  readonly retentionMode: InterviewRealtimeRetentionMode
  readonly camera: boolean
  readonly recording: boolean
  readonly disconnectFallback: InterviewRealtimeDisconnectFallback
  readonly maxSessionSeconds: number
  readonly maxSpendUSD: number
  readonly usdPerMinute: number
  readonly priceSource: string
  readonly priceVersion: string
  readonly startedAt: number
  readonly updatedAt: number
  readonly elapsedMs: number
  readonly spentUSD: number
  readonly credentialKind: 'ephemeral' | 'opaque'
  readonly credentialExpiresAt: number
  readonly lastFinalSeq: number
  readonly interruptionCount: number
  readonly lastInterruptedAt?: number | undefined
  readonly lastInterruptReason?: 'user' | 'barge_in' | undefined
  readonly stopReason?: string | undefined
}

/** One persisted transcript segment from a realtime session. */
export interface InterviewRealtimeSegment {
  readonly id: RealtimeSegmentId
  readonly sessionId: RealtimeSessionId
  readonly practiceId: PracticeId
  readonly seq: number
  readonly role: 'interviewer' | 'candidate'
  readonly text: string
  readonly startMs: number
  readonly endMs: number
  readonly final: boolean
  readonly createdAt: number
  readonly updatedAt: number
}

/** Input persisted when a transcript event arrives. */
export interface InterviewRealtimeSegmentInput {
  readonly id: string
  readonly seq: number
  readonly role: 'interviewer' | 'candidate'
  readonly text: string
  readonly startMs: number
  readonly endMs: number
  readonly final: boolean
  readonly at: number
}

/** Persistence operations the lifecycle uses from the Interview store. */
export interface InterviewRealtimePersistence {
  getPractice(id: PracticeId): InterviewPractice | undefined
  createRealtimeSession(session: InterviewRealtimeSession): Promise<InterviewRealtimeSession>
  getRealtimeSession(id: RealtimeSessionId): InterviewRealtimeSession | undefined
  updateRealtimeSession(
    id: RealtimeSessionId,
    patch: Omit<Partial<InterviewRealtimeSession>, 'id' | 'practiceId' | 'startedAt'>,
  ): Promise<InterviewRealtimeSession>
  recordRealtimeSegment(
    sessionId: RealtimeSessionId,
    input: InterviewRealtimeSegmentInput,
  ): Promise<{ readonly segment: InterviewRealtimeSegment; readonly duplicate: boolean; readonly session: InterviewRealtimeSession }>
  listRealtimeSegments(sessionId: RealtimeSessionId): InterviewRealtimeSegment[]
  practiceProgress(practiceId: PracticeId): InterviewProgress
}

/** Clock and timer boundary for deterministic expiry tests. */
export interface InterviewRealtimeScheduler {
  now(): number
  setTimeout(handler: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** Default wall-clock scheduler used by the Host. */
const defaultScheduler: InterviewRealtimeScheduler = {
  now: () => Date.now(),
  setTimeout: (handler, ms) => setTimeout(handler, ms),
  clearTimeout: (handle) => { clearTimeout(handle as ReturnType<typeof setTimeout>) },
}

/** Require the first audio format of a non-empty list. */
function firstAudio(formats: readonly InterviewRealtimeAudioFormat[], name: string): InterviewRealtimeAudioFormat {
  const format = formats[0]
  if (format === undefined) throw new Error(`realtime descriptor requires ${name} audio formats`)
  return format
}

/** Validate and registerable provider descriptor shape. */
function validateDescriptor(descriptor: InterviewRealtimeCapabilityDescriptor): void {
  if (descriptor.providerId.trim() === ''
    || descriptor.displayName.trim() === ''
    || descriptor.models.length === 0
    || descriptor.models.some(model => model.trim() === '')
    || descriptor.transports.length === 0
    || descriptor.retentionModes.length === 0
    || !Number.isInteger(descriptor.credentialTtlSeconds) || descriptor.credentialTtlSeconds < 1
    || !Number.isInteger(descriptor.maxSessionSeconds) || descriptor.maxSessionSeconds < 1) {
    throw new Error('invalid realtime capability descriptor')
  }
  firstAudio(descriptor.inputAudio, 'input')
  firstAudio(descriptor.outputAudio, 'output')
}

/** Require one non-empty string field without echoing its value. */
function requiredString(value: string | null | undefined, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`realtime allowance requires ${name}`)
  return value
}

/** Validate a positive finite numeric allowance field. */
function positiveNumber(value: number | null | undefined, name: string, integer = false): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || (integer && !Number.isInteger(value))) {
    throw new Error(`realtime allowance requires a positive ${name}`)
  }
  return value
}

/**
 * Resolve configured realtime allowance. An explicitly disabled allowance or an
 * unset spend cap resolves disabled rather than enabling provider use.
 * @param config - deployment or caller configuration.
 * @returns enabled allowance or disabled reason.
 */
export function resolveRealTimeAllowance(config: InterviewRealtimeAllowanceConfig): ResolvedInterviewRealtimeAllowance {
  if (config.enabled !== true) return { enabled: false, reason: 'allowance-disabled' }
  if (config.maxSpendUSD === undefined || config.maxSpendUSD === null) return { enabled: false, reason: 'missing-spend-cap' }
  if (typeof config.camera !== 'boolean' || typeof config.recording !== 'boolean') {
    throw new Error('realtime allowance requires explicit camera and recording choices')
  }
  const providerId = requiredString(config.providerId, 'providerId')
  const model = requiredString(config.model, 'model')
  const credentialRef = requiredString(config.credentialRef, 'credentialRef')
  if (credentialRef.length > 256) throw new Error('realtime credentialRef is too long')
  const transport = requiredString(config.transport, 'transport')
  if (!(REALTIME_TRANSPORTS as readonly string[]).includes(transport)) throw new Error('realtime allowance has an unsupported transport')
  const retentionMode = requiredString(config.retentionMode, 'retentionMode')
  if (!(REALTIME_RETENTION_MODES as readonly string[]).includes(retentionMode)) {
    throw new Error('realtime allowance has an unsupported retentionMode')
  }
  const disconnectFallback = requiredString(config.disconnectFallback, 'disconnectFallback')
  if (!(REALTIME_DISCONNECT_FALLBACKS as readonly string[]).includes(disconnectFallback)) {
    throw new Error('realtime allowance has an unsupported disconnectFallback')
  }
  const maxSessionSeconds = positiveNumber(config.maxSessionSeconds, 'maxSessionSeconds', true)
  const maxSpendUSD = positiveNumber(config.maxSpendUSD, 'maxSpendUSD')
  const usdPerMinute = positiveNumber(config.usdPerMinute, 'usdPerMinute')
  const priceSource = requiredString(config.priceSource, 'priceSource')
  const priceVersion = requiredString(config.priceVersion, 'priceVersion')
  const recordingMode = retentionMode === 'transcript-and-recording'
  if (config.recording !== recordingMode) {
    throw new Error('realtime recording choice must match the retained recording mode')
  }
  return {
    enabled: true,
    allowance: {
      providerId, model, credentialRef,
      transport: transport as InterviewRealtimeTransport,
      maxSessionSeconds, maxSpendUSD, usdPerMinute, priceSource, priceVersion,
      retentionMode: retentionMode as InterviewRealtimeRetentionMode,
      camera: config.camera,
      recording: config.recording,
      disconnectFallback: disconnectFallback as InterviewRealtimeDisconnectFallback,
    },
  }
}

/** Dependency bundle for a runtime session. */
export interface InterviewRealtimeDependencies {
  readonly registry: InterviewRealtimeRegistry
  readonly persistence: InterviewRealtimePersistence
  readonly scheduler?: InterviewRealtimeScheduler
}

/** Request to open a fresh realtime session. */
export interface StartInterviewRealtimeRequest {
  readonly practiceId: PracticeId
  readonly config: InterviewRealtimeAllowanceConfig
  readonly media?: InterviewRealtimeMediaLease
}

/** Request to resume a disconnected realtime session. */
export interface ResumeInterviewRealtimeRequest {
  readonly sessionId: RealtimeSessionId
  readonly config: InterviewRealtimeAllowanceConfig
  readonly media?: InterviewRealtimeMediaLease
}

/** Provider-independent lifecycle over one persisted realtime session. */
export class InterviewRealtimeSessionRuntime {
  private readonly scheduler: InterviewRealtimeScheduler
  private session!: InterviewRealtimeSession
  private allowance!: InterviewRealtimeAllowance
  private descriptor!: InterviewRealtimeCapabilityDescriptor
  private adapter!: InterviewRealtimeProviderAdapter
  private connection: InterviewRealtimeConnection | undefined
  private unsubscribe: (() => void) | undefined
  private abort!: AbortController
  private timer: unknown
  private timerActive = false
  private activeResponseId: string | undefined
  private media: InterviewRealtimeMediaLease | undefined
  private mediaReleased = false
  private queue: Promise<void> = Promise.resolve()

  private constructor(private readonly deps: InterviewRealtimeDependencies) {
    this.scheduler = deps.scheduler ?? defaultScheduler
  }

  /**
   * Open and connect a new realtime session.
   * @param deps - registry, persistence and optional scheduler.
   * @param request - practice, allowance configuration and optional media lease.
   * @returns the active runtime.
   */
  static async start(
    deps: InterviewRealtimeDependencies,
    request: StartInterviewRealtimeRequest,
  ): Promise<InterviewRealtimeSessionRuntime> {
    const runtime = new InterviewRealtimeSessionRuntime(deps)
    await runtime.openNew(request)
    return runtime
  }

  /**
   * Reconnect a disconnected session from its durable checkpoint.
   * @param deps - registry, persistence and optional scheduler.
   * @param request - existing session, allowance configuration and optional media lease.
   * @returns the active runtime.
   */
  static async resume(
    deps: InterviewRealtimeDependencies,
    request: ResumeInterviewRealtimeRequest,
  ): Promise<InterviewRealtimeSessionRuntime> {
    const runtime = new InterviewRealtimeSessionRuntime(deps)
    await runtime.openResume(request)
    return runtime
  }

  private prepare(config: InterviewRealtimeAllowanceConfig): void {
    const resolved = resolveRealTimeAllowance(config)
    if (!resolved.enabled) throw new Error(`realtime allowance is disabled: ${resolved.reason}`)
    this.allowance = resolved.allowance
    const registration = this.deps.registry.get(this.allowance.providerId)
    if (registration === undefined) throw new Error(`realtime provider ${this.allowance.providerId} is not registered`)
    const { descriptor, adapter } = registration
    if (!descriptor.models.includes(this.allowance.model)) throw new Error('realtime provider does not support the selected model')
    if (!descriptor.transports.includes(this.allowance.transport)) throw new Error('realtime provider does not support the selected transport')
    if (!descriptor.retentionModes.includes(this.allowance.retentionMode)) throw new Error('realtime provider does not support the selected retentionMode')
    if (this.allowance.camera && !descriptor.video) throw new Error('realtime provider does not support camera capture')
    if (this.allowance.maxSessionSeconds > descriptor.maxSessionSeconds) throw new Error('realtime allowance exceeds the provider session limit')
    this.descriptor = descriptor
    this.adapter = adapter
  }

  private async openNew(request: StartInterviewRealtimeRequest): Promise<void> {
    this.prepare(request.config)
    const practice = this.deps.persistence.getPractice(request.practiceId)
    if (practice === undefined) throw new Error(`unknown practice ${request.practiceId}`)
    const now = this.scheduler.now()
    const sessionId = brandString<RealtimeSessionId>(randomUUID())
    const abort = new AbortController()
    this.abort = abort
    const credential = await this.issueCredential(sessionId, request.practiceId, now, abort.signal)
    this.media = request.media
    this.session = await this.deps.persistence.createRealtimeSession({
      id: sessionId,
      practiceId: request.practiceId,
      providerId: this.allowance.providerId,
      model: this.allowance.model,
      transport: this.allowance.transport,
      status: 'active',
      retentionMode: this.allowance.retentionMode,
      camera: this.allowance.camera,
      recording: this.allowance.recording,
      disconnectFallback: this.allowance.disconnectFallback,
      maxSessionSeconds: this.allowance.maxSessionSeconds,
      maxSpendUSD: this.allowance.maxSpendUSD,
      usdPerMinute: this.allowance.usdPerMinute,
      priceSource: this.allowance.priceSource,
      priceVersion: this.allowance.priceVersion,
      startedAt: now,
      updatedAt: now,
      elapsedMs: 0,
      spentUSD: 0,
      credentialKind: credential.kind,
      credentialExpiresAt: credential.expiresAt,
      lastFinalSeq: 0,
      interruptionCount: 0,
    })
    await this.connect(credential, 0, abort)
  }

  private async openResume(request: ResumeInterviewRealtimeRequest): Promise<void> {
    this.prepare(request.config)
    const existing = this.deps.persistence.getRealtimeSession(request.sessionId)
    if (existing === undefined) throw new Error(`unknown realtime session ${request.sessionId}`)
    if (existing.status !== 'disconnected') throw new Error(`realtime session ${request.sessionId} is ${existing.status}`)
    if (existing.providerId !== this.allowance.providerId
      || existing.model !== this.allowance.model
      || existing.transport !== this.allowance.transport
      || existing.retentionMode !== this.allowance.retentionMode
      || existing.camera !== this.allowance.camera
      || existing.recording !== this.allowance.recording
      || existing.disconnectFallback !== this.allowance.disconnectFallback) {
      throw new Error('realtime resume configuration does not match the session')
    }
    if (this.allowance.maxSessionSeconds !== existing.maxSessionSeconds
      || this.allowance.maxSpendUSD !== existing.maxSpendUSD
      || this.allowance.usdPerMinute !== existing.usdPerMinute) {
      throw new Error('realtime resume limits do not match the session')
    }
    const now = this.scheduler.now()
    this.session = existing
    this.media = request.media
    const abort = new AbortController()
    this.abort = abort
    const exhausted = this.budgetReason(now)
    if (exhausted !== undefined) {
      await this.stopForBudget(exhausted, now)
      throw new Error(`realtime allowance budget exhausted: ${exhausted}`)
    }
    const credential = await this.issueCredential(existing.id, existing.practiceId, now, abort.signal)
    this.session = await this.deps.persistence.updateRealtimeSession(existing.id, {
      status: 'active',
      updatedAt: now,
      elapsedMs: now - existing.startedAt,
      spentUSD: this.spendFor(now),
      credentialKind: credential.kind,
      credentialExpiresAt: credential.expiresAt,
    })
    await this.connect(credential, existing.lastFinalSeq, abort)
  }

  private async issueCredential(
    sessionId: RealtimeSessionId,
    practiceId: PracticeId,
    now: number,
    signal: AbortSignal,
  ): Promise<InterviewRealtimeClientCredential> {
    const credential = await this.adapter.issueClientCredential({
      sessionId,
      practiceId,
      providerId: this.allowance.providerId,
      model: this.allowance.model,
      credentialRef: this.allowance.credentialRef,
      signal,
    })
    if (typeof credential.token !== 'string' || credential.token.trim() === '') {
      throw new Error('realtime adapter returned an empty client credential')
    }
    if (credential.kind !== this.descriptor.tokenIssuance) throw new Error('realtime client credential kind is not allowed')
    if (!Number.isFinite(credential.expiresAt) || credential.expiresAt <= now) {
      throw new Error('realtime client credential is expired')
    }
    if (credential.expiresAt - now > this.descriptor.credentialTtlSeconds * 1000) {
      throw new Error('realtime client credential exceeds the provider ttl')
    }
    return credential
  }

  private async connect(
    credential: InterviewRealtimeClientCredential,
    resumeAfterSeq: number,
    abort: AbortController,
  ): Promise<void> {
    const connection = await this.adapter.connect({
      sessionId: this.session.id,
      practiceId: this.session.practiceId,
      providerId: this.allowance.providerId,
      model: this.allowance.model,
      transport: this.allowance.transport,
      credential,
      inputAudio: firstAudio(this.descriptor.inputAudio, 'input'),
      outputAudio: firstAudio(this.descriptor.outputAudio, 'output'),
      resumeAfterSeq,
      signal: abort.signal,
    })
    this.connection = connection
    this.unsubscribe = connection.onEvent((event) => {
      this.queue = this.queue.then(() => this.handleEvent(event))
    })
    this.scheduleExpiry()
  }

  /** Stop provider use when the duration or spend allowance is exhausted. */
  private async stopForBudget(reason: 'duration-limit' | 'spend-limit', now: number): Promise<void> {
    this.clearExpiry()
    this.abort.abort()
    const connection = this.connection
    this.connection = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.activeResponseId = undefined
    await this.releaseMedia()
    if (connection !== undefined) await connection.disconnect()
    this.session = await this.deps.persistence.updateRealtimeSession(this.session.id, {
      status: 'budget_exhausted',
      updatedAt: now,
      elapsedMs: now - this.session.startedAt,
      spentUSD: this.spendFor(now),
      stopReason: reason,
    })
  }

  private isActive(): boolean {
    return this.session.status === 'active'
  }

  private async expireIfDue(): Promise<void> {
    if (this.session.status !== 'active') return
    const now = this.scheduler.now()
    const reason = this.budgetReason(now)
    if (reason !== undefined) await this.stopForBudget(reason, now)
  }

  private budgetReason(now: number): 'duration-limit' | 'spend-limit' | undefined {
    const elapsed = Math.max(0, now - this.session.startedAt)
    if (elapsed >= this.session.maxSessionSeconds * 1000) return 'duration-limit'
    if (elapsed * this.session.usdPerMinute >= this.session.maxSpendUSD * 60_000) return 'spend-limit'
    return undefined
  }

  private spendFor(now: number): number {
    return Math.max(0, now - this.session.startedAt) / 60_000 * this.session.usdPerMinute
  }

  private scheduleExpiry(): void {
    this.clearExpiry()
    const elapsed = Math.max(0, this.scheduler.now() - this.session.startedAt)
    const durationMs = this.session.maxSessionSeconds * 1000
    const spendMs = this.session.maxSpendUSD * 60_000 / this.session.usdPerMinute
    const delay = Math.max(0, Math.ceil(Math.min(durationMs, spendMs) - elapsed))
    this.timer = this.scheduler.setTimeout(() => {
      this.queue = this.queue.then(() => this.expireIfDue())
    }, delay)
    this.timerActive = true
  }

  private clearExpiry(): void {
    if (!this.timerActive) return
    this.scheduler.clearTimeout(this.timer)
    this.timerActive = false
    this.timer = undefined
  }

  private async handleEvent(event: InterviewRealtimeTransportEvent): Promise<void> {
    if (this.session.status !== 'active') return
    if (event.type === 'disconnected') {
      await this.markDisconnected()
      return
    }
    await this.expireIfDue()
    if (!this.isActive()) return
    switch (event.type) {
      case 'turn_started':
        if (event.role === 'candidate' && this.activeResponseId !== undefined && this.descriptor.bargeIn) {
          await this.interrupt('barge_in')
        }
        return
      case 'response_started':
        this.activeResponseId = event.responseId
        return
      case 'response_completed':
        this.activeResponseId = undefined
        return
      case 'transcript': {
        if (this.session.retentionMode === 'ephemeral') return
        const recorded = await this.deps.persistence.recordRealtimeSegment(this.session.id, {
          id: event.segmentId,
          seq: event.seq,
          role: event.role,
          text: event.text,
          startMs: event.startMs,
          endMs: event.endMs,
          final: event.final,
          at: this.scheduler.now(),
        })
        this.session = recorded.session
        return
      }
      case 'function_call':
        return
    }
  }

  private async markDisconnected(): Promise<void> {
    this.clearExpiry()
    this.abort.abort()
    this.connection = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.activeResponseId = undefined
    await this.releaseMedia()
    const now = this.scheduler.now()
    this.session = await this.deps.persistence.updateRealtimeSession(this.session.id, {
      status: 'disconnected',
      updatedAt: now,
      elapsedMs: now - this.session.startedAt,
      spentUSD: this.spendFor(now),
    })
  }

  private async releaseMedia(): Promise<void> {
    if (this.mediaReleased) return
    this.mediaReleased = true
    if (this.media !== undefined) await this.media.release()
  }

  /** Current session with no secret credential material. */
  get state(): {
    readonly session: InterviewRealtimeSession
    readonly credential: { readonly kind: 'ephemeral' | 'opaque'; readonly expiresAt: number }
    readonly fallback: InterviewRealtimeDisconnectFallback | undefined
  } {
    return {
      session: this.session,
      credential: { kind: this.session.credentialKind, expiresAt: this.session.credentialExpiresAt },
      fallback: this.session.status === 'disconnected' || this.session.status === 'budget_exhausted'
        ? this.session.disconnectFallback
        : undefined,
    }
  }

  /** Durable segments and practice progress for the current session. */
  get progress(): InterviewRealtimeProgress {
    return {
      session: this.session,
      segments: this.deps.persistence.listRealtimeSegments(this.session.id),
      practice: this.deps.persistence.practiceProgress(this.session.practiceId),
    }
  }

  /** Remaining Host-enforced session time before the duration or spend cap stops provider use. */
  get remainingMs(): number {
    const elapsed = this.scheduler.now() - this.session.startedAt
    const durationMs = this.session.maxSessionSeconds * 1000
    const spendMs = this.session.maxSpendUSD * 60_000 / this.session.usdPerMinute
    return Math.max(0, Math.min(durationMs, spendMs) - elapsed)
  }

  /**
   * Subscribe to provider output audio for local playback.
   * @param listener - receives base64 audio chunks in the descriptor output format.
   * @returns disposer removing the listener; no-op when the provider emits no audio.
   */
  onAudio(listener: (chunk: InterviewRealtimeAudioChunk) => void): () => void {
    return this.connection?.onAudio?.(listener) ?? (() => undefined)
  }

  /**
   * Send one input audio chunk while the Host allowance remains active.
   * @param chunk - base64 audio in the descriptor input format.
   */
  async sendAudio(chunk: InterviewRealtimeAudioChunk): Promise<void> {
    if (this.session.status !== 'active') throw new Error('realtime session is not active')
    await this.expireIfDue()
    if (!this.isActive()) throw new Error(`realtime allowance budget exhausted: ${String(this.session.stopReason)}`)
    const connection = this.connection
    if (connection?.sendAudio === undefined) throw new Error('realtime provider does not accept input audio')
    await connection.sendAudio(chunk)
  }

  /**
   * Send one video frame while camera capture is enabled and the session remains active.
   * @param frame - base64 frame bytes and MIME type.
   */
  async sendVideoFrame(frame: InterviewRealtimeVideoChunk): Promise<void> {
    if (!this.descriptor.video || !this.session.camera) throw new Error('realtime camera capture is not enabled')
    if (this.session.status !== 'active') throw new Error('realtime session is not active')
    await this.expireIfDue()
    if (!this.isActive()) throw new Error(`realtime allowance budget exhausted: ${String(this.session.stopReason)}`)
    const connection = this.connection
    if (connection?.sendVideoFrame === undefined) throw new Error('realtime provider does not accept video frames')
    await connection.sendVideoFrame(frame)
  }

  /** Wait for queued transport events to finish persisting. */
  settled(): Promise<void> {
    return this.queue
  }

  /**
   * Stop interviewer playback for an explicit user interruption or barge-in.
   * @param reason - interruption source.
   * @returns the updated active session.
   */
  async interrupt(reason: 'user' | 'barge_in' = 'user'): Promise<InterviewRealtimeSession> {
    if (this.session.status !== 'active') throw new Error('realtime session is not active')
    const connection = this.connection
    /* v8 ignore next -- active sessions hold their connection until a terminal transition */
    if (connection === undefined) throw new Error('realtime session is not connected')
    await connection.playback.stop()
    this.activeResponseId = undefined
    const now = this.scheduler.now()
    this.session = await this.deps.persistence.updateRealtimeSession(this.session.id, {
      updatedAt: now,
      interruptionCount: this.session.interruptionCount + 1,
      lastInterruptedAt: now,
      lastInterruptReason: reason,
    })
    return this.session
  }

  /**
   * Disconnect the provider while preserving persisted progress.
   * @returns the disconnected session.
   */
  async disconnect(): Promise<InterviewRealtimeSession> {
    if (this.session.status !== 'active') return this.session
    this.clearExpiry()
    this.abort.abort()
    const connection = this.connection
    this.connection = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.activeResponseId = undefined
    await this.releaseMedia()
    const now = this.scheduler.now()
    this.session = await this.deps.persistence.updateRealtimeSession(this.session.id, {
      status: 'disconnected',
      updatedAt: now,
      elapsedMs: now - this.session.startedAt,
      spentUSD: this.spendFor(now),
    })
    /* v8 ignore next -- an active session retains its connection until this transition */
    if (connection !== undefined) await connection.disconnect()
    return this.session
  }

  /**
   * Exit the realtime session and release provider and media devices.
   * @param status - completed or cancelled terminal status.
   * @returns the terminal session.
   */
  async exit(status: 'completed' | 'cancelled' = 'completed'): Promise<InterviewRealtimeSession> {
    this.clearExpiry()
    this.abort.abort()
    const connection = this.connection
    this.connection = undefined
    this.unsubscribe?.()
    this.unsubscribe = undefined
    this.activeResponseId = undefined
    if (this.session.status === 'completed' || this.session.status === 'cancelled' || this.session.status === 'budget_exhausted') {
      await this.releaseMedia()
      return this.session
    }
    const now = this.scheduler.now()
    const patch = {
      status,
      updatedAt: now,
      elapsedMs: now - this.session.startedAt,
      spentUSD: this.spendFor(now),
      stopReason: status,
    }
    this.session = { ...this.session, ...patch }
    await this.releaseMedia()
    if (connection !== undefined) await connection.disconnect()
    this.session = await this.deps.persistence.updateRealtimeSession(this.session.id, patch)
    return this.session
  }
}

/** Practice progress snapshot returned alongside a realtime session view. */
export interface InterviewRealtimeProgress {
  readonly session: InterviewRealtimeSession
  readonly segments: readonly InterviewRealtimeSegment[]
  readonly practice: InterviewProgress
}

export type { InterviewPractice }

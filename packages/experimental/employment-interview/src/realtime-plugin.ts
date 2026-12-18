/**
 * Host plugin that mounts the configured Gemini Live or OpenAI Realtime adapter
 * onto `ctx.interviewStore.realtime` when an explicit allowance is enabled.
 * Disabled or consent-withheld settings mount no provider; secrets stay in
 * opaque credential references.
 * @module @deepseek-ai/dsh-employment-interview/realtime-plugin
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import Schema from '@deepseek-ai/schemastery'
import { credentialRef, isCredentialRefName } from '@deepseek-ai/dsh-credentials'
import type {} from './store/index.ts'
import { resolveRealTimeAllowance, type InterviewRealtimeProviderAdapter } from './realtime.ts'
import { createGeminiLiveAdapter, geminiLiveDescriptor } from './realtime-gemini.ts'
import { createOpenAIRealtimeAdapter, openAIRealtimeDescriptor } from './realtime-openai.ts'
import {
  DEFAULT_INTERVIEW_REALTIME_SETTINGS, GEMINI_LIVE_DEFAULT_MODEL,
  realtimeAllowanceFromSettings, realtimeModelsFor, type InterviewRealtimeProviderId, type InterviewRealtimeSettings,
} from './realtime-settings.ts'

export const name = 'employment-interview-realtime'
export const inject = ['interviewStore']

/** Volatile realtime interview allowance configuration. */
export interface Config {
  /** Master switch; disabled mounts no provider adapter. */
  readonly enabled: Volatile<boolean>
  /** Explicit consent for capture and provider audio streaming. */
  readonly consentAcknowledged: Volatile<boolean>
  /** Selected provider adapter. */
  readonly providerId: Volatile<InterviewRealtimeProviderId>
  /** Provider model identity. */
  readonly model: Volatile<string>
  /** Opaque credential reference resolved through the credential service. */
  readonly credentialRef: Volatile<string>
  /** Transport advertised by the selected adapter. */
  readonly transport: Volatile<'websocket'>
  /** Host-enforced maximum session duration in seconds. */
  readonly maxSessionSeconds: Volatile<number>
  /** Host-enforced spend cap in USD; 0 keeps the allowance disabled. */
  readonly maxSpendUSD: Volatile<number>
  /** Provider price per minute in USD. */
  readonly usdPerMinute: Volatile<number>
  /** Recorded pricing source. */
  readonly priceSource: Volatile<string>
  /** Recorded pricing version. */
  readonly priceVersion: Volatile<string>
  /** Local retention choice. */
  readonly retentionMode: Volatile<InterviewRealtimeSettings['retentionMode']>
  /** Whether camera capture is permitted. */
  readonly camera: Volatile<boolean>
  /** Whether local recording retention is chosen. */
  readonly recording: Volatile<boolean>
  /** Fallback surface when the provider disconnects or the cap expires. */
  readonly disconnectFallback: Volatile<InterviewRealtimeSettings['disconnectFallback']>
}

/** Loader validation for realtime interview settings; defaults stay disabled. */
export const Config = Schema.object({
  enabled: Schema.boolean().default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.enabled).volatile(),
  consentAcknowledged: Schema.boolean().default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.consentAcknowledged).volatile(),
  providerId: Schema.union(['gemini-live', 'openai-realtime'] as const).default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.providerId).volatile(),
  model: Schema.string().max(200).default(GEMINI_LIVE_DEFAULT_MODEL).volatile(),
  credentialRef: Schema.string().max(200).default('').volatile(),
  transport: Schema.union(['websocket'] as const).default('websocket').volatile(),
  maxSessionSeconds: Schema.number().step(1).min(1).max(86_400).default(900).volatile(),
  maxSpendUSD: Schema.number().min(0).max(10_000).default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.maxSpendUSD).volatile(),
  usdPerMinute: Schema.number().min(0).max(1_000).default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.usdPerMinute).volatile(),
  priceSource: Schema.string().max(200).default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.priceSource).volatile(),
  priceVersion: Schema.string().max(200).default(DEFAULT_INTERVIEW_REALTIME_SETTINGS.priceVersion).volatile(),
  retentionMode: Schema.union(['ephemeral', 'transcript', 'transcript-and-recording'] as const).default('transcript').volatile(),
  camera: Schema.boolean().default(false).volatile(),
  recording: Schema.boolean().default(false).volatile(),
  disconnectFallback: Schema.union(['text', 'record-and-review'] as const).default('record-and-review').volatile(),
})

function readSettings(config: Config): InterviewRealtimeSettings {
  return {
    enabled: config.enabled.get(),
    consentAcknowledged: config.consentAcknowledged.get(),
    providerId: config.providerId.get(),
    model: config.model.get(),
    credentialRef: config.credentialRef.get(),
    transport: config.transport.get(),
    maxSessionSeconds: config.maxSessionSeconds.get(),
    maxSpendUSD: config.maxSpendUSD.get(),
    usdPerMinute: config.usdPerMinute.get(),
    priceSource: config.priceSource.get(),
    priceVersion: config.priceVersion.get(),
    retentionMode: config.retentionMode.get(),
    camera: config.camera.get(),
    recording: config.recording.get(),
    disconnectFallback: config.disconnectFallback.get(),
  }
}

function resolveProviderCredential(ctx: Context, ref: string, signal?: AbortSignal): Promise<string | undefined> {
  if (!isCredentialRefName(ref)) {
    return Promise.reject(new Error('realtime credentialRef must be a POSIX environment reference name'))
  }
  const credentials = ctx.get('credentials')
  if (credentials === undefined) return Promise.reject(new Error('credentials service is unavailable; cannot resolve realtime credential'))
  return credentials.resolve(credentialRef(ref)).then((resolved) => {
    signal?.throwIfAborted()
    return resolved?.value
  })
}

/**
 * Mount the configured provider adapter from live settings and reconcile it on
 * volatile config updates. Disabled or consent-withheld settings register nothing.
 * @param ctx - Host context carrying the interview store and optional credentials.
 * @param config - volatile realtime settings.
 */
export function apply(ctx: Context, config: Config): void {
  let disposeRegistration: (() => void) | undefined
  const reconcile = (): void => {
    disposeRegistration?.()
    disposeRegistration = undefined
    const settings = readSettings(config)
    if (!settings.enabled || !settings.consentAcknowledged) return
    const resolved = resolveRealTimeAllowance(realtimeAllowanceFromSettings(settings))
    if (!resolved.enabled) return
    const models = realtimeModelsFor(settings.providerId, settings.model)
    const resolveCredential = (ref: string, signal?: AbortSignal) => resolveProviderCredential(ctx, ref, signal)
    let adapter: InterviewRealtimeProviderAdapter
    if (settings.providerId === 'gemini-live') {
      adapter = createGeminiLiveAdapter({
        resolveCredential,
        models,
        tokenMode: 'ephemeral',
        maxSessionSeconds: resolved.allowance.maxSessionSeconds,
      })
      disposeRegistration = ctx.interviewStore.realtime.register(geminiLiveDescriptor({
        resolveCredential,
        models,
        tokenMode: 'ephemeral',
        maxSessionSeconds: resolved.allowance.maxSessionSeconds,
      }), adapter)
      return
    }
    adapter = createOpenAIRealtimeAdapter({
      resolveCredential,
      models,
      tokenMode: 'ephemeral',
      maxSessionSeconds: resolved.allowance.maxSessionSeconds,
    })
    disposeRegistration = ctx.interviewStore.realtime.register(openAIRealtimeDescriptor({
      resolveCredential,
      models,
      tokenMode: 'ephemeral',
      maxSessionSeconds: resolved.allowance.maxSessionSeconds,
    }), adapter)
  }
  ctx.effect(() => {
    reconcile()
    return () => { disposeRegistration?.(); disposeRegistration = undefined }
  }, 'employment-interview-realtime: adapter')
  ctx.on('loader/volatile-update', reconcile)
}

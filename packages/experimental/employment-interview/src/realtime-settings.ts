/** Shared realtime interview allowance settings for Host config and client preferences. @module */

/** Supported realtime provider identities shipped by this deployment. */
export type InterviewRealtimeProviderId = 'gemini-live' | 'openai-realtime'

/** Values editable in Interview realtime preferences; secrets are credential references only. */
export interface InterviewRealtimeSettings {
  /** Master switch; disabled mounts no provider adapter. */
  enabled: boolean
  /** Explicit consent for microphone/camera capture and provider audio streaming. */
  consentAcknowledged: boolean
  /** Selected provider adapter. */
  providerId: InterviewRealtimeProviderId
  /** Provider model identity. */
  model: string
  /** Opaque credential reference name resolved per issuance. */
  credentialRef: string
  /** Transport advertised by the selected adapter. */
  transport: 'websocket'
  /** Host-enforced maximum session duration in seconds. */
  maxSessionSeconds: number
  /** Host-enforced spend cap in USD; 0 keeps the allowance disabled. */
  maxSpendUSD: number
  /** Configured provider price per minute in USD; 0 is incomplete pricing. */
  usdPerMinute: number
  /** Recorded pricing source. */
  priceSource: string
  /** Recorded pricing version. */
  priceVersion: string
  /** Local retention choice. */
  retentionMode: 'ephemeral' | 'transcript' | 'transcript-and-recording'
  /** Whether camera capture is permitted; requires matching provider support. */
  camera: boolean
  /** Whether local recording retention is chosen; must match retention mode. */
  recording: boolean
  /** Fallback surface when the provider disconnects or the cap expires. */
  disconnectFallback: 'text' | 'record-and-review'
}

/** Default model advertised by the Gemini Live adapter. */
export const GEMINI_LIVE_DEFAULT_MODEL = 'gemini-2.5-flash-native-audio-preview-09-2025'
/** Default model advertised by the OpenAI Realtime adapter. */
export const OPENAI_REALTIME_DEFAULT_MODEL = 'gpt-realtime-2.1'

/** Safe disabled defaults shown before the settings document loads. */
export const DEFAULT_INTERVIEW_REALTIME_SETTINGS: InterviewRealtimeSettings = {
  enabled: false,
  consentAcknowledged: false,
  providerId: 'gemini-live',
  model: GEMINI_LIVE_DEFAULT_MODEL,
  credentialRef: '',
  transport: 'websocket',
  maxSessionSeconds: 900,
  maxSpendUSD: 5,
  usdPerMinute: 0.5,
  priceSource: 'conservative-default',
  priceVersion: '2026-12',
  retentionMode: 'transcript',
  camera: false,
  recording: false,
  disconnectFallback: 'record-and-review',
}

/** Allowance validation input shape consumed by `resolveRealTimeAllowance`. */
export interface InterviewRealtimeAllowanceInput {
  readonly enabled: boolean
  readonly providerId: string | null
  readonly model: string | null
  readonly credentialRef: string | null
  readonly transport: string | null
  readonly maxSessionSeconds: number
  readonly maxSpendUSD: number | null
  readonly usdPerMinute: number | null
  readonly priceSource: string | null
  readonly priceVersion: string | null
  readonly retentionMode: InterviewRealtimeSettings['retentionMode']
  readonly camera: boolean
  readonly recording: boolean
  readonly disconnectFallback: InterviewRealtimeSettings['disconnectFallback']
}

/**
 * Convert editable settings to allowance input without treating unset prices or
 * spend caps as zero cost. Consent withholding keeps the allowance disabled.
 * @param settings - current realtime settings snapshot.
 * @returns allowance input for `resolveRealTimeAllowance`.
 */
export function realtimeAllowanceFromSettings(settings: InterviewRealtimeSettings): InterviewRealtimeAllowanceInput {
  const consent = settings.enabled && settings.consentAcknowledged
  return {
    enabled: consent,
    providerId: settings.providerId,
    model: settings.model,
    credentialRef: settings.credentialRef,
    transport: settings.transport,
    maxSessionSeconds: settings.maxSessionSeconds,
    maxSpendUSD: settings.maxSpendUSD > 0 ? settings.maxSpendUSD : null,
    usdPerMinute: settings.usdPerMinute > 0 ? settings.usdPerMinute : null,
    priceSource: settings.priceSource.trim() === '' ? null : settings.priceSource,
    priceVersion: settings.priceVersion.trim() === '' ? null : settings.priceVersion,
    retentionMode: settings.retentionMode,
    camera: settings.camera,
    recording: settings.recording,
    disconnectFallback: settings.disconnectFallback,
  }
}

/**
 * Build the model catalog accepted by a provider descriptor, placing a custom
 * configured model first and deduplicating it against provider defaults.
 * @param provider - selected realtime provider.
 * @param selected - configured model identity.
 * @returns model identifiers accepted by the descriptor.
 */
export function realtimeModelsFor(provider: InterviewRealtimeProviderId, selected: string): string[] {
  const defaults = provider === 'gemini-live'
    ? [GEMINI_LIVE_DEFAULT_MODEL]
    : ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini']
  const models = defaults.includes(selected) ? [...defaults] : [selected, ...defaults]
  return [...new Set(models)]
}

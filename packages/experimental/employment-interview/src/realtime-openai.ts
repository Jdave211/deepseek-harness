/**
 * OpenAI Realtime adapter for `gpt-realtime-2.1` and mini: short-lived client
 * secret issuance, WebSocket event transport, PCM audio append/playback,
 * server VAD barge-in, transcription and function-call forwarding. Host
 * duration/spend caps remain authoritative in the interview runtime.
 * @module @deepseek-ai/dsh-employment-interview/realtime-openai
 */

import { z } from 'zod'
import type {
  InterviewRealtimeAudioChunk, InterviewRealtimeCapabilityDescriptor, InterviewRealtimeClientCredential,
  InterviewRealtimeConnectRequest, InterviewRealtimeConnection, InterviewRealtimeProviderAdapter,
  InterviewRealtimeTransportEvent,
} from './realtime.ts'
import {
  attachSocket, defaultWebSocketFactory, eventData,
  type RealtimeFetch, type RealtimeSocketEvent, type RealtimeWebSocketFactory,
} from './realtime-socket.ts'

/** OpenAI Realtime adapter configuration. */
export interface OpenAIRealtimeAdapterOptions {
  /** Resolve the provider API key from an opaque credential reference per issuance. */
  readonly resolveCredential: (credentialRef: string, signal?: AbortSignal) => Promise<string | undefined>
  /** Credential issuance mode: short-lived client secret (default) or opaque API key. */
  readonly tokenMode?: 'ephemeral' | 'api-key' | undefined
  /** Models the descriptor advertises; defaults to `gpt-realtime-2.1` and mini. */
  readonly models?: readonly string[] | undefined
  /** REST API origin for credential issuance. */
  readonly apiBaseUrl?: string | undefined
  /** WebSocket endpoint for the realtime session. */
  readonly wsUrl?: string | undefined
  /** Issued credential lifetime in seconds; kept within the descriptor TTL. */
  readonly credentialTtlSeconds?: number | undefined
  readonly maxSessionSeconds?: number | undefined
  /** Optional transcription model requested in session.update. */
  readonly transcriptionModel?: string | undefined
  readonly fetch?: RealtimeFetch | undefined
  readonly webSocketFactory?: RealtimeWebSocketFactory | undefined
  readonly now?: (() => number) | undefined
  readonly timeoutMs?: number | undefined
}

const DEFAULT_MODELS = ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'] as const
const DEFAULT_API_BASE = 'https://api.openai.com'
const DEFAULT_WS_URL = 'wss://api.openai.com/v1/realtime'
const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_TRANSCRIPTION_MODEL = 'gpt-4o-transcribe'

const SecretResponseSchema = z.object({
  value: z.string().min(1).optional(),
  expires_at: z.number().optional(),
  client_secret: z.union([
    z.string().min(1),
    z.object({ value: z.string().min(1).optional(), expires_at: z.number().optional() }).loose(),
  ]).optional(),
}).loose()

const ServerEventSchema = z.object({
  type: z.string().min(1),
  response_id: z.string().optional(),
  response: z.object({ id: z.string().optional() }).loose().optional(),
  delta: z.string().optional(),
  transcript: z.string().optional(),
  item_id: z.string().optional(),
  call_id: z.string().optional(),
  name: z.string().optional(),
  error: z.object({ type: z.string().optional(), code: z.string().optional() }).loose().optional(),
}).loose()

/**
 * Build the OpenAI Realtime capability descriptor for the configured adapter.
 * @param options - adapter configuration supplying model list and TTL bounds.
 * @returns capability descriptor ready for registry registration.
 */
export function openAIRealtimeDescriptor(options: OpenAIRealtimeAdapterOptions): InterviewRealtimeCapabilityDescriptor {
  return {
    providerId: 'openai-realtime',
    displayName: 'OpenAI Realtime',
    models: options.models !== undefined && options.models.length > 0 ? options.models : [...DEFAULT_MODELS],
    transports: ['websocket'],
    inputAudio: [{ mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 }],
    outputAudio: [{ mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 }],
    bargeIn: true,
    vad: true,
    transcripts: true,
    functionCalling: true,
    tokenIssuance: options.tokenMode === 'api-key' ? 'opaque' : 'ephemeral',
    credentialTtlSeconds: options.credentialTtlSeconds ?? 60,
    video: false,
    maxSessionSeconds: options.maxSessionSeconds ?? 900,
    retentionModes: ['ephemeral', 'transcript', 'transcript-and-recording'],
  }
}

async function issueClientSecret(
  options: OpenAIRealtimeAdapterOptions,
  apiKey: string,
  model: string,
  now: number,
  signal: AbortSignal,
): Promise<{ readonly token: string; readonly expiresAt: number }> {
  const base = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/u, '')
  const fetchImpl: RealtimeFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init))
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
  requestSignal.throwIfAborted()
  const response = await fetchImpl(`${base}/v1/realtime/client_secrets`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({ session: { type: 'realtime', model } }),
    signal: requestSignal,
    redirect: 'error',
  })
  if (!response.ok) throw new Error(`OpenAI Realtime credential request failed (HTTP ${String(response.status)})`)
  const decoded: unknown = await response.json()
  const parsed = SecretResponseSchema.parse(decoded)
  if (parsed.value !== undefined) {
    return { token: parsed.value, expiresAt: normalizeExpiry(parsed.expires_at, now) }
  }
  if (typeof parsed.client_secret === 'string') {
    return { token: parsed.client_secret, expiresAt: normalizeExpiry(undefined, now) }
  }
  if (parsed.client_secret?.value !== undefined) {
    return { token: parsed.client_secret.value, expiresAt: normalizeExpiry(parsed.client_secret.expires_at, now) }
  }
  throw new Error('OpenAI Realtime credential response is empty')
}

function normalizeExpiry(value: number | undefined, now: number): number {
  if (value === undefined || !Number.isFinite(value)) return now + 55_000
  const ms = value < 1_000_000_000_000 ? value * 1000 : value
  return ms > now ? ms : now + 55_000
}

/**
 * Create the OpenAI Realtime provider adapter. The adapter issues short-lived
 * client secrets and speaks the WebSocket event protocol with PCM audio.
 * @param options - credential resolver, models, endpoint and transport doubles.
 * @returns adapter ready for `InterviewRealtimeRegistry.register`.
 */
export function createOpenAIRealtimeAdapter(options: OpenAIRealtimeAdapterOptions): InterviewRealtimeProviderAdapter {
  const now = options.now ?? (() => Date.now())
  const ttlSeconds = options.credentialTtlSeconds ?? 60
  const tokenMode = options.tokenMode ?? 'ephemeral'
  const wsUrl = options.wsUrl ?? DEFAULT_WS_URL
  const factory = options.webSocketFactory ?? defaultWebSocketFactory
  const transcriptionModel = options.transcriptionModel ?? DEFAULT_TRANSCRIPTION_MODEL

  return {
    async issueClientCredential(request): Promise<InterviewRealtimeClientCredential> {
      const apiKey = await options.resolveCredential(request.credentialRef, request.signal)
      if (apiKey === undefined || apiKey.trim() === '') {
        throw new Error('OpenAI Realtime credential is not configured in the credential store')
      }
      if (tokenMode === 'api-key') {
        return { kind: 'opaque', token: apiKey, expiresAt: now() + ttlSeconds * 1000 }
      }
      const issuedAt = now()
      const secret = await issueClientSecret(options, apiKey, request.model, issuedAt, request.signal)
      const maxExpiry = issuedAt + ttlSeconds * 1000
      return { kind: 'ephemeral', token: secret.token, expiresAt: Math.min(secret.expiresAt, maxExpiry) }
    },

    async connect(request: InterviewRealtimeConnectRequest): Promise<InterviewRealtimeConnection> {
      if (request.transport !== 'websocket') throw new Error('OpenAI Realtime supports only the websocket transport in this build')
      const url = new URL(wsUrl)
      url.searchParams.set('model', request.model)
      const socket = factory(url.toString(), [
        'realtime', `openai-insecure-api-key.${request.credential.token}`, 'openai-beta.realtime-v1',
      ])
      const startedAt = now()
      const listeners = new Set<(event: InterviewRealtimeTransportEvent) => void>()
      const audioListeners = new Set<(chunk: InterviewRealtimeAudioChunk) => void>()
      let disconnected = false
      let closedByCaller = false
      let sequence = 0
      let responseSequence = 0
      let activeResponse: string | undefined
      let assistantTranscript = ''

      const emit = (event: InterviewRealtimeTransportEvent): void => {
        for (const listener of [...listeners]) listener(event)
      }
      const send = (payload: unknown): void => {
        socket.send(JSON.stringify(payload))
      }
      const markDisconnected = (reason: string): void => {
        if (disconnected) return
        disconnected = true
        emit({ type: 'disconnected', reason })
      }
      const elapsed = (): number => Math.max(0, now() - startedAt)

      const handleMessage = (event: RealtimeSocketEvent): void => {
        const data = eventData(event)
        if (data === undefined) return
        let decoded: unknown
        try {
          decoded = JSON.parse(data)
        } catch (_invalidJson) {
          markDisconnected('invalid-server-message')
          return
        }
        const parsed = ServerEventSchema.safeParse(decoded)
        if (!parsed.success) return
        const message = parsed.data
        switch (message.type) {
          case 'response.created': {
            activeResponse = message.response?.id ?? message.response_id ?? `openai-response-${String(++responseSequence)}`
            emit({ type: 'response_started', responseId: activeResponse })
            return
          }
          case 'response.done': {
            if (activeResponse !== undefined) {
              emit({ type: 'response_completed', responseId: activeResponse })
              activeResponse = undefined
            }
            assistantTranscript = ''
            return
          }
          case 'response.output_audio.delta':
          case 'response.audio.delta': {
            if (message.delta !== undefined && message.delta !== '') {
              for (const listener of [...audioListeners]) {
                listener({ data: message.delta, mimeType: request.outputAudio.mimeType })
              }
            }
            return
          }
          case 'response.output_audio_transcript.delta':
          case 'response.audio_transcript.delta': {
            if (message.delta !== undefined) assistantTranscript += message.delta
            return
          }
          case 'response.output_audio_transcript.done':
          case 'response.audio_transcript.done': {
            const text = message.transcript ?? assistantTranscript
            assistantTranscript = ''
            if (text !== '') {
              emit({
                type: 'transcript', segmentId: `openai-assistant-${String(++sequence)}`, seq: sequence,
                role: 'interviewer', text, startMs: elapsed(), endMs: elapsed(), final: true,
              })
            }
            return
          }
          case 'conversation.item.input_audio_transcription.completed': {
            if (message.transcript !== undefined && message.transcript !== '') {
              emit({
                type: 'transcript', segmentId: `openai-candidate-${String(++sequence)}`, seq: sequence,
                role: 'candidate', text: message.transcript, startMs: elapsed(), endMs: elapsed(), final: true,
              })
            }
            return
          }
          case 'input_audio_buffer.speech_started': {
            emit({ type: 'turn_started', turnId: `openai-turn-${String(++sequence)}`, role: 'candidate' })
            return
          }
          case 'response.function_call_arguments.done': {
            if (message.call_id !== undefined && message.name !== undefined) {
              emit({ type: 'function_call', callId: message.call_id, name: message.name })
            }
            return
          }
          case 'error': {
            markDisconnected('provider-error')
            return
          }
          default:
            return
        }
      }

      const connection: InterviewRealtimeConnection = {
        playback: {
          stop(): Promise<void> {
            if (activeResponse !== undefined) send({ type: 'response.cancel', response_id: activeResponse })
            activeResponse = undefined
            return Promise.resolve()
          },
        },
        onEvent(listener) {
          listeners.add(listener)
          return () => { listeners.delete(listener) }
        },
        onAudio(listener) {
          audioListeners.add(listener)
          return () => { audioListeners.delete(listener) }
        },
        disconnect(): Promise<void> {
          if (closedByCaller) return Promise.resolve()
          closedByCaller = true
          if (disconnected) {
            socket.close()
            return Promise.resolve()
          }
          disconnected = true
          socket.close()
          return Promise.resolve()
        },
        sendAudio(chunk: InterviewRealtimeAudioChunk): void {
          if (closedByCaller) throw new Error('OpenAI Realtime connection is closed')
          send({ type: 'input_audio_buffer.append', audio: chunk.data })
        },
      }
      const socketReady = new Promise<void>((resolve, reject) => {
        attachSocket(socket, 'open', () => {
          send({
            type: 'session.update',
            session: {
              type: 'realtime',
              model: request.model,
              output_modalities: ['audio'],
              audio: {
                input: {
                  format: { type: 'audio/pcm', rate: request.inputAudio.sampleRateHz },
                  transcription: { model: transcriptionModel },
                },
                output: { format: { type: 'audio/pcm', rate: request.outputAudio.sampleRateHz } },
              },
              turn_detection: { type: 'server_vad' },
            },
          })
          resolve()
        })
        attachSocket(socket, 'message', handleMessage)
        attachSocket(socket, 'close', () => {
          if (!closedByCaller) markDisconnected('socket-closed')
        })
        attachSocket(socket, 'error', () => {
          if (!closedByCaller) {
            markDisconnected('socket-error')
            reject(new Error('OpenAI Realtime WebSocket failed to connect'))
          }
        })
      })

      await socketReady
      return connection
    },
  }
}

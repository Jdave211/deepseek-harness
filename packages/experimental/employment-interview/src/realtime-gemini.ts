/**
 * Gemini Live realtime provider adapter: short-lived token issuance, a
 * WebSocket audio transport at 16 kHz input / 24 kHz output, server VAD and
 * barge-in events, transcription, function-call forwarding and explicit
 * playback/transport cleanup. Host caps remain authoritative in the runtime.
 * @module @deepseek-ai/dsh-employment-interview/realtime-gemini
 */

import { z } from 'zod'
import type {
  InterviewRealtimeAudioChunk, InterviewRealtimeCapabilityDescriptor, InterviewRealtimeClientCredential,
  InterviewRealtimeConnectRequest, InterviewRealtimeConnection, InterviewRealtimeProviderAdapter,
  InterviewRealtimeTransportEvent, InterviewRealtimeVideoChunk,
} from './realtime.ts'
import {
  attachSocket, defaultWebSocketFactory, eventData,
  type RealtimeFetch, type RealtimeSocketEvent, type RealtimeWebSocketFactory,
} from './realtime-socket.ts'

/** Gemini Live adapter configuration. */
export interface GeminiLiveAdapterOptions {
  /** Resolve the provider API key from an opaque credential reference per issuance. */
  readonly resolveCredential: (credentialRef: string, signal?: AbortSignal) => Promise<string | undefined>
  /** Credential issuance mode: short-lived auth token (default) or opaque API key. */
  readonly tokenMode?: 'ephemeral' | 'api-key' | undefined
  /** Models the descriptor advertises; callers must select a configured model. */
  readonly models?: readonly string[] | undefined
  /** REST API origin for credential issuance. */
  readonly apiBaseUrl?: string | undefined
  /** WebSocket endpoint for the Live session. */
  readonly wsUrl?: string | undefined
  /** Issued credential lifetime in seconds; kept within the descriptor TTL. */
  readonly credentialTtlSeconds?: number | undefined
  readonly maxSessionSeconds?: number | undefined
  /** Injection points for boundary-double tests. */
  readonly fetch?: RealtimeFetch | undefined
  readonly webSocketFactory?: RealtimeWebSocketFactory | undefined
  readonly now?: (() => number) | undefined
  readonly timeoutMs?: number | undefined
}

const DEFAULT_MODELS = ['gemini-2.5-flash-native-audio-preview-09-2025'] as const
const DEFAULT_API_BASE = 'https://generativelanguage.googleapis.com'
const DEFAULT_WS_URL = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent'
const DEFAULT_TIMEOUT_MS = 20_000

const TokenResponseSchema = z.object({
  name: z.string().min(1),
}).loose()

const ServerMessageSchema = z.object({
  setupComplete: z.object({}).loose().optional(),
  serverContent: z.object({
    turnComplete: z.boolean().optional(),
    generationComplete: z.boolean().optional(),
    interrupted: z.boolean().optional(),
    inputTranscription: z.object({ text: z.string() }).loose().optional(),
    outputTranscription: z.object({ text: z.string() }).loose().optional(),
    modelTurn: z.object({
      parts: z.array(z.object({
        text: z.string().optional(),
        inlineData: z.object({ mimeType: z.string(), data: z.string() }).loose().optional(),
      }).loose()).optional(),
    }).loose().optional(),
  }).loose().optional(),
  toolCall: z.object({
    functionCalls: z.array(z.object({
      id: z.string().min(1), name: z.string().min(1),
    }).loose()),
  }).loose().optional(),
  goAway: z.object({ timeLeft: z.string().optional() }).loose().optional(),
}).loose()

/**
 * Build the Gemini Live capability descriptor for the configured socket and
 * credential mode. No network or credential access occurs here.
 * @param options - adapter configuration supplying model list and TTL bounds.
 * @returns validated capability descriptor ready for registry registration.
 */
export function geminiLiveDescriptor(options: GeminiLiveAdapterOptions): InterviewRealtimeCapabilityDescriptor {
  const credentialTtlSeconds = options.credentialTtlSeconds ?? 300
  return {
    providerId: 'gemini-live',
    displayName: 'Gemini Live',
    models: options.models !== undefined && options.models.length > 0 ? options.models : [...DEFAULT_MODELS],
    transports: ['websocket'],
    inputAudio: [{ mimeType: 'audio/pcm;rate=16000', sampleRateHz: 16_000, channels: 1 }],
    outputAudio: [{ mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 }],
    bargeIn: true,
    vad: true,
    transcripts: true,
    functionCalling: true,
    tokenIssuance: options.tokenMode === 'api-key' ? 'opaque' : 'ephemeral',
    credentialTtlSeconds,
    video: true,
    maxSessionSeconds: options.maxSessionSeconds ?? 900,
    retentionModes: ['ephemeral', 'transcript', 'transcript-and-recording'],
  }
}

async function issueEphemeralToken(
  options: GeminiLiveAdapterOptions,
  apiKey: string,
  ttlSeconds: number,
  signal: AbortSignal,
): Promise<string> {
  const base = (options.apiBaseUrl ?? DEFAULT_API_BASE).replace(/\/+$/u, '')
  const now = options.now?.() ?? Date.now()
  const fetchImpl: RealtimeFetch = options.fetch ?? ((url, init) => globalThis.fetch(url, init))
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const requestSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout)])
  requestSignal.throwIfAborted()
  const response = await fetchImpl(`${base}/v1alpha/auth_tokens`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({ uses: 1, expireTime: new Date(now + ttlSeconds * 1000).toISOString() }),
    signal: requestSignal,
    redirect: 'error',
  })
  if (!response.ok) throw new Error(`Gemini Live credential request failed (HTTP ${String(response.status)})`)
  const decoded: unknown = await response.json()
  const parsed = TokenResponseSchema.parse(decoded)
  return parsed.name
}

/**
 * Create the Gemini Live provider adapter. Credentials are resolved per
 * issuance and never retained in session state; explicit disconnect releases
 * the socket once.
 * @param options - credential resolver, models, endpoint and transport doubles.
 * @returns adapter ready for `InterviewRealtimeRegistry.register`.
 */
export function createGeminiLiveAdapter(options: GeminiLiveAdapterOptions): InterviewRealtimeProviderAdapter {
  const now = options.now ?? (() => Date.now())
  const ttlSeconds = options.credentialTtlSeconds ?? 300
  const tokenMode = options.tokenMode ?? 'ephemeral'
  const wsUrl = options.wsUrl ?? DEFAULT_WS_URL
  const factory = options.webSocketFactory ?? defaultWebSocketFactory

  return {
    async issueClientCredential(request): Promise<InterviewRealtimeClientCredential> {
      const apiKey = await options.resolveCredential(request.credentialRef, request.signal)
      if (apiKey === undefined || apiKey.trim() === '') {
        throw new Error('Gemini Live credential is not configured in the credential store')
      }
      if (tokenMode === 'api-key') {
        return { kind: 'opaque', token: apiKey, expiresAt: now() + ttlSeconds * 1000 }
      }
      const token = await issueEphemeralToken(options, apiKey, ttlSeconds, request.signal)
      return { kind: 'ephemeral', token, expiresAt: now() + ttlSeconds * 1000 }
    },

    async connect(request: InterviewRealtimeConnectRequest): Promise<InterviewRealtimeConnection> {
      if (request.transport !== 'websocket') throw new Error('Gemini Live supports only the websocket transport')
      const url = new URL(wsUrl)
      if (tokenMode === 'api-key') url.searchParams.set('key', request.credential.token)
      else url.searchParams.set('access_token', request.credential.token)
      const socket = factory(url.toString())
      const startedAt = now()
      const listeners = new Set<(event: InterviewRealtimeTransportEvent) => void>()
      const audioListeners = new Set<(chunk: InterviewRealtimeAudioChunk) => void>()
      let disconnected = false
      let closedByCaller = false
      let sequence = 0
      let responseSequence = 0
      let activeResponse: string | undefined
      let currentTurn: string | undefined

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
        const parsed = ServerMessageSchema.safeParse(decoded)
        if (!parsed.success) return
        const message = parsed.data
        const content = message.serverContent
        if (content !== undefined) {
          if (content.interrupted === true) {
            const interrupted = activeResponse
            activeResponse = undefined
            void connection.playback.stop()
            if (interrupted !== undefined) {
              emit({ type: 'response_completed', responseId: interrupted })
            }
          }
          if (content.modelTurn?.parts !== undefined) {
            if (activeResponse === undefined) {
              activeResponse = `gemini-response-${String(++responseSequence)}`
              emit({ type: 'response_started', responseId: activeResponse })
            }
            for (const part of content.modelTurn.parts) {
              if (part.inlineData !== undefined) {
                for (const listener of [...audioListeners]) {
                  listener({ data: part.inlineData.data, mimeType: part.inlineData.mimeType })
                }
              }
              if (part.text !== undefined && part.text !== '') {
                const text = part.text
                emit({
                  type: 'transcript', segmentId: `gemini-assistant-${String(++sequence)}`, seq: sequence,
                  role: 'interviewer', text, startMs: elapsed(), endMs: elapsed(), final: true,
                })
              }
            }
          }
          if (content.outputTranscription?.text !== undefined && content.outputTranscription.text !== '') {
            emit({
              type: 'transcript', segmentId: `gemini-assistant-${String(++sequence)}`, seq: sequence,
              role: 'interviewer', text: content.outputTranscription.text, startMs: elapsed(), endMs: elapsed(), final: true,
            })
          }
          if (content.inputTranscription?.text !== undefined && content.inputTranscription.text !== '') {
            if (currentTurn === undefined) {
              currentTurn = `gemini-turn-${String(++sequence)}`
              emit({ type: 'turn_started', turnId: currentTurn, role: 'candidate' })
            }
            emit({
              type: 'transcript', segmentId: `gemini-candidate-${String(++sequence)}`, seq: sequence,
              role: 'candidate', text: content.inputTranscription.text, startMs: elapsed(), endMs: elapsed(), final: true,
            })
          }
          if (content.turnComplete === true || content.generationComplete === true) {
            if (activeResponse !== undefined) {
              emit({ type: 'response_completed', responseId: activeResponse })
              activeResponse = undefined
            }
            currentTurn = undefined
          }
        }
        if (message.toolCall !== undefined) {
          for (const call of message.toolCall.functionCalls) {
            emit({ type: 'function_call', callId: call.id, name: call.name })
          }
          send({ toolResponse: { functionResponses: message.toolCall.functionCalls.map(call => ({
            id: call.id, name: call.name, response: { result: 'acknowledged' },
          })) } })
        }
        if (message.goAway !== undefined) markDisconnected('provider-go-away')
      }

      const connection: InterviewRealtimeConnection = {
        playback: {
          stop(): Promise<void> {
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
          if (closedByCaller) throw new Error('Gemini Live connection is closed')
          send({ realtimeInput: { audio: { data: chunk.data, mimeType: chunk.mimeType } } })
        },
        sendVideoFrame(frame: InterviewRealtimeVideoChunk): void {
          if (closedByCaller) throw new Error('Gemini Live connection is closed')
          send({ realtimeInput: { video: { data: frame.data, mimeType: frame.mimeType } } })
        },
      }
      const socketReady = new Promise<void>((resolve, reject) => {
        attachSocket(socket, 'open', () => {
          send({
            setup: {
              model: `models/${request.model}`,
              generationConfig: { responseModalities: ['AUDIO'] },
              inputAudioTranscription: {},
              outputAudioTranscription: {},
              realtimeInputConfig: {
                automaticActivityDetection: { disabled: false },
                activityHandling: 'START_OF_ACTIVITY_INTERRUPTS',
              },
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
            reject(new Error('Gemini Live WebSocket failed to connect'))
          }
        })
      })

      await socketReady
      return connection
    },
  }
}

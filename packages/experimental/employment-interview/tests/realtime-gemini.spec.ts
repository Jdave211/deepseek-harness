/** Gemini Live adapter protocol behavior over HTTP and WebSocket doubles. */
import { brandString } from '@deepseek-ai/dsh-brand'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { PracticeId } from '../src/practice.ts'
import type {
  InterviewRealtimeConnectRequest, InterviewRealtimeProviderAdapter, InterviewRealtimeTransportEvent,
  RealtimeSessionId,
} from '../src/realtime.ts'
import { createGeminiLiveAdapter, geminiLiveDescriptor, type GeminiLiveAdapterOptions } from '../src/realtime-gemini.ts'
import type { RealtimeFetch } from '../src/realtime-socket.ts'
import { fakeSocketFactory } from './realtime-fakes.ts'

afterEach(() => { vi.unstubAllGlobals() })

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

function request(overrides: Partial<InterviewRealtimeConnectRequest> = {}): InterviewRealtimeConnectRequest {
  return {
    sessionId: brandString<RealtimeSessionId>('session-1'),
    practiceId: brandString<PracticeId>('practice-1'),
    providerId: 'gemini-live',
    model: 'gemini-model',
    transport: 'websocket',
    credential: { kind: 'ephemeral', token: 'ephemeral-token', expiresAt: 31_000 },
    inputAudio: { mimeType: 'audio/pcm;rate=16000', sampleRateHz: 16_000, channels: 1 },
    outputAudio: { mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 },
    resumeAfterSeq: 0,
    signal: new AbortController().signal,
    ...overrides,
  }
}

function adapter(options: Partial<GeminiLiveAdapterOptions> = {}) {
  const fetch = vi.fn<RealtimeFetch>(async () => json({ name: 'auth_tokens/token-1' }))
  const resolveCredential = vi.fn(async () => 'api-key-value')
  const value = createGeminiLiveAdapter({
    resolveCredential,
    fetch,
    now: () => 1_000,
    ...options,
  })
  return { value, fetch, resolveCredential }
}

async function connected(options: Partial<GeminiLiveAdapterOptions> = {}) {
  const socket = fakeSocketFactory()
  const { value, fetch, resolveCredential } = adapter({ webSocketFactory: socket.factory, ...options })
  const pending = value.connect(request())
  socket.socket.emit('open')
  const connection = await pending
  return { connection, socket, value, fetch, resolveCredential }
}

describe('Gemini Live adapter', () => {
  it('builds capability descriptors for model lists and credential modes', () => {
    const base = { resolveCredential: async () => undefined }
    expect(geminiLiveDescriptor(base)).toMatchObject({
      providerId: 'gemini-live', displayName: 'Gemini Live', models: ['gemini-2.5-flash-native-audio-preview-09-2025'],
      transports: ['websocket'], tokenIssuance: 'ephemeral', credentialTtlSeconds: 300, maxSessionSeconds: 900, video: true,
      inputAudio: [{ sampleRateHz: 16_000 }], outputAudio: [{ sampleRateHz: 24_000 }],
    })
    expect(geminiLiveDescriptor({ ...base, models: [] }).models).toEqual(['gemini-2.5-flash-native-audio-preview-09-2025'])
    expect(geminiLiveDescriptor({
      ...base, models: ['gemini-custom'], tokenMode: 'api-key', credentialTtlSeconds: 120, maxSessionSeconds: 300,
    })).toMatchObject({
      models: ['gemini-custom'], tokenIssuance: 'opaque', credentialTtlSeconds: 120, maxSessionSeconds: 300,
    })
  })

  it('issues short-lived Gemini auth tokens and opaque API-key credentials', async () => {
    const { value, fetch, resolveCredential } = adapter()
    const signal = new AbortController().signal
    const issued = await value.issueClientCredential({
      sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
      providerId: 'gemini-live', model: 'gemini-model', credentialRef: 'GEMINI_API_KEY', signal,
    })
    expect(issued).toEqual({ kind: 'ephemeral', token: 'auth_tokens/token-1', expiresAt: 301_000 })
    expect(resolveCredential).toHaveBeenCalledWith('GEMINI_API_KEY', signal)
    const [url, init] = fetch.mock.calls[0]!
    expect(url).toBe('https://generativelanguage.googleapis.com/v1alpha/auth_tokens')
    expect(init.method).toBe('POST')
    expect(init.headers).toMatchObject({ 'x-goog-api-key': 'api-key-value' })
    const body = JSON.parse(init.body as string) as { uses: number; expireTime: string }
    expect(body).toEqual({ uses: 1, expireTime: new Date(301_000).toISOString() })

    const opaque = adapter({ tokenMode: 'api-key' })
    expect(await opaque.value.issueClientCredential({
      sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
      providerId: 'gemini-live', model: 'gemini-model', credentialRef: 'GEMINI_API_KEY', signal,
    })).toEqual({ kind: 'opaque', token: 'api-key-value', expiresAt: 301_000 })
    expect(opaque.fetch).not.toHaveBeenCalled()
  })

  it('rejects missing credentials, HTTP failures, invalid responses and aborted issuance', async () => {
    const missing = adapter({ resolveCredential: async () => undefined })
    const issue = (value: InterviewRealtimeProviderAdapter, signal = new AbortController().signal) =>
      value.issueClientCredential({
        sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
        providerId: 'gemini-live', model: 'gemini-model', credentialRef: 'GEMINI_API_KEY', signal,
      })
    await expect(issue(missing.value)).rejects.toThrow('credential is not configured')
    const failing = adapter({ fetch: vi.fn(async () => json({ error: 'bad' }, 401)) })
    await expect(issue(failing.value)).rejects.toThrow('Gemini Live credential request failed (HTTP 401)')
    const malformed = adapter({ fetch: vi.fn(async () => new Response('not json', { status: 200 })) })
    await expect(issue(malformed.value)).rejects.toThrow()
    const empty = adapter({ fetch: vi.fn(async () => json({ name: '' })) })
    await expect(issue(empty.value)).rejects.toThrow()
    const aborted = new AbortController()
    aborted.abort(new Error('cancelled'))
    await expect(issue(adapter().value, aborted.signal)).rejects.toThrow('cancelled')
  })

  it('connects over WebSocket with access_token or api-key query, sends setup and audio/video frames', async () => {
    const { connection, socket } = await connected()
    expect(socket.calls[0]?.url).toContain('access_token=ephemeral-token')
    expect(socket.calls[0]?.protocols).toBeUndefined()
    const setup = socket.socket.parsed()[0] as { setup: { model: string; generationConfig: { responseModalities: string[] } } }
    expect(setup.setup).toMatchObject({
      model: 'models/gemini-model',
      generationConfig: { responseModalities: ['AUDIO'] },
      inputAudioTranscription: {},
      outputAudioTranscription: {},
    })
    expect(setup.setup).toMatchObject({ realtimeInputConfig: { activityHandling: 'START_OF_ACTIVITY_INTERRUPTS' } })
    await connection.sendAudio?.({ data: 'AAAA', mimeType: 'audio/pcm;rate=16000' })
    await connection.sendVideoFrame?.({ data: 'BBBB', mimeType: 'image/jpeg' })
    expect(socket.socket.parsed().slice(1)).toEqual([
      { realtimeInput: { audio: { data: 'AAAA', mimeType: 'audio/pcm;rate=16000' } } },
      { realtimeInput: { video: { data: 'BBBB', mimeType: 'image/jpeg' } } },
    ])
    await connection.disconnect()
    expect(socket.socket.closed).toBe(1)
    expect(() => connection.sendAudio?.({ data: 'x', mimeType: 'audio/pcm' })).toThrow('connection is closed')
    expect(() => connection.sendVideoFrame?.({ data: 'x', mimeType: 'image/jpeg' })).toThrow('connection is closed')
    await connection.disconnect()
    expect(socket.socket.closed).toBe(1)

    const apiKey = await connected({ tokenMode: 'api-key' })
    expect(apiKey.socket.calls[0]?.url).toContain('key=ephemeral-token')
    await apiKey.connection.disconnect()
  })

  it('rejects unsupported transports and pre-open socket failures', async () => {
    const { value } = adapter({ webSocketFactory: fakeSocketFactory().factory })
    await expect(value.connect(request({ transport: 'webrtc' }))).rejects.toThrow('websocket transport')
    const socket = fakeSocketFactory()
    const failing = createGeminiLiveAdapter({ resolveCredential: async () => 'key', webSocketFactory: socket.factory })
    const pending = failing.connect(request())
    socket.socket.emit('error')
    await expect(pending).rejects.toThrow('WebSocket failed to connect')
  })

  it('uses the platform WebSocket factory by default', async () => {
    const created: string[] = []
    class PlatformSocket {
      readonly readyState = 1
      private readonly listeners = new Map<string, ((event: Event) => void)[]>()
      constructor(readonly url: string) {
        created.push(url)
        queueMicrotask(() => { this.fire('open') })
      }
      send(): void {}
      close(): void {}
      addEventListener(type: string, listener: (event: Event) => void): void {
        const list = this.listeners.get(type) ?? []
        list.push(listener)
        this.listeners.set(type, list)
      }
      removeEventListener(type: string, listener: (event: Event) => void): void {
        const list = this.listeners.get(type) ?? []
        this.listeners.set(type, list.filter(item => item !== listener))
      }
      fire(type: string): void {
        for (const listener of [...(this.listeners.get(type) ?? [])]) listener(new Event(type))
      }
    }
    vi.stubGlobal('WebSocket', PlatformSocket)
    const value = createGeminiLiveAdapter({ resolveCredential: async () => 'key' })
    const connection = await value.connect(request())
    expect(created[0]).toContain('access_token=ephemeral-token')
    await connection.disconnect()
  })

  it('maps server audio, transcripts, turns, barge-in, tool calls and goAway into transport events', async () => {
    const { connection, socket } = await connected()
    const events: InterviewRealtimeTransportEvent[] = []
    const audio: unknown[] = []
    const unsubscribeEvents = connection.onEvent((event) => { events.push(event) })
    const unsubscribeAudio = connection.onAudio?.((chunk) => { audio.push(chunk) })
    expect(unsubscribeAudio).toBeTypeOf('function')
    // Non-data and malformed frames are ignored or disconnect cleanly.
    socket.socket.emit('message', {})
    socket.socket.emit('message', { data: 'not json' })
    expect(events).toEqual([{ type: 'disconnected', reason: 'invalid-server-message' }])
    const second = await connected()
    const secondEvents: InterviewRealtimeTransportEvent[] = []
    const secondAudio: unknown[] = []
    second.connection.onEvent((event) => { secondEvents.push(event) })
    second.connection.onAudio?.((chunk) => { secondAudio.push(chunk) })
    second.socket.socket.emitJson({ setupComplete: {} })
    second.socket.socket.emitJson({ serverContent: { interrupted: true } })
    second.socket.socket.emitJson({ serverContent: {
      modelTurn: { parts: [
        { inlineData: { mimeType: 'audio/pcm;rate=24000', data: 'QUJD' } },
        { text: 'Model text' },
      ] },
    } })
    second.socket.socket.emitJson({ serverContent: { modelTurn: { parts: [{ text: 'More' }] } } })
    second.socket.socket.emitJson({ serverContent: {
      outputTranscription: { text: 'Output transcript' },
      inputTranscription: { text: 'Candidate hello' },
    } })
    second.socket.socket.emitJson({ serverContent: { inputTranscription: { text: 'Candidate again' } } })
    second.socket.socket.emitJson({ serverContent: { turnComplete: true } })
    second.socket.socket.emitJson({ toolCall: { functionCalls: [{ id: 'call-1', name: 'practice_score' }] } })
    second.socket.socket.emitJson({ serverContent: { modelTurn: { parts: [{ text: 'Reset' }] } } })
    second.socket.socket.emitJson({ serverContent: { interrupted: true } })
    second.socket.socket.emitJson({ serverContent: { generationComplete: true } })
    second.socket.socket.emitJson({ serverContent: { outputTranscription: { text: '' }, inputTranscription: { text: '' }, modelTurn: { parts: [] } } })
    second.socket.socket.emitJson({ unknown: true })
    second.socket.socket.emitJson({ serverContent: 'bad' })
    expect(secondAudio).toEqual([{ data: 'QUJD', mimeType: 'audio/pcm;rate=24000' }])
    expect(secondEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'response_started', responseId: 'gemini-response-1' }),
      expect.objectContaining({ type: 'transcript', role: 'interviewer', text: 'Model text', final: true }),
      expect.objectContaining({ type: 'transcript', role: 'interviewer', text: 'Output transcript', final: true }),
      expect.objectContaining({ type: 'turn_started', role: 'candidate' }),
      expect.objectContaining({ type: 'transcript', role: 'candidate', text: 'Candidate hello', final: true }),
      expect.objectContaining({ type: 'response_completed', responseId: 'gemini-response-1' }),
      expect.objectContaining({ type: 'function_call', callId: 'call-1', name: 'practice_score' }),
      expect.objectContaining({ type: 'response_started', responseId: 'gemini-response-2' }),
      expect.objectContaining({ type: 'response_completed', responseId: 'gemini-response-2' }),
    ]))
    expect(secondEvents.filter(event => event.type === 'turn_started')).toHaveLength(1)
    expect(second.socket.socket.parsed().some(message => JSON.stringify(message).includes('toolResponse'))).toBe(true)
    second.socket.socket.emitJson({ goAway: { timeLeft: '10s' } })
    second.socket.socket.emitJson({ goAway: { timeLeft: '5s' } })
    second.socket.socket.emit('close')
    expect(secondEvents.at(-1)).toEqual({ type: 'disconnected', reason: 'provider-go-away' })
    unsubscribeEvents()
    unsubscribeAudio?.()

    // playback.stop clears the active response; socket close reports disconnection once.
    const third = await connected()
    const thirdEvents: InterviewRealtimeTransportEvent[] = []
    third.connection.onEvent((event) => { thirdEvents.push(event) })
    third.socket.socket.emitJson({ serverContent: { modelTurn: { parts: [{ text: 'one' }] } } })
    await third.connection.playback.stop()
    third.socket.socket.emit('close')
    third.socket.socket.emit('close')
    expect(thirdEvents.filter(event => event.type === 'disconnected')).toHaveLength(1)
    // Error after connect still marks disconnection without rejecting a settled promise.
    const fourth = await connected()
    const fourthEvents: InterviewRealtimeTransportEvent[] = []
    fourth.connection.onEvent((event) => { fourthEvents.push(event) })
    fourth.socket.socket.emit('error')
    expect(fourthEvents).toEqual([{ type: 'disconnected', reason: 'socket-error' }])
    await fourth.connection.disconnect()
    await connection.disconnect()
    await second.connection.disconnect()
    second.socket.socket.emit('close')
    second.socket.socket.emit('error')
    fourth.socket.socket.emit('close')
    fourth.socket.socket.emit('error')
  })
})

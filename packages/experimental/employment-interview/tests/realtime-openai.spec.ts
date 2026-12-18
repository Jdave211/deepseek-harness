/** OpenAI Realtime adapter protocol behavior over HTTP and WebSocket doubles. */
import { brandString } from '@deepseek-ai/dsh-brand'
import { describe, expect, it, vi } from 'vitest'
import type { PracticeId } from '../src/practice.ts'
import type {
  InterviewRealtimeConnectRequest, InterviewRealtimeProviderAdapter, InterviewRealtimeTransportEvent,
  RealtimeSessionId,
} from '../src/realtime.ts'
import { createOpenAIRealtimeAdapter, openAIRealtimeDescriptor, type OpenAIRealtimeAdapterOptions } from '../src/realtime-openai.ts'
import type { RealtimeFetch } from '../src/realtime-socket.ts'
import { fakeSocketFactory } from './realtime-fakes.ts'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status })
}

function request(overrides: Partial<InterviewRealtimeConnectRequest> = {}): InterviewRealtimeConnectRequest {
  return {
    sessionId: brandString<RealtimeSessionId>('session-1'),
    practiceId: brandString<PracticeId>('practice-1'),
    providerId: 'openai-realtime',
    model: 'gpt-realtime-2.1',
    transport: 'websocket',
    credential: { kind: 'ephemeral', token: 'ek-secret', expiresAt: 31_000 },
    inputAudio: { mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 },
    outputAudio: { mimeType: 'audio/pcm;rate=24000', sampleRateHz: 24_000, channels: 1 },
    resumeAfterSeq: 0,
    signal: new AbortController().signal,
    ...overrides,
  }
}

function adapter(options: Partial<OpenAIRealtimeAdapterOptions> = {}) {
  const fetch = vi.fn<RealtimeFetch>(async () => json({ value: 'ek-issued', expires_at: 1_200 }))
  const resolveCredential = vi.fn(async () => 'openai-key')
  const value = createOpenAIRealtimeAdapter({
    resolveCredential,
    fetch,
    now: () => 1_000,
    ...options,
  })
  return { value, fetch, resolveCredential }
}

async function connected(options: Partial<OpenAIRealtimeAdapterOptions> = {}) {
  const socket = fakeSocketFactory()
  const { value, fetch, resolveCredential } = adapter({ webSocketFactory: socket.factory, ...options })
  const pending = value.connect(request())
  socket.socket.emit('open')
  const connection = await pending
  return { connection, socket, value, fetch, resolveCredential }
}

describe('OpenAI Realtime adapter', () => {
  it('builds capability descriptors for gpt-realtime-2.1 and mini', () => {
    const base = { resolveCredential: async () => undefined }
    expect(openAIRealtimeDescriptor(base)).toMatchObject({
      providerId: 'openai-realtime', displayName: 'OpenAI Realtime',
      models: ['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'], transports: ['websocket'],
      tokenIssuance: 'ephemeral', credentialTtlSeconds: 60, maxSessionSeconds: 900, video: false,
      inputAudio: [{ sampleRateHz: 24_000 }], outputAudio: [{ sampleRateHz: 24_000 }],
    })
    expect(openAIRealtimeDescriptor({ ...base, models: [] }).models).toEqual(['gpt-realtime-2.1', 'gpt-realtime-2.1-mini'])
    expect(openAIRealtimeDescriptor({ ...base, models: ['gpt-custom'], tokenMode: 'api-key', credentialTtlSeconds: 90, maxSessionSeconds: 120 }))
      .toMatchObject({ models: ['gpt-custom'], tokenIssuance: 'opaque', credentialTtlSeconds: 90, maxSessionSeconds: 120 })
  })

  it('issues client secrets across supported response shapes and opaque API keys', async () => {
    const issue = (value: InterviewRealtimeProviderAdapter) => value.issueClientCredential({
      sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
      providerId: 'openai-realtime', model: 'gpt-realtime-2.1', credentialRef: 'OPENAI_API_KEY',
      signal: new AbortController().signal,
    })
    const first = adapter()
    expect(await issue(first.value)).toEqual({ kind: 'ephemeral', token: 'ek-issued', expiresAt: 61_000 })
    const [url, init] = first.fetch.mock.calls[0]!
    expect(url).toBe('https://api.openai.com/v1/realtime/client_secrets')
    expect(init.headers).toMatchObject({ authorization: 'Bearer openai-key' })
    expect(JSON.parse(init.body as string)).toEqual({ session: { type: 'realtime', model: 'gpt-realtime-2.1' } })

    const cases = [
      { body: { value: 'ek-ms', expires_at: 1_700_000_000_000 }, token: 'ek-ms', expiresAt: 61_000 },
      { body: { value: 'ek-past', expires_at: 1 }, token: 'ek-past', expiresAt: 56_000 },
      { body: { value: 'ek-none' }, token: 'ek-none', expiresAt: 56_000 },
      { body: { client_secret: 'ek-string' }, token: 'ek-string', expiresAt: 56_000 },
      { body: { client_secret: { value: 'ek-object', expires_at: 30 } }, token: 'ek-object', expiresAt: 30_000 },
      { body: { client_secret: { value: 'ek-object-long', expires_at: 1_700_000_000_000 } }, token: 'ek-object-long', expiresAt: 61_000 },
      { body: { client_secret: { value: 'ek-object-none' } }, token: 'ek-object-none', expiresAt: 56_000 },
    ] as const
    for (const item of cases) {
      const sample = adapter({ fetch: vi.fn(async () => json(item.body)) })
      const issued = await issue(sample.value)
      expect(issued).toEqual({ kind: 'ephemeral', token: item.token, expiresAt: item.expiresAt })
    }
    const opaque = adapter({ tokenMode: 'api-key' })
    expect(await issue(opaque.value)).toEqual({ kind: 'opaque', token: 'openai-key', expiresAt: 61_000 })
    expect(opaque.fetch).not.toHaveBeenCalled()
  })

  it('rejects missing credentials, HTTP failures, empty responses and aborted issuance', async () => {
    const issue = (value: InterviewRealtimeProviderAdapter, signal = new AbortController().signal) => value.issueClientCredential({
      sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
      providerId: 'openai-realtime', model: 'gpt-realtime-2.1', credentialRef: 'OPENAI_API_KEY', signal,
    })
    await expect(issue(adapter({ resolveCredential: async () => undefined }).value)).rejects.toThrow('credential is not configured')
    await expect(issue(adapter({ fetch: vi.fn(async () => json({ error: 'bad' }, 401)) }).value)).rejects.toThrow('HTTP 401')
    await expect(issue(adapter({ fetch: vi.fn(async () => new Response('not json', { status: 200 })) }).value)).rejects.toThrow()
    await expect(issue(adapter({ fetch: vi.fn(async () => json({})) }).value)).rejects.toThrow('credential response is empty')
    const aborted = new AbortController()
    aborted.abort(new Error('cancelled'))
    await expect(issue(adapter().value, aborted.signal)).rejects.toThrow('cancelled')
  })

  it('connects with model query and subprotocols, sends session.update and accepts audio', async () => {
    const { connection, socket } = await connected()
    expect(socket.calls[0]?.url).toContain('model=gpt-realtime-2.1')
    expect(socket.calls[0]?.protocols).toEqual(['realtime', 'openai-insecure-api-key.ek-secret'])
    const setup = socket.socket.parsed()[0] as { type: string; session: { model: string; audio: unknown } }
    expect(setup).toMatchObject({
      type: 'session.update',
      session: {
        model: 'gpt-realtime-2.1',
        output_modalities: ['audio'],
        audio: {
          input: {
            format: { type: 'audio/pcm', rate: 24_000 }, transcription: { model: 'gpt-4o-transcribe' },
            turn_detection: { type: 'server_vad' },
          },
          output: { format: { type: 'audio/pcm', rate: 24_000 } },
        },
      },
    })
    await connection.sendAudio?.({ data: 'AAAA', mimeType: 'audio/pcm;rate=24000' })
    expect(socket.socket.parsed()[1]).toEqual({ type: 'input_audio_buffer.append', audio: 'AAAA' })
    await connection.disconnect()
    expect(socket.socket.closed).toBe(1)
    expect(() => connection.sendAudio?.({ data: 'x', mimeType: 'audio/pcm' })).toThrow('connection is closed')
    await connection.disconnect()
    expect(socket.socket.closed).toBe(1)
  })

  it('rejects unsupported transports and pre-open socket failures', async () => {
    const { value } = adapter({ webSocketFactory: fakeSocketFactory().factory })
    await expect(value.connect(request({ transport: 'webrtc' }))).rejects.toThrow('websocket transport')
    const socket = fakeSocketFactory()
    const failing = createOpenAIRealtimeAdapter({ resolveCredential: async () => 'key', webSocketFactory: socket.factory })
    const pending = failing.connect(request())
    socket.socket.emit('error')
    await expect(pending).rejects.toThrow('WebSocket failed to connect')
  })

  it('maps server responses, audio, transcripts, barge-in, tools and errors into transport events', async () => {
    const { connection, socket } = await connected()
    const events: InterviewRealtimeTransportEvent[] = []
    const audio: { readonly data: string; readonly mimeType: string }[] = []
    const unsubscribeEvents = connection.onEvent((event) => { events.push(event) })
    const unsubscribeAudio = connection.onAudio?.((chunk) => { audio.push(chunk) })
    expect(unsubscribeAudio).toBeTypeOf('function')
    socket.socket.emit('message', {})
    socket.socket.emit('message', { data: JSON.stringify({ type: 'unknown.event' }) })
    socket.socket.emit('message', { data: JSON.stringify({ type: 5 }) })
    socket.socket.emit('message', { data: '{bad json' })
    expect(events).toEqual([{ type: 'disconnected', reason: 'invalid-server-message' }])

    const second = await connected()
    const secondEvents: InterviewRealtimeTransportEvent[] = []
    const secondAudio: unknown[] = []
    second.connection.onEvent((event) => { secondEvents.push(event) })
    second.connection.onAudio?.((chunk) => { secondAudio.push(chunk) })
    second.socket.socket.emitJson({ type: 'response.done' })
    second.socket.socket.emitJson({ type: 'response.created', response: { id: 'resp-1' } })
    second.socket.socket.emitJson({ type: 'response.output_audio.delta', delta: 'AA==' })
    second.socket.socket.emitJson({ type: 'response.audio.delta', delta: 'BB==' })
    second.socket.socket.emitJson({ type: 'response.output_audio.delta', delta: '' })
    second.socket.socket.emitJson({ type: 'response.output_audio_transcript.delta', delta: 'Hello ' })
    second.socket.socket.emitJson({ type: 'response.audio_transcript.delta', delta: 'there' })
    second.socket.socket.emitJson({ type: 'response.audio_transcript.delta' })
    second.socket.socket.emitJson({ type: 'response.output_audio_transcript.done' })
    second.socket.socket.emitJson({ type: 'response.audio_transcript.done', transcript: 'Finished' })
    second.socket.socket.emitJson({ type: 'conversation.item.input_audio_transcription.completed', transcript: 'Candidate said' })
    second.socket.socket.emitJson({ type: 'conversation.item.input_audio_transcription.completed', transcript: '' })
    second.socket.socket.emitJson({ type: 'input_audio_buffer.speech_started' })
    second.socket.socket.emitJson({ type: 'response.function_call_arguments.done', call_id: 'call-1', name: 'score' })
    second.socket.socket.emitJson({ type: 'response.function_call_arguments.done' })
    second.socket.socket.emitJson({ type: 'response.done' })
    expect(secondAudio).toEqual([
      { data: 'AA==', mimeType: 'audio/pcm;rate=24000' },
      { data: 'BB==', mimeType: 'audio/pcm;rate=24000' },
    ])
    expect(secondEvents).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'response_started', responseId: 'resp-1' }),
      expect.objectContaining({ type: 'transcript', role: 'interviewer', text: 'Hello there', final: true }),
      expect.objectContaining({ type: 'transcript', role: 'interviewer', text: 'Finished', final: true }),
      expect.objectContaining({ type: 'transcript', role: 'candidate', text: 'Candidate said', final: true }),
      expect.objectContaining({ type: 'turn_started', role: 'candidate' }),
      expect.objectContaining({ type: 'function_call', callId: 'call-1', name: 'score' }),
      expect.objectContaining({ type: 'response_completed', responseId: 'resp-1' }),
    ]))
    // response.created without an id falls back to a generated response id.
    second.socket.socket.emitJson({ type: 'response.created' })
    second.socket.socket.emitJson({ type: 'response.done' })
    expect(secondEvents.filter(event => event.type === 'response_started').length).toBeGreaterThanOrEqual(2)
    // Transcript done with empty text emits nothing.
    second.socket.socket.emitJson({ type: 'response.output_audio_transcript.done', transcript: '' })
    expect(secondEvents.filter(event => event.type === 'transcript' && event.role === 'interviewer')).toHaveLength(2)

    // Playback stop cancels an active response and is safe when idle.
    second.socket.socket.sent.length = 0
    second.socket.socket.emitJson({ type: 'response.created', response_id: 'resp-2' })
    await second.connection.playback.stop()
    await second.connection.playback.stop()
    expect(second.socket.socket.parsed()).toEqual([expect.objectContaining({ type: 'response.cancel', response_id: 'resp-2' })])

    // Error event disconnects; socket close reports disconnection once.
    second.socket.socket.emitJson({ type: 'error', error: { code: 'bad' } })
    second.socket.socket.emitJson({ type: 'error' })
    second.socket.socket.emit('close')
    expect(secondEvents.filter(event => event.type === 'disconnected')).toEqual([
      expect.objectContaining({ reason: 'provider-error' }),
    ])

    const third = await connected()
    const thirdEvents: InterviewRealtimeTransportEvent[] = []
    third.connection.onEvent((event) => { thirdEvents.push(event) })
    third.socket.socket.emit('close')
    third.socket.socket.emit('close')
    expect(thirdEvents.filter(event => event.type === 'disconnected')).toHaveLength(1)
    const fourth = await connected()
    const fourthEvents: InterviewRealtimeTransportEvent[] = []
    fourth.connection.onEvent((event) => { fourthEvents.push(event) })
    fourth.socket.socket.emit('error')
    expect(fourthEvents).toEqual([{ type: 'disconnected', reason: 'socket-error' }])
    await fourth.connection.disconnect()
    await second.connection.disconnect()
    await third.connection.disconnect()
    await connection.disconnect()
    second.socket.socket.emit('close')
    second.socket.socket.emit('error')
    fourth.socket.socket.emit('close')
    fourth.socket.socket.emit('error')
    unsubscribeEvents()
    unsubscribeAudio?.()
  })
})

it('uses global fetch and default options when no transport doubles are supplied', async () => {
  const fetch = vi.fn(async () => json({ value: 'ek-global', expires_at: 30 }))
  vi.stubGlobal('fetch', fetch)
  try {
    const value = createOpenAIRealtimeAdapter({ resolveCredential: async () => 'key' })
    const issued = await value.issueClientCredential({
      sessionId: brandString<RealtimeSessionId>('s'), practiceId: brandString<PracticeId>('p'),
      providerId: 'openai-realtime', model: 'gpt-realtime-2.1-mini', credentialRef: 'OPENAI_API_KEY',
      signal: new AbortController().signal,
    })
    expect(issued.token).toBe('ek-global')
    expect(fetch).toHaveBeenCalledTimes(1)
  } finally {
    vi.unstubAllGlobals()
  }
})

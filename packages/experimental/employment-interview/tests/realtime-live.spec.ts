/** Environment-gated live realtime checks; skipped without explicit opt-in and provider keys. */
import { describe, expect, it } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { PracticeId } from '../src/practice.ts'
import { createGeminiLiveAdapter } from '../src/realtime-gemini.ts'
import { createOpenAIRealtimeAdapter } from '../src/realtime-openai.ts'
import type { RealtimeSessionId } from '../src/realtime.ts'

const live = process.env.DSH_EMPLOYMENT_LIVE === '1'
const geminiKey = process.env.GEMINI_API_KEY
const openAIKey = process.env.OPENAI_API_KEY

const credentialRequest = (providerId: string, model: string, credentialRef: string) => ({
  sessionId: brandString<RealtimeSessionId>('live-session'),
  practiceId: brandString<PracticeId>('live-practice'),
  providerId,
  model,
  credentialRef,
  signal: new AbortController().signal,
})

describe.skipIf(!live || geminiKey === undefined)('live Gemini Live credential issuance', () => {
  it('issues a short-lived auth token with the configured key', async () => {
    const adapter = createGeminiLiveAdapter({
      resolveCredential: async () => geminiKey ?? '',
      models: [process.env.GEMINI_LIVE_MODEL ?? 'gemini-2.5-flash-native-audio-preview-09-2025'],
    })
    const credential = await adapter.issueClientCredential(credentialRequest(
      'gemini-live', process.env.GEMINI_LIVE_MODEL ?? 'gemini-2.5-flash-native-audio-preview-09-2025', 'GEMINI_API_KEY',
    ))
    expect(credential.kind).toBe('ephemeral')
    expect(credential.token.length).toBeGreaterThan(0)
  })
})

describe.skipIf(!live || openAIKey === undefined)('live OpenAI Realtime credential issuance', () => {
  it('issues a short-lived client secret with the configured key', async () => {
    const adapter = createOpenAIRealtimeAdapter({
      resolveCredential: async () => openAIKey ?? '',
      models: [process.env.OPENAI_REALTIME_MODEL ?? 'gpt-realtime-2.1'],
    })
    const credential = await adapter.issueClientCredential(credentialRequest(
      'openai-realtime', process.env.OPENAI_REALTIME_MODEL ?? 'gpt-realtime-2.1', 'OPENAI_API_KEY',
    ))
    expect(credential.kind).toBe('ephemeral')
    expect(credential.token.length).toBeGreaterThan(0)
  })
})

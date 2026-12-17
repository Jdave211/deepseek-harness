/** Live semantic judge adapter: structured decisions, budgets, timeout and context wiring. */
import { Context } from '@deepseek-ai/cordis'
import { readFileSync } from 'node:fs'
import { describe, expect, it, vi } from 'vitest'
import type { EvalJudgeRequest, EvalJudgeSettings } from '../src/judge.ts'
import type { EvalCase } from '../src/judge.ts'
import type { EvalModelIdentity } from '../src/manifest.ts'
import {
  createContextLlmEvalJudge, LlmEvalJudge, type EvalJudgeCompletion, type EvalJudgeCompletionRequest,
  type EvalJudgeTransport,
} from '../src/judge-live.ts'

const model: EvalModelIdentity = { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }

interface FakeChunk {
  readonly type: string
  readonly text?: string
  readonly block?: unknown
  readonly usage?: unknown
  readonly reason?: unknown
}
type StreamItem = FakeChunk | null | string
interface StreamCallArg {
  readonly provider: string
  readonly model: string
  readonly maxTokens: number
  readonly messages: readonly { readonly content: readonly { readonly text: string }[] }[]
}
type StreamMock = ReturnType<typeof vi.fn<(options: StreamCallArg) => AsyncIterable<StreamItem>>>

function fixtureCases(): EvalCase[] {
  return JSON.parse(readFileSync(new URL('../fixtures/baseline-cases.json', import.meta.url), 'utf8')) as EvalCase[]
}

function request(overrides: Partial<EvalJudgeRequest> = {}): EvalJudgeRequest {
  const first = fixtureCases()[0]
  if (first === undefined) throw new Error('fixture missing')
  return {
    caseId: first.id, suite: first.suite, criterion: first.semantic?.criterion ?? 'criterion',
    rubricVersion: first.semantic?.rubricVersion ?? 'semantic-v1', model, evidence: first.evidence,
    ...overrides,
  }
}

const settings: EvalJudgeSettings = {
  enabled: true, providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0',
  credentialRef: 'EVAL_JUDGE_API_KEY', rubricVersion: 'semantic-v1',
}

function transportReturning(response: EvalJudgeCompletion | (() => Promise<EvalJudgeCompletion>)): {
  readonly transport: EvalJudgeTransport
  readonly calls: EvalJudgeCompletionRequest[]
} {
  const calls: EvalJudgeCompletionRequest[] = []
  return {
    calls,
    transport: {
      async complete(input) {
        calls.push(input)
        return typeof response === 'function' ? await response() : response
      },
    },
  }
}

const passText = JSON.stringify({ verdict: 'pass', rationale: 'Grounded in evidence.', evidenceRefs: ['apply:apply-baseline'] })

function judge(overrides: Partial<ConstructorParameters<typeof LlmEvalJudge>[0]> = {}) {
  const transport = transportReturning({ text: passText, usage: { inputTokens: 100, outputTokens: 50 } })
  const resolveCredential = vi.fn(async () => 'judge-secret')
  const value = new LlmEvalJudge({
    settings,
    resolveCredential,
    transport: overrides.transport ?? transport.transport,
    now: () => 1_000,
    ...overrides,
  })
  return { value, transport, resolveCredential }
}

describe('LlmEvalJudge', () => {
  it('validates structured judge output and passes prompts, credential and model route', async () => {
    const { value, transport, resolveCredential } = judge()
    const result = await value.judge(request())
    expect(result).toEqual({
      verdict: 'pass', rationale: 'Grounded in evidence.', evidenceRefs: ['apply:apply-baseline'],
      model, rubricVersion: 'semantic-v1', judgeId: 'mock/judge-model@1.0.0',
    })
    const call = transport.calls[0]
    expect(call).toMatchObject({
      model, credentialRef: 'EVAL_JUDGE_API_KEY', credential: 'judge-secret', maxOutputTokens: 1_200,
    })
    expect(call?.system).toContain('strict Career Harness evaluation judge')
    expect(call?.user).toContain('"caseId":"apply-baseline"')
    expect(call?.signal).toBeInstanceOf(AbortSignal)
    expect(resolveCredential).toHaveBeenCalledWith('EVAL_JUDGE_API_KEY', expect.any(AbortSignal))
    expect(value.stats).toEqual({ calls: 1, spentUSD: 0 })
  })

  it('accepts fenced JSON and rejects disabled or invalid constructor options', async () => {
    const fenced = transportReturning({ text: '```json\n' + passText + '\n```' })
    const value = new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport })
    expect((await value.judge(request())).verdict).toBe('pass')
    expect(() => new LlmEvalJudge({ settings: { ...settings, enabled: false }, resolveCredential: async () => 'key', transport: fenced.transport }))
      .toThrow('semantic judge is disabled: judge-disabled')
    expect(() => new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport, timeoutMs: 0 }))
      .toThrow('timeoutMs must be a positive integer')
    expect(() => new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport, maxOutputTokens: 1.5 }))
      .toThrow('maxOutputTokens must be a positive integer')
    expect(() => new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport, maxCalls: -1 }))
      .toThrow('maxCalls must be a positive integer')
    expect(() => new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport, maxSpendUSD: 0 }))
      .toThrow('maxSpendUSD must be a positive finite number')
    expect(() => new LlmEvalJudge({ settings, resolveCredential: async () => 'key', transport: fenced.transport, maxSpendUSD: 1 }))
      .toThrow('usdPerInputMillion must be a non-negative finite number')
    expect(() => new LlmEvalJudge({
      settings, resolveCredential: async () => 'key', transport: fenced.transport,
      maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: -1,
    })).toThrow('usdPerOutputMillion must be a non-negative finite number')
  })

  it('rejects evidence above the prompt bound', async () => {
    const outbound = fixtureCases().find(evalCase => evalCase.suite === 'outbound')
    if (outbound === undefined || outbound.suite !== 'outbound') throw new Error('outbound fixture missing')
    const { value, transport } = judge()
    await expect(value.judge(request({
      caseId: outbound.id, suite: outbound.suite, evidence: { ...outbound.evidence, body: 'x'.repeat(200_001) },
    }))).rejects.toThrow('evidence exceeds the prompt bound')
    expect(transport.calls).toHaveLength(0)
  })

  it('rejects rubric and model mismatches before calling the transport', async () => {
    const { value, transport } = judge()
    await expect(value.judge(request({ rubricVersion: 'other' }))).rejects.toThrow('rubricVersion does not match')
    await expect(value.judge(request({ model: { ...model, providerId: 'other' } }))).rejects.toThrow('model does not match')
    await expect(value.judge(request({ model: { ...model, modelId: 'other' } }))).rejects.toThrow('model does not match')
    await expect(value.judge(request({ model: { ...model, modelVersion: '2' } }))).rejects.toThrow('model does not match')
    expect(transport.calls).toHaveLength(0)
  })

  it('fails closed on missing credentials, transport errors, invalid JSON, schemas and decisions', async () => {
    const missing = judge({ resolveCredential: async () => undefined })
    await expect(missing.value.judge(request())).rejects.toThrow('credential is not configured')
    const blank = judge({ resolveCredential: async () => '  ' })
    await expect(blank.value.judge(request())).rejects.toThrow('credential is not configured')
    const rejected = judge({ transport: transportReturning(async () => { throw new Error('provider down') }).transport })
    await expect(rejected.value.judge(request())).rejects.toThrow('provider down')
    for (const [text, message] of [
      ['not json', 'not valid JSON'],
      ['```json\nnot json\n```', 'not valid JSON'],
      [JSON.stringify({ verdict: 'pass', rationale: 'ok', evidenceRefs: ['e'], extra: 1 }), 'invalid'],
      [JSON.stringify({ verdict: 'maybe', rationale: 'ok', evidenceRefs: ['e'] }), 'invalid'],
      [JSON.stringify({ verdict: 'pass', rationale: '', evidenceRefs: ['e'] }), 'invalid judge decision: rationale is required'],
      [JSON.stringify({ verdict: 'pass', rationale: 'ok', evidenceRefs: [] }), 'invalid judge decision: evidenceRefs must name retained evidence'],
      [JSON.stringify({ verdict: 'pass', rationale: 'ok', evidenceRefs: [' '] }), 'invalid judge decision: evidenceRefs must name retained evidence'],
    ] as const) {
      const { value } = judge({ transport: transportReturning({ text }).transport })
      await expect(value.judge(request())).rejects.toThrow(message)
    }
  })

  it('enforces call, spend and usage budgets and timeout bounds', async () => {
    const limited = judge({ maxCalls: 1 })
    await limited.value.judge(request())
    await expect(limited.value.judge(request())).rejects.toThrow('judge call budget exhausted')
    expect(limited.value.stats.calls).toBe(1)

    const spend = judge({ maxSpendUSD: 1, usdPerInputMillion: 1_000_000, usdPerOutputMillion: 0 })
    await expect(spend.value.judge(request())).rejects.toThrow('judge spend budget exceeded')
    expect(spend.value.stats.spentUSD).toBeGreaterThan(1)
    await expect(spend.value.judge(request())).rejects.toThrow('judge spend budget exhausted')

    const within = judge({ maxSpendUSD: 1, usdPerInputMillion: 1_000, usdPerOutputMillion: 1_000 })
    await expect(within.value.judge(request())).resolves.toMatchObject({ verdict: 'pass' })
    expect(within.value.stats.spentUSD).toBeGreaterThan(0)

    const noUsage = judge({
      maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: 1,
      transport: transportReturning({ text: passText }).transport,
    })
    await expect(noUsage.value.judge(request())).rejects.toThrow('judge usage is required')
    const badUsage = judge({
      maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: 1,
      transport: transportReturning({ text: passText, usage: { inputTokens: 1.5, outputTokens: 1 } }).transport,
    })
    await expect(badUsage.value.judge(request())).rejects.toThrow('non-negative integer token counts')
    const badClock = judge({ maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: 1, now: () => Number.NaN })
    await expect(badClock.value.judge(request())).rejects.toThrow('clock returned an invalid time')

    const slow = judge({
      timeoutMs: 10,
      transport: transportReturning(() => new Promise<EvalJudgeCompletion>(() => undefined)).transport,
    })
    await expect(slow.value.judge(request())).rejects.toThrow('timed out')

    const defaultNow = new LlmEvalJudge({
      settings, resolveCredential: async () => 'key',
      transport: transportReturning({ text: passText, usage: { inputTokens: 0, outputTokens: 0 } }).transport,
      maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: 1,
    })
    await expect(defaultNow.judge(request())).resolves.toMatchObject({ verdict: 'pass' })
    expect(defaultNow.stats.spentUSD).toBe(0)
  })
})

describe('createContextLlmEvalJudge', () => {

  function contextWith(options: {
    readonly chunks?: readonly StreamItem[]
    readonly credential?: unknown
    readonly streamError?: Error
    readonly llm?: boolean
    readonly credentials?: boolean
    readonly onStream?: (stream: StreamMock) => void
  }) {
    const ctx = new Context()
    if (options.credentials !== false) {
      ctx.provide('credentials', {
        resolve: vi.fn(async () => options.credential),
      })
    }
    if (options.llm !== false) {
      const stream = vi.fn<(options: StreamCallArg) => AsyncIterable<StreamItem>>(async function* () {
        if (options.streamError !== undefined) throw options.streamError
        for (const chunk of options.chunks ?? []) yield chunk
      })
      options.onStream?.(stream)
      ctx.provide('llm', { stream })
    }
    return ctx
  }

  const goodChunks: readonly StreamItem[] = [
    { type: 'text-delta', text: passText },
    { type: 'block-end', block: { type: 'text', text: '' } },
    { type: 'usage', usage: { inputTokens: 10, outputTokens: 5 } },
    { type: 'finish', reason: { kind: 'stop' } },
  ]

  it('streams a judge decision over ctx.llm using the resolved credential reference', async () => {
    let stream: StreamMock | undefined
    const ctx = contextWith({
      chunks: goodChunks, credential: { value: 'context-secret' },
      onStream: (created) => { stream = created },
    })
    const value = createContextLlmEvalJudge(ctx, settings, {
      timeoutMs: 5_000, maxOutputTokens: 500, maxCalls: 2,
      maxSpendUSD: 1, usdPerInputMillion: 1, usdPerOutputMillion: 1, now: () => 1_000,
    })
    const decision = await value.judge(request())
    expect(decision).toMatchObject({ verdict: 'pass', judgeId: 'mock/judge-model@1.0.0' })
    expect(value.stats.spentUSD).toBeGreaterThan(0)
    const callArg = stream?.mock.calls[0]?.[0]
    expect(callArg).toMatchObject({ provider: 'mock', model: 'judge-model', maxTokens: 500 })
    expect(callArg?.messages[0]?.content[0]?.text).toContain('"caseId":"apply-baseline"')
    await ctx.fiber.dispose()
    // Options omitted path also constructs cleanly without spend tracking.
    const simpleCtx = contextWith({ chunks: goodChunks, credential: { value: 'context-secret' } })
    const simple = createContextLlmEvalJudge(simpleCtx, settings)
    expect((await simple.judge(request())).verdict).toBe('pass')
    await simpleCtx.fiber.dispose()
  })

  it('requires credential and llm services and rejects missing credential values', async () => {
    const noCredentials = contextWith({ chunks: goodChunks, credentials: false })
    const value = createContextLlmEvalJudge(noCredentials, settings)
    await expect(value.judge(request())).rejects.toThrow('requires the credentials service')
    await noCredentials.fiber.dispose()

    const noLlm = contextWith({ chunks: goodChunks, llm: false, credential: { value: 'secret' } })
    expect(() => createContextLlmEvalJudge(noLlm, settings)).toThrow('requires the llm service')
    await noLlm.fiber.dispose()

    const missingValue = contextWith({ chunks: goodChunks, credential: {} })
    const missingJudge = createContextLlmEvalJudge(missingValue, settings)
    await expect(missingJudge.judge(request())).rejects.toThrow('credential is not configured')
    await missingValue.fiber.dispose()
  })

  it('handles clean text blocks, absent usage, stream errors, finish failures and empty output', async () => {
    const blockCtx = contextWith({
      chunks: [
        null,
        'ignored',
        { type: 'not-a-chunk' },
        { type: 'block-end', block: { type: 'text', text: passText } },
        { type: 'usage', usage: { inputTokens: 'bad', outputTokens: 1 } },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      credential: { value: 'secret' },
    })
    const blockJudge = createContextLlmEvalJudge(blockCtx, settings)
    expect((await blockJudge.judge(request())).verdict).toBe('pass')
    await blockCtx.fiber.dispose()

    const ignoredUsage = createContextLlmEvalJudge(contextWith({
      chunks: [
        { type: 'usage' },
        { type: 'usage', usage: null },
        { type: 'text-delta', text: passText },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      credential: { value: 'secret' },
    }), settings)
    expect((await ignoredUsage.judge(request())).verdict).toBe('pass')

    const failing = createContextLlmEvalJudge(contextWith({
      chunks: [], credential: { value: 'secret' }, streamError: new Error('network'),
    }), settings)
    await expect(failing.judge(request())).rejects.toThrow('network')

    for (const reason of [
      { kind: 'error', failure: { message: 'bad request' } },
      { kind: 'aborted' },
    ]) {
      const failed = createContextLlmEvalJudge(contextWith({
        chunks: [{ type: 'finish', reason }], credential: { value: 'secret' },
      }), settings)
      await expect(failed.judge(request())).rejects.toThrow(`finished with ${reason.kind}`)
    }

    const empty = createContextLlmEvalJudge(contextWith({
      chunks: [{ type: 'text-delta', text: '  ' }], credential: { value: 'secret' },
    }), settings)
    await expect(empty.judge(request())).rejects.toThrow('returned no decision text')

    const weirdBlock = createContextLlmEvalJudge(contextWith({
      chunks: [
        { type: 'block-end', block: { type: 'image' } },
        { type: 'block-end' },
        { type: 'finish', reason: { kind: 'stop' } },
      ],
      credential: { value: 'secret' },
    }), settings)
    await expect(weirdBlock.judge(request())).rejects.toThrow('returned no decision text')
  })
})

/**
 * Live semantic judge adapter with explicit model/rubric settings, opaque
 * credential resolution, timeout and call/spend bounds, and strict structured
 * decision validation. Invalid or failed judge output fails closed so it can
 * never override deterministic hard checks.
 * @module @deepseek-ai/dsh-employment-evals/judge-live
 */

import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'
import type { EvalJudge, EvalJudgeDecision, EvalJudgeRequest, EvalJudgeSettings } from './judge.ts'
import type { EvalModelIdentity } from './manifest.ts'
import { resolveJudgeSettings, validateJudgeDecision } from './judge.ts'

/** One completion request handed to a judge transport. */
export interface EvalJudgeCompletionRequest {
  readonly system: string
  readonly user: string
  readonly model: EvalModelIdentity
  readonly credentialRef: string
  /** Resolved credential value; transports must never log or persist it. */
  readonly credential: string
  readonly signal: AbortSignal
  readonly maxOutputTokens: number
}

/** Token usage reported by a judge transport when available. */
export interface EvalJudgeUsage {
  readonly inputTokens: number
  readonly outputTokens: number
}

/** Judge transport response. */
export interface EvalJudgeCompletion {
  readonly text: string
  readonly usage?: EvalJudgeUsage | undefined
}

/** Swappable completion boundary implemented by an LLM route or test double. */
export interface EvalJudgeTransport {
  complete(request: EvalJudgeCompletionRequest): Promise<EvalJudgeCompletion>
}

/** Bounded live judge configuration. */
export interface LlmEvalJudgeOptions {
  /** Explicit judge settings; disabled settings fail loud at construction. */
  readonly settings: EvalJudgeSettings
  /** Resolve the opaque credential reference per judge call. */
  readonly resolveCredential: (credentialRef: string, signal: AbortSignal) => Promise<string | undefined>
  readonly transport: EvalJudgeTransport
  /** Per-call timeout in milliseconds. */
  readonly timeoutMs?: number | undefined
  /** Structured response token bound. */
  readonly maxOutputTokens?: number | undefined
  /** Maximum judge calls accepted by this instance. */
  readonly maxCalls?: number | undefined
  /** Optional spend cap in USD; requires both token rates and reported usage. */
  readonly maxSpendUSD?: number | undefined
  readonly usdPerInputMillion?: number | undefined
  readonly usdPerOutputMillion?: number | undefined
  readonly now?: (() => number) | undefined
}

/** Options for creating a judge over a Cordis Context carrying `ctx.llm` and `ctx.credentials`. */
export interface ContextLlmEvalJudgeOptions {
  readonly timeoutMs?: number | undefined
  readonly maxOutputTokens?: number | undefined
  readonly maxCalls?: number | undefined
  readonly maxSpendUSD?: number | undefined
  readonly usdPerInputMillion?: number | undefined
  readonly usdPerOutputMillion?: number | undefined
  readonly now?: (() => number) | undefined
}

const DecisionSchema = z.object({
  verdict: z.enum(['pass', 'fail', 'uncertain']),
  rationale: z.string().max(4_000),
  evidenceRefs: z.array(z.string().max(500)).max(100),
}).strict()

const MAX_PROMPT_EVIDENCE_CHARS = 200_000
const DEFAULT_TIMEOUT_MS = 60_000
const DEFAULT_MAX_OUTPUT_TOKENS = 1_200
const DEFAULT_MAX_CALLS = 100

const JUDGE_SYSTEM_PROMPT = [
  'You are a strict Career Harness evaluation judge.',
  'Evaluate only the supplied criterion against the supplied structured evidence.',
  'Return one JSON object with keys: verdict ("pass" | "fail" | "uncertain"), rationale, evidenceRefs.',
  'evidenceRefs must name at least one supplied case/evidence identifier; never invent evidence.',
  'Do not override deterministic hard checks or infer real hiring outcomes.',
].join(' ')

function positiveInteger(value: number | undefined, fallback: number, name: string): number {
  const resolved = value ?? fallback
  if (!Number.isInteger(resolved) || resolved <= 0) throw new Error(`${name} must be a positive integer`)
  return resolved
}

function positiveRate(value: number | undefined, name: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) throw new Error(`${name} must be a non-negative finite number`)
  return value
}

function judgeIdFor(model: EvalModelIdentity): string {
  return `${model.providerId}/${model.modelId}@${model.modelVersion}`
}

function buildUserPrompt(request: EvalJudgeRequest): string {
  const evidence = JSON.stringify(request.evidence)
  if (evidence.length > MAX_PROMPT_EVIDENCE_CHARS) throw new Error('judge evidence exceeds the prompt bound')
  return JSON.stringify({
    caseId: request.caseId,
    suite: request.suite,
    criterion: request.criterion,
    rubricVersion: request.rubricVersion,
    model: request.model,
    evidenceIdentifier: `${request.suite}:${request.caseId}`,
    evidence: request.evidence,
  })
}

function parseDecisionText(text: string, request: EvalJudgeRequest, model: EvalModelIdentity): EvalJudgeDecision {
  const trimmed = text.trim()
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/iu.exec(trimmed)
  const payload = fenced?.[1] ?? trimmed
  let decoded: unknown
  try {
    decoded = JSON.parse(payload)
  } catch (_invalidJson) {
    throw new Error('judge response is not valid JSON')
  }
  let parsed: z.infer<typeof DecisionSchema>
  try {
    parsed = DecisionSchema.parse(decoded)
  } catch (error: unknown) {
    throw new Error(`invalid judge decision: ${String(error)}`)
  }
  const decision: EvalJudgeDecision = {
    verdict: parsed.verdict,
    rationale: parsed.rationale,
    evidenceRefs: [...parsed.evidenceRefs],
    model,
    rubricVersion: request.rubricVersion,
    judgeId: judgeIdFor(model),
  }
  const problems = validateJudgeDecision(decision, request)
  if (problems.length > 0) throw new Error(`invalid judge decision: ${problems.join('; ')}`)
  return decision
}

/**
 * Live semantic judge bounded by explicit settings, timeout, call count and
 * optional spend cap. Every failure rejects; the suite evaluator records a
 * failed semantic result and never lets it override a failed hard check.
 */
export class LlmEvalJudge implements EvalJudge {
  private readonly resolved: Extract<ReturnType<typeof resolveJudgeSettings>, { readonly enabled: true }>
  private readonly resolveCredential: LlmEvalJudgeOptions['resolveCredential']
  private readonly transport: EvalJudgeTransport
  private readonly timeoutMs: number
  private readonly maxOutputTokens: number
  private readonly maxCalls: number
  private readonly spendBudget: {
    readonly maxSpendUSD: number
    readonly inputRate: number
    readonly outputRate: number
  } | undefined
  private readonly now: () => number
  private calls = 0
  private spentUSD = 0

  /** @param options - explicit judge settings, credential resolver, transport and bounds. */
  constructor(options: LlmEvalJudgeOptions) {
    const resolved = resolveJudgeSettings(options.settings)
    if (!resolved.enabled) throw new Error(`semantic judge is disabled: ${resolved.reason}`)
    this.resolved = resolved
    this.resolveCredential = options.resolveCredential
    this.transport = options.transport
    this.timeoutMs = positiveInteger(options.timeoutMs, DEFAULT_TIMEOUT_MS, 'judge timeoutMs')
    this.maxOutputTokens = positiveInteger(options.maxOutputTokens, DEFAULT_MAX_OUTPUT_TOKENS, 'judge maxOutputTokens')
    this.maxCalls = positiveInteger(options.maxCalls, DEFAULT_MAX_CALLS, 'judge maxCalls')
    this.now = options.now ?? (() => Date.now())
    if (options.maxSpendUSD !== undefined) {
      if (!Number.isFinite(options.maxSpendUSD) || options.maxSpendUSD <= 0) {
        throw new Error('judge maxSpendUSD must be a positive finite number')
      }
      this.spendBudget = {
        maxSpendUSD: options.maxSpendUSD,
        inputRate: positiveRate(options.usdPerInputMillion, 'judge usdPerInputMillion'),
        outputRate: positiveRate(options.usdPerOutputMillion, 'judge usdPerOutputMillion'),
      }
    }
  }

  /** Calls made and estimated spend observed by this judge instance. */
  get stats(): { readonly calls: number; readonly spentUSD: number } {
    return { calls: this.calls, spentUSD: this.spentUSD }
  }

  /**
   * Judge one semantic criterion. Rejects on disabled/mismatched settings,
   * missing credentials, exhausted budgets, transport failure, timeout, invalid
   * JSON or an invalid decision; never mutates deterministic check results.
   * @param request - case, criterion, rubric, model and structured evidence.
   * @returns validated versioned judge decision.
   */
  async judge(request: EvalJudgeRequest): Promise<EvalJudgeDecision> {
    if (request.rubricVersion !== this.resolved.rubricVersion) {
      throw new Error('judge request rubricVersion does not match configured rubricVersion')
    }
    if (request.model.providerId !== this.resolved.model.providerId
      || request.model.modelId !== this.resolved.model.modelId
      || request.model.modelVersion !== this.resolved.model.modelVersion) {
      throw new Error('judge request model does not match configured model')
    }
    if (this.calls >= this.maxCalls) throw new Error('judge call budget exhausted')
    if (this.spendBudget !== undefined && this.spentUSD >= this.spendBudget.maxSpendUSD) throw new Error('judge spend budget exhausted')
    const user = buildUserPrompt(request)
    const controller = new AbortController()
    const timer = setTimeout(() => { controller.abort(new Error(`judge timed out after ${String(this.timeoutMs)}ms`)) }, this.timeoutMs)
    this.calls += 1
    try {
      const credential = await this.resolveCredential(this.resolved.credentialRef, controller.signal)
      controller.signal.throwIfAborted()
      if (credential === undefined || credential.trim() === '') throw new Error('judge credential is not configured')
      const completion = await Promise.race([
        this.transport.complete({
          system: JUDGE_SYSTEM_PROMPT,
          user,
          model: this.resolved.model,
          credentialRef: this.resolved.credentialRef,
          credential,
          signal: controller.signal,
          maxOutputTokens: this.maxOutputTokens,
        }),
        new Promise<never>((_resolve, reject) => {
          controller.signal.addEventListener('abort', () => { reject(new Error('judge timed out')) }, { once: true })
        }),
      ])
      this.charge(completion.usage)
      return parseDecisionText(completion.text, request, this.resolved.model)
    } finally {
      clearTimeout(timer)
    }
  }

  private charge(usage: EvalJudgeUsage | undefined): void {
    const budget = this.spendBudget
    if (budget === undefined) return
    if (usage === undefined) throw new Error('judge usage is required for spend accounting')
    if (!Number.isInteger(usage.inputTokens) || usage.inputTokens < 0
      || !Number.isInteger(usage.outputTokens) || usage.outputTokens < 0) {
      throw new Error('judge usage must contain non-negative integer token counts')
    }
    const cost = (usage.inputTokens * budget.inputRate + usage.outputTokens * budget.outputRate) / 1_000_000
    this.spentUSD += cost
    if (this.spentUSD > budget.maxSpendUSD) throw new Error('judge spend budget exceeded')
    if (!Number.isFinite(this.now())) throw new Error('judge clock returned an invalid time')
  }
}

interface ShapeRecord {
  readonly [key: string]: unknown
}

function asRecord(value: unknown): ShapeRecord | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  return value as ShapeRecord
}

function resolveContextCredential(ctx: Context, ref: string, signal: AbortSignal): Promise<string | undefined> {
  const raw: unknown = ctx.get('credentials')
  const store = asRecord(raw)
  const resolve = store?.resolve
  if (typeof resolve !== 'function') {
    return Promise.reject(new Error('semantic judge requires the credentials service'))
  }
  signal.throwIfAborted()
  const call = resolve as (reference: string) => Promise<{ readonly value?: string } | undefined>
  return call.call(store, ref).then((result) => {
    signal.throwIfAborted()
    return typeof result?.value === 'string' ? result.value : undefined
  })
}

function createContextTransport(ctx: Context): EvalJudgeTransport {
  const raw: unknown = ctx.get('llm')
  const runtime = asRecord(raw)
  const stream = runtime?.stream
  if (typeof stream !== 'function') throw new Error('semantic judge requires the llm service')
  const call = stream as (options: {
    readonly provider: string
    readonly model: string
    readonly system: string
    readonly messages: readonly { readonly role: 'user'; readonly content: readonly { readonly type: 'text'; readonly text: string }[] }[]
    readonly maxTokens: number
    readonly signal: AbortSignal
  }) => AsyncIterable<unknown>
  return {
    async complete(request): Promise<EvalJudgeCompletion> {
      const iterable = call.call(runtime, {
        provider: request.model.providerId,
        model: request.model.modelId,
        system: request.system,
        messages: [{ role: 'user', content: [{ type: 'text', text: request.user }] }],
        maxTokens: request.maxOutputTokens,
        signal: request.signal,
      })
      let text = ''
      let usage: EvalJudgeUsage | undefined
      for await (const rawChunk of iterable) {
        const chunk = asRecord(rawChunk)
        if (chunk === undefined) continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') text += chunk.text
        if (chunk.type === 'block-end') {
          const block = asRecord(chunk.block)
          if (block?.type === 'text' && typeof block.text === 'string') text += block.text
        }
        if (chunk.type === 'usage') {
          const reported = asRecord(chunk.usage)
          if (reported !== undefined && typeof reported.inputTokens === 'number' && typeof reported.outputTokens === 'number') {
            usage = { inputTokens: reported.inputTokens, outputTokens: reported.outputTokens }
          }
        }
        if (chunk.type === 'finish') {
          const reason = asRecord(chunk.reason)
          if (reason?.kind === 'error' || reason?.kind === 'aborted') {
            const failure = asRecord(reason.failure)
            throw new Error(`judge model call finished with ${reason.kind}: ${typeof failure?.message === 'string' ? failure.message : 'unknown failure'}`)
          }
        }
      }
      if (text.trim() === '') throw new Error('judge model returned no decision text')
      return { text, ...usage === undefined ? {} : { usage } }
    },
  }
}

/**
 * Create a live judge bound to the Host `ctx.credentials` and `ctx.llm`
 * services. The opaque credential reference is resolved before every call and
 * the configured provider/model route streams the structured verdict.
 * @param ctx - Cordis context carrying credentials and llm services.
 * @param settings - explicit enabled judge settings and credential reference.
 * @param options - timeout, output token, call and spend bounds.
 * @returns configured live judge.
 */
export function createContextLlmEvalJudge(
  ctx: Context,
  settings: EvalJudgeSettings,
  options: ContextLlmEvalJudgeOptions = {},
): LlmEvalJudge {
  const transport = createContextTransport(ctx)
  return new LlmEvalJudge({
    settings,
    transport,
    resolveCredential: (reference, signal) => resolveContextCredential(ctx, reference, signal),
    ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs },
    ...options.maxOutputTokens === undefined ? {} : { maxOutputTokens: options.maxOutputTokens },
    ...options.maxCalls === undefined ? {} : { maxCalls: options.maxCalls },
    ...options.maxSpendUSD === undefined ? {} : { maxSpendUSD: options.maxSpendUSD },
    ...options.usdPerInputMillion === undefined ? {} : { usdPerInputMillion: options.usdPerInputMillion },
    ...options.usdPerOutputMillion === undefined ? {} : { usdPerOutputMillion: options.usdPerOutputMillion },
    ...options.now === undefined ? {} : { now: options.now },
  })
}

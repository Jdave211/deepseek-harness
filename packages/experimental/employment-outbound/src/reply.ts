/** Deterministic reply rules and the optional versioned model-judge seam. @module */
import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { OutboundReplyEvidence, OutboundReplyOutcome } from './types.ts'

/** Rule classifier version recorded on every classification. */
export const REPLY_RULES_VERSION = 'reply-rules-v1'

/** Maximum reply text length classified deterministically or shown as evidence. */
export const MAX_REPLY_TEXT_CHARS = 20_000

/** Outcome produced by deterministic or optional judged classification. */
export interface ReplyRuleResult {
  readonly outcome: OutboundReplyOutcome
  readonly rule?: string | undefined
  readonly quote: string
  readonly textSha256: string
}

/** Versioned model-judge boundary; callers must record its version and rubric beside the outcome. */
export interface OutboundReplyJudge {
  readonly id: string
  readonly version: string
  readonly rubricVersion: number
  classify(input: {
    readonly text: string
    readonly textSha256: string
    readonly ruleVersion: string
    readonly rubricVersion: number
    readonly signal: AbortSignal
  }): Promise<{ readonly outcome: Exclude<OutboundReplyOutcome, 'unclassified'>; readonly evidence: string }>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Optional versioned model judge for replies the deterministic rules leave unclassified. */
    outboundReplyJudge?: OutboundReplyJudge
  }
}

const RULES: readonly { readonly rule: string; readonly outcome: Exclude<OutboundReplyOutcome, 'unclassified'>; readonly pattern: RegExp }[] = [
  {
    rule: 'opt_out',
    outcome: 'opt_out',
    pattern: new RegExp(
      '\\b(?:unsubscribe|opt[ -]?out|remove me|stop (?:emailing|contacting|messaging|sending)|'
      + 'do not (?:contact|email|message)|don\'t (?:contact|email|message)|no more (?:emails|messages)|take me off)\\b',
      'u',
    ),
  },
  {
    rule: 'out_of_office',
    outcome: 'out_of_office',
    pattern: new RegExp(
      '\\b(?:out of (?:the )?office|automatic reply|auto[ -]?reply|on (?:annual )?(?:leave|vacation)|'
      + 'away from (?:the )?office|will be (?:out|away) until|limited access to email)\\b',
      'u',
    ),
  },
  {
    rule: 'not_interested',
    outcome: 'not_interested',
    pattern: new RegExp(
      '\\b(?:not interested|no longer interested|no thanks|no thank you|not a fit|not looking|decline|'
      + 'pass on this|not for me|please do not consider|withdraw)\\b',
      'u',
    ),
  },
  {
    rule: 'interested',
    outcome: 'interested',
    pattern: new RegExp(
      '\\b(?:interested|happy to (?:chat|talk|discuss|connect)|would love to (?:chat|talk|connect)|'
      + 'let\'?s (?:talk|chat|schedule)|open to (?:a )?(?:call|chat|conversation)|schedule a (?:call|time)|'
      + 'available for a call|tell me more)\\b',
      'u',
    ),
  },
]

/**
 * Normalize reply text before classification and evidence hashing.
 * @param text - untrusted inbound reply text.
 * @returns bounded lowercase text with collapsed whitespace.
 */
export function normalizeReplyText(text: string): string {
  return text.slice(0, MAX_REPLY_TEXT_CHARS).replace(/\r\n?/gu, '\n').replace(/[ \t]+/gu, ' ').replace(/\n{2,}/gu, '\n').trim().toLowerCase()
}

/**
 * Hash normalized reply text for classification evidence.
 * @param normalized - output of {@link normalizeReplyText}.
 * @returns SHA-256 hex digest.
 */
export function replyTextSha256(normalized: string): string {
  return createHash('sha256').update(normalized).digest('hex')
}

/**
 * Classify one reply with deterministic ordered rules.
 * @param text - untrusted inbound reply text.
 * @returns outcome, matched rule and bounded evidence; unclassified when no rule matches.
 */
export function classifyReplyRules(text: string): ReplyRuleResult {
  const normalized = normalizeReplyText(text)
  const textSha256 = replyTextSha256(normalized)
  for (const rule of RULES) {
    const match = rule.pattern.exec(normalized)
    if (match === null) continue
    return { outcome: rule.outcome, rule: rule.rule, quote: match[0].slice(0, 200), textSha256 }
  }
  return { outcome: 'unclassified', quote: '', textSha256 }
}

/**
 * Classify a reply deterministically first, then optionally consult a configured judge only when rules leave it unclassified.
 * The judge requires an explicit positive rubric and records its identity/version beside the rules version.
 * @param ctx - Host context carrying an optional outboundReplyJudge.
 * @param text - untrusted reply text.
 * @param signal - cancellation.
 * @returns outcome, rules version, optional judge identity/version and evidence for storage.
 */
export async function classifyReply(
  ctx: Context, text: string, signal: AbortSignal,
): Promise<{
  readonly outcome: OutboundReplyOutcome
  readonly ruleVersion: string
  readonly judge?: { readonly id: string; readonly version: string; readonly rubricVersion: number }
  readonly evidence: OutboundReplyEvidence
}> {
  const rules = classifyReplyRules(text)
  const ruleVersion = REPLY_RULES_VERSION
  if (rules.outcome !== 'unclassified') {
    return {
      outcome: rules.outcome, ruleVersion,
      evidence: { source: 'rules', ...rules.rule === undefined ? {} : { rule: rules.rule }, quote: rules.quote, textSha256: rules.textSha256 },
    }
  }
  const judge = ctx.get('outboundReplyJudge')
  if (judge === undefined) {
    return { outcome: 'unclassified', ruleVersion, evidence: { source: 'rules', quote: '', textSha256: rules.textSha256 } }
  }
  if (judge.id.trim() === '' || judge.version.trim() === '' || !Number.isInteger(judge.rubricVersion) || judge.rubricVersion < 1) {
    throw new Error('outbound reply judge requires an id, version and positive rubricVersion')
  }
  signal.throwIfAborted()
  const judged = await judge.classify({
    text: text.slice(0, MAX_REPLY_TEXT_CHARS), textSha256: rules.textSha256,
    ruleVersion, rubricVersion: judge.rubricVersion, signal,
  })
  return {
    outcome: judged.outcome, ruleVersion,
    judge: { id: judge.id, version: judge.version, rubricVersion: judge.rubricVersion },
    evidence: { source: 'judge', quote: judged.evidence.slice(0, 1000), textSha256: rules.textSha256 },
  }
}

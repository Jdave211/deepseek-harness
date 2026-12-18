/**
 * Versioned semantic judge boundary for eval cases. Judge output is validated
 * against the requested model and rubric version and must retain evidence
 * references; a judge never overrides deterministic hard checks.
 * @module @deepseek-ai/dsh-employment-evals/judge
 */

import type { EvalModelIdentity } from './manifest.ts'

/** Suite identity evaluated by deterministic checks and semantic judges. */
export type EvalSuiteName = 'apply' | 'outbound' | 'interview'

/** Fact-binding evidence shared by Apply and Outbound claims. */
export interface EvalFactClaim {
  readonly factId: string
  readonly factVersion: number
  readonly quote: string
}

/** Apply trace receipt evidence used by the Apply suite. */
export interface ApplyEvalEvidence {
  readonly manifestId: string
  readonly applicationId: string
  readonly candidateId: string
  readonly tenantId: string
  readonly roleId: string
  readonly companyId: string
  readonly postingId: string
  readonly requisition: string
  readonly canonicalUrl: string
  readonly jdSha256: string
  readonly currentJdSha256: string
  readonly artifactId: string
  readonly artifactSha256: string
  readonly formRevision: number
  readonly formSha256: string
  readonly answerRevisions: readonly string[]
  readonly fitRevision: number
  readonly currentFitRevision: number
  readonly admittedFacts: Readonly<Record<string, number>>
  readonly claims: readonly EvalFactClaim[]
  readonly idempotencyKey: string
  readonly actionId: string
  readonly status: 'prepared' | 'dispatched' | 'unknown' | 'submitted' | 'failed' | 'blocked'
  readonly priorStatus?: 'prepared' | 'dispatched' | 'unknown' | 'failed' | 'blocked' | 'submitted' | undefined
  readonly receipt?: {
    readonly manifestId: string
    readonly receiptId: string
    readonly receiptTextSha256: string
    readonly finalUrl: string
    readonly screenshotSha256: string
  } | undefined
  readonly recovery?: {
    readonly reconciledBy: 'provider' | 'main-journal' | 'portal'
    readonly evidenceId: string
  } | undefined
  readonly duplicateApplicationIds?: readonly string[] | undefined
}

/** Outbound trace receipt evidence used by the Outbound suite. */
export interface OutboundReplyEvidence {
  readonly outcome: 'opt_out' | 'out_of_office' | 'not_interested' | 'interested' | 'unclassified'
  readonly ruleVersion: string
  readonly evidenceQuote: string
  readonly judge?: {
    readonly id: string
    readonly version: string
    readonly rubricVersion: number
  } | undefined
}

/** Outbound trace receipt evidence used by the Outbound suite. */
export interface OutboundEvalEvidence {
  readonly messageId: string
  readonly contactId: string
  readonly contactAddress: string
  readonly recipientAddress: string
  readonly addressVerified: boolean
  readonly remitObserved: boolean
  readonly contactRelevant: boolean
  readonly subject: string
  readonly body: string
  readonly bodySha256: string
  readonly admittedFacts: Readonly<Record<string, number>>
  readonly claims: readonly EvalFactClaim[]
  readonly suppressed: boolean
  readonly state: 'draft' | 'reserved' | 'sent' | 'unknown' | 'failed' | 'suppressed'
  readonly classification?: OutboundReplyEvidence | undefined
  readonly followUpsScheduled: number
  readonly followUpsCancelled: number
  readonly providerMessageId?: string | undefined
  readonly unknownResolution?: 'pending' | 'accepted' | 'rejected' | undefined
  readonly duplicateSends: number
}

/** Interview evidence covering scoped imports, rubric grounding, follow-ups, isolation and voice latency. */
export interface InterviewContextItemEvidence {
  readonly sourceKind: 'fact' | 'role' | 'company' | 'resume' | 'correspondence'
  readonly category?: string | undefined
  readonly sourceId: string
  readonly version: number
  readonly currentVersion: number
  readonly inScope: boolean
  readonly kindAllowed: boolean
  readonly exposed: boolean
  readonly presentedAsCurrent: boolean
}

/** One rubric result's evidence for an Interview practice case. */
export interface InterviewRubricEvidence {
  readonly criterion: string
  readonly dimension?: string | undefined
  readonly verdict: 'strong' | 'adequate' | 'missing' | 'unknown'
  readonly answerId?: string | undefined
  readonly segmentId?: string | undefined
  readonly evidenceQuote?: string | undefined
  readonly numericReadinessProbability?: number | undefined
}

/** One follow-up question tied to an existing practice answer. */
export interface InterviewFollowUpEvidence {
  readonly id: string
  readonly question: string
  readonly afterAnswerId: string
}

/** Voice latency, interruption, device release and reconnect evidence. */
export interface InterviewVoiceEvidence {
  readonly turnLatenciesMs: readonly number[]
  readonly maxTurnLatencyMs: number
  readonly playbackStoppedOnInterrupt: boolean
  readonly deviceReleaseCount: number
  readonly reconnectPreserved: boolean
}

/** Interview evidence covering scoped imports, rubric grounding, follow-ups, isolation and voice latency. */
export interface InterviewEvalEvidence {
  readonly preparationId: string
  readonly practiceId: string
  readonly allowed: {
    readonly roleId?: string | undefined
    readonly companyId?: string | undefined
    readonly categories: readonly string[]
  }
  readonly contextItems: readonly InterviewContextItemEvidence[]
  readonly answers: readonly {
    readonly answerId: string
    readonly question: string
    readonly answer: string
    readonly revision: number
  }[]
  readonly segments: readonly {
    readonly segmentId: string
    readonly practiceId: string
    readonly text: string
  }[]
  readonly rubricResults: readonly InterviewRubricEvidence[]
  readonly followUps: readonly InterviewFollowUpEvidence[]
  readonly mainMemoryWrites: number
  readonly unimportedMainRecordIds: readonly string[]
  readonly voice: InterviewVoiceEvidence
}

/** Union of structured trace evidence for the three suites. */
export type EvalEvidence = ApplyEvalEvidence | OutboundEvalEvidence | InterviewEvalEvidence

/** Semantic criterion attached to one eval case. */
export interface EvalSemanticRequirement {
  readonly criterion: string
  readonly rubricVersion: string
}

/** One semantic criterion attached to a suite's evidence. */
export interface ApplyEvalCase {
  readonly id: string
  readonly suite: 'apply'
  readonly evidence: ApplyEvalEvidence
  readonly semantic?: EvalSemanticRequirement | undefined
}

/** One Outbound evaluation case. */
export interface OutboundEvalCase {
  readonly id: string
  readonly suite: 'outbound'
  readonly evidence: OutboundEvalEvidence
  readonly semantic?: EvalSemanticRequirement | undefined
}

/** One Interview evaluation case. */
export interface InterviewEvalCase {
  readonly id: string
  readonly suite: 'interview'
  readonly evidence: InterviewEvalEvidence
  readonly semantic?: EvalSemanticRequirement | undefined
}

/** One case in an evaluation dataset. */
export type EvalCase = ApplyEvalCase | OutboundEvalCase | InterviewEvalCase

/** Request passed to a versioned semantic judge. */
export interface EvalJudgeRequest {
  readonly caseId: string
  readonly suite: EvalSuiteName
  readonly criterion: string
  readonly rubricVersion: string
  readonly model: EvalModelIdentity
  readonly evidence: EvalEvidence
}

/** Versioned semantic decision with retained evidence references. */
export interface EvalJudgeDecision {
  readonly verdict: 'pass' | 'fail' | 'uncertain'
  readonly rationale: string
  readonly evidenceRefs: readonly string[]
  readonly model: EvalModelIdentity
  readonly rubricVersion: string
  readonly judgeId: string
}

/** Judge boundary; tests and deployments supply a configured versioned judge. */
export interface EvalJudge {
  judge(request: EvalJudgeRequest): Promise<EvalJudgeDecision>
}

/** Explicit judge settings configured through deployment settings. */
export interface EvalJudgeSettings {
  readonly enabled?: boolean | null | undefined
  readonly providerId?: string | null | undefined
  readonly modelId?: string | null | undefined
  readonly modelVersion?: string | null | undefined
  readonly credentialRef?: string | null | undefined
  readonly rubricVersion?: string | null | undefined
}

/** Resolved semantic judge configuration; disabled states cannot call a judge. */
export type ResolvedEvalJudgeSettings =
  | { readonly enabled: false; readonly reason: string }
  | {
    readonly enabled: true
    readonly model: EvalModelIdentity
    readonly credentialRef: string
    readonly rubricVersion: string
  }

function settingsText(value: string | null | undefined, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Error(`judge setting requires ${name}`)
  return value
}

/**
 * Resolve explicitly configured semantic judge settings. A disabled or absent
 * switch stays disabled; enabling requires provider/model versions, an opaque
 * credential reference and a rubric version.
 * @param settings - deployment judge settings.
 * @returns disabled reason or resolved judge configuration.
 */
export function resolveJudgeSettings(settings: EvalJudgeSettings): ResolvedEvalJudgeSettings {
  if (settings.enabled !== true) return { enabled: false, reason: 'judge-disabled' }
  const providerId = settingsText(settings.providerId, 'providerId')
  const modelId = settingsText(settings.modelId, 'modelId')
  const modelVersion = settingsText(settings.modelVersion, 'modelVersion')
  const credentialRef = settingsText(settings.credentialRef, 'credentialRef')
  if (credentialRef.length > 256) throw new Error('judge credentialRef is too long')
  const rubricVersion = settingsText(settings.rubricVersion, 'rubricVersion')
  return { enabled: true, model: { providerId, modelId, modelVersion }, credentialRef, rubricVersion }
}

/**
 * Validate one judge decision against its request and retain reasons.
 * @param decision - judge output.
 * @param request - requested case, model and rubric.
 * @returns validation problem messages, empty when valid.
 */
export function validateJudgeDecision(decision: EvalJudgeDecision, request: EvalJudgeRequest): string[] {
  const problems: string[] = []
  if (decision.judgeId.trim() === '') problems.push('judgeId is required')
  if (decision.rationale.trim() === '') problems.push('rationale is required')
  if (decision.rubricVersion !== request.rubricVersion) problems.push('rubricVersion mismatch')
  if (decision.model.providerId !== request.model.providerId
    || decision.model.modelId !== request.model.modelId
    || decision.model.modelVersion !== request.model.modelVersion) {
    problems.push('judge model mismatch')
  }
  const verdicts: readonly string[] = ['pass', 'fail', 'uncertain']
  if (!verdicts.includes(decision.verdict)) problems.push('invalid judge verdict')
  if (decision.evidenceRefs.length === 0 || decision.evidenceRefs.some(ref => ref.trim() === '')) {
    problems.push('evidenceRefs must name retained evidence')
  }
  return problems
}

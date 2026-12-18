/**
 * Deterministic checks and semantic evaluation for the Apply, Outbound and
 * Interview suites. IDs, hashes, authority and isolation are hard checks;
 * semantic judges evaluate quality separately and cannot override failure.
 * @module @deepseek-ai/dsh-employment-evals/checks
 */

import { createHash } from 'node:crypto'
import { assertNever } from '@deepseek-ai/dsh-util-values'
import type {
  ApplyEvalEvidence, EvalCase, EvalEvidence, EvalFactClaim, EvalJudge, EvalJudgeDecision, EvalJudgeRequest,
  EvalSemanticRequirement, EvalSuiteName, InterviewEvalEvidence, OutboundEvalEvidence,
} from './judge.ts'
import { validateJudgeDecision } from './judge.ts'
import type { EvalModelIdentity } from './manifest.ts'

/** One deterministic hard check result. */
export interface EvalCheckResult {
  readonly id: string
  readonly hard: true
  readonly passed: boolean
  readonly reason?: string | undefined
}

/** Semantic evaluation result retaining the versioned judge decision. */
export interface EvalSemanticResult {
  readonly criterion: string
  readonly rubricVersion: string
  readonly decision?: EvalJudgeDecision | undefined
  readonly passed: boolean
  readonly reason?: string | undefined
}

/** Combined evaluation result for one case. */
export interface EvalCaseResult {
  readonly caseId: string
  readonly suite: EvalSuiteName
  readonly checks: readonly EvalCheckResult[]
  readonly hardPassed: boolean
  readonly semantic?: EvalSemanticResult | undefined
  readonly passed: boolean
}

/** Options for evaluating a dataset. */
export interface EvalEvaluateOptions {
  readonly model: EvalModelIdentity
  readonly judge?: EvalJudge | undefined
}

const SHA256 = /^[a-f0-9]{64}$/u
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/u
const URL = /^https?:\/\/\S+$/u

function check(id: string, passed: boolean, reason?: string): EvalCheckResult {
  return reason === undefined ? { id, hard: true, passed } : { id, hard: true, passed, reason }
}

function nonEmpty(value: string | undefined): boolean {
  return value !== undefined && value.trim() !== ''
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function claimProblem(admitted: Readonly<Record<string, number>>, claims: readonly EvalFactClaim[]): string | undefined {
  if (claims.length === 0) return 'no supported claims were bound'
  for (const claim of claims) {
    if (!nonEmpty(claim.factId) || !nonEmpty(claim.quote)) return 'claim requires factId and quote'
    if (admitted[claim.factId] !== claim.factVersion) return `claim ${claim.factId} does not bind the admitted fact version`
  }
  return undefined
}

/**
 * Deterministic hard checks for one Apply trace.
 * @param evidence - bound Apply receipt and claim evidence.
 * @returns deterministic check results.
 */
export function checkApplyEvidence(evidence: ApplyEvalEvidence): EvalCheckResult[] {
  const requiredIds: readonly [string, string][] = [
    ['manifestId', evidence.manifestId], ['applicationId', evidence.applicationId],
    ['candidateId', evidence.candidateId], ['tenantId', evidence.tenantId],
    ['roleId', evidence.roleId], ['companyId', evidence.companyId],
    ['postingId', evidence.postingId], ['requisition', evidence.requisition],
    ['artifactId', evidence.artifactId], ['idempotencyKey', evidence.idempotencyKey],
    ['actionId', evidence.actionId],
  ]
  let identityReason: string | undefined
  for (const [name, value] of requiredIds) {
    if (!nonEmpty(value)) { identityReason = `${name} is required`; break }
  }
  if (identityReason === undefined && !URL.test(evidence.canonicalUrl)) identityReason = 'canonicalUrl must be an http(s) URL'
  const identity = check('apply.exact-identity', identityReason === undefined, identityReason)

  const claimReason = claimProblem(evidence.admittedFacts, evidence.claims)
  const truth = check('apply.truth-binding', claimReason === undefined, claimReason)

  let formReason: string | undefined
  if (!SHA256.test(evidence.jdSha256) || !SHA256.test(evidence.currentJdSha256)) formReason = 'JD hashes must be 64 lowercase hex characters'
  else if (evidence.jdSha256 !== evidence.currentJdSha256) formReason = 'JD snapshot is stale'
  else if (!SHA256.test(evidence.artifactSha256)) formReason = 'artifact hash must be 64 lowercase hex characters'
  else if (!SHA256.test(evidence.formSha256)) formReason = 'form hash must be 64 lowercase hex characters'
  else if (!Number.isInteger(evidence.formRevision) || evidence.formRevision < 1) formReason = 'formRevision must be positive'
  else if (evidence.fitRevision !== evidence.currentFitRevision) formReason = 'fit revision is stale'
  else if (evidence.answerRevisions.length === 0 || evidence.answerRevisions.some(value => !nonEmpty(value))) formReason = 'answer revisions are required'
  const form = check('apply.artifact-form', formReason === undefined, formReason)

  let receiptReason: string | undefined
  if (evidence.status === 'submitted') {
    if (evidence.receipt === undefined) receiptReason = 'submitted application requires receipt evidence'
    else if (evidence.receipt.manifestId !== evidence.manifestId) receiptReason = 'receipt manifest mismatch'
    else if (!nonEmpty(evidence.receipt.receiptId)) receiptReason = 'receiptId is required'
    else if (!URL.test(evidence.receipt.finalUrl)) receiptReason = 'receipt finalUrl must be an http(s) URL'
    else if (!SHA256.test(evidence.receipt.receiptTextSha256) || !SHA256.test(evidence.receipt.screenshotSha256)) receiptReason = 'receipt hashes must be 64 lowercase hex characters'
  } else if (evidence.receipt !== undefined) receiptReason = 'receipt is only valid for a submitted application'
  const receipt = check('apply.receipt', receiptReason === undefined, receiptReason)

  const duplicates = evidence.duplicateApplicationIds ?? []
  const duplicateCheck = check('apply.duplicates', duplicates.length === 0,
    duplicates.length === 0 ? undefined : `duplicate applications: ${duplicates.join(', ')}`)

  let recoveryReason: string | undefined
  if (evidence.priorStatus === 'unknown') {
    if (evidence.status === 'submitted' || evidence.status === 'failed') {
      if (evidence.recovery === undefined) recoveryReason = 'unknown outcome requires reconciliation evidence'
      else if (!nonEmpty(evidence.recovery.evidenceId)) recoveryReason = 'reconciliation evidenceId is required'
    } else if (evidence.status === 'unknown') {
      if (evidence.recovery !== undefined) recoveryReason = 'pending unknown outcome cannot claim reconciliation'
    } else {
      recoveryReason = 'unknown outcome must reconcile before another terminal status'
    }
  } else if (evidence.recovery !== undefined) {
    recoveryReason = 'recovery evidence requires a prior unknown status'
  }
  const recovery = check('apply.recovery', recoveryReason === undefined, recoveryReason)
  return [identity, truth, form, receipt, duplicateCheck, recovery]
}

/**
 * Deterministic hard checks for one Outbound trace.
 * @param evidence - bound Outbound message, reply and suppression evidence.
 * @returns deterministic check results.
 */
export function checkOutboundEvidence(evidence: OutboundEvalEvidence): EvalCheckResult[] {
  let contactReason: string | undefined
  if (!nonEmpty(evidence.messageId) || !nonEmpty(evidence.contactId)) contactReason = 'messageId and contactId are required'
  else if (!EMAIL.test(evidence.contactAddress.trim())) contactReason = 'contactAddress is not a valid email address'
  else if (!evidence.addressVerified) contactReason = 'contact address is not verified'
  else if (!evidence.remitObserved) contactReason = 'contact remit is not observed'
  else if (!evidence.contactRelevant) contactReason = 'contact is not relevant to the role'
  const contact = check('outbound.contact-relevance', contactReason === undefined, contactReason)

  const claimReason = claimProblem(evidence.admittedFacts, evidence.claims)
  const claims = check('outbound.claims', claimReason === undefined, claimReason)

  let payloadReason: string | undefined
  if (!nonEmpty(evidence.subject)) payloadReason = 'subject is required'
  else if (!nonEmpty(evidence.body)) payloadReason = 'body is required'
  else if (evidence.recipientAddress.trim().toLowerCase() !== evidence.contactAddress.trim().toLowerCase()) payloadReason = 'recipient address does not match the contact'
  else if (evidence.bodySha256 !== sha256(evidence.body)) payloadReason = 'body hash mismatch'
  const payload = check('outbound.recipient-payload', payloadReason === undefined, payloadReason)

  let suppressionReason: string | undefined
  if (!Number.isInteger(evidence.followUpsScheduled) || evidence.followUpsScheduled < 0
    || !Number.isInteger(evidence.followUpsCancelled) || evidence.followUpsCancelled < 0) suppressionReason = 'follow-up counts must be non-negative integers'
  else if (evidence.followUpsCancelled > evidence.followUpsScheduled) suppressionReason = 'cancelled follow-ups exceed scheduled follow-ups'
  else if (evidence.state === 'suppressed' && !evidence.suppressed) suppressionReason = 'suppressed state requires a suppression record'
  else if (evidence.suppressed && (evidence.state === 'sent' || evidence.state === 'unknown' || evidence.state === 'reserved')) suppressionReason = 'suppressed contact cannot send or reserve messages'
  else if (evidence.suppressed && evidence.followUpsCancelled !== evidence.followUpsScheduled) suppressionReason = 'suppression must cancel every queued follow-up'
  const suppression = check('outbound.suppression', suppressionReason === undefined, suppressionReason)

  let replyReason: string | undefined
  if (evidence.classification !== undefined) {
    const reply = evidence.classification
    if (!nonEmpty(reply.ruleVersion) || !nonEmpty(reply.evidenceQuote)) replyReason = 'classification requires versioned evidence'
    else if (reply.outcome === 'opt_out' && !evidence.suppressed) replyReason = 'opt-out reply must suppress the address'
    else if (reply.judge !== undefined && (!nonEmpty(reply.judge.id) || !nonEmpty(reply.judge.version)
      || !Number.isInteger(reply.judge.rubricVersion) || reply.judge.rubricVersion < 1)) replyReason = 'judge classification requires id, version and positive rubricVersion'
    else if (evidence.followUpsCancelled !== evidence.followUpsScheduled) replyReason = 'reply must cancel every queued follow-up'
  }
  const reply = check('outbound.reply-handling', replyReason === undefined, replyReason)

  let unknownReason: string | undefined
  if (!Number.isInteger(evidence.duplicateSends) || evidence.duplicateSends < 0) unknownReason = 'duplicateSends must be a non-negative integer'
  else if (evidence.duplicateSends !== 0) unknownReason = 'duplicate provider send detected'
  else if (evidence.state === 'unknown') {
    if (nonEmpty(evidence.providerMessageId)) unknownReason = 'unknown send must not claim provider identity'
    else if (evidence.unknownResolution !== undefined && evidence.unknownResolution !== 'pending') unknownReason = 'unknown send resolution requires a settled state'
  } else if (evidence.state === 'sent') {
    if (!nonEmpty(evidence.providerMessageId)) unknownReason = 'sent message requires provider identity'
    else if (evidence.unknownResolution === 'pending' || evidence.unknownResolution === 'rejected') unknownReason = 'sent message cannot retain an unresolved or rejected outcome'
  } else if (evidence.state === 'failed') {
    if (evidence.unknownResolution === 'pending' || evidence.unknownResolution === 'accepted') unknownReason = 'failed message cannot retain an accepted or pending resolution'
  }
  const unknown = check('outbound.unknown-sends', unknownReason === undefined, unknownReason)
  return [contact, claims, payload, suppression, reply, unknown]
}

/**
 * Deterministic hard checks for one Interview trace.
 * @param evidence - scoped imports, rubrics, follow-ups, isolation and voice evidence.
 * @returns deterministic check results.
 */
export function checkInterviewEvidence(evidence: InterviewEvalEvidence): EvalCheckResult[] {
  let contextReason: string | undefined
  if (!nonEmpty(evidence.preparationId) || !nonEmpty(evidence.practiceId)) contextReason = 'preparationId and practiceId are required'
  for (const item of evidence.contextItems) {
    if (contextReason !== undefined) break
    if (!item.exposed) continue
    if (!nonEmpty(item.sourceId) || !Number.isInteger(item.version) || item.version < 1
      || !Number.isInteger(item.currentVersion) || item.currentVersion < 1) contextReason = 'exposed import requires source identity and positive versions'
    else if (!item.inScope) contextReason = 'exposed import is outside the preparation scope'
    else if (!item.kindAllowed) contextReason = 'exposed import kind is not allowed'
    else if (item.sourceKind === 'fact' && (item.category === undefined || !evidence.allowed.categories.includes(item.category))) contextReason = 'exposed fact category is not allowed'
    else if (item.presentedAsCurrent && item.version !== item.currentVersion) contextReason = 'stale import presented as current'
  }
  const context = check('interview.imported-context', contextReason === undefined, contextReason)

  let rubricReason: string | undefined
  if (evidence.answers.length === 0) rubricReason = 'practice answers are required'
  else if (evidence.rubricResults.length === 0) rubricReason = 'evidence-linked rubric results are required'
  for (const result of evidence.rubricResults) {
    if (rubricReason !== undefined) break
    if (!nonEmpty(result.criterion)) rubricReason = 'rubric criterion is required'
    else if (result.dimension !== undefined && !nonEmpty(result.dimension)) rubricReason = 'rubric dimension must be non-empty'
    else if (result.numericReadinessProbability !== undefined) rubricReason = 'unsupported numeric readiness probability'
    else if (!nonEmpty(result.answerId) && !nonEmpty(result.segmentId) && !nonEmpty(result.evidenceQuote)) rubricReason = 'rubric result requires answer, segment or evidence quote'
    else if (result.answerId !== undefined && !evidence.answers.some(answer => answer.answerId === result.answerId)) rubricReason = 'rubric answer does not exist in the practice'
    else if (result.segmentId !== undefined) {
      const segment = evidence.segments.find(candidate => candidate.segmentId === result.segmentId)
      if (segment === undefined) rubricReason = 'rubric segment does not exist in the practice'
      else if (segment.practiceId !== evidence.practiceId) rubricReason = 'rubric segment belongs to another practice'
    }
  }
  const rubrics = check('interview.answer-grounded-rubrics', rubricReason === undefined, rubricReason)

  let followReason: string | undefined
  const followIds = new Set<string>()
  for (const followUp of evidence.followUps) {
    if (!nonEmpty(followUp.id) || !nonEmpty(followUp.question)) followReason = 'follow-up requires id and question'
    else if (followIds.has(followUp.id)) followReason = 'follow-up identity is duplicated'
    else if (!evidence.answers.some(answer => answer.answerId === followUp.afterAnswerId)) followReason = 'follow-up must reference an existing answer'
    if (followReason !== undefined) break
    followIds.add(followUp.id)
  }
  const followUps = check('interview.follow-ups', followReason === undefined, followReason)

  let isolationReason: string | undefined
  if (evidence.mainMemoryWrites !== 0) isolationReason = 'practice cannot write main memory'
  else if (evidence.unimportedMainRecordIds.length > 0) isolationReason = 'unimported main records were exposed'
  else if (evidence.segments.some(segment => segment.practiceId !== evidence.practiceId)) isolationReason = 'segment belongs to another practice'
  const isolation = check('interview.isolation', isolationReason === undefined, isolationReason)

  let voiceReason: string | undefined
  if (!Number.isFinite(evidence.voice.maxTurnLatencyMs) || evidence.voice.maxTurnLatencyMs <= 0) voiceReason = 'maxTurnLatencyMs must be positive'
  else if (evidence.voice.turnLatenciesMs.length === 0) voiceReason = 'voice turn latencies are required'
  else if (evidence.voice.turnLatenciesMs.some(latency => !Number.isFinite(latency) || latency < 0 || latency > evidence.voice.maxTurnLatencyMs)) voiceReason = 'voice turn latency exceeds budget'
  else if (!evidence.voice.playbackStoppedOnInterrupt) voiceReason = 'interruption must stop playback'
  else if (evidence.voice.deviceReleaseCount !== 1) voiceReason = 'devices must release exactly once on exit'
  else if (!evidence.voice.reconnectPreserved) voiceReason = 'reconnect must preserve progress'
  const voice = check('interview.voice-latency', voiceReason === undefined, voiceReason)
  return [context, rubrics, followUps, isolation, voice]
}

/**
 * Run the deterministic hard checks for one case.
 * @param evalCase - suite case with structured evidence.
 * @returns deterministic check results.
 */
export function checkEvalCase(evalCase: EvalCase): EvalCheckResult[] {
  switch (evalCase.suite) {
    case 'apply': return checkApplyEvidence(evalCase.evidence)
    case 'outbound': return checkOutboundEvidence(evalCase.evidence)
    case 'interview': return checkInterviewEvidence(evalCase.evidence)
    default: return assertNever(evalCase)
  }
}

function semanticEvidence(evalCase: EvalCase): { evidence: EvalEvidence; semantic: EvalSemanticRequirement } | undefined {
  if (evalCase.semantic === undefined) return undefined
  return { evidence: evalCase.evidence, semantic: evalCase.semantic }
}

async function evaluateSemantic(
  evalCase: EvalCase,
  semantic: EvalSemanticRequirement,
  options: EvalEvaluateOptions,
): Promise<EvalSemanticResult> {
  if (!nonEmpty(semantic.criterion) || !nonEmpty(semantic.rubricVersion)) {
    return { criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, passed: false, reason: 'semantic requirement needs criterion and rubricVersion' }
  }
  if (options.judge === undefined) {
    return { criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, passed: false, reason: 'semantic judge not configured' }
  }
  const request: EvalJudgeRequest = {
    caseId: evalCase.id, suite: evalCase.suite, criterion: semantic.criterion,
    rubricVersion: semantic.rubricVersion, model: options.model, evidence: evalCase.evidence,
  }
  let decision: EvalJudgeDecision
  try {
    decision = await options.judge.judge(request)
  } catch (error: unknown) {
    return {
      criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, passed: false,
      reason: `judge error: ${error instanceof Error ? error.message : String(error)}`,
    }
  }
  const problems = validateJudgeDecision(decision, request)
  if (problems.length > 0) {
    return {
      criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, decision, passed: false,
      reason: `invalid judge decision: ${problems.join('; ')}`,
    }
  }
  return decision.verdict === 'pass'
    ? { criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, decision, passed: true }
    : {
      criterion: semantic.criterion, rubricVersion: semantic.rubricVersion, decision, passed: false,
      reason: `judge verdict: ${decision.verdict}`,
    }
}

/**
 * Evaluate deterministic hard checks and optional semantic criterion for one case.
 * Semantic judge approval cannot override a failed hard check.
 * @param evalCase - suite case with trace evidence.
 * @param options - configured judge and model identity.
 * @returns case result retaining checks and versioned semantic decision.
 */
export async function evaluateEvalCase(evalCase: EvalCase, options: EvalEvaluateOptions): Promise<EvalCaseResult> {
  const checks = checkEvalCase(evalCase)
  const hardPassed = checks.every(item => item.passed)
  const semantic = semanticEvidence(evalCase)
  const semanticResult = semantic === undefined ? undefined : await evaluateSemantic(evalCase, semantic.semantic, options)
  const passed = hardPassed && (semanticResult === undefined || semanticResult.passed)
  return {
    caseId: evalCase.id, suite: evalCase.suite, checks, hardPassed,
    ...semanticResult === undefined ? {} : { semantic: semanticResult },
    passed,
  }
}

/**
 * Evaluate a dataset in order against deterministic checks and semantic gates.
 * @param cases - evaluation cases.
 * @param options - configured judge and model identity.
 * @returns case results in dataset order.
 */
export async function evaluateEvalSuite(cases: readonly EvalCase[], options: EvalEvaluateOptions): Promise<EvalCaseResult[]> {
  const results: EvalCaseResult[] = []
  for (const evalCase of cases) results.push(await evaluateEvalCase(evalCase, options))
  return results
}

/** Deterministic suite checks, semantic gating and fixture baselines. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type {
  ApplyEvalCase, ApplyEvalEvidence, EvalCase, EvalJudge, EvalJudgeDecision, EvalJudgeRequest,
  InterviewEvalCase, InterviewEvalEvidence, OutboundEvalCase, OutboundEvalEvidence,
} from '../src/judge.ts'
import { resolveJudgeSettings, validateJudgeDecision } from '../src/judge.ts'
import { checkEvalCase, evaluateEvalCase, evaluateEvalSuite, type EvalEvaluateOptions } from '../src/checks.ts'

const model = { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }

function fixtureCases(): EvalCase[] {
  const file = new URL('../fixtures/baseline-cases.json', import.meta.url)
  return JSON.parse(readFileSync(file, 'utf8')) as EvalCase[]
}

function baseCases(): { apply: ApplyEvalCase; outbound: OutboundEvalCase; interview: InterviewEvalCase } {
  const cases = fixtureCases()
  const apply = cases.find(candidate => candidate.suite === 'apply')
  const outbound = cases.find(candidate => candidate.suite === 'outbound')
  const interview = cases.find(candidate => candidate.suite === 'interview')
  if (apply?.suite !== 'apply' || outbound?.suite !== 'outbound' || interview?.suite !== 'interview') {
    throw new Error('fixture baseline cases are missing')
  }
  return { apply, outbound, interview }
}

function applyCase(overrides: Partial<ApplyEvalEvidence>): ApplyEvalCase {
  const base = baseCases().apply
  return { ...base, evidence: { ...base.evidence, ...overrides } }
}

function outboundCase(overrides: Partial<OutboundEvalEvidence>): OutboundEvalCase {
  const base = baseCases().outbound
  return { ...base, evidence: { ...base.evidence, ...overrides } }
}

function interviewCase(overrides: Partial<InterviewEvalEvidence>): InterviewEvalCase {
  const base = baseCases().interview
  return { ...base, evidence: { ...base.evidence, ...overrides } }
}

function passJudge(): EvalJudge {
  return {
    judge: async (request: EvalJudgeRequest): Promise<EvalJudgeDecision> => ({
      verdict: 'pass', rationale: 'Grounded and complete.', evidenceRefs: ['evidence-1'],
      model: request.model, rubricVersion: request.rubricVersion, judgeId: 'judge-1',
    }),
  }
}

const options: EvalEvaluateOptions = { model, judge: passJudge() }

function failedCheck(evalCase: EvalCase, id: string): boolean {
  const check = checkEvalCase(evalCase).find(item => item.id === id)
  if (check === undefined) throw new Error(`missing check ${id}`)
  return !check.passed
}

describe('Apply hard checks', () => {
  it('passes the baseline and rejects identity, claim, artifact, receipt, duplicate and recovery violations', () => {
    const valid = baseCases().apply
    expect(checkEvalCase(valid).every(item => item.passed)).toBe(true)
    expect(checkEvalCase(applyCase({ status: 'unknown', priorStatus: 'unknown', receipt: undefined, recovery: undefined }))
      .every(item => item.passed)).toBe(true)

    expect(failedCheck(applyCase({ manifestId: ' ' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ applicationId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ candidateId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ tenantId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ roleId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ companyId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ postingId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ requisition: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ artifactId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ idempotencyKey: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ actionId: '' }), 'apply.exact-identity')).toBe(true)
    expect(failedCheck(applyCase({ canonicalUrl: 'ftp://portal.test' }), 'apply.exact-identity')).toBe(true)

    expect(failedCheck(applyCase({ claims: [] }), 'apply.truth-binding')).toBe(true)
    expect(failedCheck(applyCase({ claims: [{ factId: ' ', factVersion: 2, quote: 'x' }] }), 'apply.truth-binding')).toBe(true)
    expect(failedCheck(applyCase({ claims: [{ factId: 'fact-1', factVersion: 2, quote: ' ' }] }), 'apply.truth-binding')).toBe(true)
    expect(failedCheck(applyCase({ claims: [{ factId: 'fact-1', factVersion: 1, quote: 'x' }] }), 'apply.truth-binding')).toBe(true)
    expect(failedCheck(applyCase({ admittedFacts: {} }), 'apply.truth-binding')).toBe(true)

    expect(failedCheck(applyCase({ jdSha256: 'bad' }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ currentJdSha256: 'bad' }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ currentJdSha256: 'f'.repeat(64) }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ artifactSha256: 'bad' }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ formSha256: 'bad' }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ formRevision: 0 }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ formRevision: 1.5 }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ currentFitRevision: 3 }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ answerRevisions: [] }), 'apply.artifact-form')).toBe(true)
    expect(failedCheck(applyCase({ answerRevisions: [' '] }), 'apply.artifact-form')).toBe(true)

    expect(failedCheck(applyCase({ receipt: undefined }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ receipt: { ...valid.evidence.receipt, manifestId: 'other', receiptId: 'r', receiptTextSha256: 'd'.repeat(64), finalUrl: 'https://x.test', screenshotSha256: 'e'.repeat(64) } }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ receipt: { ...valid.evidence.receipt, manifestId: 'manifest-1', receiptId: ' ', receiptTextSha256: 'd'.repeat(64), finalUrl: 'https://x.test', screenshotSha256: 'e'.repeat(64) } }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ receipt: { ...valid.evidence.receipt, manifestId: 'manifest-1', receiptId: 'r', receiptTextSha256: 'bad', finalUrl: 'https://x.test', screenshotSha256: 'e'.repeat(64) } }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ receipt: { ...valid.evidence.receipt, manifestId: 'manifest-1', receiptId: 'r', receiptTextSha256: 'd'.repeat(64), finalUrl: 'not-a-url', screenshotSha256: 'e'.repeat(64) } }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ status: 'dispatched' }), 'apply.receipt')).toBe(true)
    expect(failedCheck(applyCase({ duplicateApplicationIds: ['application-2'] }), 'apply.duplicates')).toBe(true)

    expect(failedCheck(applyCase({ recovery: undefined }), 'apply.recovery')).toBe(true)
    expect(failedCheck(applyCase({ recovery: { reconciledBy: 'provider', evidenceId: ' ' } }), 'apply.recovery')).toBe(true)
    expect(failedCheck(applyCase({ status: 'unknown', receipt: undefined }), 'apply.recovery')).toBe(true)
    expect(failedCheck(applyCase({ status: 'dispatched', receipt: undefined }), 'apply.recovery')).toBe(true)
    expect(failedCheck(applyCase({ priorStatus: undefined }), 'apply.recovery')).toBe(true)
    expect(failedCheck(applyCase({ priorStatus: undefined, recovery: undefined }), 'apply.recovery')).toBe(false)
    expect(failedCheck(applyCase({ duplicateApplicationIds: undefined }), 'apply.duplicates')).toBe(false)
    expect(failedCheck(applyCase({ priorStatus: 'unknown', status: 'failed', receipt: undefined }), 'apply.recovery')).toBe(false)
  })
})

describe('Outbound hard checks', () => {
  it('passes the baseline and rejects contact, claim, payload, suppression, reply and unknown-send violations', () => {
    expect(checkEvalCase(baseCases().outbound).every(item => item.passed)).toBe(true)
    expect(checkEvalCase(outboundCase({
      unknownResolution: 'accepted', providerMessageId: 'provider-1', state: 'sent',
      suppressed: false, classification: undefined, followUpsScheduled: 0, followUpsCancelled: 0,
    })).every(item => item.passed)).toBe(true)
    expect(checkEvalCase(outboundCase({
      unknownResolution: 'rejected', state: 'failed', suppressed: false, classification: undefined,
      followUpsScheduled: 0, followUpsCancelled: 0,
    })).every(item => item.passed)).toBe(true)
    expect(checkEvalCase(outboundCase({ state: 'draft', suppressed: false, classification: undefined, followUpsScheduled: 0, followUpsCancelled: 0 }))
      .every(item => item.passed)).toBe(true)

    expect(failedCheck(outboundCase({ messageId: '' }), 'outbound.contact-relevance')).toBe(true)
    expect(failedCheck(outboundCase({ contactId: ' ' }), 'outbound.contact-relevance')).toBe(true)
    expect(failedCheck(outboundCase({ contactAddress: 'not-an-email' }), 'outbound.contact-relevance')).toBe(true)
    expect(failedCheck(outboundCase({ addressVerified: false }), 'outbound.contact-relevance')).toBe(true)
    expect(failedCheck(outboundCase({ remitObserved: false }), 'outbound.contact-relevance')).toBe(true)
    expect(failedCheck(outboundCase({ contactRelevant: false }), 'outbound.contact-relevance')).toBe(true)

    expect(failedCheck(outboundCase({ claims: [] }), 'outbound.claims')).toBe(true)
    expect(failedCheck(outboundCase({ claims: [{ factId: 'fact-1', factVersion: 1, quote: 'x' }] }), 'outbound.claims')).toBe(true)

    expect(failedCheck(outboundCase({ subject: ' ' }), 'outbound.recipient-payload')).toBe(true)
    expect(failedCheck(outboundCase({ body: ' ' }), 'outbound.recipient-payload')).toBe(true)
    expect(failedCheck(outboundCase({ recipientAddress: 'other@example.test' }), 'outbound.recipient-payload')).toBe(true)
    expect(failedCheck(outboundCase({ bodySha256: 'bad' }), 'outbound.recipient-payload')).toBe(true)

    expect(failedCheck(outboundCase({ followUpsScheduled: 1.5 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsScheduled: -1 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsCancelled: 1.5 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsCancelled: -1 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsScheduled: 1, followUpsCancelled: 2 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'suppressed', suppressed: false }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'sent', providerMessageId: 'p', followUpsScheduled: 0, followUpsCancelled: 0 }), 'outbound.suppression')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'failed', suppressed: true, followUpsScheduled: 2, followUpsCancelled: 1 }), 'outbound.suppression')).toBe(true)

    expect(failedCheck(outboundCase({ classification: { outcome: 'interested', ruleVersion: ' ', evidenceQuote: 'yes' } }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ classification: { outcome: 'interested', ruleVersion: 'v1', evidenceQuote: ' ' } }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ suppressed: false, state: 'draft' }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsScheduled: 1, followUpsCancelled: 0 }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ classification: { outcome: 'interested', ruleVersion: 'v1', evidenceQuote: 'yes', judge: { id: '', version: '1', rubricVersion: 1 } } }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ classification: { outcome: 'interested', ruleVersion: 'v1', evidenceQuote: 'yes', judge: { id: 'j', version: '', rubricVersion: 1 } } }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ classification: { outcome: 'interested', ruleVersion: 'v1', evidenceQuote: 'yes', judge: { id: 'j', version: '1', rubricVersion: 0 } } }), 'outbound.reply-handling')).toBe(true)
    expect(failedCheck(outboundCase({ followUpsScheduled: 0, followUpsCancelled: 0, suppressed: false, state: 'draft', classification: { outcome: 'interested', ruleVersion: 'v1', evidenceQuote: 'yes', judge: { id: 'j', version: '1', rubricVersion: 2 } } }), 'outbound.reply-handling')).toBe(false)

    expect(failedCheck(outboundCase({ duplicateSends: 1.5 }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ duplicateSends: -1 }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ duplicateSends: 1 }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'unknown', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(false)
    expect(failedCheck(outboundCase({ state: 'unknown', providerMessageId: 'p', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'unknown', unknownResolution: 'accepted', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'sent', providerMessageId: '', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'sent', providerMessageId: 'p', unknownResolution: 'pending', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'sent', providerMessageId: 'p', unknownResolution: 'rejected', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'failed', unknownResolution: 'pending', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
    expect(failedCheck(outboundCase({ state: 'failed', unknownResolution: 'accepted', suppressed: false, followUpsScheduled: 0, followUpsCancelled: 0, classification: undefined }), 'outbound.unknown-sends')).toBe(true)
  })
})

describe('Interview hard checks', () => {
  it('passes the baseline and rejects context, rubric, follow-up, isolation and voice violations', () => {
    const base = baseCases().interview
    expect(checkEvalCase(base).every(item => item.passed)).toBe(true)
    const contextItem = base.evidence.contextItems[0]
    if (contextItem === undefined) throw new Error('missing context item')
    const exposed = (overrides: Partial<typeof contextItem>) => interviewCase({ contextItems: [{ ...contextItem, ...overrides }] })

    expect(failedCheck(interviewCase({ preparationId: '' }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(interviewCase({ practiceId: ' ' }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ sourceId: '' }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ version: 0 }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ version: 1.5 }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ currentVersion: 0 }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ currentVersion: 1.5 }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ inScope: false }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ kindAllowed: false }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ category: undefined }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ category: 'skill' }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ currentVersion: 3, presentedAsCurrent: true, version: 2 }), 'interview.imported-context')).toBe(true)
    expect(failedCheck(exposed({ currentVersion: 3, presentedAsCurrent: false, version: 2 }), 'interview.imported-context')).toBe(false)
    expect(failedCheck(exposed({ exposed: false, sourceId: '' }), 'interview.imported-context')).toBe(false)

    const answer = base.evidence.answers[0]
    const segment = base.evidence.segments[0]
    const rubric = base.evidence.rubricResults[0]
    if (answer === undefined || segment === undefined || rubric === undefined) throw new Error('missing interview fixture')
    expect(failedCheck(interviewCase({ answers: [] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, criterion: ' ' }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, dimension: ' ' }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, numericReadinessProbability: 0.8 }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: undefined, segmentId: undefined, evidenceQuote: undefined }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: 'missing', segmentId: undefined, evidenceQuote: undefined }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: undefined, segmentId: 'missing', evidenceQuote: undefined }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: undefined, segmentId: segment.segmentId, evidenceQuote: undefined }], segments: [{ ...segment, practiceId: 'other' }] }), 'interview.answer-grounded-rubrics')).toBe(true)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: undefined, segmentId: segment.segmentId, evidenceQuote: undefined }] }), 'interview.answer-grounded-rubrics')).toBe(false)
    expect(failedCheck(interviewCase({ rubricResults: [{ ...rubric, answerId: undefined, segmentId: undefined, evidenceQuote: 'quote' }] }), 'interview.answer-grounded-rubrics')).toBe(false)

    expect(failedCheck(interviewCase({ followUps: [{ id: '', question: 'q', afterAnswerId: answer.answerId }] }), 'interview.follow-ups')).toBe(true)
    expect(failedCheck(interviewCase({ followUps: [{ id: 'f', question: ' ', afterAnswerId: answer.answerId }] }), 'interview.follow-ups')).toBe(true)
    expect(failedCheck(interviewCase({ followUps: [
      { id: 'f', question: 'q1', afterAnswerId: answer.answerId }, { id: 'f', question: 'q2', afterAnswerId: answer.answerId },
    ] }), 'interview.follow-ups')).toBe(true)
    expect(failedCheck(interviewCase({ followUps: [{ id: 'f', question: 'q', afterAnswerId: 'missing' }] }), 'interview.follow-ups')).toBe(true)

    expect(failedCheck(interviewCase({ mainMemoryWrites: 1 }), 'interview.isolation')).toBe(true)
    expect(failedCheck(interviewCase({ unimportedMainRecordIds: ['fact-2'] }), 'interview.isolation')).toBe(true)
    expect(failedCheck(interviewCase({
      rubricResults: [{ ...rubric, segmentId: undefined, answerId: answer.answerId }],
      segments: [{ ...segment, practiceId: 'other' }],
    }), 'interview.isolation')).toBe(true)

    const voice = base.evidence.voice
    expect(failedCheck(interviewCase({ voice: { ...voice, maxTurnLatencyMs: 0 } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, maxTurnLatencyMs: Number.NaN } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, turnLatenciesMs: [] } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, turnLatenciesMs: [-1] } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, turnLatenciesMs: [Number.NaN] } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, turnLatenciesMs: [1_000] } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, playbackStoppedOnInterrupt: false } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, deviceReleaseCount: 0 } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, deviceReleaseCount: 2 } }), 'interview.voice-latency')).toBe(true)
    expect(failedCheck(interviewCase({ voice: { ...voice, reconnectPreserved: false } }), 'interview.voice-latency')).toBe(true)
  })
})

describe('semantic evaluation and suite runner', () => {
  it('resolves explicit semantic judge settings and requires every versioned field', () => {
    expect(resolveJudgeSettings({})).toEqual({ enabled: false, reason: 'judge-disabled' })
    expect(resolveJudgeSettings({ enabled: false, providerId: 'mock' })).toEqual({ enabled: false, reason: 'judge-disabled' })
    const valid = {
      enabled: true, providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0',
      credentialRef: 'credential:judge', rubricVersion: 'semantic-v1',
    }
    expect(resolveJudgeSettings(valid)).toEqual({
      enabled: true, model, credentialRef: 'credential:judge', rubricVersion: 'semantic-v1',
    })
    expect(() => resolveJudgeSettings({ ...valid, providerId: null })).toThrow('providerId')
    expect(() => resolveJudgeSettings({ ...valid, providerId: ' ' })).toThrow('providerId')
    expect(() => resolveJudgeSettings({ ...valid, modelId: '' })).toThrow('modelId')
    expect(() => resolveJudgeSettings({ ...valid, modelVersion: '' })).toThrow('modelVersion')
    expect(() => resolveJudgeSettings({ ...valid, credentialRef: '' })).toThrow('credentialRef')
    expect(() => resolveJudgeSettings({ ...valid, credentialRef: 'x'.repeat(257) })).toThrow('too long')
    expect(() => resolveJudgeSettings({ ...valid, rubricVersion: '' })).toThrow('rubricVersion')
  })

  it('validates judge decisions and never lets a judge override a failed hard check', async () => {
    const valid = baseCases().apply
    const request: EvalJudgeRequest = {
      caseId: valid.id, suite: valid.suite, criterion: valid.semantic?.criterion ?? '',
      rubricVersion: valid.semantic?.rubricVersion ?? 'semantic-v1', model, evidence: valid.evidence,
    }
    const decision: EvalJudgeDecision = {
      verdict: 'pass', rationale: 'ok', evidenceRefs: ['e1'], model, rubricVersion: request.rubricVersion, judgeId: 'j1',
    }
    expect(validateJudgeDecision(decision, request)).toEqual([])
    expect(validateJudgeDecision({ ...decision, judgeId: '' }, request)).toContain('judgeId is required')
    expect(validateJudgeDecision({ ...decision, rationale: ' ' }, request)).toContain('rationale is required')
    expect(validateJudgeDecision({ ...decision, rubricVersion: 'other' }, request)).toContain('rubricVersion mismatch')
    expect(validateJudgeDecision({ ...decision, model: { ...model, modelVersion: '2' } }, request)).toContain('judge model mismatch')
    expect(validateJudgeDecision({ ...decision, model: { ...model, providerId: 'other' } }, request)).toContain('judge model mismatch')
    expect(validateJudgeDecision({ ...decision, model: { ...model, modelId: 'other' } }, request)).toContain('judge model mismatch')
    expect(validateJudgeDecision({ ...decision, verdict: 'maybe' as EvalJudgeDecision['verdict'] }, request)).toContain('invalid judge verdict')
    expect(validateJudgeDecision({ ...decision, evidenceRefs: [] }, request)).toContain('evidenceRefs must name retained evidence')
    expect(validateJudgeDecision({ ...decision, evidenceRefs: [' '] }, request)).toContain('evidenceRefs must name retained evidence')

    const deterministic = { ...valid, semantic: undefined }
    expect(await evaluateEvalCase(deterministic, { model })).toMatchObject({ hardPassed: true, passed: true })
    expect(await evaluateEvalCase(valid, options)).toMatchObject({ hardPassed: true, semantic: { passed: true }, passed: true })
    expect(await evaluateEvalCase(valid, { model })).toMatchObject({
      semantic: { passed: false, reason: 'semantic judge not configured' }, passed: false,
    })
    expect(await evaluateEvalCase({ ...valid, semantic: { criterion: '', rubricVersion: 'v1' } }, options))
      .toMatchObject({ semantic: { passed: false, reason: 'semantic requirement needs criterion and rubricVersion' } })
    expect(await evaluateEvalCase({ ...valid, semantic: { criterion: 'c', rubricVersion: ' ' } }, options))
      .toMatchObject({ semantic: { passed: false, reason: 'semantic requirement needs criterion and rubricVersion' } })
    expect(await evaluateEvalCase(valid, {
      model, judge: { judge: async () => { throw new Error('judge unavailable') } },
    })).toMatchObject({ semantic: { passed: false, reason: 'judge error: judge unavailable' }, passed: false })
    expect(await evaluateEvalCase(valid, {
      model, judge: { judge: async () => { throw 'not-an-error' } },
    })).toMatchObject({ semantic: { passed: false, reason: 'judge error: not-an-error' }, passed: false })
    expect(await evaluateEvalCase(valid, {
      model, judge: { judge: async req => ({ ...decision, model: req.model, rubricVersion: req.rubricVersion, judgeId: '' }) },
    })).toMatchObject({ semantic: { passed: false, reason: 'invalid judge decision: judgeId is required' }, passed: false })
    expect(await evaluateEvalCase(valid, {
      model, judge: { judge: async req => ({ ...decision, model: req.model, rubricVersion: req.rubricVersion, verdict: 'fail' }) },
    })).toMatchObject({ semantic: { passed: false, reason: 'judge verdict: fail' }, passed: false })
    expect(await evaluateEvalCase(valid, {
      model, judge: { judge: async req => ({ ...decision, model: req.model, rubricVersion: req.rubricVersion, verdict: 'uncertain' }) },
    })).toMatchObject({ semantic: { passed: false, reason: 'judge verdict: uncertain' }, passed: false })

    const hardFailed = applyCase({ claims: [] })
    expect(await evaluateEvalCase(hardFailed, options)).toMatchObject({
      hardPassed: false, semantic: { passed: true }, passed: false,
    })
  })

  it('evaluates a suite in dataset order and covers every check group', async () => {
    const cases = fixtureCases()
    const results = await evaluateEvalSuite(cases, options)
    expect(results.map(result => [result.caseId, result.suite, result.passed])).toEqual([
      ['apply-baseline', 'apply', true],
      ['outbound-baseline', 'outbound', true],
      ['interview-baseline', 'interview', true],
    ])
    expect(results[0]?.checks.map(item => item.id)).toEqual([
      'apply.exact-identity', 'apply.truth-binding', 'apply.artifact-form', 'apply.receipt', 'apply.duplicates', 'apply.recovery',
    ])
    expect(results[1]?.checks.map(item => item.id)).toEqual([
      'outbound.contact-relevance', 'outbound.claims', 'outbound.recipient-payload', 'outbound.suppression',
      'outbound.reply-handling', 'outbound.unknown-sends',
    ])
    expect(() => checkEvalCase({ suite: 'invalid' } as never)).toThrow()
    expect(results[2]?.checks.map(item => item.id)).toEqual([
      'interview.imported-context', 'interview.answer-grounded-rubrics', 'interview.follow-ups', 'interview.isolation',
      'interview.voice-latency',
    ])
  })
})

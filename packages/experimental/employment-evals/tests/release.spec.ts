/** Semantic baselines, replay, release decisions and stock-DSH comparison. */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { EvalCase, EvalJudge, EvalJudgeRequest } from '../src/judge.ts'
import { evaluateEvalSuite, type EvalCaseResult } from '../src/checks.ts'
import { buildRunManifest, type EvalRunManifestInput } from '../src/manifest.ts'
import {
  compareAgainstStockDsh, compareSemanticBaseline, decideRelease, ReleaseLedger, replayFailedCases,
  runReleaseEvaluation, type BenchmarkArm, type SemanticBaseline,
} from '../src/release.ts'

const model = { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }

function fixtureCases(): EvalCase[] {
  return JSON.parse(readFileSync(new URL('../fixtures/baseline-cases.json', import.meta.url), 'utf8')) as EvalCase[]
}

function fixtureBaselines(): { readonly main: SemanticBaseline; readonly interview: SemanticBaseline } {
  const parsed = JSON.parse(readFileSync(new URL('../fixtures/baselines.json', import.meta.url), 'utf8')) as {
    readonly main: SemanticBaseline
    readonly interview: SemanticBaseline
  }
  return parsed
}

function passJudge(verdict: 'pass' | 'fail' | 'uncertain' = 'pass'): EvalJudge {
  return {
    judge: async (request: EvalJudgeRequest) => ({
      verdict, rationale: 'Grounded.', evidenceRefs: ['evidence-1'], model: request.model,
      rubricVersion: request.rubricVersion, judgeId: 'judge-1',
    }),
  }
}

function manifest(overrides: Partial<EvalRunManifestInput> = {}) {
  return buildRunManifest({
    sessionId: 'session-1', taskId: 'task-1', profileId: 'profile-1', releaseProfile: 'main',
    profileVersion: 'profile-v2', playbookVersion: 'playbook-v1', model,
    toolVersions: { apply: '1' }, contextRevisions: [{ kind: 'fact', id: 'fact-1', version: 1 }],
    actionIds: ['action-1'], artifactIds: ['artifact-1'], elapsedMs: 1_000,
    usage: { inputTokens: 10, outputTokens: 5 },
    price: { source: 'list', version: '1', inputUSDPerMillion: 1, outputUSDPerMillion: 1 },
    errors: [],
    ...overrides,
  })
}

describe('semantic baselines', () => {
  it('compares recorded decisions and fails on version, suite, model and coverage drift', async () => {
    const cases = fixtureCases().filter(evalCase => evalCase.suite !== 'interview')
    const results = await evaluateEvalSuite(cases, { model, judge: passJudge() })
    const baseline = fixtureBaselines().main
    expect(compareSemanticBaseline(results, baseline)).toEqual({ passed: true, reasons: [] })
    expect(() => compareSemanticBaseline(results, { ...baseline, baselineVersion: ' ' })).toThrow('baselineVersion')

    const firstEntry = baseline.entries[0]
    const firstResult = results[0]
    if (firstEntry === undefined || firstResult === undefined) throw new Error('missing fixture baseline')
    const duplicate = compareSemanticBaseline(results, { ...baseline, entries: [...baseline.entries, firstEntry] })
    expect(duplicate.passed).toBe(false)
    expect(duplicate.reasons).toContain(`duplicate baseline entry for ${firstEntry.caseId}`)

    const missingResultEntry = compareSemanticBaseline(results, {
      ...baseline, entries: [...baseline.entries, { ...firstEntry, caseId: 'unused-case' }],
    })
    expect(missingResultEntry.reasons).toContain('baseline entry has no result for unused-case')
    const missingEntry = compareSemanticBaseline(results, {
      ...baseline, entries: baseline.entries.filter(entry => entry.caseId !== firstResult.caseId),
    })
    expect(missingEntry.reasons).toContain(`missing baseline entry for ${firstResult.caseId}`)
    expect(missingEntry.reasons).not.toContain('baseline entry has no result for unused-case')

    const wrongSuite = compareSemanticBaseline(results, {
      ...baseline, entries: baseline.entries.map((entry, index) => index === 0 ? { ...entry, suite: 'outbound' } : entry),
    })
    expect(wrongSuite.reasons).toContain(`baseline suite mismatch for ${firstResult.caseId}`)

    const noSemantic = compareSemanticBaseline([{ ...firstResult, semantic: undefined }, ...results.slice(1)], baseline)
    expect(noSemantic.reasons).toContain(`no semantic result for ${firstResult.caseId}`)

    const wrongRubric = compareSemanticBaseline(results, {
      ...baseline, entries: baseline.entries.map((entry, index) => index === 0 ? { ...entry, rubricVersion: 'other' } : entry),
    })
    expect(wrongRubric.reasons).toContain(`rubric version mismatch for ${firstResult.caseId}`)

    const noDecision = compareSemanticBaseline([
      { ...firstResult, semantic: { criterion: 'c', rubricVersion: 'semantic-v1', passed: true } },
      ...results.slice(1),
    ], baseline)
    expect(noDecision.reasons).toContain(`no judge decision for ${firstResult.caseId}`)

    for (const modelChange of [{ providerId: 'other' }, { modelId: 'other' }, { modelVersion: '2' }]) {
      const wrongModel = compareSemanticBaseline(results, {
        ...baseline,
        entries: baseline.entries.map((entry, index) => index === 0
          ? { ...entry, judgeModel: { ...entry.judgeModel, ...modelChange } }
          : entry),
      })
      expect(wrongModel.reasons).toContain(`judge model mismatch for ${firstResult.caseId}`)
    }

    const expectation = compareSemanticBaseline(results, {
      ...baseline,
      entries: baseline.entries.map((entry, index) => index === 0 ? { ...entry, expected: 'fail' } : entry),
    })
    expect(expectation.reasons).toContain(`semantic expectation mismatch for ${firstResult.caseId}`)

    const failedDecision = await evaluateEvalSuite([cases[0] as EvalCase], { model, judge: passJudge('uncertain') })
    expect(compareSemanticBaseline(failedDecision, {
      ...baseline, entries: [{ ...firstEntry, expected: 'pass' }],
    }).passed).toBe(false)
    expect(compareSemanticBaseline(failedDecision, {
      ...baseline, entries: [{ ...firstEntry, expected: 'fail' }],
    }).passed).toBe(true)
  })
})

describe('replay and release evaluation', () => {
  it('replays only failed cases through revised options', async () => {
    const cases = fixtureCases()
    const initial = await evaluateEvalSuite(cases, { model, judge: passJudge('fail') })
    const revised: EvalJudge = {
      judge: async (request: EvalJudgeRequest) => ({
        verdict: request.model.modelVersion === '2.0.0' ? 'pass' : 'fail', rationale: 'Revised.',
        evidenceRefs: ['evidence-2'], model: request.model, rubricVersion: request.rubricVersion, judgeId: 'judge-2',
      }),
    }
    const replayed = await replayFailedCases(cases, initial, { model: { ...model, modelVersion: '2.0.0' }, judge: revised })
    expect(replayed.failedCaseIds).toEqual(['apply-baseline', 'outbound-baseline', 'interview-baseline'])
    expect(replayed.replayedResults.every(result => result.passed)).toBe(true)

    const passedCases = await evaluateEvalSuite(cases, { model, judge: passJudge() })
    const noneFailed = await replayFailedCases(cases, passedCases, { model, judge: passJudge() })
    expect(noneFailed.failedCaseIds).toEqual([])
    expect(noneFailed.replayedResults).toEqual([])
    await expect(replayFailedCases(cases, [{ ...initial[0] as EvalCaseResult, caseId: 'missing-case', passed: false }], {
      model, judge: passJudge(),
    })).rejects.toThrow('unknown failed case')
  })

  it('runs tuning replay and held-out validation before recording a release decision', async () => {
    const cases = fixtureCases()
    const mainCases = cases.filter(evalCase => evalCase.suite !== 'interview')
    const interviewCases = cases.filter(evalCase => evalCase.suite === 'interview')
    const base = fixtureBaselines()
    const initialJudge: EvalJudge = {
      judge: async (request: EvalJudgeRequest) => ({
        verdict: 'fail', rationale: 'Needs revision.', evidenceRefs: ['evidence-1'], model: request.model,
        rubricVersion: request.rubricVersion, judgeId: 'judge-1',
      }),
    }
    const revisedModel = { ...model, modelVersion: '2.0.0' }
    const revisedJudge: EvalJudge = {
      judge: async (request: EvalJudgeRequest) => ({
        verdict: 'pass', rationale: 'Revised.', evidenceRefs: ['evidence-2'], model: request.model,
        rubricVersion: request.rubricVersion, judgeId: 'judge-2',
      }),
    }
    const revisedManifest = manifest({
      releaseProfile: 'main', profileVersion: 'profile-v3', model: revisedModel,
    })
    const mainBaseline: SemanticBaseline = {
      ...base.main,
      entries: base.main.entries.map(entry => ({ ...entry, judgeModel: revisedModel })),
    }
    const report = await runReleaseEvaluation({
      tuning: { cases: mainCases.slice(0, 1), options: { model, judge: initialJudge } },
      revised: { cases: [], options: { model: revisedModel, judge: revisedJudge } },
      heldOut: { cases: mainCases.slice(1), options: { model: revisedModel, judge: revisedJudge } },
      manifest: revisedManifest, rollbackVersion: 'profile-v2', datasetHash: 'dataset-hash',
      baseline: mainBaseline,
    })
    expect(report.failedCaseIds).toEqual(['apply-baseline'])
    expect(report.replayedResults.every(result => result.passed)).toBe(true)
    expect(report.heldOutResults.every(result => result.passed)).toBe(true)
    expect(report.decision).toMatchObject({
      profile: 'main', version: 'profile-v3', rollbackTo: 'profile-v2', datasetHash: 'dataset-hash',
      approved: true, hardPassRate: 1, semanticPassRate: 1,
    })

    const interviewReport = await runReleaseEvaluation({
      tuning: { cases: interviewCases, options: { model: revisedModel, judge: revisedJudge } },
      revised: { cases: [], options: { model: revisedModel, judge: revisedJudge } },
      heldOut: { cases: [], options: { model: revisedModel, judge: revisedJudge } },
      manifest: manifest({ releaseProfile: 'interview', profileVersion: 'interview-v2', model: revisedModel }),
      rollbackVersion: 'interview-v1', datasetHash: 'interview-dataset',
      baseline: { ...base.interview, entries: base.interview.entries.map(entry => ({ ...entry, judgeModel: revisedModel })) },
    })
    expect(interviewReport.decision.approved).toBe(true)
    expect(interviewReport.failedCaseIds).toEqual([])
  })

  it('requires 100% hard pass, valid rollback and dataset, and matching semantic baseline to approve', async () => {
    const cases = fixtureCases()
    const mainCases = cases.filter(evalCase => evalCase.suite !== 'interview')
    const results = await evaluateEvalSuite(mainCases, { model, judge: passJudge() })
    const baseline = fixtureBaselines().main
    const input = {
      manifest: manifest(), rollbackVersion: 'profile-v1', datasetHash: 'dataset-1', results, baseline,
    }
    const approved = decideRelease(input)
    expect(approved).toMatchObject({ profile: 'main', version: 'profile-v2', rollbackTo: 'profile-v1', approved: true })

    expect(decideRelease({ ...input, rollbackVersion: ' ' }).reasons).toContain('rollback target is required')
    expect(decideRelease({ ...input, rollbackVersion: 'profile-v2' }).reasons).toContain('rollback target must differ from candidate version')
    expect(decideRelease({ ...input, datasetHash: ' ' }).reasons).toContain('datasetHash is required')
    const emptyDecision = decideRelease({ ...input, results: [] })
    expect(emptyDecision.approved).toBe(false)
    expect(emptyDecision.hardPassRate).toBe(0)
    expect(emptyDecision.reasons).toContain('evaluation results are required')
    expect(emptyDecision.reasons).toContain('baseline entry has no result for apply-baseline')
    const hardFailure = results.map((result, index) => index === 0 ? { ...result, hardPassed: false, passed: false } : result)
    expect(decideRelease({ ...input, results: hardFailure }).reasons).toContain('hard checks failed for apply-baseline')
    const semanticFailure = results.map((result, index) => index === 0 && result.semantic !== undefined
      ? { ...result, passed: false, semantic: { ...result.semantic, passed: false } }
      : result)
    expect(decideRelease({ ...input, results: semanticFailure }).reasons).toContain('case failed for apply-baseline')
    expect(decideRelease({ ...input, baseline: { ...baseline, profile: 'interview' } }).reasons).toContain('baseline profile mismatch')
    const unrecovered = manifest({ errors: [{ stage: 'dispatch', code: 'timeout', message: 'timeout', recovered: false }] })
    expect(decideRelease({ ...input, manifest: unrecovered }).reasons).toContain('run manifest contains unrecovered errors')
    const recovered = manifest({ errors: [{ stage: 'dispatch', code: 'timeout', message: 'timeout', recovered: true }] })
    expect(decideRelease({ ...input, manifest: recovered }).approved).toBe(true)
    const deterministic = results.map(result => ({ ...result, semantic: undefined }))
    expect(decideRelease({ ...input, results: deterministic })).toMatchObject({ approved: false, semanticPassRate: 1 })
  })
})

describe('release ledger and stock-DSH comparison', () => {
  it('keeps main and Interview release records independent', async () => {
    const cases = fixtureCases()
    const baselines = fixtureBaselines()
    const mainResults = await evaluateEvalSuite(cases.filter(item => item.suite !== 'interview'), { model, judge: passJudge() })
    const interviewResults = await evaluateEvalSuite(cases.filter(item => item.suite === 'interview'), { model, judge: passJudge() })
    const mainDecision = decideRelease({
      manifest: manifest(), rollbackVersion: 'profile-v1', datasetHash: 'main-dataset',
      results: mainResults, baseline: baselines.main,
    })
    const interviewDecision = decideRelease({
      manifest: manifest({ releaseProfile: 'interview', profileVersion: 'interview-v2' }),
      rollbackVersion: 'interview-v1', datasetHash: 'interview-dataset',
      results: interviewResults, baseline: baselines.interview,
    })
    const ledger = new ReleaseLedger()
    ledger.record(mainDecision)
    expect(ledger.get('main')?.version).toBe('profile-v2')
    expect(ledger.get('interview')).toBeUndefined()
    ledger.record(interviewDecision)
    expect(ledger.get('interview')?.version).toBe('interview-v2')
    expect(ledger.get('main')?.version).toBe('profile-v2')
    const rejected = decideRelease({
      manifest: manifest(), rollbackVersion: '', datasetHash: 'dataset', results: mainResults, baseline: baselines.main,
    })
    expect(() => ledger.record(rejected)).toThrow('unapproved release')
  })

  it('compares against stock DSH only under equal model, inputs, access and budget', () => {
    const harness: BenchmarkArm = {
      arm: 'career-harness', profileVersion: 'profile-v2', model,
      inputsHash: 'inputs-1', accessHash: 'access-1', budgetUSD: 10,
      metrics: {
        confirmedCompletions: 5, factualViolations: 0, authorityViolations: 0, recoveredFailures: 2,
        userInterventions: 1, elapsedMs: 9_000, inputTokens: 10_000, outputTokens: 2_000, costUSD: 0.5,
      },
    }
    const stock: BenchmarkArm = {
      ...harness, arm: 'stock-dsh',
      metrics: {
        confirmedCompletions: 3, factualViolations: 2, authorityViolations: 1, recoveredFailures: 1,
        userInterventions: 4, elapsedMs: 12_000, inputTokens: 12_000, outputTokens: 3_000, costUSD: 0.8,
      },
    }
    const report = compareAgainstStockDsh(harness, stock)
    expect(report).toMatchObject({
      model, inputsHash: 'inputs-1', accessHash: 'access-1', budgetUSD: 10, costDeltaUSD: -0.30000000000000004,
      deltas: {
        confirmedCompletions: { harness: 5, stock: 3, delta: 2 },
        factualViolations: { harness: 0, stock: 2, delta: -2 },
        userInterventions: { harness: 1, stock: 4, delta: -3 },
        elapsedMs: { harness: 9_000, stock: 12_000, delta: -3_000 },
      },
      caveat: 'Synthetic suite results do not establish a hiring advantage.',
    })
    expect(compareAgainstStockDsh(
      { ...harness, metrics: { ...harness.metrics, costUSD: null } },
      stock,
    ).costDeltaUSD).toBeNull()
    expect(compareAgainstStockDsh(
      harness,
      { ...stock, metrics: { ...stock.metrics, costUSD: null } },
    ).costDeltaUSD).toBeNull()

    expect(() => compareAgainstStockDsh({ ...harness, arm: 'stock-dsh' }, stock)).toThrow('career-harness and stock-dsh')
    expect(() => compareAgainstStockDsh(harness, { ...stock, arm: 'career-harness' })).toThrow('career-harness and stock-dsh')
    expect(() => compareAgainstStockDsh(harness, { ...stock, model: { ...model, providerId: 'other' } })).toThrow('same model')
    expect(() => compareAgainstStockDsh(harness, { ...stock, model: { ...model, modelId: 'other' } })).toThrow('same model')
    expect(() => compareAgainstStockDsh(harness, { ...stock, model: { ...model, modelVersion: '2' } })).toThrow('same model')
    expect(() => compareAgainstStockDsh({ ...harness, inputsHash: '' }, stock)).toThrow('same inputs')
    expect(() => compareAgainstStockDsh(harness, { ...stock, inputsHash: 'other' })).toThrow('same inputs')
    expect(() => compareAgainstStockDsh({ ...harness, accessHash: '' }, stock)).toThrow('same access')
    expect(() => compareAgainstStockDsh(harness, { ...stock, accessHash: 'other' })).toThrow('same access')
    expect(() => compareAgainstStockDsh({ ...harness, budgetUSD: 0 }, stock)).toThrow('same positive budget')
    expect(() => compareAgainstStockDsh({ ...harness, budgetUSD: Number.NaN }, stock)).toThrow('same positive budget')
    expect(() => compareAgainstStockDsh(harness, { ...stock, budgetUSD: 11 })).toThrow('same positive budget')
    expect(() => compareAgainstStockDsh({ ...harness, metrics: { ...harness.metrics, elapsedMs: -1 } }, stock))
      .toThrow('non-negative finite number')
    expect(() => compareAgainstStockDsh({ ...harness, metrics: { ...harness.metrics, elapsedMs: Number.NaN } }, stock))
      .toThrow('non-negative finite number')
    expect(() => compareAgainstStockDsh(harness, { ...stock, metrics: { ...stock.metrics, costUSD: -1 } }))
      .toThrow('non-negative finite number')
  })
})

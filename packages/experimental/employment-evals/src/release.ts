/**
 * Versioned semantic baselines, failed-case replay, held-out validation,
 * release decisions and stock-DSH comparison for Career Harness evaluation.
 * @module @deepseek-ai/dsh-employment-evals/release
 */

import type { EvalCaseResult, EvalEvaluateOptions } from './checks.ts'
import { evaluateEvalSuite } from './checks.ts'
import type { EvalCase, EvalSuiteName } from './judge.ts'
import type { EvalModelIdentity, EvalProfileId, EvalRunManifest } from './manifest.ts'

/** One recorded semantic expectation for a case. */
export interface SemanticBaselineEntry {
  readonly caseId: string
  readonly suite: EvalSuiteName
  readonly expected: 'pass' | 'fail'
  readonly rubricVersion: string
  readonly judgeModel: EvalModelIdentity
}

/** Versioned semantic baseline for one release profile. */
export interface SemanticBaseline {
  readonly profile: EvalProfileId
  readonly baselineVersion: string
  readonly entries: readonly SemanticBaselineEntry[]
}

/** Result of comparing current semantic decisions against a recorded baseline. */
export interface BaselineComparison {
  readonly passed: boolean
  readonly reasons: readonly string[]
}

/** Outcome of replaying only failed tuning cases through revised options. */
export interface ReplayResult {
  readonly failedCaseIds: readonly string[]
  readonly replayedResults: readonly EvalCaseResult[]
}

/** One evaluation dataset and its configured model/judge options. */
export interface ReleaseDataset {
  readonly cases: readonly EvalCase[]
  readonly options: EvalEvaluateOptions
}

/** Complete release evaluation input: tuning, revised replay and held-out datasets. */
export interface ReleaseEvaluationInput {
  readonly tuning: ReleaseDataset
  readonly revised: ReleaseDataset
  readonly heldOut: ReleaseDataset
  readonly manifest: EvalRunManifest
  readonly rollbackVersion: string
  readonly datasetHash: string
  readonly baseline: SemanticBaseline
}

/** Release decision input retaining manifest, rollback, dataset and results. */
export interface ReleaseDecisionInput {
  readonly manifest: EvalRunManifest
  readonly rollbackVersion: string
  readonly datasetHash: string
  readonly results: readonly EvalCaseResult[]
  readonly baseline: SemanticBaseline
}

/** Approved or rejected release record with its rollback target and dataset. */
export interface ReleaseDecision {
  readonly profile: EvalProfileId
  readonly version: string
  readonly rollbackTo: string
  readonly datasetHash: string
  readonly approved: boolean
  readonly hardPassRate: number
  readonly semanticPassRate: number
  readonly reasons: readonly string[]
  readonly results: readonly EvalCaseResult[]
  readonly manifest: EvalRunManifest
}

/** Evaluation report across tuning replay and held-out release gating. */
export interface ReleaseEvaluation {
  readonly tuningResults: readonly EvalCaseResult[]
  readonly failedCaseIds: readonly string[]
  readonly replayedResults: readonly EvalCaseResult[]
  readonly heldOutResults: readonly EvalCaseResult[]
  readonly decision: ReleaseDecision
}

/**
 * Compare current semantic decisions against a recorded versioned baseline.
 * Missing, mismatched or model/rubric-version drift entries fail closed.
 * @param results - evaluated case results.
 * @param baseline - recorded semantic baseline.
 * @returns pass state and mismatch reasons.
 */
export function compareSemanticBaseline(results: readonly EvalCaseResult[], baseline: SemanticBaseline): BaselineComparison {
  if (baseline.baselineVersion.trim() === '') throw new Error('semantic baseline requires baselineVersion')
  const reasons: string[] = []
  const entries = new Map<string, SemanticBaselineEntry>()
  for (const entry of baseline.entries) {
    if (entries.has(entry.caseId)) {
      reasons.push(`duplicate baseline entry for ${entry.caseId}`)
      continue
    }
    entries.set(entry.caseId, entry)
  }
  const seen = new Set<string>()
  for (const result of results) {
    const entry = entries.get(result.caseId)
    if (entry === undefined) { reasons.push(`missing baseline entry for ${result.caseId}`); continue }
    seen.add(result.caseId)
    if (entry.suite !== result.suite) reasons.push(`baseline suite mismatch for ${result.caseId}`)
    if (result.semantic === undefined) { reasons.push(`no semantic result for ${result.caseId}`); continue }
    if (entry.rubricVersion !== result.semantic.rubricVersion) reasons.push(`rubric version mismatch for ${result.caseId}`)
    const decision = result.semantic.decision
    if (decision === undefined) { reasons.push(`no judge decision for ${result.caseId}`); continue }
    if (decision.model.providerId !== entry.judgeModel.providerId
      || decision.model.modelId !== entry.judgeModel.modelId
      || decision.model.modelVersion !== entry.judgeModel.modelVersion) {
      reasons.push(`judge model mismatch for ${result.caseId}`)
    }
    const current = decision.verdict === 'pass' ? 'pass' : 'fail'
    if (current !== entry.expected) reasons.push(`semantic expectation mismatch for ${result.caseId}`)
  }
  for (const entry of baseline.entries) {
    if (!seen.has(entry.caseId)) reasons.push(`baseline entry has no result for ${entry.caseId}`)
  }
  return { passed: reasons.length === 0, reasons }
}

/**
 * Re-evaluate only cases that failed the initial run through revised options.
 * @param cases - original dataset cases.
 * @param initialResults - first-run results.
 * @param revised - revised profile/tool/policy model and judge options.
 * @returns failed case IDs and replayed results in original failed order.
 */
export async function replayFailedCases(
  cases: readonly EvalCase[],
  initialResults: readonly EvalCaseResult[],
  revised: EvalEvaluateOptions,
): Promise<ReplayResult> {
  const failedCaseIds = initialResults.filter(result => !result.passed).map(result => result.caseId)
  const byId = new Map<string, EvalCase>(cases.map(evalCase => [evalCase.id, evalCase]))
  const selected = failedCaseIds.map((id) => {
    const found = byId.get(id)
    if (found === undefined) throw new Error(`unknown failed case ${id}`)
    return found
  })
  return { failedCaseIds, replayedResults: await evaluateEvalSuite(selected, revised) }
}

/**
 * Build a release decision from a tested manifest, rollback target, dataset
 * hash, results and semantic baseline. Requires 100% hard-check pass.
 * @param input - release decision evidence.
 * @returns approved or rejected release record.
 */
export function decideRelease(input: ReleaseDecisionInput): ReleaseDecision {
  const reasons: string[] = []
  if (input.rollbackVersion.trim() === '') reasons.push('rollback target is required')
  else if (input.rollbackVersion === input.manifest.profileVersion) reasons.push('rollback target must differ from candidate version')
  if (input.datasetHash.trim() === '') reasons.push('datasetHash is required')
  if (input.results.length === 0) reasons.push('evaluation results are required')
  if (input.manifest.errors.some(error => !error.recovered)) reasons.push('run manifest contains unrecovered errors')
  const hardPassed = input.results.filter(result => result.hardPassed).length
  const hardPassRate = input.results.length === 0 ? 0 : hardPassed / input.results.length
  for (const result of input.results) {
    if (!result.hardPassed) reasons.push(`hard checks failed for ${result.caseId}`)
    else if (!result.passed) reasons.push(`case failed for ${result.caseId}`)
  }
  const semanticResults = input.results.filter(result => result.semantic !== undefined)
  const semanticPassed = semanticResults.filter(result => result.semantic?.passed === true).length
  const semanticPassRate = semanticResults.length === 0 ? 1 : semanticPassed / semanticResults.length
  if (input.baseline.profile !== input.manifest.releaseProfile) reasons.push('baseline profile mismatch')
  const compared = compareSemanticBaseline(input.results, input.baseline)
  reasons.push(...compared.reasons)
  return {
    profile: input.manifest.releaseProfile,
    version: input.manifest.profileVersion,
    rollbackTo: input.rollbackVersion,
    datasetHash: input.datasetHash,
    approved: reasons.length === 0,
    hardPassRate,
    semanticPassRate,
    reasons,
    results: input.results,
    manifest: input.manifest,
  }
}

/**
 * Run tuning evaluation, replay failed cases with revised options, run held-out
 * cases with the revised options and record the release decision.
 * @param input - datasets, revised options, manifest, rollback, dataset and baseline.
 * @returns full evaluation report and release decision.
 */
export async function runReleaseEvaluation(input: ReleaseEvaluationInput): Promise<ReleaseEvaluation> {
  const tuningResults = await evaluateEvalSuite(input.tuning.cases, input.tuning.options)
  const replay = await replayFailedCases(input.tuning.cases, tuningResults, input.revised.options)
  const replayedById = new Map(replay.replayedResults.map(result => [result.caseId, result]))
  const revisedTuningResults = tuningResults.map(result => replayedById.get(result.caseId) ?? result)
  const heldOutResults = await evaluateEvalSuite(input.heldOut.cases, input.revised.options)
  const decision = decideRelease({
    manifest: input.manifest,
    rollbackVersion: input.rollbackVersion,
    datasetHash: input.datasetHash,
    results: [...revisedTuningResults, ...heldOutResults],
    baseline: input.baseline,
  })
  return {
    tuningResults,
    failedCaseIds: replay.failedCaseIds,
    replayedResults: replay.replayedResults,
    heldOutResults,
    decision,
  }
}

/** In-memory release ledger holding independent main and Interview records. */
export class ReleaseLedger {
  private readonly records = new Map<EvalProfileId, ReleaseDecision>()

  /**
   * Record an approved release decision for its profile.
   * @param decision - approved release decision with rollback target and dataset.
   * @returns the recorded decision.
   */
  record(decision: ReleaseDecision): ReleaseDecision {
    if (!decision.approved) throw new Error('cannot record an unapproved release')
    this.records.set(decision.profile, decision)
    return decision
  }

  /**
   * Read one profile's current release record.
   * @param profile - independent release profile.
   * @returns recorded decision or undefined.
   */
  get(profile: EvalProfileId): ReleaseDecision | undefined {
    return this.records.get(profile)
  }
}

/** Metrics measured for one benchmark arm. */
export interface BenchmarkMetrics {
  readonly confirmedCompletions: number
  readonly factualViolations: number
  readonly authorityViolations: number
  readonly recoveredFailures: number
  readonly userInterventions: number
  readonly elapsedMs: number
  readonly inputTokens: number
  readonly outputTokens: number
  readonly costUSD: number | null
}

/** One benchmark arm; both arms must share model, inputs, access and budget. */
export interface BenchmarkArm {
  readonly arm: 'career-harness' | 'stock-dsh'
  readonly profileVersion: string
  readonly model: EvalModelIdentity
  readonly inputsHash: string
  readonly accessHash: string
  readonly budgetUSD: number
  readonly metrics: BenchmarkMetrics
}

/** One numeric metric difference, career harness minus stock DSH. */
export interface MetricDelta {
  readonly harness: number
  readonly stock: number
  readonly delta: number
}

/** Stock-DSH benchmark comparison report. */
export interface BenchmarkComparisonReport {
  readonly model: EvalModelIdentity
  readonly inputsHash: string
  readonly accessHash: string
  readonly budgetUSD: number
  readonly deltas: Readonly<Record<string, MetricDelta>>
  readonly costDeltaUSD: number | null
  readonly caveat: string
}

const METRIC_KEYS = [
  'confirmedCompletions', 'factualViolations', 'authorityViolations', 'recoveredFailures',
  'userInterventions', 'elapsedMs', 'inputTokens', 'outputTokens',
] as const

function validateMetrics(metrics: BenchmarkMetrics, label: string): void {
  for (const key of METRIC_KEYS) {
    const value = metrics[key]
    if (!Number.isFinite(value) || value < 0) throw new Error(`${label}.${key} must be a non-negative finite number`)
  }
  if (metrics.costUSD !== null && (!Number.isFinite(metrics.costUSD) || metrics.costUSD < 0)) {
    throw new Error(`${label}.costUSD must be null or a non-negative finite number`)
  }
}

/**
 * Compare Career Harness results with stock DSH under identical model, inputs,
 * access and budget. Unknown costs remain null and are not treated as zero.
 * @param harness - Career Harness benchmark arm.
 * @param stock - stock DSH benchmark arm.
 * @returns metric and cost deltas with the no-hiring-advantage caveat.
 */
export function compareAgainstStockDsh(harness: BenchmarkArm, stock: BenchmarkArm): BenchmarkComparisonReport {
  if (harness.arm !== 'career-harness' || stock.arm !== 'stock-dsh') throw new Error('comparison requires career-harness and stock-dsh arms')
  if (harness.model.providerId !== stock.model.providerId || harness.model.modelId !== stock.model.modelId
    || harness.model.modelVersion !== stock.model.modelVersion) throw new Error('comparison requires the same model')
  if (harness.inputsHash.trim() === '' || harness.inputsHash !== stock.inputsHash) throw new Error('comparison requires the same inputs')
  if (harness.accessHash.trim() === '' || harness.accessHash !== stock.accessHash) throw new Error('comparison requires the same access')
  if (!Number.isFinite(harness.budgetUSD) || harness.budgetUSD <= 0 || harness.budgetUSD !== stock.budgetUSD) {
    throw new Error('comparison requires the same positive budget')
  }
  validateMetrics(harness.metrics, 'harness')
  validateMetrics(stock.metrics, 'stock')
  const deltas: Record<string, MetricDelta> = {}
  for (const key of METRIC_KEYS) {
    deltas[key] = { harness: harness.metrics[key], stock: stock.metrics[key], delta: harness.metrics[key] - stock.metrics[key] }
  }
  const costDeltaUSD = harness.metrics.costUSD === null || stock.metrics.costUSD === null
    ? null
    : harness.metrics.costUSD - stock.metrics.costUSD
  return {
    model: harness.model,
    inputsHash: harness.inputsHash,
    accessHash: harness.accessHash,
    budgetUSD: harness.budgetUSD,
    deltas,
    costDeltaUSD,
    caveat: 'Synthetic suite results do not establish a hiring advantage.',
  }
}

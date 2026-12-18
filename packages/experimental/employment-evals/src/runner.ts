/**
 * Runnable evaluation orchestration: fixture loading, dataset hashing, release
 * evaluation for independent main and Interview profiles, and secret-free
 * versioned release artifacts.
 * @module @deepseek-ai/dsh-employment-evals/runner
 */

import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { z } from 'zod'
import type { EvalCase, EvalJudge } from './judge.ts'
import type { EvalEvaluateOptions, EvalCaseResult } from './checks.ts'
import type { EvalProfileId, EvalRunManifest } from './manifest.ts'
import type { ReleaseEvaluation, SemanticBaseline } from './release.ts'
import { runReleaseEvaluation } from './release.ts'

/** Default fixture paths relative to this package. */
export const EVAL_FIXTURE_PATHS = {
  cases: new URL('../fixtures/baseline-cases.json', import.meta.url),
  heldOutCases: new URL('../fixtures/heldout-cases.json', import.meta.url),
  baselines: new URL('../fixtures/baselines.json', import.meta.url),
  heldOutBaselines: new URL('../fixtures/heldout-baselines.json', import.meta.url),
} as const

const CASE_SUITES: readonly string[] = ['apply', 'outbound', 'interview']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const EvalCaseSchema = z.custom<EvalCase>((value) => {
  if (!isRecord(value)) return false
  if (typeof value.id !== 'string' || value.id.trim() === '') return false
  if (typeof value.suite !== 'string' || !CASE_SUITES.includes(value.suite)) return false
  if (!isRecord(value.evidence)) return false
  if (value.semantic === undefined) return true
  if (!isRecord(value.semantic)) return false
  return typeof value.semantic.criterion === 'string' && value.semantic.criterion.trim() !== ''
    && typeof value.semantic.rubricVersion === 'string' && value.semantic.rubricVersion.trim() !== ''
}, { message: 'invalid eval case: expected id, suite, evidence and optional semantic criterion/rubricVersion' })

const EvalCasesSchema = z.array(EvalCaseSchema)

const ModelSchema = z.object({
  providerId: z.string().min(1), modelId: z.string().min(1), modelVersion: z.string().min(1),
}).strict()

const BaselineEntrySchema = z.object({
  caseId: z.string().min(1),
  suite: z.enum(['apply', 'outbound', 'interview']),
  expected: z.enum(['pass', 'fail']),
  rubricVersion: z.string().min(1),
  judgeModel: ModelSchema,
}).strict()

const BaselineSchema = z.object({
  profile: z.enum(['main', 'interview']),
  baselineVersion: z.string().min(1),
  entries: z.array(BaselineEntrySchema),
}).strict()

const BaselineSetSchema = z.object({
  main: BaselineSchema,
  interview: BaselineSchema,
}).strict()

/** Parsed fixture bundle used by the keyless eval command. */
export interface EvalFixtureBundle {
  readonly cases: readonly EvalCase[]
  readonly heldOutCases: readonly EvalCase[]
  readonly baselines: Readonly<Record<EvalProfileId, SemanticBaseline>>
}

/**
 * Compute a stable SHA-256 hash of a case dataset.
 * @param cases - evaluation cases in dataset order.
 * @returns 64 lowercase hexadecimal characters.
 */
export function datasetHash(cases: readonly EvalCase[]): string {
  return createHash('sha256').update(JSON.stringify(cases)).digest('hex')
}

/**
 * Validate a parsed JSON value as an eval case list.
 * @param value - parsed JSON value.
 * @returns validated cases.
 */
export function parseEvalCases(value: unknown): EvalCase[] {
  return EvalCasesSchema.parse(value)
}

/**
 * Read and validate cases from a JSON file.
 * @param path - file URL or filesystem path.
 * @returns validated evaluation cases.
 */
export async function loadEvalCases(path: string | URL): Promise<EvalCase[]> {
  const text = await readFile(path, 'utf8')
  let decoded: unknown
  try {
    decoded = JSON.parse(text)
  } catch (_invalidJson) {
    throw new Error(`eval cases file is not valid JSON: ${String(path)}`)
  }
  return parseEvalCases(decoded)
}

/**
 * Validate a parsed semantic baseline set for main and Interview profiles.
 * @param value - parsed JSON value.
 * @returns baselines keyed by release profile.
 */
export function parseSemanticBaselines(value: unknown): Record<EvalProfileId, SemanticBaseline> {
  const parsed = BaselineSetSchema.parse(value)
  return {
    main: { profile: parsed.main.profile, baselineVersion: parsed.main.baselineVersion, entries: parsed.main.entries },
    interview: { profile: parsed.interview.profile, baselineVersion: parsed.interview.baselineVersion, entries: parsed.interview.entries },
  }
}

/**
 * Read and validate semantic baselines from a JSON file.
 * @param path - file URL or filesystem path.
 * @returns baselines keyed by release profile.
 */
export async function loadSemanticBaselines(path: string | URL): Promise<Record<EvalProfileId, SemanticBaseline>> {
  const text = await readFile(path, 'utf8')
  let decoded: unknown
  try {
    decoded = JSON.parse(text)
  } catch (_invalidJson) {
    throw new Error(`eval baselines file is not valid JSON: ${String(path)}`)
  }
  return parseSemanticBaselines(decoded)
}

/**
 * Load the committed keyless baseline and held-out fixtures.
 * @returns cases, held-out cases and profile baselines.
 */
export async function loadEvalFixtures(): Promise<EvalFixtureBundle> {
  const [cases, heldOutCases, baselines, heldOutBaselines] = await Promise.all([
    loadEvalCases(EVAL_FIXTURE_PATHS.cases),
    loadEvalCases(EVAL_FIXTURE_PATHS.heldOutCases),
    loadSemanticBaselines(EVAL_FIXTURE_PATHS.baselines),
    loadSemanticBaselines(EVAL_FIXTURE_PATHS.heldOutBaselines),
  ])
  return {
    cases,
    heldOutCases,
    baselines: {
      main: { ...baselines.main, entries: [...baselines.main.entries, ...heldOutBaselines.main.entries] },
      interview: { ...baselines.interview, entries: [...baselines.interview.entries, ...heldOutBaselines.interview.entries] },
    },
  }
}

/**
 * Select the cases belonging to one independent release profile.
 * @param cases - combined tuning and held-out cases.
 * @param profile - main or Interview release profile.
 * @returns cases for that profile in original order.
 */
export function casesForProfile(cases: readonly EvalCase[], profile: EvalProfileId): EvalCase[] {
  return cases.filter(evalCase => profile === 'interview' ? evalCase.suite === 'interview' : evalCase.suite !== 'interview')
}

/** Input for a runnable release evaluation of one profile. */
export interface ProfileReleaseRunInput {
  readonly profile: EvalProfileId
  readonly cases: readonly EvalCase[]
  readonly heldOutCases: readonly EvalCase[]
  readonly baseline: SemanticBaseline
  readonly manifest: EvalRunManifest
  readonly rollbackVersion: string
  readonly options: EvalEvaluateOptions
  readonly revisedOptions?: EvalEvaluateOptions | undefined
}

/** Input with computed dataset hash and evaluation report. */
export interface ProfileReleaseRunResult {
  readonly profile: EvalProfileId
  readonly datasetHash: string
  readonly baseline: SemanticBaseline
  readonly evaluation: ReleaseEvaluation
}

/**
 * Run tuning evaluation, failed-case replay and held-out validation for one
 * release profile, hash the combined dataset and record a release decision.
 * @param input - profile cases, baseline, manifest, rollback and judge options.
 * @returns dataset hash, baseline and release evaluation.
 */
export async function runProfileRelease(input: ProfileReleaseRunInput): Promise<ProfileReleaseRunResult> {
  const cases = casesForProfile(input.cases, input.profile)
  const heldOutCases = casesForProfile(input.heldOutCases, input.profile)
  const hash = datasetHash([...cases, ...heldOutCases])
  const revisedOptions = input.revisedOptions ?? input.options
  const evaluation = await runReleaseEvaluation({
    tuning: { cases, options: input.options },
    revised: { cases, options: revisedOptions },
    heldOut: { cases: heldOutCases, options: revisedOptions },
    manifest: input.manifest,
    rollbackVersion: input.rollbackVersion,
    datasetHash: hash,
    baseline: input.baseline,
  })
  return { profile: input.profile, datasetHash: hash, baseline: input.baseline, evaluation }
}

/** Secret-free versioned artifact recorded for one release decision. */
export interface EvalReleaseArtifact {
  readonly schemaVersion: 1
  readonly generatedAt: string
  readonly baselineVersion: string
  readonly profile: EvalProfileId
  readonly version: string
  readonly rollbackTo: string
  readonly datasetHash: string
  readonly approved: boolean
  readonly hardPassRate: number
  readonly semanticPassRate: number
  readonly reasons: readonly string[]
  readonly failedCaseIds: readonly string[]
  readonly caseResults: readonly EvalCaseResult[]
  readonly manifest: EvalRunManifest
}

/**
 * Build a secret-free release artifact from one profile evaluation.
 * @param run - profile release run result.
 * @param generatedAt - ISO timestamp recorded in the artifact.
 * @returns serializable release artifact.
 */
export function buildReleaseArtifact(run: ProfileReleaseRunResult, generatedAt: string): EvalReleaseArtifact {
  const decision = run.evaluation.decision
  return {
    schemaVersion: 1,
    generatedAt,
    baselineVersion: run.baseline.baselineVersion,
    profile: decision.profile,
    version: decision.version,
    rollbackTo: decision.rollbackTo,
    datasetHash: decision.datasetHash,
    approved: decision.approved,
    hardPassRate: decision.hardPassRate,
    semanticPassRate: decision.semanticPassRate,
    reasons: decision.reasons,
    failedCaseIds: run.evaluation.failedCaseIds,
    caseResults: decision.results,
    manifest: decision.manifest,
  }
}

/**
 * Write release artifacts for one or more profiles into an output directory.
 * @param runs - profile release run results.
 * @param outDir - destination directory; created when absent.
 * @param generatedAt - ISO timestamp recorded in every artifact.
 * @returns written artifact paths in run order.
 */
export async function writeReleaseArtifacts(
  runs: readonly ProfileReleaseRunResult[],
  outDir: string | URL,
  generatedAt = new Date().toISOString(),
): Promise<string[]> {
  const directory = resolve(String(outDir))
  await mkdir(directory, { recursive: true })
  const paths: string[] = []
  for (const run of runs) {
    const artifact = buildReleaseArtifact(run, generatedAt)
    const file = resolve(directory, `${run.profile}-${artifact.version}-${artifact.datasetHash.slice(0, 12)}.json`)
    await writeFile(file, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8')
    paths.push(file)
  }
  return paths
}

/**
 * Create a deterministic keyless fixture judge for fixture commands and tests.
 * @returns an in-memory judge returning grounded passing decisions.
 */
export function createFixtureJudge(): EvalJudge {
  return {
    judge: request => Promise.resolve({
      verdict: 'pass',
      rationale: 'Fixture evidence satisfies the semantic criterion.',
      evidenceRefs: [`${request.suite}:${request.caseId}`],
      model: request.model,
      rubricVersion: request.rubricVersion,
      judgeId: 'fixture-judge@1',
    }),
  }
}

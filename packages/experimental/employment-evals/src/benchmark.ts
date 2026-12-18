/**
 * Paired stock-DSH benchmark runner and secret-free report artifacts. Both arms
 * receive the same model, inputs, access and budget; unknown costs stay null.
 * @module @deepseek-ai/dsh-employment-evals/benchmark
 */

import { mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { EvalModelIdentity } from './manifest.ts'
import type { BenchmarkArm, BenchmarkComparisonReport, BenchmarkMetrics } from './release.ts'
import { compareAgainstStockDsh } from './release.ts'

/** Shared execution contract given identically to both benchmark arms. */
export interface BenchmarkRunSpec {
  readonly model: EvalModelIdentity
  readonly inputsHash: string
  readonly accessHash: string
  readonly budgetUSD: number
}

/** Executes one benchmark arm with the shared spec and reports its metrics. */
export type BenchmarkArmExecutor = (spec: BenchmarkRunSpec) => Promise<BenchmarkMetrics>

/** Input for comparing Career Harness and stock DSH on one shared task set. */
export interface PairedBenchmarkInput {
  readonly spec: BenchmarkRunSpec
  readonly harnessProfileVersion: string
  readonly stockProfileVersion: string
  readonly harness: BenchmarkArmExecutor
  readonly stock: BenchmarkArmExecutor
}

/** Completed pair with both arms and the comparison report. */
export interface PairedBenchmarkResult {
  readonly harness: BenchmarkArm
  readonly stock: BenchmarkArm
  readonly report: BenchmarkComparisonReport
}

/**
 * Validate the shared benchmark spec before running either arm.
 * @param spec - model, inputs, access and budget shared by both arms.
 */
export function validateBenchmarkSpec(spec: BenchmarkRunSpec): void {
  if (spec.model.providerId.trim() === '' || spec.model.modelId.trim() === '' || spec.model.modelVersion.trim() === '') {
    throw new Error('benchmark spec requires providerId, modelId and modelVersion')
  }
  if (spec.inputsHash.trim() === '') throw new Error('benchmark spec requires inputsHash')
  if (spec.accessHash.trim() === '') throw new Error('benchmark spec requires accessHash')
  if (!Number.isFinite(spec.budgetUSD) || spec.budgetUSD <= 0) throw new Error('benchmark spec requires a positive budgetUSD')
}

/**
 * Run both arms with the same validated spec and compare their metrics.
 * @param input - shared spec, profile versions and arm executors.
 * @returns both arms and the metric/cost comparison report.
 */
export async function runPairedBenchmark(input: PairedBenchmarkInput): Promise<PairedBenchmarkResult> {
  validateBenchmarkSpec(input.spec)
  if (input.harnessProfileVersion.trim() === '') throw new Error('harness profile version is required')
  if (input.stockProfileVersion.trim() === '') throw new Error('stock profile version is required')
  const shared: BenchmarkRunSpec = {
    model: { ...input.spec.model },
    inputsHash: input.spec.inputsHash,
    accessHash: input.spec.accessHash,
    budgetUSD: input.spec.budgetUSD,
  }
  const harnessMetrics = await input.harness(shared)
  const stockMetrics = await input.stock(shared)
  const harness: BenchmarkArm = {
    arm: 'career-harness', profileVersion: input.harnessProfileVersion,
    model: shared.model, inputsHash: shared.inputsHash, accessHash: shared.accessHash,
    budgetUSD: shared.budgetUSD, metrics: harnessMetrics,
  }
  const stock: BenchmarkArm = {
    arm: 'stock-dsh', profileVersion: input.stockProfileVersion,
    model: shared.model, inputsHash: shared.inputsHash, accessHash: shared.accessHash,
    budgetUSD: shared.budgetUSD, metrics: stockMetrics,
  }
  return { harness, stock, report: compareAgainstStockDsh(harness, stock) }
}

/** Secret-free benchmark report artifact written to disk. */
export interface BenchmarkArtifact {
  readonly schemaVersion: 1
  readonly generatedAt: string
  readonly spec: BenchmarkRunSpec
  readonly harness: BenchmarkArm
  readonly stock: BenchmarkArm
  readonly report: BenchmarkComparisonReport
}

/**
 * Build a secret-free benchmark artifact.
 * @param result - completed paired benchmark result.
 * @param spec - shared benchmark specification.
 * @param generatedAt - ISO timestamp recorded in the artifact.
 * @returns serializable artifact.
 */
export function buildBenchmarkArtifact(
  result: PairedBenchmarkResult,
  spec: BenchmarkRunSpec,
  generatedAt: string,
): BenchmarkArtifact {
  validateBenchmarkSpec(spec)
  return {
    schemaVersion: 1,
    generatedAt,
    spec,
    harness: result.harness,
    stock: result.stock,
    report: result.report,
  }
}

/**
 * Write one benchmark artifact JSON file into a directory.
 * @param result - completed paired benchmark result.
 * @param spec - shared benchmark specification.
 * @param outDir - destination directory; created when absent.
 * @param generatedAt - ISO timestamp recorded in the artifact.
 * @returns absolute path of the written artifact.
 */
export async function writeBenchmarkArtifact(
  result: PairedBenchmarkResult,
  spec: BenchmarkRunSpec,
  outDir: string | URL,
  generatedAt = new Date().toISOString(),
): Promise<string> {
  const directory = resolve(String(outDir))
  await mkdir(directory, { recursive: true })
  const artifact = buildBenchmarkArtifact(result, spec, generatedAt)
  const path = resolve(directory, `benchmark-${spec.model.providerId}-${spec.model.modelId}-${spec.inputsHash.slice(0, 12)}.json`)
  await writeFile(path, `${JSON.stringify(artifact, null, 2)}\n`, 'utf8')
  return path
}

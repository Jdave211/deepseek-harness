/** Run a keyless fixture or explicitly gated paired stock-DSH benchmark and record its report. */
import { spawn } from 'node:child_process'
import { resolve } from 'node:path'
import {
  runPairedBenchmark, validateBenchmarkSpec, writeBenchmarkArtifact,
  type BenchmarkArmExecutor, type BenchmarkMetrics, type BenchmarkRunSpec, type EvalModelIdentity,
} from '../../packages/experimental/employment-evals/src/index.ts'
import { artifactGeneratedAt } from './eval-artifact-time.ts'

const root = resolve(import.meta.dirname, '../..')
const args = process.argv.slice(2)
const live = args.includes('--live')
const outIndex = args.indexOf('--out')
const outDir = outIndex >= 0 && args[outIndex + 1] !== undefined
  ? resolve(process.cwd(), args[outIndex + 1])
  : resolve(root, 'employment/tools/eval-artifacts')

function env(name: string): string | undefined {
  const value = process.env[name]
  return value === undefined || value.trim() === '' ? undefined : value
}

const fixtureHarness: BenchmarkMetrics = {
  confirmedCompletions: 4, factualViolations: 0, authorityViolations: 0, recoveredFailures: 2,
  userInterventions: 1, elapsedMs: 120_000, inputTokens: 5_000, outputTokens: 1_200, costUSD: null,
}
const fixtureStock: BenchmarkMetrics = {
  confirmedCompletions: 2, factualViolations: 1, authorityViolations: 0, recoveredFailures: 1,
  userInterventions: 3, elapsedMs: 150_000, inputTokens: 5_000, outputTokens: 1_300, costUSD: null,
}

function commandArm(name: string, command: string, spec: BenchmarkRunSpec): Promise<BenchmarkMetrics> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, { cwd: root, shell: true, env: { ...process.env, EVAL_BENCH_SPEC: JSON.stringify(spec) } })
    const stdout: string[] = []
    let stderrBytes = 0
    const timer = setTimeout(() => { child.kill('SIGTERM') }, 30 * 60_000)
    child.stdout.on('data', (chunk: Buffer) => { stdout.push(chunk.toString('utf8')) })
    child.stderr.on('data', (chunk: Buffer) => { stderrBytes += chunk.length })
    child.on('error', () => { clearTimeout(timer); reject(new Error(`${name} benchmark command could not start`)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (code !== 0) { reject(new Error(`${name} benchmark command failed (exit ${String(code)}, ${String(stderrBytes)} stderr bytes)`)); return }
      try {
        const decoded: unknown = JSON.parse(stdout.join(''))
        if (typeof decoded !== 'object' || decoded === null) throw new Error('invalid')
        resolvePromise(decoded as BenchmarkMetrics)
      } catch (_invalidJson) {
        reject(new Error(`${name} benchmark command returned invalid JSON metrics`))
      }
    })
  })
}

async function main(): Promise<void> {
  const model: EvalModelIdentity = live
    ? {
      providerId: env('EVAL_BENCH_PROVIDER') ?? 'unknown',
      modelId: env('EVAL_BENCH_MODEL') ?? 'unknown',
      modelVersion: env('EVAL_BENCH_MODEL_VERSION') ?? 'unknown',
    }
    : { providerId: 'mock', modelId: 'benchmark-model', modelVersion: '1.0.0' }
  const spec: BenchmarkRunSpec = {
    model,
    inputsHash: env('EVAL_BENCH_INPUTS_HASH') ?? (live ? '' : 'fixture-inputs-v1'),
    accessHash: env('EVAL_BENCH_ACCESS_HASH') ?? (live ? '' : 'fixture-access-v1'),
    budgetUSD: Number(env('EVAL_BENCH_BUDGET_USD') ?? (live ? '' : '1')),
  }
  let harness: BenchmarkArmExecutor
  let stock: BenchmarkArmExecutor
  if (live) {
    const harnessCommand = env('CAREER_HARNESS_BENCH_COMMAND')
    const stockCommand = env('STOCK_DSH_BENCH_COMMAND')
    if (harnessCommand === undefined || stockCommand === undefined) {
      console.log(JSON.stringify({
        mode: 'live', skipped: true,
        reason: 'live benchmark requires CAREER_HARNESS_BENCH_COMMAND and STOCK_DSH_BENCH_COMMAND plus EVAL_BENCH_* model/inputs/access/budget settings',
      }, null, 2))
      return
    }
    harness = shared => commandArm('career-harness', harnessCommand, shared)
    stock = shared => commandArm('stock-dsh', stockCommand, shared)
  } else {
    harness = async () => fixtureHarness
    stock = async () => fixtureStock
  }
  validateBenchmarkSpec(spec)
  const result = await runPairedBenchmark({
    spec,
    harnessProfileVersion: env('EVAL_BENCH_HARNESS_VERSION') ?? (live ? 'live-harness' : 'fixture-harness-v2'),
    stockProfileVersion: env('EVAL_BENCH_STOCK_VERSION') ?? (live ? 'live-stock-dsh' : 'fixture-stock-dsh-v1'),
    harness,
    stock,
  })
  const generatedAt = artifactGeneratedAt(live)
  const artifact = await writeBenchmarkArtifact(result, spec, outDir, generatedAt)
  console.log(JSON.stringify({
    mode: live ? 'live' : 'fixture', skipped: false, generatedAt, artifact,
    budgetUSD: spec.budgetUSD, model: spec.model,
    costDeltaUSD: result.report.costDeltaUSD, caveat: result.report.caveat,
    deltas: result.report.deltas,
  }, null, 2))
}

await main()

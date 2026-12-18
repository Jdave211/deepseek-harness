/** Fixture loading, profile release evaluation, artifacts and paired benchmark runner. */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { EvalJudge } from '../src/judge.ts'
import { buildRunManifest } from '../src/manifest.ts'
import {
  buildBenchmarkArtifact, runPairedBenchmark, validateBenchmarkSpec, writeBenchmarkArtifact,
  type BenchmarkRunSpec,
} from '../src/benchmark.ts'
import {
  buildReleaseArtifact, casesForProfile, createFixtureJudge, datasetHash, EVAL_FIXTURE_PATHS, loadEvalCases,
  loadEvalFixtures, loadSemanticBaselines, parseEvalCases, parseSemanticBaselines, runProfileRelease,
  writeReleaseArtifacts,
} from '../src/runner.ts'
import type { EvalModelIdentity } from '../src/manifest.ts'

const dirs: string[] = []
afterEach(async () => {
  for (const dir of dirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

const model: EvalModelIdentity = { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }

function manifest(profile: 'main' | 'interview', profileVersion: string) {
  return buildRunManifest({
    sessionId: 'session-1', taskId: 'task-1', profileId: 'profile-1', releaseProfile: profile,
    profileVersion, playbookVersion: 'playbook-v1', model, toolVersions: { evals: '1' },
    contextRevisions: [{ kind: 'fixture', id: 'baseline', version: 1 }], actionIds: [], artifactIds: [],
    elapsedMs: 0, usage: { inputTokens: 0, outputTokens: 0 }, errors: [],
  })
}

function failJudge(): EvalJudge {
  return {
    judge: async request => ({
      verdict: 'fail', rationale: 'Needs revision.', evidenceRefs: [`${request.suite}:${request.caseId}`],
      model: request.model, rubricVersion: request.rubricVersion, judgeId: 'failing-judge@1',
    }),
  }
}

describe('fixture loading and hashing', () => {
  it('loads baseline and held-out fixtures with merged profile baselines', async () => {
    const fixtures = await loadEvalFixtures()
    expect(fixtures.cases).toHaveLength(3)
    expect(fixtures.heldOutCases).toHaveLength(3)
    expect(fixtures.baselines.main.entries.map(entry => entry.caseId)).toEqual([
      'apply-baseline', 'outbound-baseline', 'apply-heldout', 'outbound-heldout',
    ])
    expect(fixtures.baselines.interview.entries.map(entry => entry.caseId)).toEqual(['interview-baseline', 'interview-heldout'])
    expect(casesForProfile(fixtures.cases, 'main')).toHaveLength(2)
    expect(casesForProfile(fixtures.cases, 'interview')).toHaveLength(1)
    expect(casesForProfile([...fixtures.cases, ...fixtures.heldOutCases], 'main')).toHaveLength(4)
    expect(casesForProfile([...fixtures.cases, ...fixtures.heldOutCases], 'interview')).toHaveLength(2)
    expect(datasetHash(fixtures.cases)).toMatch(/^[a-f0-9]{64}$/u)
    expect(datasetHash(fixtures.cases)).toBe(datasetHash(fixtures.cases))
    expect(datasetHash(fixtures.cases)).not.toBe(datasetHash(fixtures.heldOutCases))
    expect(EVAL_FIXTURE_PATHS.cases).toBeInstanceOf(URL)
  })

  it('validates case and baseline documents and rejects malformed files', async () => {
    const fixtures = await loadEvalFixtures()
    expect(parseEvalCases(fixtures.cases)).toEqual(fixtures.cases)
    const invalidCases: unknown[] = [
      null,
      {},
      [null],
      [{ id: '', suite: 'apply', evidence: {} }],
      [{ id: 'x', suite: 'other', evidence: {} }],
      [{ id: 'x', suite: 'apply', evidence: null }],
      [{ id: 'x', suite: 'apply', evidence: {}, semantic: { criterion: '', rubricVersion: 'v1' } }],
      [{ id: 'x', suite: 'apply', evidence: {}, semantic: { criterion: 'c', rubricVersion: '' } }],
      [{ id: 'x', suite: 'apply', evidence: {}, semantic: 'bad' }],
    ]
    for (const value of invalidCases) expect(() => parseEvalCases(value)).toThrow()
    expect(parseEvalCases([
      { id: 'x', suite: 'apply', evidence: {}, semantic: { criterion: 'c', rubricVersion: 'v1' } },
      { id: 'y', suite: 'outbound', evidence: {} },
    ])).toHaveLength(2)

    const baselines = await loadSemanticBaselines(EVAL_FIXTURE_PATHS.baselines)
    expect(parseSemanticBaselines(baselines)).toEqual(baselines)
    expect(() => parseSemanticBaselines({ main: baselines.main })).toThrow()
    expect(() => parseSemanticBaselines({
      ...baselines, main: { ...baselines.main, entries: [{ ...baselines.main.entries[0], expected: 'maybe' }] },
    })).toThrow()

    const dir = await mkdtemp(join(tmpdir(), 'evals-runner-'))
    dirs.push(dir)
    const badJson = join(dir, 'bad.json')
    await writeFile(badJson, '{not json')
    await expect(loadEvalCases(badJson)).rejects.toThrow('cases file is not valid JSON')
    await expect(loadSemanticBaselines(badJson)).rejects.toThrow('baselines file is not valid JSON')
    const badShape = join(dir, 'shape.json')
    await writeFile(badShape, JSON.stringify([{ id: 'x' }]))
    await expect(loadEvalCases(badShape)).rejects.toThrow()
  })
})

describe('profile release evaluation and artifacts', () => {
  it('evaluates tuning, failed-case replay and held-out cases independently per profile', async () => {
    const fixtures = await loadEvalFixtures()
    const main = await runProfileRelease({
      profile: 'main', cases: fixtures.cases, heldOutCases: fixtures.heldOutCases,
      baseline: fixtures.baselines.main, manifest: manifest('main', 'fixture-main-v2'),
      rollbackVersion: 'fixture-main-v1', options: { model, judge: createFixtureJudge() },
    })
    expect(main.evaluation.failedCaseIds).toEqual([])
    expect(main.evaluation.decision).toMatchObject({
      profile: 'main', version: 'fixture-main-v2', rollbackTo: 'fixture-main-v1', approved: true,
    })
    expect(main.datasetHash).toBe(datasetHash([...casesForProfile(fixtures.cases, 'main'), ...casesForProfile(fixtures.heldOutCases, 'main')]))
    expect(main.evaluation.decision.results).toHaveLength(4)

    const interview = await runProfileRelease({
      profile: 'interview', cases: fixtures.cases, heldOutCases: fixtures.heldOutCases,
      baseline: fixtures.baselines.interview, manifest: manifest('interview', 'fixture-interview-v2'),
      rollbackVersion: 'fixture-interview-v1', options: { model, judge: createFixtureJudge() },
    })
    expect(interview.evaluation.decision.results).toHaveLength(2)
    expect(interview.evaluation.decision.approved).toBe(true)

    const replayed = await runProfileRelease({
      profile: 'main', cases: fixtures.cases, heldOutCases: fixtures.heldOutCases,
      baseline: fixtures.baselines.main, manifest: manifest('main', 'revised-main'),
      rollbackVersion: 'fixture-main-v1', options: { model, judge: failJudge() },
      revisedOptions: { model, judge: createFixtureJudge() },
    })
    expect(replayed.evaluation.failedCaseIds).toEqual(['apply-baseline', 'outbound-baseline'])
    expect(replayed.evaluation.replayedResults.every(result => result.passed)).toBe(true)
    expect(replayed.evaluation.decision.approved).toBe(true)
  })

  it('builds and writes secret-free release artifacts with versioned names', async () => {
    const fixtures = await loadEvalFixtures()
    const main = await runProfileRelease({
      profile: 'main', cases: fixtures.cases, heldOutCases: fixtures.heldOutCases,
      baseline: fixtures.baselines.main, manifest: manifest('main', 'fixture-main-v2'),
      rollbackVersion: 'fixture-main-v1', options: { model, judge: createFixtureJudge() },
    })
    const artifact = buildReleaseArtifact(main, '2026-12-17T00:00:00.000Z')
    expect(artifact).toMatchObject({
      schemaVersion: 1, generatedAt: '2026-12-17T00:00:00.000Z', baselineVersion: fixtures.baselines.main.baselineVersion,
      profile: 'main', version: 'fixture-main-v2', rollbackTo: 'fixture-main-v1', approved: true,
      failedCaseIds: [], hardPassRate: 1, semanticPassRate: 1,
    })
    expect(artifact.caseResults).toHaveLength(4)
    expect(JSON.stringify(artifact)).not.toContain('judge-secret')
    const dir = await mkdtemp(join(tmpdir(), 'evals-artifacts-'))
    dirs.push(dir)
    const paths = await writeReleaseArtifacts([main], dir, '2026-12-17T00:00:00.000Z')
    expect(paths).toHaveLength(1)
    expect(paths[0]).toContain(`main-fixture-main-v2-${main.datasetHash.slice(0, 12)}.json`)
    const stored = JSON.parse(await readFile(paths[0] ?? '', 'utf8')) as { readonly approved: boolean }
    expect(stored.approved).toBe(true)
    const defaultStampPaths = await writeReleaseArtifacts([main], dir)
    expect(defaultStampPaths).toHaveLength(1)
  })
})

describe('paired stock-DSH benchmark runner', () => {
  const spec: BenchmarkRunSpec = {
    model: { providerId: 'mock', modelId: 'bench', modelVersion: '1.0.0' },
    inputsHash: 'inputs-1', accessHash: 'access-1', budgetUSD: 5,
  }
  const metrics = {
    confirmedCompletions: 2, factualViolations: 0, authorityViolations: 0, recoveredFailures: 1,
    userInterventions: 0, elapsedMs: 1_000, inputTokens: 100, outputTokens: 50, costUSD: null,
  }

  it('validates shared specs and runs both arms with the same spec', async () => {
    expect(() => { validateBenchmarkSpec({ ...spec, model: { ...spec.model, providerId: ' ' } }) }).toThrow('providerId')
    expect(() => { validateBenchmarkSpec({ ...spec, model: { ...spec.model, modelId: ' ' } }) }).toThrow('providerId')
    expect(() => { validateBenchmarkSpec({ ...spec, model: { ...spec.model, modelVersion: '' } }) }).toThrow('providerId')
    expect(() => { validateBenchmarkSpec({ ...spec, inputsHash: ' ' }) }).toThrow('inputsHash')
    expect(() => { validateBenchmarkSpec({ ...spec, accessHash: ' ' }) }).toThrow('accessHash')
    expect(() => { validateBenchmarkSpec({ ...spec, budgetUSD: 0 }) }).toThrow('budgetUSD')
    expect(() => { validateBenchmarkSpec({ ...spec, budgetUSD: Number.NaN }) }).toThrow('budgetUSD')
    const harness = vi.fn(async (_spec: BenchmarkRunSpec) => metrics)
    const stock = vi.fn(async (_spec: BenchmarkRunSpec) => ({ ...metrics, factualViolations: 1, costUSD: 1.5 }))
    const result = await runPairedBenchmark({
      spec, harnessProfileVersion: 'harness-v2', stockProfileVersion: 'stock-v1', harness, stock,
    })
    expect(harness).toHaveBeenCalledWith(spec)
    expect(stock).toHaveBeenCalledWith(spec)
    expect(harness.mock.calls[0]?.[0]).not.toBe(spec)
    expect(result.report).toMatchObject({ budgetUSD: 5, costDeltaUSD: null })
    expect(result.report.deltas['factualViolations']).toEqual({ harness: 0, stock: 1, delta: -1 })
    expect(result.report.caveat).toContain('hiring advantage')
    await expect(runPairedBenchmark({
      spec, harnessProfileVersion: ' ', stockProfileVersion: 'stock', harness, stock,
    })).rejects.toThrow('harness profile version')
    await expect(runPairedBenchmark({
      spec, harnessProfileVersion: 'harness', stockProfileVersion: '', harness, stock,
    })).rejects.toThrow('stock profile version')
    await expect(runPairedBenchmark({
      spec, harnessProfileVersion: 'harness', stockProfileVersion: 'stock',
      harness: async () => { throw new Error('arm failed') }, stock,
    })).rejects.toThrow('arm failed')
  })

  it('builds and writes benchmark artifacts with null unknown cost', async () => {
    const result = await runPairedBenchmark({
      spec, harnessProfileVersion: 'harness-v2', stockProfileVersion: 'stock-v1',
      harness: async () => metrics, stock: async () => ({ ...metrics, costUSD: null }),
    })
    const artifact = buildBenchmarkArtifact(result, spec, '2026-12-17T00:00:00.000Z')
    expect(artifact).toMatchObject({
      schemaVersion: 1, generatedAt: '2026-12-17T00:00:00.000Z', spec,
      harness: { arm: 'career-harness', profileVersion: 'harness-v2' },
      stock: { arm: 'stock-dsh', profileVersion: 'stock-v1' },
      report: { costDeltaUSD: null },
    })
    expect(() => buildBenchmarkArtifact(result, { ...spec, budgetUSD: 0 }, 'x')).toThrow('budgetUSD')
    const dir = await mkdtemp(join(tmpdir(), 'benchmark-artifacts-'))
    dirs.push(dir)
    const path = await writeBenchmarkArtifact(result, spec, dir, '2026-12-17T00:00:00.000Z')
    expect(path).toContain('benchmark-mock-bench-inputs-1.json')
    const stored = JSON.parse(await readFile(path, 'utf8')) as { readonly report: { readonly costDeltaUSD: number | null } }
    expect(stored.report.costDeltaUSD).toBeNull()
    const defaultStamp = await writeBenchmarkArtifact(result, spec, dir)
    expect(defaultStamp).toContain('benchmark-')
  })
})

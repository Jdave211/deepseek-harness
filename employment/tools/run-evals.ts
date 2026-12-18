/** Run keyless fixture or explicitly gated live Career Harness release evaluations. */
import { resolve } from 'node:path'
import {
  buildRunManifest, casesForProfile, createFixtureJudge, LlmEvalJudge, loadEvalFixtures, loadSemanticBaselines, runProfileRelease,
  writeReleaseArtifacts, type EvalJudge, type EvalJudgeCompletionRequest, type EvalJudgeCompletion, type EvalJudgeTransport,
  type EvalModelIdentity, type EvalProfileId, type EvalProfileId as Profile,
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

function liveTransport(): EvalJudgeTransport {
  const baseUrl = (env('EVAL_JUDGE_BASE_URL') ?? 'https://api.openai.com/v1').replace(/\/+$/u, '')
  return {
    async complete(request: EvalJudgeCompletionRequest): Promise<EvalJudgeCompletion> {
      const headers: Record<string, string> = {
        'content-type': 'application/json', authorization: `Bearer ${request.credential}`,
      }
      if (request.model.providerId === 'opencode-go' || request.model.providerId === 'opencode') {
        headers['x-opencode-session'] = env('EVAL_JUDGE_SESSION_ID') ?? 'career-harness-evals'
      }
      const response = await fetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: request.model.modelId,
          temperature: 0,
          max_tokens: request.maxOutputTokens,
          messages: [
            { role: 'system', content: request.system },
            { role: 'user', content: request.user },
          ],
        }),
        signal: request.signal,
      })
      if (!response.ok) throw new Error(`judge HTTP request failed (${String(response.status)})`)
      const decoded: unknown = await response.json()
      if (typeof decoded !== 'object' || decoded === null) throw new Error('judge HTTP response is invalid')
      const record = decoded as { choices?: unknown; usage?: unknown }
      const first = Array.isArray(record.choices) ? record.choices[0] : undefined
      const message = typeof first === 'object' && first !== null ? (first as { message?: unknown }).message : undefined
      const text = typeof message === 'object' && message !== null ? (message as { content?: unknown }).content : undefined
      if (typeof text !== 'string') throw new Error('judge HTTP response has no message text')
      const usage = typeof record.usage === 'object' && record.usage !== null
        ? record.usage as { prompt_tokens?: unknown; completion_tokens?: unknown }
        : undefined
      return {
        text,
        ...typeof usage?.prompt_tokens === 'number' && typeof usage.completion_tokens === 'number'
          ? { usage: { inputTokens: usage.prompt_tokens, outputTokens: usage.completion_tokens } }
          : {},
      }
    },
  }
}

function liveJudge(): EvalJudge | undefined {
  if (env('EVAL_JUDGE_ENABLED') !== '1') return undefined
  const providerId = env('EVAL_JUDGE_PROVIDER')
  const modelId = env('EVAL_JUDGE_MODEL')
  const modelVersion = env('EVAL_JUDGE_MODEL_VERSION')
  const credentialRef = env('EVAL_JUDGE_CREDENTIAL_REF')
  const rubricVersion = env('EVAL_JUDGE_RUBRIC_VERSION')
  if (providerId === undefined || modelId === undefined || modelVersion === undefined
    || credentialRef === undefined || rubricVersion === undefined) return undefined
  if (env(credentialRef) === undefined) return undefined
  const numberEnv = (name: string): number | undefined => {
    const raw = env(name)
    if (raw === undefined) return undefined
    const parsed = Number(raw)
    return Number.isFinite(parsed) ? parsed : undefined
  }
  return new LlmEvalJudge({
    settings: { enabled: true, providerId, modelId, modelVersion, credentialRef, rubricVersion },
    resolveCredential: async (reference) => env(reference),
    transport: liveTransport(),
    timeoutMs: numberEnv('EVAL_JUDGE_TIMEOUT_MS') ?? 60_000,
    maxOutputTokens: numberEnv('EVAL_JUDGE_MAX_OUTPUT_TOKENS') ?? 1_200,
    maxCalls: numberEnv('EVAL_JUDGE_MAX_CALLS') ?? 20,
    ...numberEnv('EVAL_JUDGE_MAX_SPEND_USD') === undefined ? {} : { maxSpendUSD: numberEnv('EVAL_JUDGE_MAX_SPEND_USD') },
    ...numberEnv('EVAL_JUDGE_USD_PER_INPUT_MILLION') === undefined ? {} : { usdPerInputMillion: numberEnv('EVAL_JUDGE_USD_PER_INPUT_MILLION') },
    ...numberEnv('EVAL_JUDGE_USD_PER_OUTPUT_MILLION') === undefined ? {} : { usdPerOutputMillion: numberEnv('EVAL_JUDGE_USD_PER_OUTPUT_MILLION') },
  })
}

async function main(): Promise<void> {
  const fixtures = await loadEvalFixtures()
  const judge = live ? liveJudge() : createFixtureJudge()
  if (judge === undefined) {
    console.log(JSON.stringify({
      mode: 'live', skipped: true,
      reason: 'live judge requires EVAL_JUDGE_ENABLED=1 plus provider/model/version/credentialRef/rubricVersion and the referenced credential environment variable',
    }, null, 2))
    return
  }
  const baselinePath = env('EVAL_BASELINES_PATH')
  let baselines = fixtures.baselines
  if (baselinePath !== undefined) {
    const location = baselinePath.startsWith('file:') ? baselinePath : resolve(process.cwd(), baselinePath)
    baselines = await loadSemanticBaselines(location)
  }
  const model: EvalModelIdentity = live
    ? {
      providerId: env('EVAL_JUDGE_PROVIDER') ?? 'unknown', modelId: env('EVAL_JUDGE_MODEL') ?? 'unknown',
      modelVersion: env('EVAL_JUDGE_MODEL_VERSION') ?? 'unknown',
    }
    : { providerId: 'mock', modelId: 'judge-model', modelVersion: '1.0.0' }
  const manifestBase = {
    sessionId: live ? 'live-eval-session' : 'fixture-eval-session',
    taskId: live ? 'live-eval-task' : 'fixture-eval-task',
    profileId: live ? 'live-profile' : 'fixture-profile',
    playbookVersion: 'playbook-v1', model,
    toolVersions: { evals: '1' }, contextRevisions: [{ kind: 'fixture', id: 'baseline', version: 1 }],
    actionIds: [], artifactIds: [], elapsedMs: 0, usage: { inputTokens: 0, outputTokens: 0 }, errors: [],
  } as const
  const runs = []
  for (const profile of ['main', 'interview'] as const) {
    const profileVersion = env('EVAL_PROFILE_VERSION') ?? (live ? `live-${profile}` : `fixture-${profile}-v2`)
    const rollbackVersion = env('EVAL_ROLLBACK_VERSION') ?? (live ? `${profile}-previous` : `fixture-${profile}-v1`)
    const manifest = buildRunManifest({
      ...manifestBase, releaseProfile: profile as EvalProfileId,
      profileVersion, playbookVersion: 'playbook-v1',
    })
    const baseline = baselines[profile]
    runs.push(await runProfileRelease({
      profile, cases: fixtures.cases, heldOutCases: fixtures.heldOutCases, baseline,
      manifest, rollbackVersion,
      options: { model, judge },
    }))
  }
  const generatedAt = artifactGeneratedAt(live)
  const paths = await writeReleaseArtifacts(runs, outDir, generatedAt)
  console.log(JSON.stringify({
    mode: live ? 'live' : 'fixture',
    skipped: false,
    generatedAt,
    outDir,
    runs: runs.map((run, index) => ({
      profile: run.profile, approved: run.evaluation.decision.approved,
      version: run.evaluation.decision.version, rollbackTo: run.evaluation.decision.rollbackTo,
      datasetHash: run.datasetHash, reasons: run.evaluation.decision.reasons, artifact: paths[index],
      cases: {
        tuning: casesForProfile(fixtures.cases, run.profile).length,
        heldOut: casesForProfile(fixtures.heldOutCases, run.profile).length,
        failedTuning: run.evaluation.failedCaseIds.length,
      },
    })),
  }, null, 2))
}

await main()

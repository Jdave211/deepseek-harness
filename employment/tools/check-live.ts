/** Report credential presence, run read-only live provider probes when gated, and list manual checks. */

const LIVE_FLAG = process.env.DSH_EMPLOYMENT_LIVE === '1'
const live = process.argv.includes('--live') && LIVE_FLAG
let externalRequests = 0

type CheckStatus = 'passed' | 'failed' | 'skipped' | 'pending-manual'

interface CheckResult {
  readonly id: string
  readonly provider: string
  readonly accountKind: string
  readonly credentialEnv: readonly string[]
  readonly credentialsPresent: boolean
  readonly status: CheckStatus
  readonly httpStatus?: number
  readonly detail: string
}

function env(name: string): string | undefined {
  const value = process.env[name]
  return value === undefined || value.trim() === '' ? undefined : value.trim()
}

function present(name: string): boolean {
  return env(name) !== undefined
}

function errorName(error: unknown): string {
  return error instanceof Error ? error.name : 'Error'
}

async function readOnlyProbe(options: {
  readonly method?: 'GET'
  readonly url: string
  readonly headers: Record<string, string>
}): Promise<{ readonly httpStatus: number }> {
  externalRequests += 1
  const response = await fetch(options.url, {
    method: options.method ?? 'GET',
    headers: options.headers,
    redirect: 'error',
    signal: AbortSignal.timeout(15_000),
  })
  // Discard the response body: probes never print provider content or secrets.
  await response.body?.cancel()
  return { httpStatus: response.status }
}

async function probe(
  id: string,
  provider: string,
  accountKind: string,
  requiredEnv: readonly string[],
  run: () => Promise<{ readonly httpStatus: number }>,
): Promise<CheckResult> {
  const credentialsPresent = requiredEnv.every(present)
  if (!live) {
    return {
      id, provider, accountKind, credentialEnv: requiredEnv, credentialsPresent,
      status: 'skipped', detail: 'run with --live and DSH_EMPLOYMENT_LIVE=1 to probe',
    }
  }
  if (!credentialsPresent) {
    return {
      id, provider, accountKind, credentialEnv: requiredEnv, credentialsPresent,
      status: 'skipped', detail: `missing credential environment variable (${requiredEnv.join(', ')})`,
    }
  }
  try {
    const result = await run()
    return {
      id, provider, accountKind, credentialEnv: requiredEnv, credentialsPresent,
      status: result.httpStatus >= 200 && result.httpStatus < 300 ? 'passed' : 'failed',
      httpStatus: result.httpStatus,
      detail: result.httpStatus >= 200 && result.httpStatus < 300 ? 'read-only probe accepted' : 'read-only probe rejected',
    }
  } catch (error: unknown) {
    return {
      id, provider, accountKind, credentialEnv: requiredEnv, credentialsPresent,
      status: 'failed', detail: `probe failed (${errorName(error)})`,
    }
  }
}

function manual(id: string, provider: string, accountKind: string, credentialEnv: readonly string[], detail: string): CheckResult {
  return {
    id, provider, accountKind, credentialEnv, credentialsPresent: credentialEnv.every(present),
    status: 'pending-manual', detail,
  }
}

async function main(): Promise<void> {
  const results: CheckResult[] = []
  results.push(await probe('brave-search', 'Brave Search', 'API key', ['BRAVE_SEARCH_API_KEY'], async () => {
    const key = env('BRAVE_SEARCH_API_KEY')
    if (key === undefined) throw new Error('missing key')
    return readOnlyProbe({
      url: 'https://api.search.brave.com/res/v1/web/search?q=employment%20harness&count=1',
      headers: { accept: 'application/json', 'x-subscription-token': key },
    })
  }))
  results.push(await probe('deepseek-models', 'DeepSeek', 'API key', ['DEEPSEEK_API_KEY'], async () => {
    const key = env('DEEPSEEK_API_KEY')
    if (key === undefined) throw new Error('missing key')
    const base = (env('DEEPSEEK_BASE_URL') ?? 'https://api.deepseek.com').replace(/\/+$/u, '')
    return readOnlyProbe({ url: `${base}/models`, headers: { authorization: `Bearer ${key}`, accept: 'application/json' } })
  }))
  results.push(await probe('openai-models', 'OpenAI', 'API key', ['OPENAI_API_KEY'], async () => {
    const key = env('OPENAI_API_KEY')
    if (key === undefined) throw new Error('missing key')
    return readOnlyProbe({
      url: 'https://api.openai.com/v1/models',
      headers: { authorization: `Bearer ${key}`, accept: 'application/json' },
    })
  }))
  results.push(await probe('opencode-go-models', 'OpenCode Go', 'API key', ['OPENCODE_API_KEY'], async () => {
    const key = env('OPENCODE_API_KEY')
    if (key === undefined) throw new Error('missing key')
    const base = (env('OPENCODE_GO_BASE_URL') ?? 'https://opencode.ai/inference/go/openai/v1').replace(/\/+$/u, '')
    return readOnlyProbe({ url: `${base}/models`, headers: { authorization: `Bearer ${key}`, accept: 'application/json' } })
  }))
  if (!live) {
    results.push({
      id: 'ollama-tags', provider: 'Ollama', accountKind: 'Local endpoint', credentialEnv: [],
      credentialsPresent: true, status: 'skipped', detail: 'run with --live and DSH_EMPLOYMENT_LIVE=1 to probe',
    })
  } else {
    const base = (env('OLLAMA_BASE_URL') ?? 'http://127.0.0.1:11434').replace(/\/+$/u, '')
    const key = env('OLLAMA_API_KEY')
    const headers: Record<string, string> = { accept: 'application/json' }
    if (key !== undefined) headers.authorization = `Bearer ${key}`
    try {
      const result = await readOnlyProbe({ url: `${base}/api/tags`, headers })
      results.push({
        id: 'ollama-tags', provider: 'Ollama', accountKind: 'Local endpoint', credentialEnv: ['OLLAMA_BASE_URL'],
        credentialsPresent: present('OLLAMA_BASE_URL'),
        status: result.httpStatus >= 200 && result.httpStatus < 300 ? 'passed' : 'failed',
        httpStatus: result.httpStatus,
        detail: result.httpStatus >= 200 && result.httpStatus < 300 ? 'local tags accepted' : 'local tags rejected',
      })
    } catch (error: unknown) {
      results.push({
        id: 'ollama-tags', provider: 'Ollama', accountKind: 'Local endpoint', credentialEnv: ['OLLAMA_BASE_URL'],
        credentialsPresent: present('OLLAMA_BASE_URL'), status: 'skipped',
        detail: `local endpoint unreachable (${errorName(error)})`,
      })
    }
  }
  results.push(await probe('agentmail-inboxes', 'AgentMail', 'API key', ['AGENTMAIL_API_KEY'], async () => {
    const key = env('AGENTMAIL_API_KEY')
    if (key === undefined) throw new Error('missing key')
    const base = (env('AGENTMAIL_BASE_URL') ?? 'https://api.agentmail.to/v0').replace(/\/+$/u, '')
    return readOnlyProbe({ url: `${base}/inboxes`, headers: { authorization: `Bearer ${key}`, accept: 'application/json' } })
  }))
  results.push(manual(
    'agentmail-oauth', 'AgentMail', 'OAuth connector', [],
    'sign in interactively in Plugins > AgentMail; the check never opens a browser or accepts consent',
  ))
  results.push(manual(
    'google-oauth', 'Google Gmail/Calendar', 'User OAuth', ['GOOGLE_OAUTH_CLIENT_ID'],
    'configure Google Desktop OAuth once, then sign in interactively in Plugins > Gmail or Google Calendar',
  ))
  results.push(manual(
    'portal-smoke', 'Employer portal', 'User portal account', [],
    'use a visible Desktop grant, configured CAPTCHA solver/pricing and a real test posting; never submit from this script',
  ))
  results.push(manual(
    'schedule-live-delivery', 'DSH Schedule', 'Running Host + model route', [],
    'run pnpm run tools:check-schedule for the in-process service check, then verify one due task and restart recovery in the Desktop Host',
  ))

  const summary = {
    passed: results.filter(item => item.status === 'passed').length,
    failed: results.filter(item => item.status === 'failed').length,
    skipped: results.filter(item => item.status === 'skipped').length,
    pendingManual: results.filter(item => item.status === 'pending-manual').length,
  }
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    live,
    externalRequests,
    note: 'Credential presence does not prove authorization or provider compatibility; response bodies, tokens and secrets are never printed.',
    summary,
    results,
  }, null, 2))
  if (summary.failed > 0) process.exitCode = 1
}

await main()

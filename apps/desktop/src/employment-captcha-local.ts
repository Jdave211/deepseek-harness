/** Optional disabled-by-default local CAPTCHA solver endpoint adapter. @module */
import { z } from 'zod'

/** Resolved local solver endpoint from explicit deployment configuration. */
export interface LocalCaptchaSolverConfig {
  /** Absolute HTTP(S) endpoint accepting a challenge request and returning `{token}`. */
  readonly endpoint: string
}

const LocalRequestSchema = z.object({ kind: z.enum(['recaptcha-v2', 'turnstile']), url: z.string().min(1), siteKey: z.string().min(1) })
const LocalResponseSchema = z.object({ token: z.string().min(1) })

/**
 * Read local solver configuration from the environment. Disabled unless both
 * the local provider switch and endpoint are explicitly configured; never
 * enabled by default and never uses a model-only solver implicitly.
 * @param env - process environment.
 * @returns endpoint configuration, or undefined when disabled.
 */
export function localCaptchaSolverConfig(env: NodeJS.ProcessEnv = process.env): LocalCaptchaSolverConfig | undefined {
  if (env.DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER !== 'local') return undefined
  const endpoint = env.DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL?.trim() ?? ''
  if (endpoint === '') return undefined
  return { endpoint }
}

/**
 * Solve one CAPTCHA through an explicitly configured local solver endpoint.
 * The request is bounded by a timeout and cancellation; provider failures carry
 * stable codes without echoing response bodies or credentials.
 * @param request - challenge family, page URL and public site key.
 * @param signal - cancellation from the browser operation.
 * @param options - optional endpoint/fetch injection for boundary tests.
 * @returns solved token for injection into the visible page.
 */
export async function solveEmploymentLocalCaptcha(
  request: { readonly kind: 'recaptcha-v2' | 'turnstile'; readonly url: string; readonly siteKey: string },
  signal: AbortSignal,
  options: { readonly endpoint?: string; readonly fetch?: typeof fetch } = {},
): Promise<{ token: string }> {
  const endpoint = options.endpoint ?? localCaptchaSolverConfig()?.endpoint
  if (endpoint === undefined) throw new Error('CAPTCHA_LOCAL_SOLVER_DISABLED')
  const payload = LocalRequestSchema.parse(request)
  signal.throwIfAborted()
  const fetchImpl = options.fetch ?? globalThis.fetch
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(120_000)]),
    redirect: 'error',
  })
  if (!response.ok) throw new Error('CAPTCHA_LOCAL_SOLVER_FAILED')
  let decoded: unknown
  try {
    decoded = await response.json()
  } catch (_invalidJson) {
    throw new Error('CAPTCHA_LOCAL_SOLVER_FAILED')
  }
  return LocalResponseSchema.parse(decoded)
}

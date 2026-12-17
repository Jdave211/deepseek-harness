/** Optional local CAPTCHA solver endpoint adapter: disabled by default, bounded and parsed. */
import { describe, expect, it, vi } from 'vitest'
import { localCaptchaSolverConfig, solveEmploymentLocalCaptcha } from '../src/employment-captcha-local.ts'

const request = { kind: 'recaptcha-v2' as const, url: 'https://jobs.example.test/apply', siteKey: 'site-key' }

describe('local CAPTCHA solver configuration', () => {
  it('is disabled unless the local provider and endpoint are explicitly configured', () => {
    expect(localCaptchaSolverConfig({})).toBeUndefined()
    expect(localCaptchaSolverConfig({ DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER: 'twocaptcha' })).toBeUndefined()
    expect(localCaptchaSolverConfig({ DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER: 'local' })).toBeUndefined()
    expect(localCaptchaSolverConfig({
      DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER: 'local', DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL: '  ',
    })).toBeUndefined()
    expect(localCaptchaSolverConfig({
      DSH_EMPLOYMENT_CAPTCHA_SOLVER_PROVIDER: 'local', DSH_EMPLOYMENT_CAPTCHA_LOCAL_URL: ' http://127.0.0.1:9000/solve ',
    })).toEqual({ endpoint: 'http://127.0.0.1:9000/solve' })
  })
})

describe('local CAPTCHA solver requests', () => {
  it('posts the challenge and returns the parsed token', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ token: 'solved-token' }), { status: 200 }))
    await expect(solveEmploymentLocalCaptcha(request, new AbortController().signal, {
      endpoint: 'http://127.0.0.1:9000/solve', fetch: fetchImpl,
    })).resolves.toEqual({ token: 'solved-token' })
    expect(fetchImpl).toHaveBeenCalledWith('http://127.0.0.1:9000/solve', expect.objectContaining({
      method: 'POST', redirect: 'error', headers: { 'content-type': 'application/json' },
      body: JSON.stringify(request),
    }))
  })

  it('fails closed when disabled, aborted, non-2xx or malformed', async () => {
    await expect(solveEmploymentLocalCaptcha(request, new AbortController().signal))
      .rejects.toThrow('CAPTCHA_LOCAL_SOLVER_DISABLED')
    const controller = new AbortController()
    controller.abort()
    await expect(solveEmploymentLocalCaptcha(request, controller.signal, {
      endpoint: 'http://127.0.0.1:9000/solve',
    })).rejects.toThrow()
    await expect(solveEmploymentLocalCaptcha(request, new AbortController().signal, {
      endpoint: 'http://127.0.0.1:9000/solve',
      fetch: async () => new Response('nope', { status: 500 }),
    })).rejects.toThrow('CAPTCHA_LOCAL_SOLVER_FAILED')
    await expect(solveEmploymentLocalCaptcha(request, new AbortController().signal, {
      endpoint: 'http://127.0.0.1:9000/solve',
      fetch: async () => new Response('not json', { status: 200 }),
    })).rejects.toThrow('CAPTCHA_LOCAL_SOLVER_FAILED')
    await expect(solveEmploymentLocalCaptcha(request, new AbortController().signal, {
      endpoint: 'http://127.0.0.1:9000/solve',
      fetch: async () => new Response(JSON.stringify({ token: '' }), { status: 200 }),
    })).rejects.toThrow()
    await expect(solveEmploymentLocalCaptcha({ ...request, siteKey: '' }, new AbortController().signal, {
      endpoint: 'http://127.0.0.1:9000/solve',
    })).rejects.toThrow()
  })
})

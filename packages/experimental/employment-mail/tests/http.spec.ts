/** Bounded HTTP helper: retries, abort, size limits, error details and default transport. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { defaultSleep, mailRequest } from '../src/http.ts'

afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

function response(body: unknown, status = 200): Response {
  return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })
}

describe('mailRequest', () => {
  it('retries transient reads with bounded backoff and returns successful text', async () => {
    let calls = 0
    const fetch = vi.fn(async () => {
      calls += 1
      return calls < 3 ? response({ code: 'busy' }, 503) : response({ ok: true })
    })
    const sleep = vi.fn(async () => undefined)
    const text = await mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
      fetch, sleep, maxRetries: 2,
    })
    expect(text).toBe('{"ok":true}')
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(sleep).toHaveBeenCalledTimes(2)
  })

  it('does not retry sends or exhausted failures and preserves the last transport error', async () => {
    const fetch = vi.fn(async () => response({ code: 'invalid' }, 400))
    await expect(mailRequest({ method: 'POST', url: 'https://mail.example.test/x', body: '{}', label: 'Send' }, {
      fetch, maxRetries: 3,
    })).rejects.toThrow('Send request failed (HTTP 400: invalid)')
    expect(fetch).toHaveBeenCalledTimes(1)
    const flaky = vi.fn(async () => { throw new Error('network down') })
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
      fetch: flaky, maxRetries: 1, sleep: async () => undefined,
    })).rejects.toThrow('network down')
    expect(flaky).toHaveBeenCalledTimes(2)
    const limited = vi.fn(async () => response({ code: 'limited' }, 429))
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
      fetch: limited, maxRetries: 0,
    })).rejects.toThrow('HTTP 429: limited')
  })

  it('reports only short provider error codes across provider error shapes', async () => {
    const shapes: readonly string[] = [
      '{"code":"snake_code"}',
      '{"name":"ErrorName"}',
      '{"error":{"status":"UNAUTHENTICATED"}}',
      '{"error":{"code":403}}',
      '{"error":"plain"}',
      'not json',
      'null',
      '[]',
    ]
    for (const body of shapes) {
      const fetch = vi.fn(async () => response(body, 403))
      const error = await mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read' }, { fetch })
        .catch((caught: unknown) => caught)
      expect(String(error)).toContain('HTTP 403')
      expect(String(error)).not.toContain('plain')
    }
    const fetch = vi.fn(async () => response({ code: 'bad-code!' }, 400))
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read' }, { fetch }))
      .rejects.toThrow('HTTP 400)')
  })

  it('honors abort signals, timeouts and bounded response sizes', async () => {
    const aborted = new AbortController()
    aborted.abort(new Error('stop now'))
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read', signal: aborted.signal }))
      .rejects.toThrow('stop now')
    const rejectOnAbort = vi.fn(async (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal?.addEventListener('abort', () => { reject(init.signal?.reason instanceof Error ? init.signal.reason : new Error('aborted')) }, { once: true })
    }))
    const controller = new AbortController()
    const pending = mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read', signal: controller.signal }, {
      fetch: rejectOnAbort, maxRetries: 2, sleep: defaultSleep,
    })
    controller.abort(new Error('cancelled request'))
    await expect(pending).rejects.toThrow('cancelled request')
    const huge = vi.fn(async () => new Response('x'.repeat(4_000_001), { status: 200 }))
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read' }, { fetch: huge }))
      .rejects.toThrow('exceeds the bounded size')
  })

  it('uses global fetch by default and sleeps abortably', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response({ ok: true })))
    expect(await mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read' })).toBe('{"ok":true}')
    await expect(defaultSleep(10, new AbortController().signal)).resolves.toBeUndefined()
    const controller = new AbortController()
    const pending = defaultSleep(1_000, controller.signal)
    controller.abort(new Error('sleep stopped'))
    await expect(pending).rejects.toThrow('sleep stopped')
    const primitive = new AbortController()
    primitive.abort('primitive reason')
    await expect(defaultSleep(1_000, primitive.signal)).rejects.toThrow('mail request cancelled')
    const preAborted = new AbortController()
    preAborted.abort(new Error('already stopped'))
    await expect(defaultSleep(1_000, preAborted.signal)).rejects.toThrow('already stopped')
    const during = new AbortController()
    const duringPending = defaultSleep(1_000, during.signal)
    during.abort('primitive during sleep')
    await expect(duringPending).rejects.toThrow('mail request cancelled')
  })
})

it('covers retryable status branches, non-integer provider codes and primitive abort reasons', async () => {
  for (const status of [429, 502, 503, 504]) {
    const fetch = vi.fn(async () => response({ code: 'busy' }, status))
    await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
      fetch, maxRetries: 0,
    })).rejects.toThrow(`HTTP ${String(status)}`)
  }
  for (const body of ['{"error":{"code":"x"}}', '{"error":{"code":1.5}}']) {
    const fetch = vi.fn(async () => response(body, 400))
    const error = await mailRequest({ method: 'GET', url: 'https://mail.example.test/x', label: 'Read' }, { fetch })
      .catch((caught: unknown) => caught)
    expect(String(error)).toContain('HTTP 400)')
  }
  const fetch = vi.fn(async () => response({ retry: true }, 503))
  await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
    fetch, maxRetries: 1, sleep: async () => undefined,
  })).rejects.toThrow('HTTP 503')
  const primitive = new AbortController()
  const primitiveFetch = vi.fn(async () => {
    primitive.abort('primitive signal reason')
    throw new Error('transport failed')
  })
  await expect(mailRequest({
    method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read', signal: primitive.signal,
  }, { fetch: primitiveFetch, maxRetries: 1, sleep: async () => undefined })).rejects.toThrow('transport failed')
  const skippable = vi.fn(async () => response({ code: 'bad' }, 400))
  await expect(mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
    fetch: skippable, maxRetries: 2, sleep: async () => undefined,
  })).rejects.toThrow('HTTP 400: bad')
  const defaults = vi.fn(async () => response({ ok: true }))
  expect(await mailRequest({ method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read' }, {
    fetch: defaults,
  })).toBe('{"ok":true}')
})

it('handles a primitive abort reason while sleeping between retries', async () => {
  const controller = new AbortController()
  let calls = 0
  const fetch = vi.fn(async () => {
    calls += 1
    return new Response(JSON.stringify({ code: 'busy' }), { status: 503 })
  })
  const pending = mailRequest({
    method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read', signal: controller.signal,
  }, {
    fetch,
    maxRetries: 1,
    sleep: async (ms, signal) => {
      expect(ms).toBeGreaterThan(0)
      controller.abort('primitive reason')
      await defaultSleep(1_000, signal)
    },
  })
  await expect(pending).rejects.toThrow('mail request cancelled')
  expect(calls).toBe(1)
})

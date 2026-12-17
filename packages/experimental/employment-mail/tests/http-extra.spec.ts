/** Extra HTTP branch coverage for response abort and non-JSON error bodies. */
import { expect, it, vi } from 'vitest'
import { mailRequest } from '../src/http.ts'

it('passes through aborted fetch errors when the caller signal aborts during a retry', async () => {
  const controller = new AbortController()
  const fetch = vi.fn(async () => {
    controller.abort(new Error('aborted during attempt'))
    throw new Error('fetch failed')
  })
  await expect(mailRequest({
    method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read', signal: controller.signal,
  }, { fetch, maxRetries: 1, sleep: async () => undefined })).rejects.toThrow('aborted during attempt')
})

it('retries a non-http failure until attempts are exhausted', async () => {
  const fetch = vi.fn(async () => { throw new Error('temporary') })
  await expect(mailRequest({
    method: 'GET', url: 'https://mail.example.test/x', retry: true, label: 'Read',
  }, { fetch, maxRetries: 1, sleep: async () => undefined })).rejects.toThrow('temporary')
  expect(fetch).toHaveBeenCalledTimes(2)
})

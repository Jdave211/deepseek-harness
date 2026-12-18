// @vitest-environment jsdom
import { Context } from '@deepseek-ai/cordis'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { expect, it, onTestFinished, vi } from 'vitest'
import { IntegrationSignInController } from '../src/client/integration-sign-in-store.ts'
import type { IntegrationSignInResult } from '../src/types.ts'

it('opens the returned provider page and publishes a successful account check', async () => {
  const ctx = new Context()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const run = vi.fn(async () => ({ ok: true as const, value: { phase: 'waiting' as const, url: 'https://microsoft.com/devicelogin', code: 'TEST-CODE' } }))
  new TestRemote(ctx, { integrationSignIn: { run } })
  const controller = new IntegrationSignInController(ctx)
  onTestFinished(async () => { controller.dispose(); open.mockRestore(); await ctx.fiber.dispose() })
  const face = controller.face()
  face.signIn('microsoft-365', 'begin', '')
  await vi.waitFor(() => { expect(face.hooks.integrationSignIn.getSnapshot()['microsoft-365']?.result?.phase).toBe('waiting') })
  expect(open).toHaveBeenCalledExactlyOnceWith('https://microsoft.com/devicelogin', '_blank', 'noopener,noreferrer')
  expect(run.mock.calls[0]?.slice(0, 3)).toEqual(['microsoft-365', 'begin', ''])
})

it('cancels retired requests and ignores late authorization pages after reset or disposal', async () => {
  const ctx = new Context()
  const open = vi.spyOn(window, 'open').mockReturnValue(null)
  const deferred = Promise.withResolvers<{ ok: true; value: IntegrationSignInResult }>()
  const run = vi.fn(() => deferred.promise)
  new TestRemote(ctx, { integrationSignIn: { run } })
  const controller = new IntegrationSignInController(ctx)
  onTestFinished(async () => { controller.dispose(); open.mockRestore(); await ctx.fiber.dispose() })
  const face = controller.face()
  face.signIn('microsoft-365', 'begin', '')
  face.signIn('microsoft-365', 'begin', '')
  expect(run).toHaveBeenCalledTimes(1)
  face.resetSignIn('microsoft-365')
  controller.dispose()
  deferred.resolve({ ok: true, value: { phase: 'waiting', url: 'https://microsoft.com/devicelogin' } })
  await deferred.promise
  await Promise.resolve()
  expect(open).not.toHaveBeenCalled()
  expect(face.hooks.integrationSignIn.getSnapshot()['microsoft-365']).toBeUndefined()
})

it('reports remote and transport failures without leaking their diagnostics to the page', async () => {
  const ctx = new Context()
  const run = vi.fn(async () => ({ ok: false as const, error: { code: 'integration-sign-in/failed', message: 'private provider detail' } }))
  new TestRemote(ctx, { integrationSignIn: { run } })
  const controller = new IntegrationSignInController(ctx)
  onTestFinished(async () => { controller.dispose(); await ctx.fiber.dispose() })
  const face = controller.face()
  face.signIn('microsoft-365', 'begin', '')
  await vi.waitFor(() => { expect(face.hooks.integrationSignIn.getSnapshot()['microsoft-365']).toEqual({ busy: false, failed: true }) })
  run.mockRejectedValueOnce(new Error('transport detail'))
  face.signIn('microsoft-365', 'begin', '')
  await vi.waitFor(() => { expect(run).toHaveBeenCalledTimes(2); expect(face.hooks.integrationSignIn.getSnapshot()['microsoft-365']?.busy).toBe(false) })
  expect(JSON.stringify(face.hooks.integrationSignIn.getSnapshot())).not.toContain('detail')
})

/** Fixed helper operations, provider-only authorization links and conservative account verification. */
import { Context } from '@deepseek-ai/cordis'
import Tools from '@deepseek-ai/dsh-tools'
import PersistedSessionDataService from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import type { ToolDefinition } from '@deepseek-ai/dsh-tools'
import { expect, it, onTestFinished, vi } from 'vitest'
import { IntegrationSignIn, signInUrl } from '../src/integration-sign-in.ts'

async function setup(text: string) {
  const ctx = new Context()
  onTestFinished(() => ctx.fiber.dispose())
  const definition: ToolDefinition = { name: 'fixture', description: 'Fixture.', parameters: { type: 'object', properties: {} },
    output: { schema: { type: 'string' }, render: () => [] }, execute: async () => '' }
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  const get = vi.spyOn(ctx.tools, 'get').mockImplementation(() => definition)
  const execute = vi.spyOn(ctx.tools, 'execute').mockImplementation(async ({ calls }) => ({ results: calls.map(call => ({ callId: call.id,
    result: { isError: false, value: text, content: [{ type: 'text', text }] } })), additionalContexts: [], concluded: false }))
  const service = new IntegrationSignIn(ctx)
  return { ctx, service, get, execute }
}

it('returns Microsoft’s verification page and code without forwarding the provider payload', async () => {
  const { service, execute } = await setup(JSON.stringify({ error: 'device_code_required', message: 'Open https://microsoft.com/devicelogin and enter the code ABCD-EFGH to authenticate.', secret: 'not-for-the-browser' }))
  const result = await service.run('microsoft-365', 'begin', '', new AbortController().signal)
  expect(result).toEqual({ phase: 'waiting', url: 'https://microsoft.com/devicelogin', code: 'ABCD-EFGH' })
  expect(execute.mock.calls[0]?.[0].calls[0]).toMatchObject({ name: 'mcp__microsoft-365__login', arguments: '{}' })
  expect(JSON.stringify(result)).not.toContain('not-for-the-browser')
})

it.each([true, false])('uses the account check result instead of assuming Microsoft sign-in succeeded (%s)', async (success) => {
  const { service, execute } = await setup(JSON.stringify({ success }))
  expect(await service.run('microsoft-365', 'check', '', new AbortController().signal)).toEqual({ phase: success ? 'connected' : 'not-connected' })
  expect(execute.mock.calls[0]?.[0].calls[0]?.name).toBe('mcp__microsoft-365__verify-login')
})

it('opens only Google’s authorization page and verifies access with a bounded read', async () => {
  const { service, execute } = await setup('Authorize: [Sign in](https://accounts.google.com/o/oauth2/auth?state=fixture)')
  expect(await service.run('google-workspace', 'begin', 'person@example.test', new AbortController().signal))
    .toEqual({ phase: 'waiting', url: 'https://accounts.google.com/o/oauth2/auth?state=fixture' })
  expect(JSON.parse(execute.mock.calls[0]![0].calls[0]!.arguments)).toEqual({ service_name: 'drive', user_google_email: 'person@example.test' })
  execute.mockResolvedValueOnce({ results: [{ callId: execute.mock.calls[0]![0].calls[0]!.id,
    result: { isError: false, value: 'Found 1 items', content: [{ type: 'text', text: "Found 1 items in folder 'root' for person@example.test:\nPrivate file name" }] } }], additionalContexts: [], concluded: false })
  expect(await service.run('google-workspace', 'check', 'person@example.test', new AbortController().signal)).toEqual({ phase: 'connected' })
  expect(JSON.parse(execute.mock.calls[1]![0].calls[0]!.arguments))
    .toMatchObject({ page_size: 1, detailed: false, include_items_from_all_drives: false })
})

it.each(['invalid-email', ''])('rejects an invalid Google email before any helper call (%s)', async (email) => {
  const { service, execute } = await setup('')
  await expect(service.run('google-workspace', 'begin', email, new AbortController().signal)).rejects.toMatchObject({ code: 'integration-sign-in/failed', details: { reason: 'email' } })
  expect(execute).not.toHaveBeenCalled()
})

it.each(['', 'Authentication Error: secret-value', 'https://attacker.test/oauth', '{"error":"unexpected","access_token":"secret-value"}'])('refuses unsupported helper output without exposing it (%s)', async (text) => {
  const { service } = await setup(text)
  await expect(service.run('microsoft-365', 'begin', '', new AbortController().signal)).rejects.toMatchObject({ code: 'integration-sign-in/failed' })
})

it('loads an authentication tool on demand and refuses an unavailable helper', async () => {
  const { service, get, execute } = await setup('{"success":true}')
  get.mockReturnValueOnce(undefined)
  expect(await service.run('microsoft-365', 'check', '', new AbortController().signal)).toEqual({ phase: 'connected' })
  expect(execute.mock.calls[0]?.[0].calls[0]).toMatchObject({ name: 'mcp__microsoft-365__load_tools', arguments: '{"tools":["verify-login"]}' })
  get.mockReturnValue(undefined)
  await expect(service.run('microsoft-365', 'begin', '', new AbortController().signal)).rejects.toMatchObject({ details: { reason: 'not-ready' } })
})

it('rejects concurrent sign-in and aborts pending management work when unloaded', async () => {
  const { service, ctx, execute } = await setup('')
  const gate = Promise.withResolvers<boolean>()
  execute.mockImplementation(async ({ signal }) => {
    gate.resolve(true)
    await new Promise<void>((_resolve, reject) => { signal.addEventListener('abort', () => { reject(new Error('cancelled')) }, { once: true }) })
    return { results: [], additionalContexts: [], concluded: false }
  })
  const running = service.run('microsoft-365', 'begin', '', new AbortController().signal)
  const cancelled = expect(running).rejects.toBeDefined()
  await gate.promise
  await expect(service.run('microsoft-365', 'begin', '', new AbortController().signal)).rejects.toMatchObject({ details: { reason: 'busy' } })
  await ctx.fiber.dispose()
  await cancelled
})

it.each(['http://microsoft.com/devicelogin', 'https://microsoft.com.attacker.test/devicelogin', 'https://person:password@microsoft.com/devicelogin', 'https://microsoft.com:8443/devicelogin', 'https://microsoft.com/other'])('does not open an unsupported authorization link (%s)', (url) => {
  expect(signInUrl(url, 'microsoft-365')).toBeUndefined()
})

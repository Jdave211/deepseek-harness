/** Hosted connector lifetime over the real manager, OAuth and file-backed credential services. */
import { expect, it, vi } from 'vitest'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { renderPrompt } from '@deepseek-ai/dsh-system-prompt'
import { callback, oauthWorld, phase } from '../../../mcp/mcp-client/tests/oauth-fixture.ts'
import { managerProfile } from '../../../mcp/mcp-manager/tests/profile-fixture.ts'
import * as Connector from '../src/index.ts'

it('authorizes the user account, exposes tools and withdraws them when the plugin unloads', async () => {
  const world = await oauthWorld()
  await managerProfile(world.ctx, { base: { servers: {} } })
  const plugin = world.ctx.plugin(Connector, { url: world.origin + '/mcp', toolLoading: 'eager', clientId: 'registered-client' })
  await plugin.await()
  const view = () => world.ctx.mcpManager.list().find(entry => entry.name === 'gmail')
  await vi.waitFor(() => { expect(view()?.status.state).toBe('waiting-authorization') })
  expect(renderPrompt(await world.ctx.systemPrompt.assemble())).toContain('Gmail')
  await world.ctx.mcpManager.startAuthorization('gmail')
  const waiting = await phase(() => view()?.authorization, 'waiting-browser')
  const scope = new URL(waiting.authorizationUrl!).searchParams.get('scope') ?? ''
  expect(scope).toContain('https://www.googleapis.com/auth/gmail.readonly')
  expect(scope).not.toContain('https://www.googleapis.com/auth/gmail.send')
  expect(await callback(waiting)).toBe(200)
  await vi.waitFor(() => { expect(view()?.status.state).toBe('connected') })
  const ping = () => executeToolFixture(world.ctx, { callId: ToolCallId('connector-ping'), name: 'mcp__gmail__ping', arguments: {}, signal: new AbortController().signal })
  expect(await ping()).toMatchObject({ isError: false })
  await plugin.dispose()
  expect(view()).toBeUndefined()
  expect(await ping()).toMatchObject({ isError: true })
})

it('requests the Gmail send scope only when the account is connected for sending', async () => {
  const world = await oauthWorld()
  await managerProfile(world.ctx, { base: { servers: {} } })
  const plugin = world.ctx.plugin(Connector, {
    url: world.origin + '/mcp',
    toolLoading: 'eager',
    clientId: 'registered-client',
    scope: 'https://www.googleapis.com/auth/gmail.readonly https://www.googleapis.com/auth/gmail.send',
  })
  await plugin.await()
  const view = () => world.ctx.mcpManager.list().find(entry => entry.name === 'gmail')
  await vi.waitFor(() => { expect(view()?.status.state).toBe('waiting-authorization') })
  await world.ctx.mcpManager.startAuthorization('gmail')
  const waiting = await phase(() => view()?.authorization, 'waiting-browser')
  const scope = new URL(waiting.authorizationUrl!).searchParams.get('scope') ?? ''
  expect(scope).toContain('https://www.googleapis.com/auth/gmail.readonly')
  expect(scope).toContain('https://www.googleapis.com/auth/gmail.send')
  expect(await callback(waiting)).toBe(200)
  await vi.waitFor(() => { expect(view()?.status.state).toBe('connected') })
  await plugin.dispose()
})

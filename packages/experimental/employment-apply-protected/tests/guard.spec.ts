/** Final dispatch restrictions stay scoped to Apply and cover tools introduced after setup. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools, { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { expect, it, onTestFinished } from 'vitest'
import * as Protected from '../src/index.ts'

it('denies code, file, mutation and unknown tools in Apply while retaining allowed tools and other scopes', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  const holder: { ctx?: Context } = {}
  const agent = holder as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    holder.ctx = scoped
    await scoped.plugin(Protected)
  } })
  const names = ['apply_browser', 'resume_verify', 'mcp__gmail__get_message', 'mcp__gmail__load_tools',
    'bash', 'read_file', 'write_file', 'browser_evaluate', 'cordis', 'subagent', 'mcp__gmail__send_message',
    'mcp__google-calendar__deleteEvent', 'future_tool']
  const ran: string[] = []
  for (const name of names) ctx.tools.register(defineTool({ name, description: 'Fixture dispatch.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async () => { ran.push(name); return 'dispatched' },
  }))
  for (const [index, name] of names.entries()) {
    const result = await executeToolFixture(ctx, { callId: ToolCallId(`guard-${index}`), name, arguments: {}, signal: new AbortController().signal, agent })
    if (index < 4) expect(result.isError).toBe(false)
    else expect(result).toMatchObject({ isError: true, error: { info: { code: 'APPLY_CAPABILITY_DENIED' } } })
  }
  expect(ran).toEqual(names.slice(0, 4))
  expect(await executeToolFixture(ctx, { callId: ToolCallId('outside'), name: 'bash', arguments: {}, signal: new AbortController().signal })).toMatchObject({ isError: false })
})

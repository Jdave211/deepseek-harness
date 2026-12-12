/** Each Career Harness preset dispatches only its capability manifest, including tools registered later. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope, scopeOf } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools, { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { expect, it, onTestFinished } from 'vitest'
import * as Policy from '../src/index.ts'

/** Boot one preset scope guarded by the real policy plugin. */
async function boot(preset: Policy.PresetCapability): Promise<{ ctx: Context; agent: Agent; scoped: Context }> {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  const agent = {} as Agent
  const holder: { scoped?: Context } = {}
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    holder.scoped = scoped
    await scoped.plugin(Policy, { preset })
  } })
  if (holder.scoped === undefined) throw new Error('preset scope did not mount')
  return { ctx, agent, scoped: holder.scoped }
}

/** Register dispatch fixtures and return their executed names. */
function fixtures(ctx: Context, names: readonly string[]): string[] {
  const ran: string[] = []
  for (const name of names) {
    ctx.tools.register(defineTool({
      name,
      description: 'Fixture dispatch.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async () => { ran.push(name); return 'dispatched' },
    }))
  }
  return ran
}

/** Dispatch one fixture and report whether it ran. */
async function dispatch(ctx: Context, agent: Agent, name: string, id: string) {
  return await executeToolFixture(ctx, {
    callId: ToolCallId(id),
    name,
    arguments: {},
    signal: new AbortController().signal,
    agent,
  })
}

it('admits every Apply domain tool the scheduled runner names and denies the rest', async () => {
  const { ctx, agent } = await boot('apply')
  const allowed = [
    'apply_browser', 'apply_answers', 'apply_record', 'apply_jobs', 'resume_inspect', 'resume_tailor',
    'memory_context', 'memory_fact', 'memory_role', 'mcp__gmail__get_message',
  ]
  const denied = ['bash', 'read_file', 'write_file', 'browser_eval', 'cordis', 'subagent', 'mcp__gmail__send_message']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `apply-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `apply-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'APPLY_CAPABILITY_DENIED' } },
    })
  }
  // A tool registered after the guard still passes through it.
  ctx.tools.register(defineTool({
    name: 'late_tool', description: 'Registered after composition.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async () => 'dispatched',
  }))
  expect(await dispatch(ctx, agent, 'late_tool', 'apply-late')).toMatchObject({
    isError: true,
    error: { info: { code: 'APPLY_CAPABILITY_DENIED' } },
  })
  expect(ran).toEqual(allowed)
})

it('keeps Interview to practice and selector tools, including in a child scope', async () => {
  const { ctx, agent, scoped } = await boot('interviewing')
  const allowed = ['interview_prepare', 'interview_search', 'interview_import', 'interview_context', 'ask_user_question']
  const denied = ['memory_fact', 'memory_context', 'apply_record', 'apply_browser', 'read_file', 'bash', 'subagent',
    'mcp__gmail__get_message', 'todo_write']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `interview-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `interview-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'INTERVIEW_CAPABILITY_DENIED' } },
    })
  }
  // A delegated agent keeps its parent preset's restrictions.
  const child = {} as Agent
  const parent = scopeOf(scoped)
  if (parent === undefined) throw new Error('preset scope has no identity')
  createScope(scoped, child, { parent })
  expect(await dispatch(ctx, child, 'memory_fact', 'child-memory')).toMatchObject({
    isError: true,
    error: { info: { code: 'INTERVIEW_CAPABILITY_DENIED' } },
  })
  expect(await dispatch(ctx, child, 'interview_search', 'child-search')).toMatchObject({ isError: false })
  expect(ran).toEqual([...allowed, 'interview_search'])
})

it('denies connector mutations and shell in Outbound while admitting outreach and research', async () => {
  const { ctx, agent } = await boot('outbound')
  const allowed = [
    'memory_context', 'memory_fact', 'memory_role', 'outbound_contact', 'outbound_message', 'web_fetch', 'web_search',
    'present', 'document_render', 'mcp__gmail__get_message',
  ]
  const denied = ['bash', 'write_file', 'read_file', 'subagent', 'apply_record', 'mcp__gmail__send_message', 'unknown_tool']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `outbound-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `outbound-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'OUTBOUND_CAPABILITY_DENIED' } },
    })
  }
  expect(ran).toEqual(allowed)
})

it('does not restrict dispatch outside the guarded preset scope', async () => {
  const { ctx } = await boot('interviewing')
  fixtures(ctx, ['bash'])
  expect(await dispatch(ctx, {} as Agent, 'bash', 'outside')).toMatchObject({ isError: false })
})

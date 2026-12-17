/** Read-only connector correlation keeps only bounded message references and fixed read operations. */
import { Context } from '@deepseek-ai/cordis'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import Tools, { defineTool, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { expect, it, onTestFinished } from 'vitest'
import { correlateVerificationMessage } from '../src/verification.ts'

async function mount(name: string, run: () => Record<string, JsonValue>): Promise<Context> {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  ctx.tools.register(defineTool({
    name, description: 'fixture read-only search',
    parameters: {},
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute() { return run() },
  }))
  return ctx
}

async function mountText(name: string, text: string): Promise<Context> {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  ctx.tools.register(defineTool({
    name, description: 'fixture text search', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true },
      render: () => [{ type: 'text', text }] },
    async execute() { return {} },
  }))
  return ctx
}

it('returns no matches without a connected read-only connector or when results are unstructured', async () => {
  const empty = new Context()
  onTestFinished(async () => { await empty.fiber.dispose() })
  await empty.plugin(PersistedSessionData)
  await empty.plugin(SessionProjection)
  await empty.plugin(SystemPrompt)
  await empty.plugin(Tools)
  await empty.plugin(NativeRoot)
  expect(await correlateVerificationMessage(empty, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])
  const malformed = await mount('mcp__gmail__search_emails', () => { throw new Error('connector unavailable') })
  expect(await correlateVerificationMessage(malformed, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])
})

it('accepts array and object result envelopes and bounds metadata to references', async () => {
  const arrayContext = await mountText('mcp__gmail__search_emails', JSON.stringify([
    { messageId: 'm-1', subject: 'Verify your email', from: 'jobs@acme.test', receivedAt: '2026-12-16T12:00:00Z', body: 'secret body' },
    { threadId: 't-2' }, { id: 'x', subject: 7 }, null, {},
  ]))
  const arrayMatches = await correlateVerificationMessage(arrayContext, undefined,
    { origin: 'https://jobs.acme.test', sender: 'jobs@acme.test', subjectContains: 'Verify', limit: 1 }, new AbortController().signal)
  expect(arrayMatches).toEqual([{ connector: 'gmail', messageId: 'm-1', verificationRef: 'gmail:m-1',
    subject: 'Verify your email', from: 'jobs@acme.test', receivedAt: '2026-12-16T12:00:00Z' }])
  expect(JSON.stringify(arrayMatches)).not.toContain('secret body')

  const itemsContext = await mount('mcp__agentmail__search_messages', () => ({
    items: [{ id: 'a-1', subject: '', from: '' }, { messageId: 'a-2' }],
  }))
  const itemsMatches = await correlateVerificationMessage(itemsContext, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)
  expect(itemsMatches).toEqual([
    { connector: 'agentmail', messageId: 'a-1', verificationRef: 'agentmail:a-1' },
    { connector: 'agentmail', messageId: 'a-2', verificationRef: 'agentmail:a-2' },
  ])
})

it('skips an errored search and falls back to the next fixed read-only tool', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  ctx.tools.register(defineTool({
    name: 'mcp__gmail__search_emails', description: 'failing read tool', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute() { throw new Error('offline') },
  }))
  ctx.tools.register(defineTool({
    name: 'mcp__gmail__search_threads', description: 'fallback read tool', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute() { return { threads: [{ threadId: 'thread-1' }] } },
  }))
  const matches = await correlateVerificationMessage(ctx, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)
  expect(matches).toEqual([{ connector: 'gmail', messageId: 'thread-1', verificationRef: 'gmail:thread-1' }])
})

it('ignores non-structured connector prose and empty object envelopes', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  ctx.tools.register(defineTool({
    name: 'mcp__gmail__search_emails', description: 'prose read tool', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute() { return { messages: 'none', unrelated: [] } },
  }))
  expect(await correlateVerificationMessage(ctx, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])
  const prose = new Context()
  onTestFinished(async () => { await prose.fiber.dispose() })
  await prose.plugin(PersistedSessionData)
  await prose.plugin(SessionProjection)
  await prose.plugin(SystemPrompt)
  await prose.plugin(Tools)
  await prose.plugin(NativeRoot)
  prose.tools.register(defineTool({
    name: 'mcp__gmail__search_emails', description: 'invalid json tool', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true }, render: () => [{ type: 'text', text: 'not json' }] },
    async execute() { return {} },
  }))
  expect(await correlateVerificationMessage(prose, undefined, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])
})

it('handles malformed or primitive envelopes, empty sender filters and non-text connector blocks', async () => {
  const primitive = await mountText('mcp__gmail__search_emails', 'null')
  expect(await correlateVerificationMessage(primitive, undefined, { origin: 'https://jobs.acme.test', sender: '' }, new AbortController().signal)).toEqual([])
  const blocks = new Context()
  onTestFinished(async () => { await blocks.fiber.dispose() })
  await blocks.plugin(PersistedSessionData)
  await blocks.plugin(SessionProjection)
  await blocks.plugin(SystemPrompt)
  await blocks.plugin(Tools)
  await blocks.plugin(NativeRoot)
  blocks.tools.register(defineTool({
    name: 'mcp__agentmail__search_messages', description: 'non-text fixture', parameters: {},
    output: { schema: { type: 'object', additionalProperties: true },
      render: () => [{ type: 'text', text: '{"messages":[{"messageId":"m-9"}]}' }, { type: 'reasoning', text: 'ignored' }] },
    async execute() { return {} },
  }))
  expect(await correlateVerificationMessage(blocks, undefined, { origin: 'https://jobs.acme.test', limit: 50 }, new AbortController().signal))
    .toEqual([{ connector: 'agentmail', messageId: 'm-9', verificationRef: 'agentmail:m-9' }])
})

it('loads fixed read-only search tools on demand without invoking mutation tools', async () => {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  const agent = {} as NonNullable<ToolRunContext['agent']>
  let loads = 0
  ctx.tools.register(defineTool({
    name: 'mcp__gmail__load_tools', description: 'fixture loader',
    parameters: { tools: { type: 'array', required: true, items: { type: 'string' } } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute(args) {
      loads += 1
      expect(args).toEqual({ tools: ['search_emails'] })
      ctx.tools.register(defineTool({
        name: 'mcp__gmail__search_emails', description: 'loaded read-only search', parameters: {},
        output: { schema: { type: 'object', additionalProperties: true },
          render: (_a, value) => [{ type: 'text', text: JSON.stringify(value) }] },
        async execute() { return { messages: [{ messageId: 'loaded-1' }] } },
      }))
      return 'loaded'
    },
  }))
  expect(await correlateVerificationMessage(ctx, agent, { origin: 'https://jobs.acme.test' }, new AbortController().signal))
    .toEqual([{ connector: 'gmail', messageId: 'loaded-1', verificationRef: 'gmail:loaded-1' }])
  expect(loads).toBe(1)
})

it('ignores failed or no-op on-demand loaders and continues to the next candidate', async () => {
  const failing = new Context()
  onTestFinished(async () => { await failing.fiber.dispose() })
  await failing.plugin(PersistedSessionData)
  await failing.plugin(SessionProjection)
  await failing.plugin(SystemPrompt)
  await failing.plugin(Tools)
  await failing.plugin(NativeRoot)
  failing.tools.register(defineTool({
    name: 'mcp__gmail__load_tools', description: 'failing loader',
    parameters: { tools: { type: 'array', required: true, items: { type: 'string' } } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute() { throw new Error('load refused') },
  }))
  const agent = {} as NonNullable<ToolRunContext['agent']>
  expect(await correlateVerificationMessage(failing, agent, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])

  const noop = new Context()
  onTestFinished(async () => { await noop.fiber.dispose() })
  await noop.plugin(PersistedSessionData)
  await noop.plugin(SessionProjection)
  await noop.plugin(SystemPrompt)
  await noop.plugin(Tools)
  await noop.plugin(NativeRoot)
  noop.tools.register(defineTool({
    name: 'mcp__gmail__load_tools', description: 'no-op loader',
    parameters: { tools: { type: 'array', required: true, items: { type: 'string' } } },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    async execute() { return 'nothing loaded' },
  }))
  expect(await correlateVerificationMessage(noop, agent, { origin: 'https://jobs.acme.test' }, new AbortController().signal)).toEqual([])
})

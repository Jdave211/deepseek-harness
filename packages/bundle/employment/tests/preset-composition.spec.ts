/** Mounts the shipped Employment preset rows through Loader and exercises the real tool registry. */
import { fileURLToPath } from 'node:url'
import { Context } from '@deepseek-ai/cordis'
import Group from '@deepseek-ai/cordis-plugin-group'
import Loader from '@deepseek-ai/cordis-plugin-loader'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'
import EmploymentActions from '@deepseek-ai/dsh-employment-actions'
import ApplyStore from '@deepseek-ai/dsh-employment-apply/store'
import InterviewStore from '@deepseek-ai/dsh-employment-interview/store'
import MemoryStore from '@deepseek-ai/dsh-employment-memory/store'
import OutboundStore from '@deepseek-ai/dsh-employment-outbound/store'
import type { Agent } from '@deepseek-ai/dsh-agent'
import LlmRuntime from '@deepseek-ai/dsh-llm'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SessionStore from '@deepseek-ai/dsh-session-store'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import { defineTool } from '@deepseek-ai/dsh-tools'
import ToolRuntime from '@deepseek-ai/dsh-tools'
import * as NativeToolRegistry from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import type { EntryOptions } from '@deepseek-ai/cordis-plugin-loader'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'

/** One row of the shipped bundle patch. */
interface Row {
  readonly id?: string
  readonly name?: string
  readonly config?: unknown
}

/** Whether a parsed value is a plain record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Read one shipped preset's plugin rows from the real Employment patch. */
function presetPlugins(id: string): EntryOptions[] {
  const file = fileURLToPath(new URL('../cordis.patch.yml', import.meta.url))
  const rows = loadOverlayPatches('employment', file).flatMap(patch => patch.insert ?? []) as Row[]
  const preset = rows.find(row => row.id === id)
  if (preset === undefined || !isRecord(preset.config) || !Array.isArray(preset.config.plugins)) {
    throw new Error(`preset ${id} is absent from the shipped patch`)
  }
  return preset.config.plugins as EntryOptions[]
}

/** Boot the real preset rows through Loader with the Host services they consume. */
async function boot(presetId: 'apply' | 'outbound' | 'interviewing') {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  ctx.baseUrl = new URL('../', import.meta.url).href
  await ctx.plugin(Loader)
  ctx.loader.builtins.group = Group
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(SessionStore)
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt, { personaPrefix: '' })
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(new MemoryMediaPool()))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(EmploymentActions)
  await ctx.plugin(ApplyStore)
  await ctx.plugin(MemoryStore)
  await ctx.plugin(OutboundStore)
  await ctx.plugin(InterviewStore, { maxJdChars: 4000 })
  const presets: Record<typeof presetId, string> = { apply: 'preset-apply', outbound: 'preset-outbound', interviewing: 'preset-interviewing' }
  const preset = presets[presetId]
  await ctx.loader.root.update(presetPlugins(preset))
  await ctx.loader.await()
  return { ctx, agent: {} as Agent }
}

/** Dispatch one tool through the mounted rows and their real guard. */
async function dispatch(ctx: Context, agent: Agent, name: string, arguments_: Record<string, unknown> = {}) {
  return await executeToolFixture(ctx, {
    callId: ToolCallId(`preset-${name}`),
    name,
    arguments: arguments_,
    signal: new AbortController().signal,
    agent,
  })
}

/** Register a fixture tool after composition so a later dispatch faces the real guard. */
function registerLateTool(ctx: Context, name: string): void {
  ctx.tools.register(defineTool({
    name,
    description: 'Tool registered after the preset composition.',
    parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async () => 'dispatched',
  }))
}

it('mounts the shipped Apply preset rows with memory tools and denies a late tool', async () => {
  const { ctx, agent } = await boot('apply')
  expect(ctx.tools.get('memory_fact', agent)).toBeDefined()
  expect(ctx.tools.get('apply_answers', agent)).toBeDefined()
  expect(await dispatch(ctx, agent, 'memory_fact', { operation: { op: 'search' } })).toMatchObject({ isError: false })
  registerLateTool(ctx, 'late_shell')
  expect(await dispatch(ctx, agent, 'late_shell')).toMatchObject({
    isError: true,
    error: { info: { code: 'APPLY_CAPABILITY_DENIED' } },
  })
})

it('mounts the shipped Interviewing preset rows without main-memory writers or Apply tools', async () => {
  const { ctx, agent } = await boot('interviewing')
  expect(ctx.tools.get('interview_search', agent)).toBeDefined()
  expect(ctx.tools.get('memory_fact', agent)).toBeUndefined()
  expect(ctx.tools.get('apply_record', agent)).toBeUndefined()
  registerLateTool(ctx, 'memory_fact')
  registerLateTool(ctx, 'read_file')
  for (const name of ['memory_fact', 'read_file']) {
    expect(await dispatch(ctx, agent, name)).toMatchObject({
      isError: true,
      error: { info: { code: 'INTERVIEW_CAPABILITY_DENIED' } },
    })
  }
})


it('mounts the shipped Outbound preset rows with outbound state tools and denies a late tool', async () => {
  const { ctx, agent } = await boot('outbound')
  expect(ctx.tools.get('outbound_contact', agent)).toBeDefined()
  expect(ctx.tools.get('outbound_message', agent)).toBeDefined()
  expect(ctx.tools.get('apply_record', agent)).toBeUndefined()
  const saved = await dispatch(ctx, agent, 'outbound_contact', {
    operation: { op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page' },
  })
  expect(saved).toMatchObject({ isError: false })
  const listed = await dispatch(ctx, agent, 'outbound_contact', { operation: { op: 'list' } })
  expect(listed).toMatchObject({ isError: false })
  registerLateTool(ctx, 'read_file')
  expect(await dispatch(ctx, agent, 'read_file')).toMatchObject({
    isError: true,
    error: { info: { code: 'OUTBOUND_CAPABILITY_DENIED' } },
  })
})

/** The real Outbound tools through the protected Outbound policy. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import Storage from '@deepseek-ai/dsh-storage'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import OutboundStore from '@deepseek-ai/dsh-employment-outbound/store'
import * as OutboundTools from '@deepseek-ai/dsh-employment-outbound'
import * as Policy from '@deepseek-ai/dsh-employment-policy'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished } from 'vitest'

/** Boot the real Outbound store, tools and policy over an in-memory medium. */
async function harness() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  await ctx.plugin(Storage)
  ctx.storage.backend.register('memory', new MemoryStorageBackend(new MemoryMediaPool()))
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.storage.mount('domain', facility)
  ctx.provide('storageDomain', facility)
  await ctx.plugin(OutboundStore)
  const agent = { session: { id: 'outbound-tool-session' } } as Agent
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    await scoped.plugin(OutboundTools)
    await scoped.plugin(Policy, { preset: 'outbound' })
  } })
  return { ctx, agent }
}

/** Run one Outbound tool and return its JSON payload. */
async function call(ctx: Context, agent: Agent, name: string, operation: Record<string, unknown>, id: string) {
  const result = await executeToolFixture(ctx, {
    callId: ToolCallId(id), name, arguments: { operation }, signal: new AbortController().signal, agent,
  })
  if (result.isError) throw new Error(`tool ${name} failed: ${JSON.stringify(result)}`)
  const value = result.value as { result?: Record<string, unknown> }
  if (value.result === undefined) throw new Error(`tool ${name} returned no result envelope`)
  return value.result
}

it('drafts for an unsuppressed contact and refuses after suppression', async () => {
  const { ctx, agent } = await harness()
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: ' Ada@Example.Test ', source: 'company page', remit: 'hiring manager',
  }, 'contact-save')
  const contact = saved.contact as { id: string; address: string }
  expect(contact.address).toBe('ada@example.test')
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Role', body: 'Hello',
  }, 'message-draft')
  expect(draft.message).toMatchObject({ revision: 1, status: 'draft' })
  const thread = await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'thread-1', subject: 'Role',
  }, 'thread-link')
  expect(thread.thread).toMatchObject({ providerThreadId: 'thread-1', status: 'open' })
  await call(ctx, agent, 'outbound_contact', {
    op: 'suppress', address: 'ada@example.test', reason: 'opted out',
  }, 'contact-suppress')
  const refused = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Again', body: 'Hello',
  }, 'message-refused').catch((error: unknown) => error)
  expect(String(refused)).toContain('suppressed')
  const suppressed = await call(ctx, agent, 'outbound_thread', { op: 'get', id: (thread.thread as { id: string }).id }, 'thread-get')
  expect(suppressed.thread).toMatchObject({ status: 'suppressed' })
})

/** The real Outbound tools through the protected Outbound policy. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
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
import EmploymentActions from '@deepseek-ai/dsh-employment-actions'
import EmploymentNotifications from '@deepseek-ai/dsh-employment-notifications'
import OutboundStore from '@deepseek-ai/dsh-employment-outbound/store'
import * as OutboundTools from '@deepseek-ai/dsh-employment-outbound'
import { recoverOutbound } from '@deepseek-ai/dsh-employment-outbound'
import * as Policy from '@deepseek-ai/dsh-employment-policy'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { createHash } from 'node:crypto'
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
  await ctx.plugin(EmploymentNotifications, { inApp: true, desktop: false })
  await ctx.plugin(EmploymentActions)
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


it('sends behind the action ledger and refuses a suppressed address at dispatch', async () => {
  const { ctx, agent } = await harness()
  const sent: { address?: string }[] = []
  const provider = {
    async send(request: { address: string }) {
      sent.push({ address: request.address })
      return { providerMessageId: 'provider-1', providerThreadId: 'thread-1', acceptedAt: Date.now() }
    },
    async lookup() {
      return { accepted: true, providerMessageId: 'provider-1', recipient: 'ada@example.test',
        bodySha256: createHash('sha256').update('Hello').digest('hex'), providerThreadId: 'thread-1', replyAt: Date.now() }
    },
  }
  ctx.provide('outboundProvider', provider)
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'send-contact')
  const contact = saved.contact as { id: string }
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Role', body: 'Hello',
  }, 'send-draft')
  const messageId = (draft.message as { id: string }).id
  const delivered = await call(ctx, agent, 'outbound_send', {
    op: 'send', id: messageId, accountId: 'mail-account',
  }, 'send-message')
  expect(delivered.message).toMatchObject({ status: 'sent', providerMessageId: 'provider-1', providerThreadId: 'thread-1' })
  expect(sent).toHaveLength(1)

  const other = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Grace', address: 'grace@example.test', source: 'referral',
  }, 'send-other')
  const otherContact = other.contact as { id: string }
  const otherDraft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: otherContact.id, subject: 'Role', body: 'Hello',
  }, 'send-other-draft')
  await call(ctx, agent, 'outbound_contact', {
    op: 'suppress', address: 'grace@example.test', reason: 'opted out',
  }, 'send-suppress')
  const refused = await call(ctx, agent, 'outbound_send', {
    op: 'send', id: (otherDraft.message as { id: string }).id, accountId: 'mail-account',
  }, 'send-refused').catch((error: unknown) => error)
  expect(String(refused)).toContain('suppressed')
  expect(sent).toHaveLength(1)
})


it('reconciles a lost receipt and releases or fails the action by provider evidence', async () => {
  const { ctx, agent } = await harness()
  let accepted = true
  const provider = {
    async send() { throw new Error('provider timeout') },
    async lookup() {
      return { accepted, providerMessageId: 'provider-lost', recipient: 'ada@example.test',
        bodySha256: createHash('sha256').update('Hello').digest('hex') }
    },
  }
  ctx.provide('outboundProvider', provider)
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'reconcile-contact')
  const contact = saved.contact as { id: string }
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Role', body: 'Hello',
  }, 'reconcile-draft')
  const messageId = (draft.message as { id: string }).id
  const failedSend = await call(ctx, agent, 'outbound_send', {
    op: 'send', id: messageId, accountId: 'mail-account',
  }, 'reconcile-send-unknown').catch((error: unknown) => error)
  expect(String(failedSend)).toContain('provider timeout')
  const unknown = await call(ctx, agent, 'outbound_message', { op: 'get', id: messageId }, 'reconcile-get-unknown')
  expect(unknown.message).toMatchObject({ status: 'unknown' })
  expect((unknown.message as { actionId?: string }).actionId).toBeDefined()
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ reserved: 1, confirmed: 0 })
  expect(ctx.employmentActions.core.getOutbox(brandString<ActionId>((unknown.message as { actionId: string }).actionId))).toBeDefined()
  const actionId = (unknown.message as { actionId: string }).actionId
  expect(await ctx.employmentNotifications.list()).toEqual([expect.objectContaining({
    kind: 'outbound_send_unknown',
    severity: 'warning',
    dedupeKey: `outbound:send-unknown:${messageId}:${actionId}`,
    deepLink: { sessionId: 'outbound-tool-session', recordKind: 'outbound_message', recordId: messageId },
  })])

  const reconciled = await call(ctx, agent, 'outbound_send', {
    op: 'reconcile', id: messageId, providerMessageId: 'provider-lost',
  }, 'reconcile-accepted')
  expect(reconciled.message).toMatchObject({ status: 'sent', providerMessageId: 'provider-lost' })
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ reserved: 0, confirmed: 1 })
  expect(ctx.employmentActions.core.getOutbox(brandString<ActionId>((unknown.message as { actionId: string }).actionId))).toBeUndefined()
  expect(await ctx.employmentNotifications.list()).toHaveLength(1)
  const twice = await call(ctx, agent, 'outbound_send', {
    op: 'reconcile', id: messageId, providerMessageId: 'provider-lost',
  }, 'reconcile-twice')
  expect(twice.message).toMatchObject({ status: 'sent', providerMessageId: 'provider-lost' })

  const secondDraft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Role', body: 'Hello',
  }, 'reconcile-second-draft')
  const secondId = (secondDraft.message as { id: string }).id
  await call(ctx, agent, 'outbound_send', { op: 'send', id: secondId, accountId: 'mail-account' },
    'reconcile-second-send').catch(() => undefined)
  accepted = false
  const rejected = await call(ctx, agent, 'outbound_send', {
    op: 'reconcile', id: secondId, providerMessageId: 'provider-lost',
  }, 'reconcile-rejected')
  expect(rejected.message).toMatchObject({ status: 'failed' })
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ reserved: 0, confirmed: 1 })
})


it('recovers a provider acceptance whose settlement was lost', async () => {
  const { ctx, agent } = await harness()
  const provider = {
    async send() { throw new Error('connection reset after send') },
    async lookup() { throw new Error('not used') },
    async lookupAction() {
      return { accepted: true, providerMessageId: 'provider-recovered', recipient: 'ada@example.test',
        bodySha256: createHash('sha256').update('Hello').digest('hex') }
    },
  }
  ctx.provide('outboundProvider', provider)
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'recover-contact')
  const contact = saved.contact as { id: string }
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Role', body: 'Hello',
  }, 'recover-draft')
  const messageId = (draft.message as { id: string }).id
  await call(ctx, agent, 'outbound_send', { op: 'send', id: messageId, accountId: 'mail-account' },
    'recover-send').catch(() => undefined)
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ reserved: 1, confirmed: 0 })
  const recovered = await call(ctx, agent, 'outbound_send', { op: 'recover' }, 'recover-tool')
  expect(recovered).toEqual({ repaired: 1 })
  const message = await call(ctx, agent, 'outbound_message', { op: 'get', id: messageId }, 'recover-get')
  expect(message.message).toMatchObject({ status: 'sent', providerMessageId: 'provider-recovered' })
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ reserved: 0, confirmed: 1 })
})


it('contains a recovery lookup failure without aborting the pass', async () => {
  const { ctx, agent } = await harness()
  const provider = {
    async send() { throw new Error('provider timeout') },
    async lookup() { return { accepted: false, providerMessageId: 'none', recipient: 'ada@example.test', bodySha256: 'a'.repeat(64) } },
    async lookupAction() { throw new Error('provider lookup unavailable') },
  }
  ctx.provide('outboundProvider', provider)
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'contain-contact')
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: (saved.contact as { id: string }).id, subject: 'Role', body: 'Hello',
  }, 'contain-draft')
  await call(ctx, agent, 'outbound_send', {
    op: 'send', id: (draft.message as { id: string }).id, accountId: 'mail-account',
  }, 'contain-send').catch(() => undefined)
  await expect(recoverOutbound(ctx)).resolves.toBe(0)
})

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
import { recoverOutbound } from '../src/recover.ts'
import * as Policy from '@deepseek-ai/dsh-employment-policy'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { createHash } from 'node:crypto'
import { expect, it, onTestFinished, vi } from 'vitest'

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


function fakeFollowUpSchedule() {
  const tasks = new Map<string, Record<string, unknown>>()
  const edits: { readonly id: string; readonly action: string }[] = []
  let sequence = 0
  const create = vi.fn(async (request: Record<string, unknown>) => {
    const id = `followup-schedule-${String(++sequence)}`
    const task = { ...request, id, status: 'active' as const }
    tasks.set(id, task)
    return task
  })
  const edit = vi.fn(async (request: { readonly id: string; readonly action: string }) => {
    edits.push(request)
    if (request.action === 'delete') tasks.delete(request.id)
    return { id: request.id, deleted: request.action === 'delete' }
  })
  const view = vi.fn(async (request: { readonly id: string }) => tasks.get(request.id) ?? { id: request.id, code: 'schedule_not_found' })
  return { schedule: { create, edit, view }, tasks, edits, create, edit }
}

it('cancels queued follow-ups before dispatch on reply, records classification evidence and performs no external writes', async () => {
  const { ctx, agent } = await harness()
  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  const send = vi.fn(async () => ({ providerMessageId: 'provider-never', acceptedAt: Date.now() }))
  ctx.provide('outboundProvider', {
    send,
    lookup: async () => { throw new Error('not used') },
  })
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'reply-contact')
  const contact = saved.contact as { id: string }
  const linked = await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'thread-1', subject: 'Role',
  }, 'reply-thread')
  const thread = linked.thread as { id: string }
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: thread.id, subject: 'Follow up', body: 'Checking in',
  }, 'reply-followup-draft')
  const messageId = (draft.message as { id: string }).id
  const scheduled = await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId, accountId: 'mail-account', afterSeconds: 3_600,
  }, 'followup-schedule')
  expect(scheduled.followup).toMatchObject({ state: 'scheduled', scheduleId: 'followup-schedule-1' })
  expect(schedule.create).toHaveBeenCalledWith(expect.objectContaining({
    title: 'Outbound follow-up', timing: { kind: 'after', after_seconds: 3_600 },
    target: { kind: 'new', create: { agentPreset: 'outbound' } },
  }))
  expect((schedule.create.mock.calls[0]?.[0] as { prompt: string }).prompt).toContain(messageId)
  expect(send).not.toHaveBeenCalled()
  const listed = await call(ctx, agent, 'outbound_followup', { op: 'list', messageId }, 'followup-list')
  expect(listed.followups).toHaveLength(1)

  const replied = await call(ctx, agent, 'outbound_thread', {
    op: 'reply', providerThreadId: 'thread-1', text: 'Not interested, please pass on this role.', replyAt: 1_500,
  }, 'thread-reply')
  expect(replied.classification).toMatchObject({
    outcome: 'not_interested', ruleVersion: 'reply-rules-v1',
    evidence: { source: 'rules', rule: 'not_interested', quote: 'not interested' },
  })
  expect(replied.cancelledFollowUps).toEqual([expect.objectContaining({ state: 'cancelled', reason: 'reply' })])
  expect(schedule.edit).toHaveBeenCalledWith({ id: 'followup-schedule-1', action: 'delete' })
  expect(send).not.toHaveBeenCalled()
  const dispatched = await call(ctx, agent, 'outbound_followup', { op: 'dispatch', messageId }, 'followup-dispatch-after-reply')
  expect(dispatched).toMatchObject({ sent: false, reason: 'reply' })
  expect(send).not.toHaveBeenCalled()
  expect((await call(ctx, agent, 'outbound_thread', { op: 'get', id: thread.id }, 'thread-after-reply')).thread)
    .toMatchObject({ lastReplyAt: 1_500, lastReplyText: 'Not interested, please pass on this role.' })
})

it('suppresses an address across campaigns on opt-out and cancels all queued follow-ups', async () => {
  const { ctx, agent } = await harness()
  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  const send = vi.fn(async () => ({ providerMessageId: 'provider-never', acceptedAt: Date.now() }))
  ctx.provide('outboundProvider', {
    send,
    lookup: async () => { throw new Error('not used') },
  })
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'optout-contact')
  const contact = saved.contact as { id: string }
  const firstThread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'thread-a',
  }, 'optout-thread-a')).thread as { id: string }
  const secondThread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'thread-b',
  }, 'optout-thread-b')).thread as { id: string }
  const firstDraft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: firstThread.id, roleId: 'role-a', companyId: 'company-a',
    subject: 'Role A', body: 'Checking in',
  }, 'optout-draft-a')).message as { id: string }
  const secondDraft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: secondThread.id, roleId: 'role-b', companyId: 'company-b',
    subject: 'Role B', body: 'Checking in',
  }, 'optout-draft-b')).message as { id: string }
  await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: firstDraft.id, accountId: 'account-a', afterSeconds: 600,
  }, 'optout-follow-a')
  await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: secondDraft.id, accountId: 'account-b', afterSeconds: 900,
  }, 'optout-follow-b')
  const reply = await call(ctx, agent, 'outbound_thread', {
    op: 'reply', providerThreadId: 'thread-a', text: 'Unsubscribe me from all messages.', replyAt: 2_000,
  }, 'optout-reply')
  expect(reply.classification).toMatchObject({ outcome: 'opt_out', ruleVersion: 'reply-rules-v1' })
  expect(reply.cancelledFollowUps).toHaveLength(2)
  expect(ctx.outboundStore.core.listFollowUps({ state: 'scheduled' })).toHaveLength(0)
  expect(schedule.edit).toHaveBeenCalledTimes(2)
  expect(ctx.outboundStore.core.contactFor('ada@example.test')?.suppressed).toBe(true)
  expect(ctx.outboundStore.core.listThreads().map(thread => thread.status).sort()).toEqual(['suppressed', 'suppressed'])
  const refused = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, roleId: 'role-c', companyId: 'company-c', subject: 'Role C', body: 'Hello',
  }, 'optout-new-campaign').catch((error: unknown) => error)
  expect(String(refused)).toContain('suppressed')
  expect(send).not.toHaveBeenCalled()
})

it('dispatches a scheduled follow-up through the action ledger only when due dispatch is called', async () => {
  const { ctx, agent } = await harness()
  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  const sentRequests: { readonly messageId: string }[] = []
  ctx.provide('outboundProvider', {
    send: async (request: { readonly messageId: string }) => {
      sentRequests.push({ messageId: request.messageId })
      return { providerMessageId: 'provider-follow', acceptedAt: Date.now() }
    },
    lookup: async () => { throw new Error('not used') },
  })
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'dispatch-contact')
  const contact = saved.contact as { id: string }
  const draft = await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Follow up', body: 'Checking in',
  }, 'dispatch-draft')
  const messageId = (draft.message as { id: string }).id
  const scheduled = await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId, accountId: 'mail-account', afterSeconds: 60,
  }, 'dispatch-schedule')
  expect(sentRequests).toHaveLength(0)
  const followUpId = (scheduled.followup as { id: string }).id
  const dispatched = await call(ctx, agent, 'outbound_followup', { op: 'dispatch', id: followUpId }, 'dispatch-now')
  expect(dispatched).toMatchObject({ sent: true, followup: { state: 'sent' },
    message: { status: 'sent', providerMessageId: 'provider-follow' } })
  expect(sentRequests).toEqual([{ messageId }])
  expect(ctx.employmentActions.core.getBudget('outbound-sends')).toMatchObject({ confirmed: 1, reserved: 0 })
  const again = await call(ctx, agent, 'outbound_followup', { op: 'dispatch', id: followUpId }, 'dispatch-again')
  expect(again).toMatchObject({ sent: false, reason: 'sent' })
  const cancelled = await call(ctx, agent, 'outbound_followup', { op: 'cancel', id: followUpId }, 'cancel-after-send')
  expect(cancelled.followup).toMatchObject({ state: 'sent' })
})

it('polls bounded read-only inbound replies, classifies them, cancels follow-ups and never sends mail', async () => {
  const { ctx, agent } = await harness()
  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  const send = vi.fn(async () => ({ providerMessageId: 'provider-never', acceptedAt: Date.now() }))
  ctx.provide('outboundProvider', {
    send,
    lookup: async () => { throw new Error('not used') },
  })
  const poll = vi.fn(async (_request: {
    readonly accountId: string
    readonly cursor?: string
    readonly limit?: number
    readonly signal: AbortSignal
  }) => ({
    messages: [
      { providerMessageId: 'in-1', providerThreadId: 'thread-poll', from: 'ada@example.test', subject: 'Re: Role', text: 'I am interested and happy to chat.', receivedAt: 5_000 },
      { providerMessageId: 'in-2', from: 'unknown@example.test', text: 'unsubscribe', receivedAt: 5_001 },
    ],
    nextCursor: 'cursor-2',
    truncated: false,
  }))
  ctx.provide('outboundInboundPoller', { poll })
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'poll-contact')
  const contact = saved.contact as { id: string }
  const thread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'thread-poll',
  }, 'poll-thread')).thread as { id: string }
  const draft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: thread.id, subject: 'Follow up', body: 'Checking in',
  }, 'poll-draft')).message as { id: string }
  await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: draft.id, accountId: 'mail-account', afterSeconds: 120,
  }, 'poll-schedule')
  const polled = await call(ctx, agent, 'outbound_thread', {
    op: 'poll', accountId: 'mail-account', cursor: 'cursor-1', limit: 2,
  }, 'thread-poll')
  expect(poll).toHaveBeenCalledOnce()
  expect(poll.mock.calls[0]?.[0]).toMatchObject({ accountId: 'mail-account', cursor: 'cursor-1', limit: 2 })
  expect(poll.mock.calls[0]?.[0].signal).toBeInstanceOf(AbortSignal)
  expect(polled.messages).toHaveLength(2)
  expect(polled.nextCursor).toBe('cursor-2')
  expect(polled.truncated).toBe(false)
  const replies = polled.replies as {
    readonly providerMessageId: string
    readonly classification: { readonly outcome: string; readonly ruleVersion: string }
    readonly cancelledFollowUpIds: readonly string[]
  }[]
  expect(replies).toHaveLength(1)
  expect(replies[0]).toMatchObject({
    providerMessageId: 'in-1', classification: { outcome: 'interested', ruleVersion: 'reply-rules-v1' },
  })
  expect(replies[0]?.cancelledFollowUpIds).toHaveLength(1)
  expect(ctx.outboundStore.core.listFollowUps({ state: 'scheduled' })).toHaveLength(0)
  expect(send).not.toHaveBeenCalled()
})


it('rejects follow-up scheduling without Schedule or after a reply and cancels queued work on explicit suppression', async () => {
  const { ctx, agent } = await harness()
  const saved = await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'guard-contact')
  const contact = saved.contact as { id: string }
  const thread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'guard-thread',
  }, 'guard-thread-link')).thread as { id: string }
  const draft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: thread.id, subject: 'Follow up', body: 'Checking in',
  }, 'guard-draft')).message as { id: string }
  const noSchedule = await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: draft.id, accountId: 'mail-account', afterSeconds: 60,
  }, 'guard-no-schedule').catch((error: unknown) => error)
  expect(String(noSchedule)).toContain('Schedule service')

  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  const scheduled = await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: draft.id, accountId: 'mail-account', afterSeconds: 60,
  }, 'guard-scheduled')
  const suppressed = await call(ctx, agent, 'outbound_contact', {
    op: 'suppress', address: 'ada@example.test', reason: 'user asked to stop',
  }, 'guard-suppress')
  expect(suppressed.cancelledFollowUps).toEqual([expect.objectContaining({
    id: (scheduled.followup as { id: string }).id, state: 'cancelled', reason: 'suppressed',
  })])
  expect(schedule.edit).toHaveBeenCalledWith({ id: 'followup-schedule-1', action: 'delete' })

  const other = (await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Grace', address: 'grace@example.test', source: 'referral',
  }, 'guard-other-contact')).contact as { id: string }
  const otherThread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: other.id, providerThreadId: 'other-thread',
  }, 'guard-other-thread')).thread as { id: string }
  await call(ctx, agent, 'outbound_thread', {
    op: 'reply', providerThreadId: 'other-thread', text: 'I am interested and happy to chat.',
  }, 'guard-other-reply')
  const otherDraft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: other.id, threadId: otherThread.id, subject: 'Follow up', body: 'Checking in',
  }, 'guard-other-draft')).message as { id: string }
  const alreadyReplied = await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: otherDraft.id, accountId: 'mail-account', afterSeconds: 60,
  }, 'guard-schedule-after-reply').catch((error: unknown) => error)
  expect(String(alreadyReplied)).toContain('already has a reply')
})

it('links a new provider thread while polling, skips unknown or suppressed senders, and classifies known replies', async () => {
  const { ctx, agent } = await harness()
  ctx.provide('outboundInboundPoller', {
    poll: async () => ({
      messages: [
        { providerMessageId: 'new-1', providerThreadId: 'fresh-thread', from: 'grace@example.test', subject: 'Re: Role', text: 'No thanks, not interested.', receivedAt: 7_000 },
        { providerMessageId: 'skip-unknown', from: 'stranger@example.test', text: 'hello', receivedAt: 7_001 },
      ],
    }),
  })
  const grace = (await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Grace', address: 'grace@example.test', source: 'referral',
  }, 'poll-new-contact')).contact as { id: string }
  const polled = await call(ctx, agent, 'outbound_thread', { op: 'poll', accountId: 'mail-account' }, 'poll-new-thread')
  expect(polled.truncated).toBe(false)
  const replies = polled.replies as { readonly providerMessageId: string; readonly classification: { readonly outcome: string } }[]
  expect(replies).toHaveLength(1)
  expect(replies[0]).toMatchObject({ providerMessageId: 'new-1', classification: { outcome: 'not_interested' } })
  expect(ctx.outboundStore.core.listThreads()).toEqual([expect.objectContaining({
    contactId: grace.id, providerThreadId: 'fresh-thread', lastReplyText: 'No thanks, not interested.',
  })])
})

it('cancels follow-ups and classifies replies discovered during provider reconciliation', async () => {
  const { ctx, agent } = await harness()
  const schedule = fakeFollowUpSchedule()
  ctx.provide('schedule', schedule.schedule)
  ctx.provide('outboundProvider', {
    send: async () => { throw new Error('provider timeout') },
    lookup: async () => ({
      accepted: true, providerMessageId: 'provider-original', recipient: 'ada@example.test',
      bodySha256: createHash('sha256').update('Hello').digest('hex'), providerThreadId: 'provider-thread-1',
      replyAt: 8_000, replyText: 'Unsubscribe me now.',
    }),
  })
  const contact = (await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'reconcile-reply-contact')).contact as { id: string }
  const thread = (await call(ctx, agent, 'outbound_thread', {
    op: 'link', contactId: contact.id, providerThreadId: 'provider-thread-1',
  }, 'reconcile-reply-thread')).thread as { id: string }
  const followDraft = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, threadId: thread.id, subject: 'Follow up', body: 'Checking in',
  }, 'reconcile-reply-follow-draft')).message as { id: string }
  await call(ctx, agent, 'outbound_followup', {
    op: 'schedule', messageId: followDraft.id, accountId: 'mail-account', afterSeconds: 600,
  }, 'reconcile-reply-follow')
  const original = (await call(ctx, agent, 'outbound_message', {
    op: 'draft', contactId: contact.id, subject: 'Original', body: 'Hello',
  }, 'reconcile-reply-original')).message as { id: string }
  await call(ctx, agent, 'outbound_send', { op: 'send', id: original.id, accountId: 'mail-account' },
    'reconcile-reply-send').catch(() => undefined)
  const reconciled = await call(ctx, agent, 'outbound_send', {
    op: 'reconcile', id: original.id, providerMessageId: 'provider-original',
  }, 'reconcile-reply-result')
  expect(reconciled.classification).toMatchObject({ outcome: 'opt_out', ruleVersion: 'reply-rules-v1' })
  expect(reconciled.cancelledFollowUps).toHaveLength(1)
  expect(ctx.outboundStore.core.contactFor('ada@example.test')?.suppressed).toBe(true)
  expect(schedule.edit).toHaveBeenCalledWith({ id: 'followup-schedule-1', action: 'delete' })
})

it('persists the inbound cursor across polls and skips already processed provider message ids', async () => {
  const { ctx, agent } = await harness()
  const poll = vi.fn(async (request: { readonly cursor?: string }) => ({
    messages: request.cursor === undefined
      ? [{ providerMessageId: 'cursor-msg-1', providerThreadId: 'cursor-thread', from: 'ada@example.test', text: 'I am interested.', receivedAt: 9_000 }]
      : [
        { providerMessageId: 'cursor-msg-1', providerThreadId: 'cursor-thread', from: 'ada@example.test', text: 'I am interested.', receivedAt: 9_000 },
        { providerMessageId: 'cursor-msg-2', providerThreadId: 'cursor-thread', from: 'ada@example.test', text: 'Still interested.', receivedAt: 9_001 },
      ],
    nextCursor: request.cursor === undefined ? 'stored-cursor' : undefined,
  }))
  ctx.provide('outboundInboundPoller', { poll })
  ctx.provide('outboundProvider', { send: async () => { throw new Error('never send') }, lookup: async () => { throw new Error('never lookup') } })
  await call(ctx, agent, 'outbound_contact', {
    op: 'save', name: 'Ada', address: 'ada@example.test', source: 'company page',
  }, 'cursor-contact')
  const first = await call(ctx, agent, 'outbound_thread', { op: 'poll', accountId: 'cursor-account' }, 'cursor-poll-1')
  expect(poll.mock.calls[0]?.[0]).toMatchObject({ accountId: 'cursor-account' })
  expect(poll.mock.calls[0]?.[0]).not.toHaveProperty('cursor')
  expect(first).toMatchObject({ nextCursor: 'stored-cursor', skippedDuplicates: [] })
  expect((first.replies as unknown[])).toHaveLength(1)
  expect(ctx.outboundStore.core.inboundCursor('cursor-account')).toMatchObject({
    cursor: 'stored-cursor', seenMessageIds: ['cursor-msg-1'],
  })
  const second = await call(ctx, agent, 'outbound_thread', { op: 'poll', accountId: 'cursor-account' }, 'cursor-poll-2')
  expect(poll.mock.calls[1]?.[0]).toMatchObject({ accountId: 'cursor-account', cursor: 'stored-cursor' })
  expect(second.skippedDuplicates).toEqual(['cursor-msg-1'])
  expect((second.replies as unknown[])).toHaveLength(1)
  expect(second).not.toHaveProperty('nextCursor')
  expect(ctx.outboundStore.core.inboundCursor('cursor-account')?.seenMessageIds).toEqual(['cursor-msg-1', 'cursor-msg-2'])
})

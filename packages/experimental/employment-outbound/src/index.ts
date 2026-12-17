/** Model-facing Outbound tools: contacts, suppressions, drafts and thread links. @module */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import { emitNotification } from '@deepseek-ai/dsh-employment-notifications/emit'
import type {} from './store/index.ts'
import type { OutboundProvider } from './provider.ts'
export type { OutboundProvider, OutboundProviderLookup, OutboundSendReceipt, OutboundSendRequest } from './provider.ts'
export type {
  OutboundInboundMessage, OutboundInboundPage, OutboundInboundPoller, OutboundInboundPollRequest,
} from './inbound.ts'
import { recoverOutbound } from './recover.ts'
import {
  cancelOutboundFollowUp, createOutboundFollowUp, recordOutboundReply, suppressOutboundAddress,
} from './followups.ts'
import { pollOutboundInbound } from './inbound.ts'
import type { OutboundMessage } from './types.ts'

export const name = 'employment-outbound'

/** The store owns durability; sending remains a separate action seam. */
export const inject = ['tools', 'outboundStore', 'employmentActions']

/** @param value - tool result. @returns its JSON projection. */
function json(value: unknown): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJsonValue(parsed)) throw new Error('outbound tool result is not JSON')
  return parsed as JsonValue
}

const contactOperation = z.object({
  op: z.enum(['save', 'get', 'list', 'suppress']),
  address: z.string().min(3).optional(),
  name: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  source: z.string().min(1).optional(),
  remit: z.string().min(1).optional(),
  relationship: z.string().min(1).optional(),
  reason: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'save' && (value.address === undefined || value.name === undefined || value.source === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'save requires address, name and source' })
  }
  if ((value.op === 'get' || value.op === 'suppress') && value.address === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires address` })
  }
  if (value.op === 'suppress' && value.reason === undefined) ctx.addIssue({ code: 'custom', message: 'suppress requires reason' })
})

const messageOperation = z.object({
  op: z.enum(['draft', 'update', 'get', 'list']),
  id: z.string().min(1).optional(),
  contactId: z.string().min(1).optional(),
  threadId: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  subject: z.string().min(1).optional(),
  body: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'draft' && (value.contactId === undefined || value.subject === undefined || value.body === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'draft requires contactId, subject and body' })
  }
  if ((value.op === 'update' || value.op === 'get') && value.id === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires id` })
  }
  if (value.op === 'update' && (value.subject === undefined || value.body === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'update requires subject and body' })
  }
})

const threadOperation = z.object({
  op: z.enum(['link', 'get', 'list', 'reply', 'poll']),
  id: z.string().min(1).optional(),
  contactId: z.string().min(1).optional(),
  providerThreadId: z.string().min(1).optional(),
  subject: z.string().min(1).optional(),
  text: z.string().max(100_000).optional(),
  replyAt: z.number().int().nonnegative().optional(),
  accountId: z.string().min(1).optional(),
  cursor: z.string().max(1000).optional(),
  limit: z.number().int().min(1).max(50).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'link' && (value.contactId === undefined || value.providerThreadId === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'link requires contactId and providerThreadId' })
  }
  if (value.op === 'get' && value.id === undefined) ctx.addIssue({ code: 'custom', message: 'get requires id' })
  if (value.op === 'reply' && (value.providerThreadId === undefined || value.text === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'reply requires providerThreadId and text' })
  }
  if (value.op === 'poll' && value.accountId === undefined) {
    ctx.addIssue({ code: 'custom', message: 'poll requires accountId' })
  }
})

/** Follow-up scheduling and dispatch operations. */
const followUpOperation = z.object({
  op: z.enum(['schedule', 'cancel', 'dispatch', 'list']),
  id: z.string().min(1).optional(),
  messageId: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  afterSeconds: z.number().int().min(1).max(30 * 86_400).optional(),
  contactId: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'schedule' && (value.messageId === undefined || value.accountId === undefined || value.afterSeconds === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'schedule requires messageId, accountId and afterSeconds' })
  }
  if ((value.op === 'cancel' || value.op === 'dispatch') && value.id === undefined && value.messageId === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires id or messageId` })
  }
})

/** Delivery and reconciliation operations. */
const sendOperation = z.object({
  op: z.enum(['send', 'reconcile', 'recover']),
  id: z.string().min(1).optional(),
  accountId: z.string().min(1).optional(),
  providerMessageId: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'send' && (value.id === undefined || value.accountId === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'send requires id and accountId' })
  }
  if (value.op === 'reconcile' && (value.id === undefined || value.providerMessageId === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'reconcile requires id and providerMessageId' })
  }
})

/**
 * Register outbound contact, draft and thread tools.
 * @param ctx - preset scope with tools and the shared store.
 */
export function apply(ctx: Context): void {
  const core = ctx.outboundStore.core
  const deliverMessage = async (
    messageId: string, accountId: string, provider: OutboundProvider, sessionId?: string,
  ): Promise<OutboundMessage> => {
    const actions = ctx.employmentActions.core
    return await actions.serializeAccount(accountId, async () => {
      const message = core.getMessage(messageId)
      if (message === undefined) throw new Error(`unknown message ${messageId}`)
      if (message.status !== 'draft') throw new Error(`message ${messageId} is ${message.status}, not a draft`)
      const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
      if (contact === undefined) throw new Error(`unknown contact ${message.contactId}`)
      if (contact.suppressed || core.isSuppressed(contact.address)) throw new Error(`contact ${contact.address} is suppressed`)
      await actions.ensureBudget('outbound-sends', null)
      const actionId = brandString<ActionId>(`outbound-${message.id}`)
      const reserved = await actions.reserve({
        actionId, idempotencyKey: `outbound:${message.id}:${String(message.revision)}`, kind: 'outbound_send',
        target: { recipient: contact.address, accountId },
        budgetId: 'outbound-sends', payloadSha256: message.bodySha256,
      })
      if (reserved.kind === 'cap-reached') throw new Error('outbound send budget is exhausted')
      if (reserved.kind === 'conflict') throw new Error('outbound action conflicts with an existing reservation')
      if (reserved.intent.state === 'unknown' || reserved.intent.state === 'dispatched') {
        throw new Error('outbound send is already in doubt; reconcile before retrying')
      }
      const claim = await actions.claim({ actionId: reserved.intent.id, owner: 'outbound-send', leaseMs: 60_000 })
      await core.markQueued(message.id, reserved.intent.id)
      try {
        const receipt = await provider.send({
          actionId: reserved.intent.id, messageId: message.id, accountId,
          address: contact.address, subject: message.subject, body: message.body,
        })
        const sent = await core.markSent(message.id, receipt)
        await actions.settle({ actionId: reserved.intent.id, owner: claim.intent.leaseOwner ?? 'outbound-send',
          fencingToken: claim.intent.fencingToken, outcome: 'confirmed', providerId: receipt.providerMessageId })
        return sent
      } catch (error) {
        await core.markSendUnknown(message.id)
        await actions.settle({ actionId: reserved.intent.id, owner: claim.intent.leaseOwner ?? 'outbound-send',
          fencingToken: claim.intent.fencingToken, outcome: 'unknown',
          error: error instanceof Error ? error.message : 'outbound send outcome unknown' })
        await emitNotification(ctx, {
          kind: 'outbound_send_unknown',
          severity: 'warning',
          dedupeKey: `outbound:send-unknown:${message.id}:${reserved.intent.id}`,
          deepLink: {
            ...sessionId === undefined ? {} : { sessionId },
            recordKind: 'outbound_message',
            recordId: message.id,
          },
        })
        throw error
      }
    })
  }
  ctx.tools.register(defineTool({
    name: 'outbound_contact', environment: 'independent', timeoutMs: 15_000,
    description: 'Save, read, list or suppress an outreach contact. Addresses are normalized; one contact exists per address. A suppression blocks drafting and closes open threads. Record the source and the observed remit instead of inferring relationship or consent.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['save', 'get', 'list', 'suppress'] },
          address: { type: 'string', description: 'save/get/suppress: email address.' },
          name: { type: 'string', description: 'save: contact name.' },
          companyId: { type: 'string', description: 'save: employer identity.' },
          roleId: { type: 'string', description: 'save: role identity.' },
          source: { type: 'string', description: 'save: where the contact and remit came from.' },
          remit: { type: 'string', description: 'save: observed responsibility or reason to contact.' },
          relationship: { type: 'string', description: 'save: observed relationship, if any.' },
          reason: { type: 'string', description: 'suppress: why this address must receive no outreach.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: contactOperation }).parse(args)
      switch (request.op) {
        case 'save': {
          const contact = await core.saveContact({
            name: request.name ?? '', address: request.address ?? '', source: request.source ?? '',
            ...request.companyId === undefined ? {} : { companyId: request.companyId },
            ...request.roleId === undefined ? {} : { roleId: request.roleId },
            ...request.remit === undefined ? {} : { remit: request.remit },
            ...request.relationship === undefined ? {} : { relationship: request.relationship },
          })
          return { result: json({ contact }) }
        }
        case 'get': {
          const contact = core.contactFor(request.address ?? '')
          if (contact === undefined) throw new Error(`unknown contact ${request.address ?? ''}`)
          return { result: json({ contact }) }
        }
        case 'list': return { result: json({ contacts: core.listContacts(), suppressions: core.listSuppressions() }) }
        case 'suppress': {
          const suppressed = await suppressOutboundAddress(ctx, core, request.address ?? '', request.reason ?? '')
          return { result: json(suppressed) }
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'outbound_message', environment: 'independent', timeoutMs: 15_000,
    description: 'Create or update a message draft for an unsuppressed contact. Drafting never sends; every edit increments the revision and recomputes the body hash. A sent message is immutable. Sending and provider reconciliation remain separate actions.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['draft', 'update', 'get', 'list'] },
          id: { type: 'string', description: 'update/get: message identity.' },
          contactId: { type: 'string', description: 'draft/list: contact identity; list filters when supplied.' },
          threadId: { type: 'string', description: 'draft: existing thread identity.' },
          companyId: { type: 'string', description: 'draft: employer identity.' },
          roleId: { type: 'string', description: 'draft: role identity.' },
          subject: { type: 'string', description: 'draft/update: subject.' },
          body: { type: 'string', description: 'draft/update: body text.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: messageOperation }).parse(args)
      switch (request.op) {
        case 'draft': {
          const message = await core.draftMessage({
            contactId: request.contactId ?? '', subject: request.subject ?? '', body: request.body ?? '',
            ...request.threadId === undefined ? {} : { threadId: request.threadId },
            ...request.companyId === undefined ? {} : { companyId: request.companyId },
            ...request.roleId === undefined ? {} : { roleId: request.roleId },
          })
          return { result: json({ message }) }
        }
        case 'update': return { result: json({ message: await core.updateMessage(request.id ?? '', request.subject ?? '', request.body ?? '') }) }
        case 'get': {
          const message = core.getMessage(request.id ?? '')
          if (message === undefined) throw new Error(`unknown message ${request.id ?? ''}`)
          return { result: json({ message }) }
        }
        case 'list': return { result: json({ messages: core.listMessages(request.contactId) }) }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'outbound_thread', environment: 'independent', timeoutMs: 60_000,
    description: 'Link a provider thread to an outbound contact, record or poll replies, or read known threads. Linking records the provider identity and keeps it distinct from any drafted message. A suppressed contact cannot gain a new open thread. Recording a reply classifies it deterministically first, records the rules version and optional versioned judge/rubric evidence, cancels queued follow-ups for that address across campaigns, and suppresses explicit opt-outs. Polling calls the configured read-only inbound adapter once for one bounded page and applies the same reply handling; it never sends mail.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['link', 'get', 'list', 'reply', 'poll'] },
          id: { type: 'string', description: 'get: thread identity.' },
          contactId: { type: 'string', description: 'link: contact identity.' },
          providerThreadId: { type: 'string', description: 'link/reply: provider thread identity.' },
          subject: { type: 'string', description: 'link: thread subject.' },
          text: { type: 'string', description: 'reply: inbound reply text to classify and record.' },
          replyAt: { type: 'number', description: 'reply: observed reply timestamp in epoch milliseconds.' },
          accountId: { type: 'string', description: 'poll: connected mail account identity.' },
          cursor: { type: 'string', description: 'poll: opaque cursor from the previous page.' },
          limit: { type: 'number', description: 'poll: maximum messages in this bounded page (1-50, default 20).' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { operation: request } = z.object({ operation: threadOperation }).parse(args)
      switch (request.op) {
        case 'link': {
          const thread = await core.linkThread({
            contactId: request.contactId ?? '', providerThreadId: request.providerThreadId ?? '',
            ...request.subject === undefined ? {} : { subject: request.subject },
          })
          return { result: json({ thread }) }
        }
        case 'get': {
          const thread = core.getThread(request.id ?? '')
          if (thread === undefined) throw new Error(`unknown thread ${request.id ?? ''}`)
          return { result: json({ thread }) }
        }
        case 'list': return { result: json({ threads: core.listThreads() }) }
        case 'reply': {
          const recorded = await recordOutboundReply(ctx, core, {
            providerThreadId: request.providerThreadId ?? '',
            text: request.text ?? '',
            ...request.replyAt === undefined ? {} : { replyAt: request.replyAt },
            signal: exec.signal,
          })
          return { result: json({
            thread: recorded.thread,
            classification: recorded.classification,
            cancelledFollowUps: recorded.cancelledFollowUps,
          }) }
        }
        case 'poll': {
          const accountId = request.accountId ?? ''
          const stored = core.inboundCursor(accountId)
          const cursor = request.cursor ?? stored?.cursor
          const page = await pollOutboundInbound(ctx, {
            accountId,
            ...cursor === undefined ? {} : { cursor },
            ...request.limit === undefined ? {} : { limit: request.limit },
            signal: exec.signal,
          })
          const seenBefore = new Set(stored?.seenMessageIds ?? [])
          const replies: Record<string, unknown>[] = []
          const skippedDuplicates: string[] = []
          const observedIds: string[] = []
          for (const message of page.messages) {
            if (seenBefore.has(message.providerMessageId) || observedIds.includes(message.providerMessageId)) {
              skippedDuplicates.push(message.providerMessageId)
              continue
            }
            observedIds.push(message.providerMessageId)
            const providerThreadId = message.providerThreadId ?? message.providerMessageId
            const existingThread = core.listThreads().find(candidate => candidate.providerThreadId === providerThreadId)
            let thread = existingThread
            const contact = existingThread === undefined
              ? core.contactFor(message.from)
              : core.listContacts().find(candidate => candidate.id === existingThread.contactId)
            if (contact === undefined) continue
            if (thread === undefined) {
              if (contact.suppressed || core.isSuppressed(contact.address)) continue
              thread = await core.linkThread({
                contactId: contact.id, providerThreadId,
                ...message.subject === undefined ? {} : { subject: message.subject },
              })
            }
            const recorded = await recordOutboundReply(ctx, core, {
              providerThreadId, text: message.text, replyAt: message.receivedAt, signal: exec.signal,
            })
            replies.push({
              providerMessageId: message.providerMessageId,
              threadId: thread.id,
              classification: recorded.classification,
              cancelledFollowUpIds: recorded.cancelledFollowUps.map(followUp => followUp.id),
            })
          }
          const savedCursor = await core.recordInboundCursor(
            accountId, page.nextCursor, page.messages.map(message => message.providerMessageId),
          )
          return { result: json({
            messages: page.messages, replies, skippedDuplicates,
            ...savedCursor.cursor === undefined ? {} : { nextCursor: savedCursor.cursor },
            truncated: page.truncated === true,
          }) }
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'outbound_send', environment: 'independent', timeoutMs: 60_000,
    description: 'Send one drafted message through the configured provider adapter behind the Employment action ledger. The address is rechecked for suppression immediately before dispatch, the action is reserved and claimed, and provider acceptance plus its message/thread identities are recorded. A lost or ambiguous response leaves the message unknown and must be reconciled by provider identity before any retry. Reconciliation records any provider-reported reply through classification and follow-up cancellation. Use recover to repair terminal messages or query provider acceptance after a restart.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['send', 'reconcile', 'recover'] },
          id: { type: 'string', description: 'send/reconcile: message identity.' },
          accountId: { type: 'string', description: 'send: connected provider account identity.' },
          providerMessageId: { type: 'string', description: 'reconcile: provider message identity.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { operation: request } = z.object({ operation: sendOperation }).parse(args)
      if (request.op === 'recover') {
        const repaired = await recoverOutbound(ctx)
        return { result: json({ repaired }) }
      }
      const provider: OutboundProvider | undefined = ctx.get('outboundProvider')
      if (provider === undefined) throw new Error('no outbound provider adapter is mounted')
      if (request.op === 'reconcile') {
        const message = core.getMessage(request.id ?? '')
        if (message === undefined) throw new Error(`unknown message ${request.id ?? ''}`)
        if (message.status === 'draft') throw new Error(`message ${message.id} was never dispatched`)
        if (message.actionId === undefined) throw new Error(`message ${message.id} has no action identity to reconcile`)
        const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
        if (contact === undefined) throw new Error(`unknown contact ${message.contactId}`)
        const lookup = await provider.lookup(request.providerMessageId ?? '')
        if (lookup.providerMessageId !== request.providerMessageId
          || lookup.recipient !== contact.address || lookup.bodySha256 !== message.bodySha256) {
          throw new Error('provider lookup does not match this message, recipient and body hash')
        }
        const actions = ctx.employmentActions.core
        const actionId = brandString<ActionId>(message.actionId)
        const intent = actions.getIntent(actionId)
        if (intent === undefined) throw new Error(`unknown action ${message.actionId}`)
        const outcome = lookup.accepted ? 'confirmed' : 'failed'
        if (intent.state === 'unknown') {
          await actions.reconcile({ actionId, outcome,
            ...lookup.accepted ? { providerId: lookup.providerMessageId } : { error: 'provider did not accept the message' } })
        } else if (intent.state === 'dispatched') {
          if (intent.leaseOwner === undefined) throw new Error(`action ${message.actionId} has no owner to settle`)
          await actions.settle({ actionId, owner: intent.leaseOwner, fencingToken: intent.fencingToken, outcome,
            ...lookup.accepted ? { providerId: lookup.providerMessageId } : { error: 'provider did not accept the message' } })
        } else if (intent.state !== outcome) {
          throw new Error(`action ${message.actionId} is ${intent.state}, not ${outcome}`)
        }
        const providerThreadFields = lookup.providerThreadId === undefined ? {} : { providerThreadId: lookup.providerThreadId }
        const terminal = lookup.accepted
          ? await core.markSent(message.id, {
            providerMessageId: lookup.providerMessageId,
            ...providerThreadFields,
            acceptedAt: Date.now(),
          })
          : await core.markFailed(message.id, 'provider did not accept the message')
        let reply: Awaited<ReturnType<typeof recordOutboundReply>> | undefined
        if (lookup.accepted && lookup.providerThreadId !== undefined) {
          const existing = core.listThreads().find(thread => thread.providerThreadId === lookup.providerThreadId)
          if (existing === undefined) await core.linkThread({ contactId: terminal.contactId, providerThreadId: lookup.providerThreadId })
          if (lookup.replyAt !== undefined) {
            reply = await recordOutboundReply(ctx, core, {
              providerThreadId: lookup.providerThreadId, text: lookup.replyText ?? '',
              replyAt: lookup.replyAt, signal: exec.signal,
            })
          }
        }
        return { result: json({
          message: terminal, lookup,
          ...reply === undefined ? {} : {
            classification: reply.classification, cancelledFollowUps: reply.cancelledFollowUps,
          },
        }) }
      }
      const sent = await deliverMessage(request.id ?? '', request.accountId ?? '', provider, exec.agent?.session.id)
      return { result: json({ message: sent }) }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'outbound_followup', environment: 'independent', timeoutMs: 60_000,
    description: 'Queue, cancel, list or dispatch one follow-up draft through DSH Schedule and the Employment action ledger. Scheduling only creates the Schedule task and durable follow-up, performing zero external writes. Any recorded reply or opt-out cancels queued follow-ups across the address and removes their Schedule tasks before dispatch; dispatch rechecks suppression and replies before calling the provider.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['schedule', 'cancel', 'dispatch', 'list'] },
          id: { type: 'string', description: 'cancel/dispatch: follow-up identity.' },
          messageId: { type: 'string', description: 'schedule/cancel/dispatch/list: drafted follow-up message identity.' },
          accountId: { type: 'string', description: 'schedule: connected mail account identity.' },
          afterSeconds: { type: 'number', description: 'schedule: delay before the Schedule wakeup becomes due.' },
          contactId: { type: 'string', description: 'list: optional exact contact filter.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { operation: request } = z.object({ operation: followUpOperation }).parse(args)
      const resolve = () => {
        if (request.id !== undefined) return core.getFollowUp(request.id)
        if (request.messageId !== undefined) return core.followUpForMessage(request.messageId)
        return undefined
      }
      if (request.op === 'schedule') {
        const followup = await createOutboundFollowUp(ctx, core, {
          messageId: request.messageId ?? '', accountId: request.accountId ?? '', afterSeconds: request.afterSeconds ?? 0,
        })
        return { result: json({ followup }) }
      }
      if (request.op === 'list') {
        const followups = core.listFollowUps({ ...request.contactId === undefined ? {} : { contactId: request.contactId } })
          .filter(item => request.messageId === undefined || item.messageId === request.messageId)
        return { result: json({ followups }) }
      }
      const followup = resolve()
      if (followup === undefined) throw new Error(`unknown follow-up ${request.id ?? request.messageId ?? ''}`)
      if (request.op === 'cancel') {
        const updated = await cancelOutboundFollowUp(ctx, core, followup.id, 'cancelled')
        return { result: json({ followup: updated ?? followup }) }
      }
      if (followup.state !== 'scheduled') {
        return { result: json({ followup, sent: false, reason: followup.reason ?? followup.state }) }
      }
      const contact = core.listContacts().find(candidate => candidate.id === followup.contactId)
      if (contact === undefined || contact.suppressed || core.isSuppressed(followup.address)) {
        const cancelled = await cancelOutboundFollowUp(ctx, core, followup.id, 'suppressed')
        return { result: json({ followup: cancelled ?? followup, sent: false, reason: 'suppressed' }) }
      }
      const thread = followup.threadId === undefined ? undefined : core.getThread(followup.threadId)
      if (thread?.lastReplyAt !== undefined || core.listClassifications({ contactId: followup.contactId }).length > 0) {
        const cancelled = await cancelOutboundFollowUp(ctx, core, followup.id, 'reply')
        return { result: json({ followup: cancelled ?? followup, sent: false, reason: 'reply' }) }
      }
      const message = core.getMessage(followup.messageId)
      if (message === undefined) throw new Error(`unknown follow-up message ${followup.messageId}`)
      if (message.status !== 'draft') {
        return { result: json({ followup, sent: false, reason: message.status }) }
      }
      const provider: OutboundProvider | undefined = ctx.get('outboundProvider')
      if (provider === undefined) throw new Error('no outbound provider adapter is mounted')
      try {
        const sent = await deliverMessage(followup.messageId, followup.accountId, provider, exec.agent?.session.id)
        const updated = await core.markFollowUp(followup.id, 'sent')
        return { result: json({ followup: updated, message: sent, sent: true }) }
      } catch (error) {
        const state = core.getMessage(followup.messageId)?.status === 'unknown' ? 'unknown' : 'failed'
        await core.markFollowUp(followup.id, state, error instanceof Error ? error.message : 'follow-up send failed')
        throw error
      }
    },
  }))

}

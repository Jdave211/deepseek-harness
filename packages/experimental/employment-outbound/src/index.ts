/** Model-facing Outbound tools: contacts, suppressions, drafts and thread links. @module */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { z } from 'zod'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import type {} from './store/index.ts'
import type { OutboundProvider } from './provider.ts'

export const name = 'employment-outbound'

/** The store owns durability; sending remains a separate action seam. */
export const inject = ['tools', 'outboundStore', 'employmentActions']

/** Recovery bounds for in-doubt outbound sends. */
export interface Config {
  /** Interval for scanning in-doubt outbound actions; 0 disables the timer. */
  recoveryIntervalMs: number
}

/** Loader validation for the recovery interval. */
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  recoveryIntervalMs: Schema.number().min(0).max(3_600_000).default(60_000),
})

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
  op: z.enum(['link', 'get', 'list']),
  id: z.string().min(1).optional(),
  contactId: z.string().min(1).optional(),
  providerThreadId: z.string().min(1).optional(),
  subject: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'link' && (value.contactId === undefined || value.providerThreadId === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'link requires contactId and providerThreadId' })
  }
  if (value.op === 'get' && value.id === undefined) ctx.addIssue({ code: 'custom', message: 'get requires id' })
})

/** Delivery and reconciliation operations. */
const sendOperation = z.object({
  op: z.enum(['send', 'reconcile']),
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
 * Reconcile messages whose local state and Employment action diverged.
 *
 * A terminal message settles a dispatched or unknown action without provider
 * access. A queued or unknown message asks the provider adapter for acceptance
 * by action binding, then writes the terminal message state.
 * @param ctx - Host services carrying the outbound store, actions and optional provider.
 * @returns the number of messages repaired.
 */
export async function recoverOutbound(ctx: Context): Promise<number> {
  const provider: OutboundProvider | undefined = ctx.get('outboundProvider')
  const core = ctx.outboundStore.core
  const actions = ctx.employmentActions.core
  let repaired = 0
  for (const message of core.listMessages()) {
    try {
      if (message.actionId === undefined) continue
      if (message.status === 'draft' || message.status === 'suppressed') continue
      const actionId = brandString<ActionId>(message.actionId)
      const intent = actions.getIntent(actionId)
      if (intent === undefined) continue
      const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
      if (contact === undefined) continue
      const settle = async (outcome: 'confirmed' | 'failed', providerId?: string): Promise<void> => {
        if (intent.state === 'unknown') {
          await actions.reconcile({ actionId, outcome, ...providerId === undefined ? {} : { providerId } })
        } else if (intent.state === 'dispatched' && intent.leaseOwner !== undefined) {
          await actions.settle({ actionId, owner: intent.leaseOwner, fencingToken: intent.fencingToken, outcome,
            ...providerId === undefined ? {} : { providerId } })
        }
      }
      if (message.status === 'sent' || message.status === 'failed') {
        if (intent.state === 'unknown' || intent.state === 'dispatched') {
          await settle(message.status === 'sent' ? 'confirmed' : 'failed', message.providerMessageId)
          repaired += 1
        }
        continue
      }
      if (intent.state === 'confirmed') {
        if (intent.providerId === undefined) continue
        await core.markSent(message.id, { providerMessageId: intent.providerId, acceptedAt: Date.now() })
        repaired += 1
        continue
      }
      if (intent.state === 'failed') {
        await core.markFailed(message.id, intent.error ?? 'outbound action failed')
        repaired += 1
        continue
      }
      if (provider?.lookupAction === undefined) continue
      const lookup = await provider.lookupAction({ actionId, recipient: contact.address,
        subject: message.subject, bodySha256: message.bodySha256 })
      if (lookup === undefined) continue
      if (lookup.recipient !== contact.address || lookup.bodySha256 !== message.bodySha256) continue
      if (lookup.accepted) {
        await settle('confirmed', lookup.providerMessageId)
        await core.markSent(message.id, { providerMessageId: lookup.providerMessageId,
          ...lookup.providerThreadId === undefined ? {} : { providerThreadId: lookup.providerThreadId }, acceptedAt: Date.now() })
      } else {
        await settle('failed')
        await core.markFailed(message.id, 'provider did not accept the message')
      }
      repaired += 1
    } catch (error) {
      ctx.logger.warn(`employment-outbound: recovery for message ${message.id} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return repaired
}

/**
 * Register outbound contact, draft and thread tools.
 * @param ctx - preset scope with tools and the shared store.
 * @param config - recovery interval bounds.
 */
export function apply(ctx: Context, config: Config): void {
  const core = ctx.outboundStore.core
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
        case 'suppress': return { result: json({ suppression: await core.suppress(request.address ?? '', request.reason ?? '') }) }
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
    name: 'outbound_thread', environment: 'independent', timeoutMs: 15_000,
    description: 'Link a provider thread to an outbound contact, or read known threads. Linking records the provider identity and keeps it distinct from any drafted message. A suppressed contact cannot gain a new open thread.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['link', 'get', 'list'] },
          id: { type: 'string', description: 'get: thread identity.' },
          contactId: { type: 'string', description: 'link: contact identity.' },
          providerThreadId: { type: 'string', description: 'link: provider thread identity.' },
          subject: { type: 'string', description: 'link: thread subject.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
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
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'outbound_send', environment: 'independent', timeoutMs: 60_000,
    description: 'Send one drafted message through the configured provider adapter behind the Employment action ledger. The address is rechecked for suppression immediately before dispatch, the action is reserved and claimed, and provider acceptance plus its message/thread identities are recorded. A lost or ambiguous response leaves the message unknown and must be reconciled by provider identity before any retry.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['send', 'reconcile'] },
          id: { type: 'string', description: 'send: message identity.' },
          accountId: { type: 'string', description: 'send: connected provider account identity.' },
          providerMessageId: { type: 'string', description: 'reconcile: provider message identity.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: sendOperation }).parse(args)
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
        const terminal = lookup.accepted
          ? await core.markSent(message.id, {
            providerMessageId: lookup.providerMessageId,
            ...lookup.providerThreadId === undefined ? {} : { providerThreadId: lookup.providerThreadId },
            acceptedAt: Date.now(),
          })
          : await core.markFailed(message.id, 'provider did not accept the message')
        if (lookup.accepted && lookup.providerThreadId !== undefined) {
          const existing = core.listThreads().find(thread => thread.providerThreadId === lookup.providerThreadId)
          if (existing === undefined) await core.linkThread({ contactId: terminal.contactId, providerThreadId: lookup.providerThreadId })
          if (lookup.replyAt !== undefined) await core.recordReply(lookup.providerThreadId, lookup.replyAt, lookup.replyText)
        }
        return { result: json({ message: terminal, lookup }) }
      }
      const message = core.getMessage(request.id ?? '')
      if (message === undefined) throw new Error(`unknown message ${request.id ?? ''}`)
      if (message.status !== 'draft') throw new Error(`message ${request.id ?? ''} is ${message.status}, not a draft`)
      const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
      if (contact === undefined) throw new Error(`unknown contact ${message.contactId}`)
      if (contact.suppressed || core.isSuppressed(contact.address)) throw new Error(`contact ${contact.address} is suppressed`)
      const actions = ctx.employmentActions.core
      await actions.ensureBudget('outbound-sends', null)
      const actionId = brandString<ActionId>(`outbound-${message.id}`)
      const reserved = await actions.reserve({
        actionId, idempotencyKey: `outbound:${message.id}:${String(message.revision)}`, kind: 'outbound_send',
        target: { recipient: contact.address, accountId: request.accountId ?? '' },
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
          actionId: reserved.intent.id, messageId: message.id, address: contact.address,
          subject: message.subject, body: message.body,
        })
        const sent = await core.markSent(message.id, receipt)
        await actions.settle({ actionId: reserved.intent.id, owner: claim.intent.leaseOwner ?? 'outbound-send',
          fencingToken: claim.intent.fencingToken, outcome: 'confirmed', providerId: receipt.providerMessageId })
        return { result: json({ message: sent }) }
      } catch (error) {
        await core.markSendUnknown(message.id)
        await actions.settle({ actionId: reserved.intent.id, owner: claim.intent.leaseOwner ?? 'outbound-send',
          fencingToken: claim.intent.fencingToken, outcome: 'unknown',
          error: error instanceof Error ? error.message : 'outbound send outcome unknown' })
        throw error
      }
    },
  }))

  let recovering = false
  const runRecovery = async (): Promise<void> => {
    if (recovering) return
    recovering = true
    try {
      await recoverOutbound(ctx)
    } catch (error) {
      ctx.logger.warn(`employment-outbound: recovery failed: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      recovering = false
    }
  }
  void runRecovery()
  if (config.recoveryIntervalMs > 0) {
    ctx.effect(() => {
      const timer = setInterval(() => { void runRecovery() }, config.recoveryIntervalMs)
      timer.unref()
      return () => { clearInterval(timer) }
    }, 'employment-outbound: recovery')
  }

}

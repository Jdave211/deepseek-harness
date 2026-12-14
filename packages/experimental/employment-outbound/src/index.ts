/** Model-facing Outbound tools: contacts, suppressions, drafts and thread links. @module */
import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { isJsonValue, type JsonValue } from '@deepseek-ai/dsh-util-values'
import { z } from 'zod'
import type {} from './store/index.ts'

export const name = 'employment-outbound'

/** The store owns durability; sending remains a separate action seam. */
export const inject = ['tools', 'outboundStore']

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

/**
 * Register outbound contact, draft and thread tools.
 * @param ctx - preset scope with tools and the shared store.
 */
export function apply(ctx: Context): void {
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
}

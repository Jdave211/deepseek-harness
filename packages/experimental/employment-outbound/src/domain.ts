/** Durable outbound contacts, suppressions, message drafts and provider threads. @module */
import z from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type { OutboundContact, OutboundMessage, OutboundSuppression, OutboundThread } from './types.ts'

export type {
  OutboundContact, OutboundContactInput, OutboundMessage, OutboundMessageInput, OutboundMessageStatus,
  OutboundSuppression, OutboundThread, OutboundThreadInput,
} from './types.ts'

const contactSchema: z.ZodType<OutboundContact> = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  address: z.string().min(1),
  companyId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  source: z.string().min(1),
  remit: z.string().min(1).optional(),
  relationship: z.string().min(1).optional(),
  suppressed: z.boolean(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const messageSchema: z.ZodType<OutboundMessage> = z.object({
  id: z.string().min(1),
  contactId: z.string().min(1),
  threadId: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  subject: z.string().min(1),
  body: z.string().min(1),
  bodySha256: z.string().regex(/^[a-f0-9]{64}$/u),
  revision: z.number().int().positive(),
  status: z.enum(['draft', 'queued', 'sent', 'failed', 'unknown', 'suppressed']),
  actionId: z.string().min(1).optional(),
  providerMessageId: z.string().min(1).optional(),
  providerThreadId: z.string().min(1).optional(),
  sentAt: z.number().int().positive().optional(),
  error: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const threadSchema: z.ZodType<OutboundThread> = z.object({
  id: z.string().min(1),
  contactId: z.string().min(1),
  providerThreadId: z.string().min(1),
  subject: z.string().min(1).optional(),
  lastMessageAt: z.number().int().nonnegative(),
  lastReplyAt: z.number().int().nonnegative().optional(),
  lastReplyText: z.string().min(1).optional(),
  status: z.enum(['open', 'closed', 'suppressed']),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const suppressionSchema: z.ZodType<OutboundSuppression> = z.object({
  address: z.string().min(1),
  reason: z.string().min(1),
  at: z.number().int().nonnegative(),
}).strict()

/** Durable outbound state shared by every Outbound task. */
export const outboundDomain = defineDomain({
  name: 'employment_outbound',
  version: 1,
  tables: {
    contacts: domainTable<string, OutboundContact>(contactSchema),
    messages: domainTable<string, OutboundMessage>(messageSchema),
    threads: domainTable<string, OutboundThread>(threadSchema),
    suppressions: domainTable<string, OutboundSuppression>(suppressionSchema),
  },
})

/** Durable outbound contacts, suppressions, message drafts and provider threads. @module */
import z from 'zod'
import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import type {
  OutboundContact, OutboundFollowUp, OutboundInboundCursor, OutboundMessage, OutboundReplyClassification,
  OutboundSuppression, OutboundThread,
} from './types.ts'

export type {
  OutboundContact, OutboundContactInput, OutboundFollowUp, OutboundFollowUpState, OutboundInboundCursor,
  OutboundMessage, OutboundMessageInput, OutboundMessageStatus, OutboundReplyClassification, OutboundReplyEvidence,
  OutboundReplyOutcome, OutboundSuppression, OutboundThread, OutboundThreadInput,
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

const replyEvidenceSchema: z.ZodType<OutboundReplyClassification['evidence']> = z.object({
  source: z.enum(['rules', 'judge']),
  rule: z.string().min(1).optional(),
  quote: z.string().max(1000),
  textSha256: z.string().regex(/^[a-f0-9]{64}$/u),
}).strict()

const replyClassificationSchema: z.ZodType<OutboundReplyClassification> = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  contactId: z.string().min(1),
  providerThreadId: z.string().min(1),
  outcome: z.enum(['interested', 'not_interested', 'opt_out', 'out_of_office', 'unclassified']),
  ruleVersion: z.string().min(1),
  judge: z.object({
    id: z.string().min(1), version: z.string().min(1), rubricVersion: z.number().int().positive(),
  }).strict().optional(),
  evidence: replyEvidenceSchema,
  replyAt: z.number().int().nonnegative(),
  createdAt: z.number().int().nonnegative(),
}).strict()

const followUpSchema: z.ZodType<OutboundFollowUp> = z.object({
  id: z.string().min(1),
  messageId: z.string().min(1),
  contactId: z.string().min(1),
  address: z.string().min(1),
  threadId: z.string().min(1).optional(),
  accountId: z.string().min(1),
  scheduleId: z.string().min(1),
  dueAt: z.number().int().nonnegative(),
  state: z.enum(['scheduled', 'cancelled', 'sent', 'failed', 'unknown']),
  reason: z.string().min(1).optional(),
  error: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
}).strict()

const inboundCursorSchema: z.ZodType<OutboundInboundCursor> = z.object({
  accountId: z.string().min(1).max(200),
  cursor: z.string().max(1000).optional(),
  seenMessageIds: z.array(z.string().min(1).max(500)).max(1000),
  updatedAt: z.number().int().nonnegative(),
}).strict()

/** Durable outbound state shared by every Outbound task. */
export const outboundDomain = defineDomain({
  name: 'employment_outbound',
  version: 2,
  compatibleVersions: [1],
  tables: {
    contacts: domainTable<string, OutboundContact>(contactSchema),
    messages: domainTable<string, OutboundMessage>(messageSchema),
    threads: domainTable<string, OutboundThread>(threadSchema),
    suppressions: domainTable<string, OutboundSuppression>(suppressionSchema),
    classifications: domainTable<string, OutboundReplyClassification>(replyClassificationSchema),
    followups: domainTable<string, OutboundFollowUp>(followUpSchema),
    inbound_cursors: domainTable<string, OutboundInboundCursor>(inboundCursorSchema),
  },
})

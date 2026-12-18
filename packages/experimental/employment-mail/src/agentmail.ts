/** AgentMail REST adapter behind the outbound send and bounded inbound polling seams. @module */

import { z } from 'zod'
import type { OutboundInboundPage, OutboundInboundPoller, OutboundInboundPollRequest } from '@deepseek-ai/dsh-employment-outbound'
import type { OutboundProvider, OutboundProviderLookup, OutboundSendReceipt, OutboundSendRequest } from '@deepseek-ai/dsh-employment-outbound'
import { bareAddress, bodySha256 } from './address.ts'
import { mailRequest, type MailHttpOptions } from './http.ts'

const MAX_INBOUND_TEXT = 20_000
const MAX_INBOUND_MESSAGES = 50

const sendResponseSchema = z.object({
  message_id: z.string().min(1),
  thread_id: z.string().min(1),
}).loose()

const messageItemSchema = z.object({
  inbox_id: z.string().optional(),
  thread_id: z.string().min(1),
  message_id: z.string().min(1),
  labels: z.array(z.string()).optional(),
  timestamp: z.string().min(1),
  from: z.string().min(1),
  to: z.array(z.string()).optional(),
  subject: z.string().optional(),
  preview: z.string().optional(),
}).loose()

const listResponseSchema = z.object({
  messages: z.array(messageItemSchema),
  next_page_token: z.string().optional(),
}).loose()

const messageDetailSchema = messageItemSchema.extend({
  text: z.string().optional(),
  extracted_text: z.string().optional(),
  html: z.string().optional(),
  extracted_html: z.string().optional(),
}).loose()

/** Configuration for the AgentMail adapter. */
export interface AgentMailAdapterOptions {
  /** Default AgentMail inbox id (its address); request accountId overrides when empty. */
  readonly inboxId?: string | undefined
  /** Resolve a current bearer token (API key or connector OAuth access token) per operation. */
  readonly auth: (signal?: AbortSignal) => Promise<string>
  readonly baseUrl?: string | undefined
  readonly http?: MailHttpOptions | undefined
  readonly now?: (() => number) | undefined
}

function timestampToMs(value: string): number {
  const parsed = Date.parse(value)
  if (!Number.isFinite(parsed) || parsed < 0) throw new Error('AgentMail message timestamp is invalid')
  return parsed
}

function detailText(detail: z.infer<typeof messageDetailSchema>): string {
  const text = detail.text ?? detail.extracted_text ?? detail.preview
  if (text !== undefined) return text
  const html = detail.extracted_html ?? detail.html ?? ''
  return html.replace(/<[^>]*>/gu, ' ').replace(/\s+/gu, ' ').trim()
}

function labelsOf(detail: { readonly labels?: readonly string[] | undefined }): string[] {
  return (detail.labels ?? []).map(label => label.toLowerCase())
}

/** Complete AgentMail adapter with required action search for recovery. */
export interface AgentMailAdapter extends OutboundProvider, OutboundInboundPoller {
  lookupAction: NonNullable<OutboundProvider['lookupAction']>
}

/**
 * Create an AgentMail provider implementing both outbound send/reconciliation
 * and bounded read-only inbound polling over the documented REST API.
 * @param options - inbox, credential resolver, endpoint and transport bounds.
 * @returns provider and poller over the same authenticated adapter.
 */
export function createAgentMailAdapter(options: AgentMailAdapterOptions): AgentMailAdapter {
  const baseUrl = (options.baseUrl ?? 'https://api.agentmail.to/v0').replace(/\/+$/u, '')
  const now = options.now ?? (() => Date.now())

  const inbox = (accountId?: string): string => {
    const selected = options.inboxId !== undefined && options.inboxId !== ''
      ? options.inboxId
      : accountId ?? ''
    if (selected.trim() === '') throw new Error('AgentMail requires an inbox id (accountId or configured inboxId)')
    return selected
  }

  const request = async (method: 'GET' | 'POST', path: string, init: {
    readonly body?: unknown
    readonly retry?: boolean
    readonly signal?: AbortSignal | undefined
    readonly label: string
  }): Promise<unknown> => {
    const token = await options.auth(init.signal)
    const text = await mailRequest({
      method,
      url: `${baseUrl}${path}`,
      headers: { authorization: `Bearer ${token}` },
      ...init.body === undefined ? {} : { body: JSON.stringify(init.body) },
      ...init.retry === undefined ? {} : { retry: init.retry },
      ...init.signal === undefined ? {} : { signal: init.signal },
      label: init.label,
    }, options.http)
    try {
      const parsed: unknown = JSON.parse(text)
      return parsed
    } catch (_invalidJson) {
      throw new Error(`${init.label} returned invalid JSON`)
    }
  }

  const fetchDetail = async (inboxId: string, messageId: string, signal?: AbortSignal) => {
    const raw = await request('GET', `/inboxes/${encodeURIComponent(inboxId)}/messages/${encodeURIComponent(messageId)}`, {
      retry: true, ...signal === undefined ? {} : { signal }, label: 'AgentMail get message',
    })
    return messageDetailSchema.parse(raw)
  }

  const lookupFromDetail = (detail: z.infer<typeof messageDetailSchema>): OutboundProviderLookup => {
    const text = detailText(detail)
    return {
      accepted: labelsOf(detail).includes('sent'),
      providerMessageId: detail.message_id,
      recipient: bareAddress(detail.to?.[0] ?? ''),
      bodySha256: bodySha256(text),
      providerThreadId: detail.thread_id,
    }
  }

  const list = async (inboxId: string, query: URLSearchParams, signal?: AbortSignal) => {
    const raw = await request('GET', `/inboxes/${encodeURIComponent(inboxId)}/messages?${query.toString()}`, {
      retry: true, ...signal === undefined ? {} : { signal }, label: 'AgentMail list messages',
    })
    return listResponseSchema.parse(raw)
  }

  return {
    async send(input: OutboundSendRequest): Promise<OutboundSendReceipt> {
      if (input.address.trim() === '' || input.subject.trim() === '' || input.body.trim() === '') {
        throw new Error('AgentMail send requires address, subject and body')
      }
      const raw = await request('POST', `/inboxes/${encodeURIComponent(inbox(input.accountId))}/messages/send`, {
        body: { to: input.address, subject: input.subject, text: input.body },
        label: 'AgentMail send',
      })
      const response = sendResponseSchema.parse(raw)
      return {
        providerMessageId: response.message_id,
        providerThreadId: response.thread_id,
        acceptedAt: now(),
      }
    },

    async lookup(providerMessageId: string): Promise<OutboundProviderLookup> {
      if (providerMessageId.trim() === '') throw new Error('AgentMail lookup requires a message id')
      const detail = await fetchDetail(inbox(), providerMessageId)
      if (detail.message_id !== providerMessageId) throw new Error('AgentMail message identity mismatch')
      return lookupFromDetail(detail)
    },

    async lookupAction(input): Promise<OutboundProviderLookup | undefined> {
      const inboxId = inbox()
      const query = new URLSearchParams()
      query.set('to', input.recipient)
      query.set('subject', input.subject)
      query.set('limit', '20')
      query.set('include_spam', 'true')
      query.set('include_trash', 'true')
      const page = await list(inboxId, query)
      for (const item of page.messages.slice(0, 20)) {
        const detail = await fetchDetail(inboxId, item.message_id)
        const candidate = lookupFromDetail(detail)
        if (candidate.recipient !== input.recipient.toLowerCase()
          || candidate.bodySha256 !== input.bodySha256
          || detail.subject !== input.subject) continue
        return candidate
      }
      return undefined
    },

    async poll(pollRequest: OutboundInboundPollRequest): Promise<OutboundInboundPage> {
      const inboxId = options.inboxId !== undefined && options.inboxId !== ''
        ? options.inboxId
        : pollRequest.accountId
      if (inboxId.trim() === '') throw new Error('AgentMail poll requires an inbox id')
      const limit = Math.min(MAX_INBOUND_MESSAGES, Math.max(1, pollRequest.limit ?? 20))
      const query = new URLSearchParams()
      query.set('limit', String(limit))
      query.set('include_spam', 'true')
      query.set('include_trash', 'true')
      if (pollRequest.cursor !== undefined) query.set('page_token', pollRequest.cursor)
      pollRequest.signal.throwIfAborted()
      const page = await list(inboxId, query, pollRequest.signal)
      const messages: OutboundInboundPage['messages'][number][] = []
      let truncated = false
      for (const item of page.messages.slice(0, limit)) {
        pollRequest.signal.throwIfAborted()
        const detail = await fetchDetail(inboxId, item.message_id, pollRequest.signal)
        if (labelsOf(detail).includes('sent') || bareAddress(detail.from) === inboxId.toLowerCase()) continue
        const fullText = detailText(detail)
        if (fullText.length > MAX_INBOUND_TEXT) truncated = true
        messages.push({
          providerMessageId: detail.message_id,
          providerThreadId: detail.thread_id,
          from: bareAddress(detail.from),
          ...detail.subject === undefined ? {} : { subject: detail.subject },
          text: fullText.slice(0, MAX_INBOUND_TEXT),
          receivedAt: timestampToMs(detail.timestamp),
        })
      }
      if (page.messages.length > limit) truncated = true
      return {
        messages,
        ...page.next_page_token === undefined ? {} : { nextCursor: page.next_page_token },
        ...truncated ? { truncated: true } : {},
      }
    },
  }
}

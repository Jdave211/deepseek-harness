/** Gmail REST adapter behind the outbound send and bounded inbound polling seams. @module */

import { z } from 'zod'
import type { OutboundInboundPage, OutboundInboundPoller, OutboundInboundPollRequest } from '@deepseek-ai/dsh-employment-outbound'
import type { OutboundProvider, OutboundProviderLookup, OutboundSendReceipt, OutboundSendRequest } from '@deepseek-ai/dsh-employment-outbound'
import { bareAddress, bodySha256 } from './address.ts'
import { mailRequest, type MailHttpOptions } from './http.ts'

/** Gmail read scope required for read-only search, polling and reconciliation. */
export const GMAIL_READONLY_SCOPE = 'https://www.googleapis.com/auth/gmail.readonly'
/** Gmail send scope required before any outbound send may dispatch. */
export const GMAIL_SEND_SCOPE = 'https://www.googleapis.com/auth/gmail.send'

const MAX_INBOUND_TEXT = 20_000
const MAX_INBOUND_MESSAGES = 50

const headerSchema = z.object({ name: z.string(), value: z.string() }).loose()
const payloadSchema: z.ZodType<GmailPayload> = z.lazy(() => z.object({
  mimeType: z.string().optional(),
  headers: z.array(headerSchema).optional(),
  body: z.object({ data: z.string().optional(), size: z.number().optional() }).loose().optional(),
  parts: z.array(payloadSchema).optional(),
}).loose())

interface GmailPayload {
  readonly mimeType?: string | undefined
  readonly headers?: readonly { readonly name: string; readonly value: string }[] | undefined
  readonly body?: { readonly data?: string | undefined; readonly size?: number | undefined } | undefined
  readonly parts?: readonly GmailPayload[] | undefined
}

const messageDetailSchema = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  labelIds: z.array(z.string()).optional(),
  internalDate: z.string().optional(),
  payload: payloadSchema.optional(),
}).loose()

type GmailMessageDetail = z.infer<typeof messageDetailSchema>

const sendResponseSchema = z.object({ id: z.string().min(1), threadId: z.string().min(1) }).loose()
const listResponseSchema = z.object({
  messages: z.array(z.object({ id: z.string().min(1) }).loose()).optional(),
  nextPageToken: z.string().optional(),
}).loose()
const threadDetailSchema = z.object({ messages: z.array(messageDetailSchema).optional() }).loose()

/** Authentication callback used per operation; never cached in adapter state. */
export type GmailAuth = (
  mode: 'read' | 'send',
  forceRefresh?: boolean,
  signal?: AbortSignal,
) => Promise<string>

/** Configuration for the Gmail adapter. */
export interface GmailAdapterOptions {
  /** Gmail account path (`me` or an email address). */
  readonly accountId?: string | undefined
  readonly auth: GmailAuth
  readonly baseUrl?: string | undefined
  readonly http?: MailHttpOptions | undefined
  readonly now?: (() => number) | undefined
  /** Fetch thread replies during lookup; enabled by default. */
  readonly includeReplies?: boolean | undefined
}

function header(payload: GmailPayload | undefined, name: string): string | undefined {
  const target = name.toLowerCase()
  return payload?.headers?.find(item => item.name.toLowerCase() === target)?.value
}

function decodeBase64Url(value: string): string {
  return Buffer.from(value, 'base64url').toString('utf8')
}

function htmlText(html: string): string {
  return html.replace(/<style[^>]*>[\s\S]*?<\/style>/giu, ' ').replace(/<script[^>]*>[\s\S]*?<\/script>/giu, ' ')
    .replace(/<[^>]*>/gu, ' ').replace(/&nbsp;/gu, ' ').replace(/&amp;/gu, '&').replace(/&lt;/gu, '<')
    .replace(/&gt;/gu, '>').replace(/\s+/gu, ' ').trim()
}

function payloadText(payload: GmailPayload | undefined): string {
  if (payload === undefined) return ''
  const mime = payload.mimeType?.toLowerCase() ?? ''
  if (mime === 'text/plain' && payload.body?.data !== undefined) return decodeBase64Url(payload.body.data)
  if (payload.parts !== undefined) {
    for (const part of payload.parts) {
      if (part.mimeType?.toLowerCase() === 'text/plain') {
        const value = payloadText(part)
        if (value !== '') return value
      }
    }
    for (const part of payload.parts) {
      const value = payloadText(part)
      if (value !== '') return value
    }
  }
  if (payload.body?.data !== undefined) {
    const decoded = decodeBase64Url(payload.body.data)
    return mime === 'text/html' ? htmlText(decoded) : decoded
  }
  return ''
}

function encodeSubject(subject: string): string {
  const clean = subject.replace(/[\r\n]+/gu, ' ').trim()
  if (/^[\x20-\x7e]*$/u.test(clean)) return clean
  return `=?UTF-8?B?${Buffer.from(clean, 'utf8').toString('base64')}?=`
}

/**
 * Encode one plain-text RFC 822 message into the base64url `raw` field Gmail accepts.
 * @param input - recipient address, subject and exact body text.
 * @returns base64url raw message.
 */
export function encodeGmailRaw(input: { readonly to: string; readonly subject: string; readonly body: string }): string {
  const to = input.to.replace(/[\r\n]+/gu, ' ').trim()
  const raw = [
    `To: ${to}`,
    `Subject: ${encodeSubject(input.subject)}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    Buffer.from(input.body, 'utf8').toString('base64'),
  ].join('\r\n')
  return Buffer.from(raw, 'utf8').toString('base64url')
}

/** Complete Gmail adapter with required action search for recovery. */
export interface GmailAdapter extends OutboundProvider, OutboundInboundPoller {
  lookupAction: NonNullable<OutboundProvider['lookupAction']>
}

/**
 * Create a Gmail provider implementing outbound send/reconciliation and bounded
 * read-only polling over the official REST API. Polling always requests
 * `includeSpamTrash=true` with `in:anywhere`, covering Inbox, Spam and Trash.
 * @param options - account, token resolver, endpoint and transport bounds.
 * @returns provider and poller over the same adapter.
 */
export function createGmailAdapter(options: GmailAdapterOptions): GmailAdapter {
  const baseUrl = (options.baseUrl ?? 'https://gmail.googleapis.com/gmail/v1').replace(/\/+$/u, '')
  const now = options.now ?? (() => Date.now())
  const account = (accountId?: string): string => {
    const selected = options.accountId !== undefined && options.accountId !== ''
      ? options.accountId
      : accountId ?? 'me'
    return encodeURIComponent(selected)
  }

  const request = async (
    method: 'GET' | 'POST', path: string, mode: 'read' | 'send', init: {
      readonly body?: unknown
      readonly retry?: boolean
      readonly signal?: AbortSignal | undefined
      readonly label: string
      readonly accountId?: string | undefined
    },
  ): Promise<unknown> => {
    const attempt = async (forceRefresh: boolean): Promise<unknown> => {
      const token = await options.auth(mode, forceRefresh, init.signal)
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
    try {
      return await attempt(false)
    } catch (error) {
      // A 401 on a read means the access token expired; refresh once. A send is
      // never retried automatically because a rejected response is not proof
      // the provider withheld the message.
      if (method === 'GET' && error instanceof Error && error.message.includes('(HTTP 401')) {
        return await attempt(true)
      }
      throw error
    }
  }

  const fetchMessage = async (messageId: string, signal?: AbortSignal): Promise<GmailMessageDetail> => {
    const raw = await request('GET',
      `/users/${account()}/messages/${encodeURIComponent(messageId)}?format=full`,
      'read', { retry: true, ...signal === undefined ? {} : { signal }, label: 'Gmail get message' })
    return messageDetailSchema.parse(raw)
  }

  const fetchThread = async (threadId: string): Promise<z.infer<typeof threadDetailSchema> | undefined> => {
    let raw: unknown
    try {
      raw = await request('GET', `/users/${account()}/threads/${encodeURIComponent(threadId)}?format=full`,
        'read', { retry: true, label: 'Gmail get thread' })
    } catch (_threadError) {
      // Reply enrichment is optional; accepted message evidence still reconciles.
      return undefined
    }
    return threadDetailSchema.parse(raw)
  }

  const lookupFromMessage = async (detail: GmailMessageDetail): Promise<OutboundProviderLookup> => {
    const body = payloadText(detail.payload)
    const labels = detail.labelIds ?? []
    const result: OutboundProviderLookup = {
      accepted: labels.includes('SENT'),
      providerMessageId: detail.id,
      recipient: bareAddress(header(detail.payload, 'To') ?? ''),
      bodySha256: bodySha256(body),
      providerThreadId: detail.threadId,
    }
    if (!result.accepted || options.includeReplies === false) return result
    const thread = await fetchThread(detail.threadId)
    if (thread === undefined) return result
    const sentAt = Number(detail.internalDate ?? '0')
    const replies = (thread.messages ?? []).filter(message =>
      message.id !== detail.id && !(message.labelIds ?? []).includes('SENT')
      && Number(message.internalDate ?? '0') > sentAt)
    const latest = replies.at(-1)
    if (latest === undefined) return result
    const replyText = payloadText(latest.payload).slice(0, MAX_INBOUND_TEXT)
    return {
      ...result,
      replyAt: Number(latest.internalDate ?? String(now())),
      replyText,
    }
  }

  return {
    async send(input: OutboundSendRequest): Promise<OutboundSendReceipt> {
      if (input.address.trim() === '' || input.subject.trim() === '' || input.body.trim() === '') {
        throw new Error('Gmail send requires address, subject and body')
      }
      const raw = await request('POST', `/users/${account(input.accountId)}/messages/send`, 'send', {
        body: { raw: encodeGmailRaw({ to: input.address, subject: input.subject, body: input.body }) },
        label: 'Gmail send',
        accountId: input.accountId,
      })
      const response = sendResponseSchema.parse(raw)
      return { providerMessageId: response.id, providerThreadId: response.threadId, acceptedAt: now() }
    },

    async lookup(providerMessageId: string): Promise<OutboundProviderLookup> {
      if (providerMessageId.trim() === '') throw new Error('Gmail lookup requires a message id')
      const detail = await fetchMessage(providerMessageId)
      if (detail.id !== providerMessageId) throw new Error('Gmail message identity mismatch')
      return await lookupFromMessage(detail)
    },

    async lookupAction(input): Promise<OutboundProviderLookup | undefined> {
      const query = new URLSearchParams({
        q: `in:sent to:${input.recipient} subject:${input.subject}`,
        maxResults: '20',
      })
      const raw = await request('GET', `/users/${account()}/messages?${query.toString()}`, 'read', {
        retry: true, label: 'Gmail search sent messages',
      })
      const page = listResponseSchema.parse(raw)
      for (const item of (page.messages ?? []).slice(0, 20)) {
        const detail = await fetchMessage(item.id)
        const body = payloadText(detail.payload)
        if (!(detail.labelIds ?? []).includes('SENT')) continue
        if (bareAddress(header(detail.payload, 'To') ?? '') !== input.recipient.toLowerCase()) continue
        if (bodySha256(body) !== input.bodySha256) continue
        if ((header(detail.payload, 'Subject') ?? '') !== input.subject) continue
        return await lookupFromMessage(detail)
      }
      return undefined
    },

    async poll(pollRequest: OutboundInboundPollRequest): Promise<OutboundInboundPage> {
      const limit = Math.min(MAX_INBOUND_MESSAGES, Math.max(1, pollRequest.limit ?? 20))
      const query = new URLSearchParams({
        maxResults: String(limit),
        includeSpamTrash: 'true',
        q: 'in:anywhere -in:chats',
      })
      if (pollRequest.cursor !== undefined) query.set('pageToken', pollRequest.cursor)
      pollRequest.signal.throwIfAborted()
      const raw = await request('GET', `/users/${account(pollRequest.accountId)}/messages?${query.toString()}`, 'read', {
        retry: true, signal: pollRequest.signal, label: 'Gmail list messages',
      })
      const page = listResponseSchema.parse(raw)
      const messages: OutboundInboundPage['messages'][number][] = []
      let truncated = false
      for (const item of (page.messages ?? []).slice(0, limit)) {
        pollRequest.signal.throwIfAborted()
        const detail = await fetchMessage(item.id, pollRequest.signal)
        if ((detail.labelIds ?? []).includes('SENT')) continue
        const fullText = payloadText(detail.payload)
        if (fullText.length > MAX_INBOUND_TEXT) truncated = true
        const received = Number(detail.internalDate ?? String(now()))
        const subject = header(detail.payload, 'Subject')
        messages.push({
          providerMessageId: detail.id,
          providerThreadId: detail.threadId,
          from: bareAddress(header(detail.payload, 'From') ?? ''),
          ...subject === undefined ? {} : { subject },
          text: fullText.slice(0, MAX_INBOUND_TEXT),
          receivedAt: Number.isFinite(received) && received >= 0 ? received : now(),
        })
      }
      return {
        messages,
        ...page.nextPageToken === undefined ? {} : { nextCursor: page.nextPageToken },
        ...truncated ? { truncated: true } : {},
      }
    },
  }
}

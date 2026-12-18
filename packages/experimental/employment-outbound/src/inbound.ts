/** Bounded inbound polling seam for connected mail read providers. @module */
import type { Context } from '@deepseek-ai/cordis'
import { z } from 'zod'

/** Maximum messages returned by one bounded inbound poll. */
export const MAX_INBOUND_MESSAGES = 50
/** Maximum retained reply text per inbound message. */
export const MAX_INBOUND_TEXT_CHARS = 20_000

/** Request one bounded page of inbound replies. */
export interface OutboundInboundPollRequest {
  readonly accountId: string
  /** Opaque provider cursor returned by the previous page. */
  readonly cursor?: string | undefined
  /** Requested page size; omitted uses 20 and never exceeds 50. */
  readonly limit?: number | undefined
  /** Cancellation for one external read. */
  readonly signal: AbortSignal
}

/** One normalized inbound reply message. */
export interface OutboundInboundMessage {
  readonly providerMessageId: string
  readonly providerThreadId?: string | undefined
  readonly from: string
  readonly subject?: string | undefined
  readonly text: string
  readonly receivedAt: number
}

/** One bounded inbound page returned by the read-only seam. */
export interface OutboundInboundPage {
  readonly messages: readonly OutboundInboundMessage[]
  readonly nextCursor?: string | undefined
  /** True when the provider or helper truncated the page or a message body. */
  readonly truncated?: boolean | undefined
}

/** Read-only inbound mail poller adapter mounted by a connector deployment. */
export interface OutboundInboundPoller {
  /**
   * Read one bounded page of inbound replies without sending or mutating mail.
   * @param request - account, cursor, bounded limit and cancellation.
   * @returns message page and next cursor.
   */
  poll(request: OutboundInboundPollRequest): Promise<OutboundInboundPage>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Optional read-only inbound mail polling adapter. */
    outboundInboundPoller?: OutboundInboundPoller
  }
}

const inboundRequestSchema = z.object({
  accountId: z.string().min(1).max(200),
  cursor: z.string().max(1000).optional(),
  limit: z.number().int().min(1).max(MAX_INBOUND_MESSAGES).optional(),
  signal: z.instanceof(AbortSignal),
}).strict()

const inboundMessageSchema = z.object({
  providerMessageId: z.string().min(1).max(500),
  providerThreadId: z.string().min(1).max(500).optional(),
  from: z.string().min(3).max(320),
  subject: z.string().max(1000).optional(),
  text: z.string().max(2_000_000),
  receivedAt: z.number().int().nonnegative(),
}).strict()

const inboundPageSchema = z.object({
  messages: z.array(z.unknown()).max(MAX_INBOUND_MESSAGES * 2),
  nextCursor: z.string().max(1000).optional(),
  truncated: z.boolean().optional(),
}).strict()

/**
 * Poll one bounded page of inbound replies through the optional read-only adapter.
 * @param ctx - Host context carrying an optional outboundInboundPoller.
 * @param request - account, cursor, limit and cancellation.
 * @returns bounded normalized messages with truncation metadata.
 */
export async function pollOutboundInbound(ctx: Context, request: OutboundInboundPollRequest): Promise<OutboundInboundPage> {
  const poller = ctx.get('outboundInboundPoller')
  if (poller === undefined) throw new Error('no outbound inbound poller is mounted')
  const parsed = inboundRequestSchema.parse(request)
  const limit = parsed.limit ?? 20
  parsed.signal.throwIfAborted()
  const page = inboundPageSchema.parse(await poller.poll({
    accountId: parsed.accountId, ...parsed.cursor === undefined ? {} : { cursor: parsed.cursor }, limit, signal: parsed.signal,
  }))
  let truncated = page.truncated === true || page.messages.length > limit
  const messages: OutboundInboundMessage[] = []
  for (const raw of page.messages.slice(0, limit)) {
    const message = inboundMessageSchema.parse(raw)
    if (message.text.length > MAX_INBOUND_TEXT_CHARS) truncated = true
    messages.push({
      providerMessageId: message.providerMessageId,
      ...message.providerThreadId === undefined ? {} : { providerThreadId: message.providerThreadId },
      from: message.from,
      ...message.subject === undefined ? {} : { subject: message.subject },
      text: message.text.slice(0, MAX_INBOUND_TEXT_CHARS),
      receivedAt: message.receivedAt,
    })
  }
  return {
    messages,
    ...page.nextCursor === undefined ? {} : { nextCursor: page.nextCursor },
    ...truncated ? { truncated: true } : {},
  }
}

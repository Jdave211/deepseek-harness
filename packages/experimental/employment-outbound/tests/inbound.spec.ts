/** Bounded read-only inbound polling over a provider double. */
import { Context } from '@deepseek-ai/cordis'
import { expect, it, vi } from 'vitest'
import { MAX_INBOUND_MESSAGES, MAX_INBOUND_TEXT_CHARS, pollOutboundInbound, type OutboundInboundPage } from '../src/inbound.ts'

it('bounds one page by count and text size while forwarding the cursor and signal', async () => {
  const ctx = new Context()
  const signal = new AbortController().signal
  const poll = vi.fn(async () => ({
    messages: [
      { providerMessageId: 'm-1', providerThreadId: 't-1', from: 'ada@example.test', subject: 'Re', text: 'x'.repeat(MAX_INBOUND_TEXT_CHARS + 10), receivedAt: 1000 },
      { providerMessageId: 'm-2', from: 'grace@example.test', text: 'short', receivedAt: 1001 },
      { providerMessageId: 'm-3', from: 'linus@example.test', text: 'overflow', receivedAt: 1002 },
    ],
    nextCursor: 'cursor-2',
  }))
  ctx.provide('outboundInboundPoller', { poll })
  const page = await pollOutboundInbound(ctx, { accountId: 'mail-account', cursor: 'cursor-1', limit: 2, signal })
  expect(poll).toHaveBeenCalledExactlyOnceWith({ accountId: 'mail-account', cursor: 'cursor-1', limit: 2, signal })
  expect(page.messages).toHaveLength(2)
  expect(page.messages[0]?.text).toHaveLength(MAX_INBOUND_TEXT_CHARS)
  expect(page.messages[1]).toEqual({ providerMessageId: 'm-2', from: 'grace@example.test', text: 'short', receivedAt: 1001 })
  expect(page).toMatchObject({ nextCursor: 'cursor-2', truncated: true })
})

it('returns an empty bounded page and rejects an absent, invalid or oversized poll', async () => {
  const ctx = new Context()
  await expect(pollOutboundInbound(ctx, { accountId: 'a', signal: new AbortController().signal }))
    .rejects.toThrow('no outbound inbound poller is mounted')
  const responses: unknown[] = [
    { messages: [] },
    { messages: [{ providerMessageId: 'm', from: 'x@example.test', text: 'x', receivedAt: 1, extra: true }] },
  ]
  const poll = vi.fn(async (): Promise<OutboundInboundPage> => responses.shift() as OutboundInboundPage)
  ctx.provide('outboundInboundPoller', { poll })
  expect(await pollOutboundInbound(ctx, { accountId: 'a', signal: new AbortController().signal }))
    .toEqual({ messages: [] })
  await expect(pollOutboundInbound(ctx, { accountId: 'a', limit: MAX_INBOUND_MESSAGES + 1, signal: new AbortController().signal }))
    .rejects.toThrow()
  await expect(pollOutboundInbound(ctx, { accountId: 'a', signal: new AbortController().signal })).rejects.toThrow()
  const aborted = new AbortController(); aborted.abort(new Error('stop'))
  poll.mockClear()
  await expect(pollOutboundInbound(ctx, { accountId: 'a', signal: aborted.signal })).rejects.toThrow('stop')
  expect(poll).not.toHaveBeenCalled()
})

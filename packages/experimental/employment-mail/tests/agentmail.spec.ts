/** AgentMail adapter over HTTP doubles: send, lookup, reconciliation and bounded read-only polling. */
import { describe, expect, it, vi } from 'vitest'
import { bodySha256 } from '../src/address.ts'
import { createAgentMailAdapter, type AgentMailAdapterOptions } from '../src/agentmail.ts'

function requestBody(init: RequestInit): string {
  if (typeof init.body !== 'string') throw new Error('expected string request body')
  return init.body
}

type FetchCall = { readonly url: string; readonly init: RequestInit }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function adapter(
  handler: (url: string, init: RequestInit) => Promise<Response> | Response,
  overrides: Partial<AgentMailAdapterOptions> = {},
) {
  const calls: FetchCall[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return await handler(url, init)
  })
  const value = createAgentMailAdapter({
    inboxId: 'agent@example.test',
    auth: async () => 'secret-agent-token',
    baseUrl: 'https://mail.example.test/v0/',
    now: () => 1_000_000,
    http: { fetch, maxRetries: 1, sleep: async () => undefined },
    ...overrides,
  })
  return { value, calls, fetch }
}

const detail = {
  inbox_id: 'agent@example.test',
  thread_id: 'thread-1',
  message_id: 'msg-1',
  labels: ['sent'],
  timestamp: '2026-12-01T10:00:00.000Z',
  from: 'Agent <agent@example.test>',
  to: ['Ada <ada@example.test>'],
  subject: 'Role',
  text: 'Hello there',
}

describe('AgentMail adapter', () => {
  it('sends through the inbox endpoint with bearer auth and never retries a send', async () => {
    const { value, calls } = adapter((url, init) => {
      if (url.includes('/messages/send')) {
        expect(init.method).toBe('POST')
        expect(init.headers).toMatchObject({ authorization: 'Bearer secret-agent-token', 'content-type': 'application/json' })
        expect(JSON.parse(requestBody(init))).toEqual({ to: 'ada@example.test', subject: 'Role', text: 'Hello there' })
        return json({ message_id: 'msg-1', thread_id: 'thread-1' })
      }
      throw new Error('unexpected request')
    })
    const receipt = await value.send({
      actionId: 'action-1', messageId: 'message-1', accountId: 'agent@example.test',
      address: 'ada@example.test', subject: 'Role', body: 'Hello there',
    })
    expect(receipt).toEqual({ providerMessageId: 'msg-1', providerThreadId: 'thread-1', acceptedAt: 1_000_000 })
    expect(calls).toHaveLength(1)
  })

  it('rejects incomplete sends, missing inboxes and provider HTTP failures without leaking secrets', async () => {
    const { value } = adapter(() => json({ name: 'BadRequest', code: 'invalid_request' }, 400))
    await expect(value.send({ actionId: 'a', messageId: 'm', address: '', subject: 's', body: 'b' }))
      .rejects.toThrow('requires address')
    await expect(value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: ' ', body: 'b' }))
      .rejects.toThrow('requires address')
    await expect(value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: ' ' }))
      .rejects.toThrow('requires address')
    const noInbox = createAgentMailAdapter({ auth: async () => 'secret-token', inboxId: '', baseUrl: 'https://mail.example.test/v0', http: { fetch: async () => json({}) } })
    await expect(noInbox.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' }))
      .rejects.toThrow('requires an inbox id')
    const failure = await value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' })
      .catch((error: unknown) => error)
    expect(String(failure)).toContain('HTTP 400: invalid_request')
    expect(String(failure)).not.toContain('secret-agent-token')
  })

  it('retries a transient read, rejects invalid JSON and validates timestamps', async () => {
    let attempts = 0
    const { value } = adapter(() => {
      attempts += 1
      if (attempts === 1) return json({ code: 'busy' }, 503)
      return json(detail)
    })
    const lookup = await value.lookup('msg-1')
    expect(attempts).toBe(2)
    expect(lookup).toEqual({
      accepted: true, providerMessageId: 'msg-1', recipient: 'ada@example.test',
      bodySha256: bodySha256('Hello there'), providerThreadId: 'thread-1',
    })
    const invalidJson = adapter(() => new Response('not json', { status: 200 }))
    await expect(invalidJson.value.lookup('msg-1')).rejects.toThrow('invalid JSON')
    const invalidTimestamp = adapter(url => url.includes('/messages?')
      ? json({ messages: [{ thread_id: 'thread-1', message_id: 'msg-1', timestamp: detail.timestamp, from: detail.from }] })
      : json({ ...detail, labels: ['received'], from: 'Ada <ada@example.test>', timestamp: 'not-a-date' }))
    await expect(invalidTimestamp.value.poll({ accountId: 'agent@example.test', signal: new AbortController().signal }))
      .rejects.toThrow('timestamp is invalid')
  })

  it('looks up a message and searches earlier action evidence during recovery', async () => {
    const { value, calls } = adapter((url) => {
      if (url.includes('/messages/send')) return json({})
      if (url.includes('/messages/msg-1')) return json(detail)
      if (url.includes('/messages/miss-1')) return json({ ...detail, message_id: 'miss-1', text: 'Different' })
      if (url.includes('/messages?') || url.includes('/messages&')) {
        return json({
          messages: [
            { thread_id: 'thread-2', message_id: 'miss-1', timestamp: detail.timestamp, from: detail.from, to: detail.to, subject: 'Role' },
            { thread_id: 'thread-1', message_id: 'msg-1', timestamp: detail.timestamp, from: detail.from, to: detail.to, subject: 'Role' },
          ],
        })
      }
      return json({})
    })
    expect(await value.lookup('msg-1')).toMatchObject({ accepted: true, providerMessageId: 'msg-1' })
    const found = await value.lookupAction({
      actionId: 'a', recipient: 'Ada@Example.Test', subject: 'Role', bodySha256: bodySha256('Hello there'),
    })
    expect(found).toMatchObject({ accepted: true, providerMessageId: 'msg-1' })
    expect(calls.some(call => call.url.includes('to=Ada%40Example.Test') && call.url.includes('subject=Role'))).toBe(true)
    expect(await value.lookupAction({
      actionId: 'a', recipient: 'ada@example.test', subject: 'Other', bodySha256: bodySha256('Hello there'),
    })).toBeUndefined()
    const mismatch = adapter(() => json({ ...detail, message_id: 'other' }))
    await expect(mismatch.value.lookup('msg-1')).rejects.toThrow('identity mismatch')
    await expect(value.lookup(' ')).rejects.toThrow('requires a message id')
  })

  it('polls a bounded page including spam and trash, skips sent/own mail, and reports truncation', async () => {
    const longText = 'x'.repeat(20_001)
    const request = vi.fn(async (url: string) => {
      if (url.includes('/messages?')) {
        return json({
          messages: [
            { thread_id: 't1', message_id: 'm1', timestamp: detail.timestamp, from: detail.from },
            { thread_id: 't2', message_id: 'm2', timestamp: detail.timestamp, from: 'Other <other@example.test>' },
            { thread_id: 't3', message_id: 'm3', timestamp: detail.timestamp, from: 'third@example.test' },
            { thread_id: 't4', message_id: 'm4', timestamp: detail.timestamp, from: 'fourth@example.test' },
          ],
          next_page_token: 'cursor-2',
        })
      }
      if (url.includes('/messages/m1')) return json({ ...detail, labels: ['sent'], message_id: 'm1' })
      if (url.includes('/messages/m2')) return json({ ...detail, message_id: 'm2', labels: ['received'], from: 'Other <other@example.test>', text: longText, timestamp: '2026-12-01T10:00:00Z' })
      if (url.includes('/messages/m3')) return json({ ...detail, message_id: 'm3', labels: [], from: 'agent@example.test', subject: 'Own' })
      if (url.includes('/messages/m4')) return json({ ...detail, message_id: 'm4', labels: [], from: 'fourth@example.test', html: '<p>Hello <b>world</b></p>', extracted_html: undefined, text: undefined, preview: undefined })
      return json({})
    })
    const fetch = vi.fn(async (url: string, init: RequestInit) => {
      expect(init.method).toBe('GET')
      return await request(url)
    })
    const value = createAgentMailAdapter({
      inboxId: '', auth: async () => 'token', baseUrl: 'https://mail.example.test/v0',
      http: { fetch, maxRetries: 0 }, now: () => 5_000,
    })
    const signal = new AbortController().signal
    const page = await value.poll({ accountId: 'agent@example.test', cursor: 'cursor-1', limit: 50, signal })
    const listCall = request.mock.calls.find(([url]) => url.includes('/messages?'))
    expect(listCall?.[0]).toContain('include_spam=true')
    expect(listCall?.[0]).toContain('include_trash=true')
    expect(listCall?.[0]).toContain('page_token=cursor-1')
    expect(page.nextCursor).toBe('cursor-2')
    expect(page.truncated).toBe(true)
    expect(page.messages).toEqual([
      {
        providerMessageId: 'm2', providerThreadId: 'thread-1', from: 'other@example.test', subject: 'Role',
        text: 'x'.repeat(20_000), receivedAt: Date.parse('2026-12-01T10:00:00Z'),
      },
      {
        providerMessageId: 'm4', providerThreadId: 'thread-1', from: 'fourth@example.test', subject: 'Role',
        text: 'Hello world', receivedAt: Date.parse('2026-12-01T10:00:00.000Z'),
      },
    ])
    await expect(value.poll({ accountId: ' ', limit: 1, signal })).rejects.toThrow('requires an inbox id')
  })

  it('returns optional subject/preview extraction and rejects pages larger than the requested page size', async () => {
    const { value } = adapter((url) => {
      if (url.includes('/messages?')) {
        return json({
          messages: [
            { thread_id: 't1', message_id: 'm1', timestamp: detail.timestamp, from: detail.from },
            { thread_id: 't2', message_id: 'm2', timestamp: detail.timestamp, from: detail.from },
          ],
        })
      }
      if (url.includes('/messages/m1')) return json({ ...detail, labels: ['received'], from: 'Ada <ada@example.test>', message_id: 'm1', subject: undefined, text: undefined, extracted_text: undefined, preview: 'preview text' })
      return json({ ...detail, labels: ['received'], from: 'Ada <ada@example.test>', message_id: 'm2' })
    })
    const page = await value.poll({ accountId: 'agent@example.test', limit: 1, signal: new AbortController().signal })
    expect(page.messages).toHaveLength(1)
    expect(page.messages[0]).toMatchObject({ text: 'preview text' })
    expect(page.messages[0]).not.toHaveProperty('subject')
    expect(page.truncated).toBe(true)
  })

  it('uses the accountId override when no inbox is configured and handles absent list fields', async () => {
    const { value, calls } = adapter((url) => {
      if (url.includes('/messages?') || url.includes('/messages&')) return json({ messages: [] })
      return json({})
    }, { inboxId: '' })
    const page = await value.poll({ accountId: 'other@example.test', signal: new AbortController().signal })
    expect(page).toEqual({ messages: [] })
    expect(calls[0]?.url).toContain('/inboxes/other%40example.test/messages')
    const fallback = adapter(() => json({ messages: [] }), { inboxId: 'fixed@example.test' })
    expect(await fallback.value.poll({ accountId: 'ignored@example.test', signal: new AbortController().signal })).toEqual({ messages: [] })
    expect(fallback.calls[0]?.url).toContain('/inboxes/fixed%40example.test/')
  })
})

it('covers extracted HTML, empty text, omitted recipient and default clock branches', async () => {
  const fetch = vi.fn(async (url: string) => {
    if (url.includes('/messages?')) return json({
      messages: [
        { thread_id: 't1', message_id: 'extracted', timestamp: detail.timestamp, from: 'Ada <ada@example.test>' },
        { thread_id: 't2', message_id: 'empty', timestamp: detail.timestamp, from: 'Grace <grace@example.test>' },
      ],
    })
    if (url.includes('/messages/extracted')) return json({ ...detail, labels: ['received'], from: 'Ada <ada@example.test>', message_id: 'extracted', to: undefined, text: undefined, extracted_text: undefined, preview: undefined, extracted_html: '<p>Extracted</p>' })
    if (url.includes('/messages/empty')) return json({ ...detail, labels: ['received'], from: 'Grace <grace@example.test>', message_id: 'empty', to: undefined, text: undefined, extracted_text: undefined, preview: undefined, html: undefined, extracted_html: undefined })
    return json({ message_id: 'm-9', thread_id: 't-9' })
  })
  const value = createAgentMailAdapter({
    inboxId: 'agent@example.test', auth: async () => 'token', baseUrl: 'https://mail.example.test/v0',
    http: { fetch, maxRetries: 0 },
  })
  const page = await value.poll({ accountId: 'agent@example.test', signal: new AbortController().signal })
  expect(page.messages).toEqual([
    { providerMessageId: 'extracted', providerThreadId: 'thread-1', from: 'ada@example.test', subject: 'Role', text: 'Extracted', receivedAt: Date.parse(detail.timestamp) },
    { providerMessageId: 'empty', providerThreadId: 'thread-1', from: 'grace@example.test', subject: 'Role', text: '', receivedAt: Date.parse(detail.timestamp) },
  ])
  const receipt = await value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Body' })
  expect(receipt.acceptedAt).toBeGreaterThan(0)
  const noRecipient = createAgentMailAdapter({
    inboxId: 'agent@example.test', auth: async () => 'token', baseUrl: 'https://mail.example.test/v0',
    http: { fetch: async () => json({ ...detail, to: undefined }), maxRetries: 0 },
  })
  expect((await noRecipient.lookup('msg-1')).recipient).toBe('')
  const accountOnly = createAgentMailAdapter({
    auth: async () => 'token', baseUrl: 'https://mail.example.test/v0',
    http: { fetch: async () => json({ messages: [] }), maxRetries: 0 },
  })
  expect(await accountOnly.poll({ accountId: 'override@example.test', signal: new AbortController().signal })).toEqual({ messages: [] })
  await expect(accountOnly.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' }))
    .rejects.toThrow('requires an inbox id')
})

it('covers missing labels and default base URL branches', async () => {
  const fetch = vi.fn(async (url: string) => {
    expect(url.startsWith('https://api.agentmail.to/v0/inboxes/')).toBe(true)
    if (url.includes('/messages/send')) return json({ message_id: 'm', thread_id: 't' })
    return json({ ...detail, message_id: 'm', labels: undefined, to: ['ada@example.test'], text: 'No labels' })
  })
  const value = createAgentMailAdapter({ inboxId: 'agent@example.test', auth: async () => 'token', http: { fetch, maxRetries: 0 } })
  expect((await value.lookup('m')).accepted).toBe(false)
  expect((await value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' })).providerMessageId).toBe('m')
})

/** Gmail REST adapter over HTTP and auth doubles: raw encoding, send, lookup, replies and bounded polling. */
import { describe, expect, it, vi } from 'vitest'
import { bodySha256 } from '../src/address.ts'
import { createGmailAdapter, encodeGmailRaw, type GmailAuth } from '../src/gmail.ts'

function requestBody(init: RequestInit): string {
  if (typeof init.body !== 'string') throw new Error('expected string request body')
  return init.body
}

type FetchCall = { readonly url: string; readonly init: RequestInit }

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

function encoded(value: string): string {
  return Buffer.from(value, 'utf8').toString('base64url')
}

function gmailDetail(overrides: Record<string, unknown> = {}) {
  return {
    id: 'g-1',
    threadId: 'thread-1',
    labelIds: ['SENT'],
    internalDate: '1700000000000',
    payload: {
      mimeType: 'text/plain',
      headers: [
        { name: 'To', value: 'Ada <ada@example.test>' },
        { name: 'From', value: 'Me <me@example.test>' },
        { name: 'Subject', value: 'Role' },
      ],
      body: { data: encoded('Hello there') },
    },
    ...overrides,
  }
}

function adapter(
  handler: (url: string, init: RequestInit) => Promise<Response> | Response,
  auth: GmailAuth = vi.fn<GmailAuth>(async () => 'gmail-token'),
  overrides: Record<string, unknown> = {},
) {
  const calls: FetchCall[] = []
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    calls.push({ url, init })
    return await handler(url, init)
  })
  const value = createGmailAdapter({
    auth,
    baseUrl: 'https://gmail.example.test/gmail/v1/',
    now: () => 2_000_000,
    http: { fetch, maxRetries: 0 },
    ...overrides,
  })
  return { value, calls, fetch, auth }
}

describe('Gmail adapter', () => {
  it('encodes a plain-text RFC 822 raw message with non-ASCII subject support', () => {
    const raw = Buffer.from(encodeGmailRaw({ to: 'ada@example.test', subject: 'Rôle\r\nX', body: 'Hello there' }), 'base64url').toString('utf8')
    expect(raw).toContain('To: ada@example.test\r\n')
    expect(raw).toContain('Subject: =?UTF-8?B?')
    expect(raw).not.toContain('X-Injected')
    expect(raw).toContain(`\r\n\r\n${Buffer.from('Hello there', 'utf8').toString('base64')}`)
    const ascii = Buffer.from(encodeGmailRaw({ to: 'ada@example.test', subject: 'Role', body: 'Body' }), 'base64url').toString('utf8')
    expect(ascii).toContain('Subject: Role\r\n')
  })

  it('sends raw mail through the configured account and never retries a failed send', async () => {
    const { value, calls, auth } = adapter((url, init) => {
      expect(url).toBe('https://gmail.example.test/gmail/v1/users/me/messages/send')
      expect(init.method).toBe('POST')
      expect(init.headers).toMatchObject({ authorization: 'Bearer gmail-token' })
      const body = JSON.parse(requestBody(init)) as { raw: string }
      const decoded = Buffer.from(body.raw, 'base64url').toString('utf8')
      expect(decoded).toContain('To: ada@example.test')
      return json({ id: 'g-1', threadId: 'thread-1' })
    })
    const receipt = await value.send({
      actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 'Role', body: 'Hello there',
    })
    expect(receipt).toEqual({ providerMessageId: 'g-1', providerThreadId: 'thread-1', acceptedAt: 2_000_000 })
    expect(auth).toHaveBeenCalledWith('send', false, undefined)
    expect(calls).toHaveLength(1)

    const failing = adapter(() => json({ error: { code: 500, status: 'INTERNAL' } }, 500))
    await expect(failing.value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' }))
      .rejects.toThrow('HTTP 500')
    expect(failing.calls).toHaveLength(1)
    await expect(value.send({ actionId: 'a', messageId: 'm', address: '', subject: 's', body: 'b' })).rejects.toThrow('requires address')
    await expect(value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: '', body: 'b' })).rejects.toThrow('requires address')
    await expect(value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: ' ' })).rejects.toThrow('requires address')
  })

  it('looks up a sent message, verifies recipient/body hash and enriches a later reply', async () => {
    const { value, calls } = adapter((url) => {
      if (url.includes('/threads/thread-1')) {
        return json({
          messages: [
            gmailDetail(),
            gmailDetail({
              id: 'r-1', labelIds: ['INBOX'], internalDate: '1700000001000',
              payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Ada <ada@example.test>' }], body: { data: encoded('Thanks, interested') } },
            }),
          ],
        })
      }
      return json(gmailDetail())
    })
    const lookup = await value.lookup('g-1')
    expect(lookup).toEqual({
      accepted: true, providerMessageId: 'g-1', recipient: 'ada@example.test', bodySha256: bodySha256('Hello there'),
      providerThreadId: 'thread-1', replyAt: 1_700_000_001_000, replyText: 'Thanks, interested',
    })
    expect(calls).toHaveLength(2)
    const noReply = adapter(() => json(gmailDetail()), undefined, { includeReplies: false })
    expect(await noReply.value.lookup('g-1')).not.toHaveProperty('replyAt')
    expect(noReply.calls).toHaveLength(1)
    const threadFails = adapter((url) => {
      if (url.includes('/threads/')) return json({ error: { status: 'NOT_FOUND' } }, 404)
      return json(gmailDetail({ labelIds: ['DRAFT'] }))
    })
    expect(await threadFails.value.lookup('g-1')).toMatchObject({ accepted: false })
    await expect(value.lookup(' ')).rejects.toThrow('requires a message id')
    const mismatch = adapter(() => json(gmailDetail({ id: 'other' })))
    await expect(mismatch.value.lookup('g-1')).rejects.toThrow('identity mismatch')
  })

  it('decodes multipart and HTML bodies for polling and lookup verification', async () => {
    const html = '<style>x</style><script>y</script><p>Hello &amp; welcome&nbsp;today</p>'
    const { value } = adapter(url => url.includes('/messages?')
      ? json({ messages: [{ id: 'g-1' }] })
      : json({
        ...gmailDetail({ labelIds: ['INBOX'] }),
        payload: {
          mimeType: 'multipart/alternative',
          headers: [{ name: 'To', value: 'ada@example.test' }, { name: 'From', value: 'Ada <ada@example.test>' }, { name: 'Subject', value: 'Re: Role' }],
          parts: [
            { mimeType: 'text/html', body: { data: encoded(html) } },
            { mimeType: 'image/png', body: { data: encoded('binary') } },
          ],
        },
      }))
    const page = await value.poll({ accountId: 'me', signal: new AbortController().signal })
    expect(page.messages[0]?.text).toBe('Hello & welcome today')
    const plainFirst = adapter(url => url.includes('/messages?')
      ? json({ messages: [{ id: 'g-1' }] })
      : json({
        ...gmailDetail({ labelIds: ['INBOX'] }),
        payload: {
          mimeType: 'multipart/alternative',
          headers: [{ name: 'From', value: 'Ada <ada@example.test>' }],
          parts: [
            { mimeType: 'text/plain', body: { data: encoded('plain value') } },
            { mimeType: 'text/html', body: { data: encoded('<b>html</b>') } },
          ],
        },
      }))
    expect((await plainFirst.value.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('plain value')
    const fallbackBody = adapter(url => url.includes('/messages?')
      ? json({ messages: [{ id: 'g-1' }] })
      : json({
        ...gmailDetail({ labelIds: ['INBOX'] }),
        payload: { mimeType: 'application/octet-stream', headers: [], body: { data: encoded('raw body') } },
      }))
    expect((await fallbackBody.value.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('raw body')
    const emptyPayload = adapter(url => url.includes('/messages?')
      ? json({ messages: [{ id: 'g-1' }] })
      : json({ id: 'g-1', threadId: 'thread-1', labelIds: ['INBOX'] }))
    expect((await emptyPayload.value.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('')
  })

  it('searches sent mail for lost-receipt recovery and skips mismatched candidates', async () => {
    const { value, calls } = adapter((url) => {
      if (url.includes('/messages?')) return json({ messages: [{ id: 'not-sent' }, { id: 'wrong-to' }, { id: 'wrong-body' }, { id: 'wrong-subject' }, { id: 'g-1' }] })
      if (url.includes('/messages/not-sent')) return json(gmailDetail({ id: 'not-sent', labelIds: ['DRAFT'] }))
      if (url.includes('/messages/wrong-to')) return json(gmailDetail({ id: 'wrong-to', payload: { ...gmailDetail().payload, headers: [{ name: 'To', value: 'other@example.test' }, { name: 'Subject', value: 'Role' }] } }))
      if (url.includes('/messages/wrong-body')) return json(gmailDetail({ id: 'wrong-body', payload: { ...gmailDetail().payload, body: { data: encoded('Different') } } }))
      if (url.includes('/messages/wrong-subject')) return json(gmailDetail({ id: 'wrong-subject', payload: { ...gmailDetail().payload, headers: [{ name: 'To', value: 'ada@example.test' }, { name: 'Subject', value: 'Other' }] } }))
      if (url.includes('/threads/')) return json({ messages: [] })
      return json(gmailDetail())
    })
    const found = await value.lookupAction({
      actionId: 'a', recipient: 'ada@example.test', subject: 'Role', bodySha256: bodySha256('Hello there'),
    })
    expect(found).toMatchObject({ accepted: true, providerMessageId: 'g-1' })
    expect(calls[0]?.url).toContain('q=in%3Asent+to%3Aada%40example.test+subject%3ARole')
    expect(await value.lookupAction({ actionId: 'a', recipient: 'ada@example.test', subject: 'Role', bodySha256: 'f'.repeat(64) })).toBeUndefined()
    const noCandidates = adapter(() => json({}))
    expect(await noCandidates.value.lookupAction({ actionId: 'a', recipient: 'ada@example.test', subject: 'Role', bodySha256: bodySha256('Hello there') })).toBeUndefined()
  })

  it('polls bounded read-only pages across Inbox, Spam and Trash and skips sent messages', async () => {
    const longBody = 'y'.repeat(20_001)
    const { value } = adapter((url) => {
      if (url.includes('/messages?')) {
        return json({
          messages: [{ id: 'sent-1' }, { id: 'in-1' }, { id: 'in-2' }, { id: 'in-3' }],
          nextPageToken: 'page-2',
        })
      }
      if (url.includes('/messages/sent-1')) return json(gmailDetail({ id: 'sent-1' }))
      if (url.includes('/messages/in-1')) {
        return json(gmailDetail({
          id: 'in-1', labelIds: ['INBOX'], internalDate: '1700000002000',
          payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Ada <ada@example.test>' }, { name: 'Subject', value: 'Re: Role' }], body: { data: encoded(longBody) } },
        }))
      }
      if (url.includes('/messages/in-2')) {
        return json(gmailDetail({
          id: 'in-2', labelIds: ['SPAM'], internalDate: 'not-a-number',
          payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'spam@example.test' }], body: { data: encoded('spam') } },
        }))
      }
      return json(gmailDetail({ id: 'in-3', labelIds: ['TRASH'], internalDate: '1700000003000', payload: { mimeType: 'text/plain', headers: [], body: { data: encoded('trash') } } }))
    })
    const page = await value.poll({ accountId: 'user@example.test', cursor: 'cursor-1', limit: 50, signal: new AbortController().signal })
    expect(page).toMatchObject({ nextCursor: 'page-2', truncated: true })
    expect(page.messages).toHaveLength(3)
    expect(page.messages[0]).toEqual({
      providerMessageId: 'in-1', providerThreadId: 'thread-1', from: 'ada@example.test', subject: 'Re: Role',
      text: 'y'.repeat(20_000), receivedAt: 1_700_000_002_000,
    })
    expect(page.messages[1]).toMatchObject({ providerMessageId: 'in-2', from: 'spam@example.test', receivedAt: 2_000_000 })
    expect(page.messages[1]).not.toHaveProperty('subject')
    expect(page.messages[2]).toMatchObject({ providerMessageId: 'in-3', from: '', text: 'trash' })
  })

  it('verifies the polling query, abort handling and empty pages', async () => {
    const { value, calls } = adapter(() => json({}))
    const page = await value.poll({ accountId: 'me', signal: new AbortController().signal })
    expect(page).toEqual({ messages: [] })
    expect(calls[0]?.url).toContain('includeSpamTrash=true')
    expect(calls[0]?.url).toContain('q=in%3Aanywhere+-in%3Achats')
    expect(calls[0]?.url).toContain('users/me/messages')
    calls.length = 0
    const aborted = new AbortController()
    aborted.abort(new Error('cancelled'))
    await expect(value.poll({ accountId: 'me', signal: aborted.signal })).rejects.toThrow('cancelled')
    expect(calls).toHaveLength(0)
    const explicit = adapter(() => json({}), undefined, { accountId: 'configured@example.test' })
    await explicit.value.poll({ accountId: 'ignored@example.test', signal: new AbortController().signal })
    expect(explicit.calls[0]?.url).toContain('/users/configured%40example.test/messages')
  })

  it('refreshes a read token once after HTTP 401 but never retries a write', async () => {
    const auth = vi.fn<GmailAuth>(async (_mode, forceRefresh) => forceRefresh === true ? 'fresh-token' : 'stale-token')
    let calls = 0
    const { value } = adapter(() => {
      calls += 1
      if (calls === 1) return json({ error: { code: 401, status: 'UNAUTHENTICATED' } }, 401)
      return json({ ...gmailDetail({ labelIds: ['INBOX'] }) })
    }, auth)
    expect(await value.lookup('g-1')).toMatchObject({ accepted: false })
    expect(auth).toHaveBeenCalledWith('read', false, undefined)
    expect(auth).toHaveBeenCalledWith('read', true, undefined)
    expect(calls).toBe(2)
    const writeAuth = vi.fn<GmailAuth>(async () => 'token')
    const failing = adapter(() => json({ error: { status: 'UNAUTHENTICATED' } }, 401), writeAuth)
    await expect(failing.value.send({ actionId: 'a', messageId: 'm', address: 'ada@example.test', subject: 's', body: 'b' }))
      .rejects.toThrow('HTTP 401')
    expect(writeAuth).toHaveBeenCalledTimes(1)
  })

  it('fails on invalid JSON responses and propagates provider error details', async () => {
    const { value } = adapter(() => new Response('not json', { status: 200 }))
    await expect(value.lookup('g-1')).rejects.toThrow('invalid JSON')
    const failed = adapter(() => json({ code: 'rate_limited' }, 429))
    await expect(failed.value.lookup('g-1')).rejects.toThrow('HTTP 429: rate_limited')
  })
})

it('treats a payload without body data as empty text', async () => {
  const { value } = adapter(url => url.includes('/messages?')
    ? json({ messages: [{ id: 'g-1' }] })
    : json({ id: 'g-1', threadId: 't-1', labelIds: ['INBOX'], payload: { mimeType: 'text/plain', headers: [] } }))
  expect((await value.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('')
})

it('covers default endpoints, missing payload metadata and thread reply edge branches', async () => {
  const globalFetch = vi.fn(async (url: string) => {
    expect(url.startsWith('https://gmail.googleapis.com/gmail/v1/users/me/')).toBe(true)
    if (url.includes('/messages?')) return json({ messages: [{ id: 'g-1' }] })
    if (url.includes('/threads/')) return json({})
    return json({ id: 'g-1', threadId: 'thread-1', labelIds: ['INBOX'], payload: { headers: [{ name: 'From', value: 'Ada <ada@example.test>' }], body: { data: encoded('plain') } } })
  })
  vi.stubGlobal('fetch', globalFetch)
  const value = createGmailAdapter({ auth: async () => 'token', http: { maxRetries: 0 } })
  const page = await value.poll({ accountId: 'me', limit: 1, signal: new AbortController().signal })
  expect(page.messages[0]).toMatchObject({ providerMessageId: 'g-1', text: 'plain' })
  vi.unstubAllGlobals()

  const missingMetadata = adapter((url) => {
    if (url.includes('/threads/')) return json({ messages: [{ id: 'r-1', threadId: 'thread-1', labelIds: [], internalDate: '1', payload: { mimeType: 'text/plain', headers: [], body: { data: encoded('reply') } } }] })
    if (url.includes('/messages?')) return json({ messages: [{ id: 'no-labels' }] })
    if (url.includes('/messages/no-labels')) return json({ id: 'no-labels', threadId: 'thread-1', payload: { headers: [], body: { data: encoded('label-less') } } })
    return json({ id: 'g-1', threadId: 'thread-1', labelIds: ['SENT'], payload: { headers: [], body: { data: encoded('body') } } })
  })
  const lookup = await missingMetadata.value.lookup('g-1')
  expect(lookup).toMatchObject({ recipient: '', replyAt: 1, replyText: 'reply' })
  const noLabelsPage = await missingMetadata.value.poll({ accountId: 'me', signal: new AbortController().signal })
  expect(noLabelsPage.messages).toHaveLength(1)

  const searchEdges = adapter((url) => {
    if (url.includes('/messages?')) return json({ messages: [{ id: 'no-labels' }, { id: 'no-to' }, { id: 'no-subject' }] })
    if (url.includes('/messages/no-labels')) return json(gmailDetail({ id: 'no-labels', labelIds: undefined }))
    if (url.includes('/messages/no-to')) return json(gmailDetail({ id: 'no-to', payload: { headers: [{ name: 'Subject', value: 'Role' }], body: { data: encoded('Hello there') } } }))
    if (url.includes('/messages/no-subject')) return json(gmailDetail({ id: 'no-subject', payload: { headers: [{ name: 'To', value: 'ada@example.test' }], body: { data: encoded('Hello there') } } }))
    return json(gmailDetail())
  })
  expect(await searchEdges.value.lookupAction({
    actionId: 'a', recipient: 'ada@example.test', subject: 'Role', bodySha256: bodySha256('Hello there'),
  })).toBeUndefined()

  const replyWithoutDate = adapter((url) => {
    if (url.includes('/threads/')) return json({ messages: [
      gmailDetail({ internalDate: '-1' }),
      gmailDetail({ id: 'r-1', labelIds: ['INBOX'], internalDate: undefined, payload: { mimeType: 'text/plain', headers: [], body: { data: encoded('reply') } } }),
    ] })
    return json(gmailDetail({ internalDate: '-1' }))
  })
  expect((await replyWithoutDate.value.lookup('g-1')).replyAt).toBe(2_000_000)
})

it('covers empty multipart parts, label-less lookup and empty thread fallback', async () => {
  const { value: multipartEmpty } = adapter(url => url.includes('/messages?')
    ? json({ messages: [{ id: 'g-1' }] })
    : json({
      ...gmailDetail({ labelIds: ['INBOX'] }),
      payload: {
        mimeType: 'multipart/mixed',
        headers: [],
        parts: [
          { mimeType: 'text/plain', body: { data: encoded('') } },
          { mimeType: 'image/png', body: { data: encoded('') } },
        ],
      },
    }))
  expect((await multipartEmpty.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('')
  const { value: allEmpty } = adapter(url => url.includes('/messages?')
    ? json({ messages: [{ id: 'g-1' }] })
    : json({
      ...gmailDetail({ labelIds: ['INBOX'] }),
      payload: { mimeType: 'multipart/mixed', headers: [], parts: [{ mimeType: 'image/png', body: { data: encoded('') } }] },
    }))
  expect((await allEmpty.poll({ accountId: 'me', signal: new AbortController().signal })).messages[0]?.text).toBe('')
  const { value: lookupEdges } = adapter((url) => {
    if (url.includes('/threads/')) return json({})
    return json(gmailDetail({ labelIds: undefined }))
  })
  expect(await lookupEdges.lookup('g-1')).toMatchObject({ accepted: false })
  const { value: threadEmpty } = adapter((url) => {
    if (url.includes('/threads/')) return json({})
    return json(gmailDetail())
  })
  expect(await threadEmpty.lookup('g-1')).not.toHaveProperty('replyAt')
})

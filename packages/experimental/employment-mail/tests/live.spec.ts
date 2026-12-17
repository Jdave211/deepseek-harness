/** Environment-gated read-only live checks; skipped without explicit credentials and opt-in. */
import { describe, expect, it } from 'vitest'
import { createAgentMailAdapter } from '../src/agentmail.ts'
import { createGmailAdapter } from '../src/gmail.ts'

const live = process.env.DSH_EMPLOYMENT_LIVE === '1'
const agentMailKey = process.env.AGENTMAIL_API_KEY
const agentMailInbox = process.env.AGENTMAIL_LIVE_INBOX
const gmailToken = process.env.GMAIL_LIVE_ACCESS_TOKEN
const gmailAccount = process.env.GMAIL_LIVE_ACCOUNT ?? 'me'

describe.skipIf(!live || agentMailKey === undefined || agentMailInbox === undefined)('live AgentMail read-only poll', () => {
  it('reads one bounded page without sending or mutating mail', async () => {
    const adapter = createAgentMailAdapter({
      inboxId: agentMailInbox,
      auth: async () => agentMailKey ?? '',
      http: { maxRetries: 0 },
    })
    const page = await adapter.poll({ accountId: agentMailInbox ?? '', limit: 1, signal: new AbortController().signal })
    expect(Array.isArray(page.messages)).toBe(true)
    expect(page.messages.length).toBeLessThanOrEqual(1)
  })
})

describe.skipIf(!live || gmailToken === undefined)('live Gmail read-only poll', () => {
  it('reads one bounded page with spam/trash coverage', async () => {
    const adapter = createGmailAdapter({
      accountId: gmailAccount,
      auth: async () => gmailToken ?? '',
      http: { maxRetries: 0 },
    })
    const page = await adapter.poll({ accountId: gmailAccount, limit: 1, signal: new AbortController().signal })
    expect(Array.isArray(page.messages)).toBe(true)
    expect(page.messages.length).toBeLessThanOrEqual(1)
  })
})

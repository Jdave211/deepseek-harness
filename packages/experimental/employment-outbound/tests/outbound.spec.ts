/** Outbound contacts, suppressions, drafts and thread links over the durable domain. */
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { OutboundCore } from '../src/core.ts'
import { outboundDomain } from '../src/domain.ts'

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open the outbound domain over one in-memory medium. */
async function open(pool = new MemoryMediaPool()): Promise<{ core: OutboundCore; close: () => Promise<void> }> {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(outboundDomain)
  const close = async (): Promise<void> => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  return { core: new OutboundCore(domain), close }
}

/** Open, run, and close against a medium shared with the next open. */
async function once(pool: MemoryMediaPool, body: (core: OutboundCore) => Promise<void>): Promise<void> {
  const opened = await open(pool)
  try {
    await body(opened.core)
  } finally {
    await opened.close()
  }
}

describe('contacts', () => {
  it('normalizes one contact per address and preserves the first identity', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const first = await core.saveContact({ name: 'Ada', address: ' Ada@Example.Test ', source: 'company page', remit: 'hiring manager' })
    const second = await core.saveContact({ name: 'Ada Lovelace', address: 'ada@example.test', source: 'conference', relationship: 'met once' })
    expect(second.id).toBe(first.id)
    expect(second).toMatchObject({ address: 'ada@example.test', createdAt: first.createdAt, relationship: 'met once' })
    expect(core.contactFor('ADA@example.test')?.id).toBe(first.id)
    expect(core.listContacts()).toHaveLength(1)
  })

  it('suppresses an address, blocks drafting and closes open threads', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
    const thread = await core.linkThread({ contactId: contact.id, providerThreadId: 'thread-1', subject: 'Role' })
    await core.suppress('ADA@example.test', 'asked not to be contacted')
    expect(core.isSuppressed('ada@example.test')).toBe(true)
    expect(core.contactFor('ada@example.test')?.suppressed).toBe(true)
    expect(core.getThread(thread.id)?.status).toBe('suppressed')
    await expect(core.draftMessage({ contactId: contact.id, subject: 'Hi', body: 'Body' }))
      .rejects.toThrow('suppressed')
    expect(core.listSuppressions()).toHaveLength(1)
  })
})

describe('messages and threads', () => {
  it('drafts and updates a message with a monotonic revision and body hash', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
    const draft = await core.draftMessage({ contactId: contact.id, subject: 'Role', body: 'Hello' })
    expect(draft).toMatchObject({ revision: 1, status: 'draft' })
    const updated = await core.updateMessage(draft.id, 'Role', 'Hello again')
    expect(updated).toMatchObject({ revision: 2, body: 'Hello again' })
    expect(updated.bodySha256).not.toBe(draft.bodySha256)
    expect(core.listMessages(contact.id)).toHaveLength(1)
  })

  it('keeps contacts, suppressions and drafts across restart', async () => {
    const pool = new MemoryMediaPool()
    let draftId = ''
    await once(pool, async (core) => {
      const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
      const other = await core.saveContact({ name: 'Grace', address: 'grace@example.test', source: 'referral' })
      await core.suppress(other.address, 'opt out')
      const draft = await core.draftMessage({ contactId: contact.id, subject: 'Role', body: 'Hello' })
      draftId = draft.id
      await core.linkThread({ contactId: contact.id, providerThreadId: 'thread-1' })
    })
    await once(pool, async (core) => {
      expect(core.getMessage(draftId)).toMatchObject({ revision: 1, status: 'draft' })
      expect(core.listContacts()).toHaveLength(2)
      expect(core.isSuppressed('grace@example.test')).toBe(true)
      expect(core.listThreads()).toHaveLength(1)
    })
  })
})


describe('follow-ups and reply classifications', () => {
  it('persists follow-up ownership and classifications across restart', async () => {
    const pool = new MemoryMediaPool()
    let followUpId = ''
    let classificationId = ''
    await once(pool, async (core) => {
      const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
      const message = await core.draftMessage({ contactId: contact.id, subject: 'Role', body: 'Hello' })
      const followUp = await core.scheduleFollowUp({
        messageId: message.id, accountId: 'mail-account', scheduleId: 'schedule-1', dueAt: 5_000,
      })
      followUpId = followUp.id
      expect(followUp).toMatchObject({ state: 'scheduled', address: 'ada@example.test', scheduleId: 'schedule-1' })
      expect(core.followUpForMessage(message.id)?.id).toBe(followUp.id)
      expect(core.listFollowUps({ contactId: contact.id })).toHaveLength(1)
      expect(core.listFollowUps({ address: 'ADA@example.test', state: 'scheduled' })).toHaveLength(1)
      await expect(core.scheduleFollowUp({
        messageId: message.id, accountId: 'mail-account', scheduleId: 'schedule-2', dueAt: 6_000,
      })).rejects.toThrow('already has a scheduled follow-up')
      const classification = await core.recordClassification({
        threadId: 'thread-1', contactId: contact.id, providerThreadId: 'provider-thread-1',
        outcome: 'interested', ruleVersion: 'reply-rules-v1',
        evidence: { source: 'rules', rule: 'interested', quote: 'interested', textSha256: 'a'.repeat(64) },
        replyAt: 2_000,
      })
      classificationId = classification.id
      expect(core.listClassifications({ threadId: 'thread-1', contactId: contact.id })).toHaveLength(1)
      expect(await core.cancelFollowUp(followUpId, 'reply')).toMatchObject({ state: 'cancelled', reason: 'reply' })
      expect(await core.cancelFollowUp(followUpId, 'late')).toMatchObject({ state: 'cancelled', reason: 'reply' })
    })
    await once(pool, async (core) => {
      expect(core.getFollowUp(followUpId)).toMatchObject({ state: 'cancelled', reason: 'reply' })
      expect(core.getFollowUp('missing')).toBeUndefined()
      expect(core.listClassifications()[0]).toMatchObject({
        id: classificationId, outcome: 'interested', ruleVersion: 'reply-rules-v1',
        evidence: { source: 'rules', rule: 'interested', quote: 'interested' },
      })
      expect(core.listFollowUps({ state: 'cancelled' })).toHaveLength(1)
    })
  })

  it('cancels queued follow-ups across campaigns when an address is suppressed', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
    const first = await core.draftMessage({ contactId: contact.id, subject: 'Role A', body: 'Hello', roleId: 'role-a', companyId: 'company-a' })
    const second = await core.draftMessage({ contactId: contact.id, subject: 'Role B', body: 'Hello', roleId: 'role-b', companyId: 'company-b' })
    const followA = await core.scheduleFollowUp({ messageId: first.id, accountId: 'account-a', scheduleId: 'schedule-a', dueAt: 1_000 })
    const followB = await core.scheduleFollowUp({ messageId: second.id, accountId: 'account-b', scheduleId: 'schedule-b', dueAt: 2_000 })
    const cancelled = await core.cancelFollowUpsForAddress('ADA@example.test', 'reply')
    expect(cancelled.map(item => item.id).sort()).toEqual([followA.id, followB.id].sort())
    expect(core.listFollowUps({ state: 'scheduled' })).toHaveLength(0)
    await expect(core.cancelFollowUpsForAddress('ada@example.test', '')).rejects.toThrow('reason')
    await expect(core.cancelFollowUp('missing', 'reply')).resolves.toBeUndefined()

    const third = await core.draftMessage({ contactId: contact.id, subject: 'Role C', body: 'Hello' })
    const followC = await core.scheduleFollowUp({ messageId: third.id, accountId: 'account-c', scheduleId: 'schedule-c', dueAt: 3_000 })
    await expect(core.cancelFollowUp(followC.id, '')).rejects.toThrow('reason')
    await core.suppress('ada@example.test', 'opted out')
    expect(core.getFollowUp(followC.id)).toMatchObject({ state: 'cancelled', reason: 'suppressed' })
    expect(await core.markFollowUp(followC.id, 'sent')).toMatchObject({ state: 'cancelled' })
    await expect(core.scheduleFollowUp({ messageId: third.id, accountId: 'account-c', scheduleId: 'schedule-d', dueAt: 4_000 }))
      .rejects.toThrow('suppressed')
  })

  it('validates follow-up inputs and terminal state updates', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
    const draft = await core.draftMessage({ contactId: contact.id, subject: 'Role', body: 'Hello' })
    await expect(core.scheduleFollowUp({ messageId: 'missing', accountId: 'a', scheduleId: 's', dueAt: 1 })).rejects.toThrow('unknown message')
    await expect(core.scheduleFollowUp({ messageId: draft.id, accountId: ' ', scheduleId: 's', dueAt: 1 })).rejects.toThrow('account id')
    await expect(core.scheduleFollowUp({ messageId: draft.id, accountId: 'a', scheduleId: ' ', dueAt: 1 })).rejects.toThrow('Schedule identity')
    await core.markQueued(draft.id, 'action-1')
    await expect(core.scheduleFollowUp({ messageId: draft.id, accountId: 'a', scheduleId: 's', dueAt: 1 })).rejects.toThrow('not a draft')
    const one = await core.draftMessage({ contactId: contact.id, subject: 'One', body: 'Hello' })
    const followUp = await core.scheduleFollowUp({ messageId: one.id, accountId: 'a', scheduleId: 's-1', dueAt: 1 })
    expect(await core.markFollowUp(followUp.id, 'unknown', 'lost reply')).toMatchObject({ state: 'unknown', error: 'lost reply' })
    expect(await core.markFollowUp(followUp.id, 'sent')).toMatchObject({ state: 'unknown' })
    await expect(core.markFollowUp('missing', 'sent')).rejects.toThrow('unknown follow-up')
  })
})

describe('inbound polling cursors', () => {
  it('persists cursor and dedupe window across restart and bounds validation', async () => {
    const pool = new MemoryMediaPool()
    await once(pool, async (core) => {
      expect(() => core.inboundCursor(' ')).toThrow('account id')
      expect(core.inboundCursor('account-1')).toBeUndefined()
      await expect(core.recordInboundCursor('account-1', ' ', [])).rejects.toThrow('non-empty')
      await expect(core.recordInboundCursor('', undefined, [])).rejects.toThrow('account id')
      const first = await core.recordInboundCursor('account-1', 'cursor-1', ['m-1', 'm-2', 'm-1', ' '])
      expect(first).toMatchObject({ accountId: 'account-1', cursor: 'cursor-1', seenMessageIds: ['m-1', 'm-2'] })
    })
    await once(pool, async (core) => {
      expect(core.inboundCursor('account-1')).toMatchObject({ cursor: 'cursor-1', seenMessageIds: ['m-1', 'm-2'] })
      const next = await core.recordInboundCursor('account-1', undefined, ['m-2', 'm-3'])
      expect(next.cursor).toBeUndefined()
      expect(next.seenMessageIds).toEqual(['m-1', 'm-2', 'm-3'])
    })
  })

  it('caps the retained dedupe window at 500 message ids', async () => {
    const { core, close } = await open()
    cleanups.push(close)
    const ids = Array.from({ length: 510 }, (_, index) => `m-${String(index)}`)
    const saved = await core.recordInboundCursor('account-1', 'next', ids)
    expect(saved.seenMessageIds).toHaveLength(500)
    expect(saved.seenMessageIds[0]).toBe('m-10')
  })
})

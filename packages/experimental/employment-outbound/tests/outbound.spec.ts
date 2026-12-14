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

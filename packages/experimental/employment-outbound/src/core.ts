/** Outbound contacts, suppressions, message drafts and thread links over one domain. @module */
import { createHash } from 'node:crypto'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {
  OutboundContact, OutboundContactInput, OutboundMessage, OutboundMessageInput, OutboundSuppression,
  OutboundThread, OutboundThreadInput,
} from './domain.ts'
import type { OutboundSendReceipt } from './provider.ts'
import { outboundDomain } from './domain.ts'

export type {
  OutboundContact, OutboundContactInput, OutboundMessage, OutboundMessageInput, OutboundMessageStatus,
  OutboundSuppression, OutboundThread, OutboundThreadInput,
} from './domain.ts'

/**
 * Normalize an address for suppression and identity matching.
 * @param address - email address to normalize.
 * @returns trimmed, lower-case address.
 */
export function normalizeAddress(address: string): string {
  const value = address.trim().toLowerCase()
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value)) throw new Error(`invalid email address: ${address}`)
  return value
}

/**
 * Own durable outbound state over one open domain.
 *
 * Drafting never sends. A suppressed address cannot receive a draft, and a sent
 * message is immutable.
 */
export class OutboundCore {
  private sequence = 0
  private writes: Promise<unknown> = Promise.resolve()

  /** @param domain - the open `employment_outbound` domain. */
  constructor(private readonly domain: Domain<typeof outboundDomain>) {}

  /** Serialize read-then-write operations. */
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const task = this.writes.then(work, work)
    this.writes = task.then(() => undefined, () => undefined)
    return task
  }

  /**
   * Save or update one contact by normalized address.
   * @param input - name, address, source and optional company/role/remit.
   * @returns the durable contact.
   */
  saveContact(input: OutboundContactInput): Promise<OutboundContact> {
    return this.serialize(async () => {
      const address = normalizeAddress(input.address)
      if (input.name.trim() === '' || input.source.trim() === '') throw new Error('contact requires a name and source')
      const existing = this.contactFor(address)
      const now = Date.now()
      const contact: OutboundContact = {
        id: existing?.id ?? `contact-${String(now)}-${String(++this.sequence)}`,
        name: input.name.trim(),
        address,
        ...input.companyId === undefined ? {} : { companyId: input.companyId },
        ...input.roleId === undefined ? {} : { roleId: input.roleId },
        source: input.source,
        ...input.remit === undefined ? {} : { remit: input.remit },
        ...input.relationship === undefined ? {} : { relationship: input.relationship },
        suppressed: this.isSuppressed(address),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await this.domain.table('contacts').put(address, contact)
      return contact
    })
  }

  /**
   * Read a contact by normalized address.
   * @param address - email address.
   * @returns the contact, or undefined.
   */
  contactFor(address: string): OutboundContact | undefined {
    try {
      return this.domain.table('contacts').get(normalizeAddress(address))
    } catch (_invalidAddress) {
      return undefined
    }
  }

  /**
   * List contacts, newest first.
   * @returns all contacts.
   */
  listContacts(): OutboundContact[] {
    return [...this.domain.table('contacts').entries()].map(([, contact]) => contact)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Suppress one address and close any open threads with it.
   * @param address - email address.
   * @param reason - why the address must not receive outreach.
   * @returns the durable suppression.
   */
  suppress(address: string, reason: string): Promise<OutboundSuppression> {
    return this.serialize(async () => {
      const normalized = normalizeAddress(address)
      if (reason.trim() === '') throw new Error('suppression requires a reason')
      const suppression: OutboundSuppression = { address: normalized, reason, at: Date.now() }
      await this.domain.table('suppressions').put(normalized, suppression)
      const contact = this.contactFor(normalized)
      if (contact !== undefined) {
        await this.domain.table('contacts').put(normalized, { ...contact, suppressed: true, updatedAt: suppression.at })
        for (const thread of this.listThreads()) {
          if (thread.contactId === contact.id && thread.status === 'open') {
            await this.domain.table('threads').put(thread.id, { ...thread, status: 'suppressed', updatedAt: suppression.at })
          }
        }
      }
      return suppression
    })
  }

  /**
   * Whether an address is suppressed.
   * @param address - email address.
   * @returns true when a suppression record exists.
   */
  isSuppressed(address: string): boolean {
    return this.domain.table('suppressions').get(normalizeAddress(address)) !== undefined
  }

  /**
   * Create a message draft for a contact.
   * @param input - contact, subject, body and optional role/company/thread.
   * @returns the durable draft.
   * @throws when the contact is missing or suppressed.
   */
  draftMessage(input: OutboundMessageInput): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const contact = [...this.domain.table('contacts').entries()].map(([, value]) => value)
        .find(candidate => candidate.id === input.contactId)
      if (contact === undefined) throw new Error(`unknown contact ${input.contactId}`)
      if (contact.suppressed || this.isSuppressed(contact.address)) throw new Error(`contact ${contact.address} is suppressed`)
      if (input.subject.trim() === '' || input.body.trim() === '') throw new Error('message requires a subject and body')
      if (input.threadId !== undefined && this.getThread(input.threadId) === undefined) throw new Error(`unknown thread ${input.threadId}`)
      const now = Date.now()
      const body = input.body.trim()
      const message: OutboundMessage = {
        id: `message-${String(now)}-${String(++this.sequence)}`,
        contactId: contact.id,
        ...input.threadId === undefined ? {} : { threadId: input.threadId },
        ...input.companyId === undefined ? {} : { companyId: input.companyId },
        ...input.roleId === undefined ? {} : { roleId: input.roleId },
        subject: input.subject.trim(),
        body,
        bodySha256: createHash('sha256').update(body).digest('hex'),
        revision: 1,
        status: 'draft',
        createdAt: now,
        updatedAt: now,
      }
      await this.domain.table('messages').put(message.id, message)
      return message
    })
  }

  /**
   * Update a draft, incrementing its revision.
   * @param id - message identity.
   * @param subject - new subject.
   * @param body - new body.
   * @returns the durable message.
   * @throws when the message is missing, sent or its contact is suppressed.
   */
  updateMessage(id: string, subject: string, body: string): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const previous = this.getMessage(id)
      if (previous === undefined) throw new Error(`unknown message ${id}`)
      if (previous.status !== 'draft') throw new Error(`message ${id} is ${previous.status}, not a draft`)
      const contact = [...this.domain.table('contacts').entries()].map(([, value]) => value)
        .find(candidate => candidate.id === previous.contactId)
      if (contact === undefined || contact.suppressed) throw new Error(`message ${id} contact is missing or suppressed`)
      if (subject.trim() === '' || body.trim() === '') throw new Error('message requires a subject and body')
      const value = body.trim()
      const updated: OutboundMessage = {
        ...previous, subject: subject.trim(), body: value,
        bodySha256: createHash('sha256').update(value).digest('hex'),
        revision: previous.revision + 1, updatedAt: Date.now(),
      }
      await this.domain.table('messages').put(id, updated)
      return updated
    })
  }

  /**
   * Find a message by provider identity.
   * @param providerMessageId - provider message identity.
   * @returns the matching message, or undefined.
   */
  messageForProvider(providerMessageId: string): OutboundMessage | undefined {
    return [...this.domain.table('messages').entries()].map(([, message]) => message)
      .find(message => message.providerMessageId === providerMessageId)
  }

  /**
   * Mark a draft sent with provider acceptance evidence.
   * @param id - message identity.
   * @param receipt - provider message and optional thread identities.
   * @returns the durable sent message.
   * @throws when the message is missing or not a draft.
   */
  markSent(id: string, receipt: OutboundSendReceipt): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const message = this.getMessage(id)
      if (message === undefined) throw new Error(`unknown message ${id}`)
      const updated: OutboundMessage = {
        ...message, status: 'sent', providerMessageId: receipt.providerMessageId,
        ...receipt.providerThreadId === undefined ? {} : { providerThreadId: receipt.providerThreadId },
        sentAt: receipt.acceptedAt, updatedAt: Date.now(),
      }
      await this.domain.table('messages').put(id, updated)
      return updated
    })
  }

  /**
   * Record the action identity and queued state before provider dispatch.
   * @param id - message identity.
   * @param actionId - Employment action identity.
   * @returns the durable queued message.
   */
  markQueued(id: string, actionId: string): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const message = this.getMessage(id)
      if (message === undefined) throw new Error(`unknown message ${id}`)
      const updated: OutboundMessage = { ...message, status: 'queued', actionId, updatedAt: Date.now() }
      await this.domain.table('messages').put(id, updated)
      return updated
    })
  }

  /**
   * Mark an uncertain send without provider acceptance.
   * @param id - message identity.
   * @returns the durable message.
   */
  markSendUnknown(id: string): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const message = this.getMessage(id)
      if (message === undefined) throw new Error(`unknown message ${id}`)
      const updated: OutboundMessage = { ...message, status: 'unknown', updatedAt: Date.now() }
      await this.domain.table('messages').put(id, updated)
      return updated
    })
  }

  /**
   * Mark a hand-accepted send failed after provider reconciliation.
   * @param id - message identity.
   * @param error - why the provider did not accept it.
   * @returns the durable failed message.
   */
  markFailed(id: string, error: string): Promise<OutboundMessage> {
    return this.serialize(async () => {
      const message = this.getMessage(id)
      if (message === undefined) throw new Error(`unknown message ${id}`)
      const updated: OutboundMessage = { ...message, status: 'failed', error, updatedAt: Date.now() }
      await this.domain.table('messages').put(id, updated)
      return updated
    })
  }

  /**
   * Record a provider reply on the linked thread.
   * @param providerThreadId - provider thread identity.
   * @param at - reply time.
   * @param text - optional reply text.
   * @returns the updated thread, or undefined when unknown.
   */
  async recordReply(providerThreadId: string, at: number, text?: string): Promise<OutboundThread | undefined> {
    return this.serialize(async () => {
      const thread = [...this.domain.table('threads').entries()].map(([, value]) => value)
        .find(candidate => candidate.providerThreadId === providerThreadId)
      if (thread === undefined) return undefined
      const updated: OutboundThread = { ...thread, lastMessageAt: at, lastReplyAt: at,
        ...text === undefined ? {} : { lastReplyText: text }, updatedAt: Math.max(Date.now(), thread.updatedAt + 1) }
      await this.domain.table('threads').put(thread.id, updated)
      return updated
    })
  }

  /**
   * Read one message.
   * @param id - message identity.
   * @returns the message, or undefined.
   */
  getMessage(id: string): OutboundMessage | undefined {
    return this.domain.table('messages').get(id)
  }

  /**
   * List messages, newest first.
   * @param contactId - optional exact contact filter.
   * @returns matching messages.
   */
  listMessages(contactId?: string): OutboundMessage[] {
    return [...this.domain.table('messages').entries()].map(([, message]) => message)
      .filter(message => contactId === undefined || message.contactId === contactId)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Link a provider thread to a contact.
   * @param input - contact, provider thread identity and optional subject.
   * @returns the durable thread.
   */
  linkThread(input: OutboundThreadInput): Promise<OutboundThread> {
    return this.serialize(async () => {
      const contact = [...this.domain.table('contacts').entries()].map(([, value]) => value)
        .find(candidate => candidate.id === input.contactId)
      if (contact === undefined) throw new Error(`unknown contact ${input.contactId}`)
      if (contact.suppressed) throw new Error(`contact ${contact.address} is suppressed`)
      const now = Date.now()
      const existing = [...this.domain.table('threads').entries()].map(([, value]) => value)
        .find(thread => thread.providerThreadId === input.providerThreadId)
      const thread: OutboundThread = {
        id: existing?.id ?? `thread-${String(now)}-${String(++this.sequence)}`,
        contactId: contact.id,
        providerThreadId: input.providerThreadId,
        ...input.subject === undefined ? {} : { subject: input.subject },
        lastMessageAt: now,
        status: 'open',
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      }
      await this.domain.table('threads').put(thread.id, thread)
      return thread
    })
  }

  /**
   * Read one thread.
   * @param id - thread identity.
   * @returns the thread, or undefined.
   */
  getThread(id: string): OutboundThread | undefined {
    return this.domain.table('threads').get(id)
  }

  /**
   * List threads, newest first.
   * @returns all threads.
   */
  listThreads(): OutboundThread[] {
    return [...this.domain.table('threads').entries()].map(([, thread]) => thread)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * List suppressions, newest first.
   * @returns all suppression records.
   */
  listSuppressions(): OutboundSuppression[] {
    return [...this.domain.table('suppressions').entries()].map(([, value]) => value)
      .sort((left, right) => right.at - left.at)
  }
}

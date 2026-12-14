/** Outbound domain types: contacts, messages, threads and suppressions. @module */

/** One outreach contact with the evidence used to address them. */
export type OutboundContact = {
  readonly id: string
  readonly name: string
  /** Normalized lower-case address. */
  readonly address: string
  readonly companyId?: string | undefined
  readonly roleId?: string | undefined
  readonly source: string
  readonly remit?: string | undefined
  readonly relationship?: string | undefined
  readonly suppressed: boolean
  readonly createdAt: number
  readonly updatedAt: number
}

/** Contact fields supplied by a run. */
export interface OutboundContactInput {
  readonly name: string
  readonly address: string
  readonly companyId?: string
  readonly roleId?: string
  readonly source: string
  readonly remit?: string
  readonly relationship?: string
}

/** Lifecycle of one outreach message. */
export type OutboundMessageStatus = 'draft' | 'queued' | 'sent' | 'failed' | 'unknown' | 'suppressed'

/** One drafted or observed message, versioned by revision. */
export type OutboundMessage = {
  readonly id: string
  readonly contactId: string
  readonly threadId?: string | undefined
  readonly companyId?: string | undefined
  readonly roleId?: string | undefined
  readonly subject: string
  readonly body: string
  readonly bodySha256: string
  readonly revision: number
  readonly status: OutboundMessageStatus
  /** Employment action identity while dispatch is in doubt. */
  readonly actionId?: string | undefined
  readonly providerMessageId?: string | undefined
  readonly providerThreadId?: string | undefined
  readonly sentAt?: number | undefined
  readonly error?: string | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

/** Message fields supplied by a run. */
export interface OutboundMessageInput {
  readonly contactId: string
  readonly threadId?: string
  readonly companyId?: string
  readonly roleId?: string
  readonly subject: string
  readonly body: string
}

/** One thread linking a contact and provider conversation. */
export type OutboundThread = {
  readonly id: string
  readonly contactId: string
  readonly providerThreadId: string
  readonly subject?: string | undefined
  readonly lastMessageAt: number
  readonly lastReplyAt?: number | undefined
  readonly lastReplyText?: string | undefined
  readonly status: 'open' | 'closed' | 'suppressed'
  readonly createdAt: number
  readonly updatedAt: number
}

/** Thread fields supplied by a run. */
export interface OutboundThreadInput {
  readonly contactId: string
  readonly providerThreadId: string
  readonly subject?: string
}

/** One suppressed address and why. */
export type OutboundSuppression = {
  readonly address: string
  readonly reason: string
  readonly at: number
}

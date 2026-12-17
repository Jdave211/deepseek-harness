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

/** Rule or versioned model-judge outcome for one inbound reply. */
export type OutboundReplyOutcome = 'interested' | 'not_interested' | 'opt_out' | 'out_of_office' | 'unclassified'

/** Recorded evidence for a reply classification; reply bodies stay in their bounded hash form. */
export interface OutboundReplyEvidence {
  readonly source: 'rules' | 'judge'
  /** Deterministic rule key that matched, when the rule classifier decided. */
  readonly rule?: string | undefined
  /** Bounded matched phrase or judge explanation. */
  readonly quote: string
  /** SHA-256 of the normalized reply text classified. */
  readonly textSha256: string
}

/** One durable reply classification with rule and optional judge versions. */
export interface OutboundReplyClassification {
  readonly id: string
  readonly threadId: string
  readonly contactId: string
  readonly providerThreadId: string
  readonly outcome: OutboundReplyOutcome
  /** Rule engine version always recorded beside an optional judge. */
  readonly ruleVersion: string
  /** Versioned model judge identity and rubric when that optional classifier decided. */
  readonly judge?: {
    readonly id: string
    readonly version: string
    readonly rubricVersion: number
  } | undefined
  readonly evidence: OutboundReplyEvidence
  readonly replyAt: number
  readonly createdAt: number
}

/** Lifecycle of a scheduled outbound follow-up message. */
export type OutboundFollowUpState = 'scheduled' | 'cancelled' | 'sent' | 'failed' | 'unknown'

/** One durable follow-up queued through DSH Schedule for a drafted message. */
export interface OutboundFollowUp {
  readonly id: string
  readonly messageId: string
  readonly contactId: string
  /** Normalized contact address, used to cancel across campaigns. */
  readonly address: string
  readonly threadId?: string | undefined
  readonly accountId: string
  readonly scheduleId: string
  readonly dueAt: number
  readonly state: OutboundFollowUpState
  readonly reason?: string | undefined
  readonly error?: string | undefined
  readonly createdAt: number
  readonly updatedAt: number
}

/** Durable bounded inbound polling cursor and dedupe window for one mail account. */
export interface OutboundInboundCursor {
  readonly accountId: string
  /** Opaque provider cursor for the next page; absent when the page has no successor. */
  readonly cursor?: string | undefined
  /** Recently observed provider message ids retained for restart-safe deduplication. */
  readonly seenMessageIds: readonly string[]
  readonly updatedAt: number
}

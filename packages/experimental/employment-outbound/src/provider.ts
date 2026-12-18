/** Narrow provider seam for outbound delivery and reconciliation. @module */

/** One message handed to a provider adapter. */
export interface OutboundSendRequest {
  readonly actionId: string
  readonly messageId: string
  /** Connected provider account selected for this send. */
  readonly accountId?: string | undefined
  readonly address: string
  readonly subject: string
  readonly body: string
}

/** Provider acceptance evidence. */
export interface OutboundSendReceipt {
  readonly providerMessageId: string
  readonly providerThreadId?: string
  readonly acceptedAt: number
}

/** Provider lookup result used for reconciliation. */
export interface OutboundProviderLookup {
  readonly accepted: boolean
  readonly providerMessageId: string
  /** Recipient the provider matched, used to verify the local message. */
  readonly recipient: string
  /** Body hash the provider matched, used to verify the local message. */
  readonly bodySha256: string
  readonly providerThreadId?: string
  readonly replyAt?: number
  readonly replyText?: string
}

/** A message transport adapter behind the outbound action ledger. */
export interface OutboundProvider {
  /** @param request - exact message and action identity. @returns acceptance evidence. */
  send(request: OutboundSendRequest): Promise<OutboundSendReceipt>
  /** @param providerMessageId - provider identity. @returns current acceptance and optional reply. */
  lookup(providerMessageId: string): Promise<OutboundProviderLookup>
  /**
   * Find a previously sent message when its provider identity was lost.
   * @param request - local action, recipient and body binding.
   * @returns acceptance evidence, or undefined when the provider has no match.
   */
  lookupAction?(request: {
    readonly actionId: string
    readonly recipient: string
    readonly subject: string
    readonly bodySha256: string
  }): Promise<OutboundProviderLookup | undefined>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Optional outbound provider adapter mounted by a connector deployment. */
    outboundProvider?: OutboundProvider
  }
}

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import type { OutboundProvider } from './provider.ts'

/**
 * Reconcile messages whose local state and Employment action diverged.
 *
 * A terminal message settles a dispatched or unknown action without provider
 * access. A queued or unknown message asks the provider adapter for acceptance
 * by action binding, then writes the terminal message state.
 * @param ctx - Host services carrying the outbound store, actions and optional provider.
 * @returns the number of messages repaired.
 */
export async function recoverOutbound(ctx: Context): Promise<number> {
  const provider: OutboundProvider | undefined = ctx.get('outboundProvider')
  const core = ctx.outboundStore.core
  const actions = ctx.employmentActions.core
  let repaired = 0
  for (const message of core.listMessages()) {
    try {
      if (message.actionId === undefined) continue
      if (message.status === 'draft' || message.status === 'suppressed') continue
      const actionId = brandString<ActionId>(message.actionId)
      const intent = actions.getIntent(actionId)
      if (intent === undefined) continue
      const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
      if (contact === undefined) continue
      const settle = async (outcome: 'confirmed' | 'failed', providerId?: string): Promise<void> => {
        if (intent.state === 'unknown') {
          await actions.reconcile({ actionId, outcome, ...providerId === undefined ? {} : { providerId } })
        } else if (intent.state === 'dispatched' && intent.leaseOwner !== undefined) {
          await actions.settle({ actionId, owner: intent.leaseOwner, fencingToken: intent.fencingToken, outcome,
            ...providerId === undefined ? {} : { providerId } })
        }
      }
      if (message.status === 'sent' || message.status === 'failed') {
        if (intent.state === 'unknown' || intent.state === 'dispatched') {
          await settle(message.status === 'sent' ? 'confirmed' : 'failed', message.providerMessageId)
          repaired += 1
        }
        continue
      }
      if (intent.state === 'confirmed') {
        if (intent.providerId === undefined) continue
        await core.markSent(message.id, { providerMessageId: intent.providerId, acceptedAt: Date.now() })
        repaired += 1
        continue
      }
      if (intent.state === 'failed') {
        await core.markFailed(message.id, intent.error ?? 'outbound action failed')
        repaired += 1
        continue
      }
      if (provider?.lookupAction === undefined) continue
      const lookup = await provider.lookupAction({ actionId, recipient: contact.address,
        subject: message.subject, bodySha256: message.bodySha256 })
      if (lookup === undefined) continue
      if (lookup.recipient !== contact.address || lookup.bodySha256 !== message.bodySha256) continue
      if (lookup.accepted) {
        await settle('confirmed', lookup.providerMessageId)
        await core.markSent(message.id, { providerMessageId: lookup.providerMessageId,
          ...lookup.providerThreadId === undefined ? {} : { providerThreadId: lookup.providerThreadId }, acceptedAt: Date.now() })
      } else {
        await settle('failed')
        await core.markFailed(message.id, 'provider did not accept the message')
      }
      repaired += 1
    } catch (error) {
      ctx.logger.warn(`employment-outbound: recovery for message ${message.id} failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  return repaired
}

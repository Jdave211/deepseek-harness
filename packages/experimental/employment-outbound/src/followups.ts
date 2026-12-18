/** Follow-up Schedule tasks, reply classification actions and cross-campaign suppression. @module */
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/src/types.ts'
import type {} from '@deepseek-ai/dsh-schedule'
import type { OutboundCore } from './core.ts'
import type { OutboundFollowUp, OutboundReplyClassification, OutboundSuppression, OutboundThread } from './types.ts'
import { classifyReply } from './reply.ts'

/** Schedule task title used for one queued outbound follow-up. */
export const OUTBOUND_FOLLOWUP_TITLE = 'Outbound follow-up'

/**
 * Build the model-facing wakeup instruction for one scheduled follow-up.
 * @param messageId - drafted follow-up message identity.
 * @returns instruction that dispatches only after reply/opt-out checks.
 */
export function outboundFollowUpPrompt(messageId: string): string {
  return `Employment Outbound follow-up wakeup. Call outbound_followup with operation {op: "dispatch", messageId: ${JSON.stringify(messageId)}} to send the queued follow-up only if no reply or opt-out was recorded. Do not compose or send any other message.`
}

/** Best-effort removal of a Schedule task; cancellation remains durable in the outbound domain. */
async function deleteScheduleTask(ctx: Context, scheduleId: string): Promise<void> {
  const schedule = ctx.get('schedule')
  if (schedule === undefined) return
  try { await schedule.edit({ id: brandString<ScheduleId>(scheduleId), action: 'delete' }) }
  catch (error) {
    ctx.logger.warn(`employment-outbound: could not delete follow-up schedule ${scheduleId}: ${error instanceof Error ? error.message : String(error)}`)
  }
}

/**
 * Cancel one follow-up and delete its queued Schedule task before dispatch.
 * @param ctx - Host context carrying optional Schedule.
 * @param core - durable outbound core.
 * @param id - follow-up identity.
 * @param reason - why dispatch must not happen.
 * @returns the updated follow-up, or undefined when missing.
 */
export async function cancelOutboundFollowUp(
  ctx: Context, core: OutboundCore, id: string, reason: string,
): Promise<OutboundFollowUp | undefined> {
  const before = core.getFollowUp(id)
  const updated = await core.cancelFollowUp(id, reason)
  if (updated !== undefined && before?.state === 'scheduled') await deleteScheduleTask(ctx, updated.scheduleId)
  return updated
}

/**
 * Cancel every scheduled follow-up for an address across campaigns and remove their Schedule tasks.
 * @param ctx - Host context carrying optional Schedule.
 * @param core - durable outbound core.
 * @param address - recipient email address.
 * @param reason - why dispatch must not happen.
 * @returns updated cancelled follow-ups.
 */
export async function cancelOutboundFollowUpsForAddress(
  ctx: Context, core: OutboundCore, address: string, reason: string,
): Promise<OutboundFollowUp[]> {
  const cancelled = await core.cancelFollowUpsForAddress(address, reason)
  for (const followUp of cancelled) await deleteScheduleTask(ctx, followUp.scheduleId)
  return cancelled
}

/**
 * Suppress one address globally across campaigns, closing open threads and cancelling queued follow-ups.
 * @param ctx - Host context carrying optional Schedule.
 * @param core - durable outbound core.
 * @param address - email address to suppress.
 * @param reason - why this address must receive no outreach.
 * @returns durable suppression and every follow-up cancelled as a consequence.
 */
export async function suppressOutboundAddress(
  ctx: Context, core: OutboundCore, address: string, reason: string,
): Promise<{ readonly suppression: OutboundSuppression; readonly cancelledFollowUps: readonly OutboundFollowUp[] }> {
  const previouslyScheduled = core.listFollowUps({ address, state: 'scheduled' })
  const suppression = await core.suppress(address, reason)
  for (const followUp of previouslyScheduled) await deleteScheduleTask(ctx, followUp.scheduleId)
  return {
    suppression,
    cancelledFollowUps: core.listFollowUps({ address }).filter(item =>
      previouslyScheduled.some(scheduled => scheduled.id === item.id)),
  }
}

/**
 * Create one DSH Schedule task and persist its follow-up ownership; no provider message is sent.
 * @param ctx - Host context carrying the Schedule service.
 * @param core - durable outbound core.
 * @param input - drafted message, provider account and delay in seconds.
 * @returns the scheduled follow-up record.
 */
export async function createOutboundFollowUp(
  ctx: Context, core: OutboundCore,
  input: { readonly messageId: string; readonly accountId: string; readonly afterSeconds: number },
): Promise<OutboundFollowUp> {
  if (!Number.isInteger(input.afterSeconds) || input.afterSeconds < 1 || input.afterSeconds > 30 * 86_400) {
    throw new Error('follow-up requires afterSeconds between 1 and 2592000')
  }
  const schedule = ctx.get('schedule')
  if (schedule === undefined) throw new Error('follow-up scheduling requires the Schedule service')
  const message = core.getMessage(input.messageId)
  if (message === undefined) throw new Error(`unknown message ${input.messageId}`)
  if (message.status !== 'draft') throw new Error(`message ${input.messageId} is ${message.status}, not a draft`)
  const contact = core.listContacts().find(candidate => candidate.id === message.contactId)
  if (contact === undefined) throw new Error(`unknown contact ${message.contactId}`)
  if (contact.suppressed || core.isSuppressed(contact.address)) throw new Error(`contact ${contact.address} is suppressed`)
  const thread = message.threadId === undefined ? undefined : core.getThread(message.threadId)
  if (thread?.lastReplyAt !== undefined) throw new Error('thread already has a reply; a follow-up cannot be queued')
  if (core.listClassifications({ contactId: contact.id }).length > 0) throw new Error('contact already replied; a follow-up cannot be queued')
  if (core.listFollowUps({ contactId: contact.id }).some(item => item.messageId === message.id && item.state === 'scheduled')) {
    throw new Error(`message ${message.id} already has a scheduled follow-up`)
  }
  const created = await schedule.create({
    title: OUTBOUND_FOLLOWUP_TITLE,
    prompt: outboundFollowUpPrompt(message.id),
    timing: { kind: 'after', after_seconds: input.afterSeconds },
    target: { kind: 'new', create: { agentPreset: 'outbound' } },
  })
  try {
    return await core.scheduleFollowUp({
      messageId: message.id,
      accountId: input.accountId,
      scheduleId: created.id,
      dueAt: Date.now() + input.afterSeconds * 1000,
    })
  } catch (error) {
    await deleteScheduleTask(ctx, created.id)
    throw error
  }
}

/** Result of recording and classifying one inbound reply. */
export interface RecordedOutboundReply {
  readonly thread: OutboundThread
  readonly classification: OutboundReplyClassification
  readonly cancelledFollowUps: readonly OutboundFollowUp[]
}

/**
 * Record one reply, classify it deterministically first, cancel queued follow-ups across campaigns,
 * and suppress opt-outs. No provider write is performed.
 * @param ctx - Host context carrying optional judge, Schedule and logger.
 * @param core - durable outbound core.
 * @param input - provider thread identity, reply text, time and cancellation.
 * @returns updated thread, classification and cancelled follow-ups.
 */
export async function recordOutboundReply(
  ctx: Context, core: OutboundCore,
  input: { readonly providerThreadId: string; readonly text: string; readonly replyAt?: number | undefined; readonly signal: AbortSignal },
): Promise<RecordedOutboundReply> {
  const before = core.listThreads().find(candidate => candidate.providerThreadId === input.providerThreadId)
  if (before === undefined) throw new Error(`unknown thread ${input.providerThreadId}`)
  const contact = core.listContacts().find(candidate => candidate.id === before.contactId)
  if (contact === undefined) throw new Error(`unknown contact ${before.contactId}`)
  const replyAt = input.replyAt ?? Date.now()
  const thread = await core.recordReply(input.providerThreadId, replyAt, input.text)
  if (thread === undefined) throw new Error(`unknown thread ${input.providerThreadId}`)
  const classified = await classifyReply(ctx, input.text, input.signal)
  const classification = await core.recordClassification({
    threadId: thread.id,
    contactId: thread.contactId,
    providerThreadId: input.providerThreadId,
    outcome: classified.outcome,
    ruleVersion: classified.ruleVersion,
    ...classified.judge === undefined ? {} : { judge: classified.judge },
    evidence: classified.evidence,
    replyAt,
  })
  const cancelledFollowUps = await cancelOutboundFollowUpsForAddress(
    ctx, core, contact.address, classified.outcome === 'opt_out' ? 'reply_opt_out' : 'reply',
  )
  if (classified.outcome === 'opt_out') await core.suppress(contact.address, 'reply opt-out')
  return {
    thread: core.getThread(thread.id) ?? thread,
    classification,
    cancelledFollowUps,
  }
}

/**
 * The recurring full-send run: one Host-wide scheduled task kept in step with
 * the Apply automation policy.
 *
 * The policy page stores intent; this runner turns full send into an actual
 * recurring run and removes that run when the policy no longer allows it. The
 * managed task's identity lives in the `employment_automation` domain, so a
 * restart reuses the same task instead of creating a duplicate.
 * @module @deepseek-ai/dsh-employment-automation/src/runner
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import type { Context } from '@deepseek-ai/cordis'
import type { ScheduleTiming } from '@deepseek-ai/dsh-schedule'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/src/types.ts'
import { defineDomain, domainTable, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'
import { emitNotification } from '@deepseek-ai/dsh-employment-notifications/emit'
import type {} from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-employment-actions'
import type { ApplyAutomationSettings } from './automation-settings.ts'

/** Table key of the single managed-run record. */
const RUN_KEY = 'scheduled-run'

/** Task title reserved for the managed run. */
export const SCHEDULED_RUN_TITLE = 'Apply to new roles'

/** Identity of the managed scheduled task and the policy it was built from. */
export interface ScheduledRunRecord {
  readonly scheduleId: string
  readonly signature: string
}

const scheduledRunSchema: z.ZodType<ScheduledRunRecord> = z.object({
  scheduleId: z.string().min(1),
  signature: z.string().min(1),
}).strict()

/** Managed-run ownership: the task this policy controls. */
export const automationDomain = defineDomain({
  name: 'employment_automation',
  version: 1,
  tables: { runner: domainTable<string, ScheduledRunRecord>(scheduledRunSchema) },
})

/**
 * Build the instruction one scheduled full-send run receives.
 * @param settings - current Apply automation policy.
 * @returns the model-facing instruction naming the current limits.
 */
export function scheduledRunPrompt(settings: ApplyAutomationSettings): string {
  // Full send implies every power; the settings page shows them fixed on for it.
  const fullSend = settings.mode === 'full-send'
  const captchaEnabled = fullSend || settings.captcha
  const pricingBasisConfigured = settings.captchaSpendCapUSD > 0
    && settings.captchaPriceSource.trim() !== '' && settings.captchaPriceVersion.trim() !== ''
    && (settings.captchaSolver === 'local' || settings.captchaSolver === 'model' || settings.captchaAttemptPriceUSD > 0)
  let captchaInstruction = 'Do not solve CAPTCHAs.'
  if (captchaEnabled && settings.captchaSolver === 'none') {
    captchaInstruction = 'CAPTCHA solving is disabled because no solver is selected; complete challenges manually or pause for the user.'
  } else if (captchaEnabled && !pricingBasisConfigured) {
    captchaInstruction = 'CAPTCHA solving is disabled until a positive weekly spend cap, per-attempt price and price source/version are configured; complete challenges manually or pause for the user.'
  } else if (captchaEnabled && settings.captchaSolver === 'model') {
    captchaInstruction = `If a page shows a CAPTCHA, inspect it with browser_screenshot and click the checkbox or requested image tiles with browser_click_at, taking a fresh screenshot after each click until it clears. This uses the selected vision model with no paid CAPTCHA key; pause for the user if the model cannot view images or the challenge does not clear. Stay within ${String(settings.captchaBudget)} interactive attempts this week.`
  } else if (captchaEnabled) {
    captchaInstruction = `You may solve a supported CAPTCHA using the configured ${settings.captchaSolver} solver, within ${String(settings.captchaBudget)} attempts and $${String(settings.captchaSpendCapUSD)} estimated spend this week (price $${String(settings.captchaAttemptPriceUSD)} per attempt, ${settings.captchaPriceSource} ${settings.captchaPriceVersion}).`
  }
  const powers = [
    fullSend || settings.accountCreation
      ? 'You may create an account when a site requires one.'
      : 'Do not create accounts.',
    captchaInstruction,
  ].join(' ')
  return [
    `Run one scheduled Apply pass now: find at most ${String(settings.perRun)} roles that match my profile, save each one with apply_jobs, and apply only to roles without an application record, staying within ${String(settings.weeklyCap)} submitted applications this week. The action ledger enforces the weekly and per-run caps and refuses another submission before any page action.`,
    'Apply work needs no permission setup; browser actions and account creation are already authorized. If web search is unavailable or challenged, fetch employer career pages directly with web_fetch or open them, job boards, or a search-results page such as https://html.duckduckgo.com/html/?q=... with browser_navigate and read them with browser_snapshot; if a source stays unavailable, ask the user for target employers or posting URLs with ask_user_question instead of ending the pass.',
    'Start with memory_context(task=apply). If confirmed candidate facts are missing or insufficient to choose a role class, ask the smallest set of questions with ask_user_question, then persist each user answer with memory_fact record_answer using the answer callId and a verbatim quote. Record facts quoted from a user-supplied resume with memory_fact record_document; do not invent candidate facts and do not promote model guesses. If no resume is imported, ask the user to attach it or record the blocker instead of applying.',
    'For each shortlisted role save the exact role with memory_role using the captured JD text, save the posting with apply_jobs passing jd.text so the host computes the JD hash, record the tenant account state with apply_account, write the evidence-bound role fit with apply_fit, and use resume_import and resume_tailor to stage and tailor a verified PDF. Open the application with apply_browser, upload the tailored artifact with apply_browser, answer required questions from apply_answers, and save the current form snapshot with apply_draft before submitting with apply_submit.',
    'Submit only the current draft through apply_submit. If a submission outcome is unknown, do not retry it: use apply_submit with op reconcile, or apply_browser op reconcile to read the Main journal, and settle it before any new attempt. Remove receiptSelector when the portal has no stable confirmation element; the host detects common confirmation text from the page.',
    'Record the confirmed submission outcome only from portal or email receipt evidence; mark the application submitted only when receipt text exists. If a required answer is not in the bank, ask the user the smallest set with ask_user_question first, save each answer with apply_answers and continue; if the user cannot answer now, save the draft as blocked with the exact unanswered question in its blocker text and continue with the next role.',
    'Skip any posting that already has an application record, and do not submit again when the action ledger refuses a cap. Read apply_submit checkpoints when a task reports a blocker, and call apply_submit recover after a restart if an action was left in doubt.',
    powers,
    'Do not sign contracts, accept offers, make payments, or guess legal answers.',
  ].join(' ')
}

/**
 * Build the recurrence published for one policy.
 * @param settings - current Apply automation policy.
 * @returns the fixed-interval schedule timing.
 */
export function scheduledRunTiming(settings: ApplyAutomationSettings): ScheduleTiming {
  return { kind: 'every', every_seconds: Math.round(settings.cadenceDays * 86_400) }
}

/** Everything the managed task depends on; a change rewrites the existing task. */
function signatureOf(settings: ApplyAutomationSettings): string {
  return JSON.stringify([scheduledRunPrompt(settings), scheduledRunTiming(settings)])
}

/**
 * Create, update or remove the managed recurring task for one policy.
 *
 * Full send creates the task once and rewrites it when a limit changes. Any
 * other mode deletes the task this domain owns; a task a user created and
 * renamed is never touched.
 * @param ctx - Host context carrying `schedule`.
 * @param domain - the open `employment_automation` domain.
 * @param settings - current Apply automation policy.
 */
export async function reconcileScheduledRun(
  ctx: Context,
  domain: Domain<typeof automationDomain>,
  settings: ApplyAutomationSettings,
): Promise<void> {
  const table = domain.table('runner')
  const state = table.get(RUN_KEY)
  if (settings.mode !== 'full-send') {
    if (state === undefined) return
    await ctx.schedule.edit({ id: brandString<ScheduleId>(state.scheduleId), action: 'delete' })
    await table.delete(RUN_KEY)
    return
  }
  const signature = signatureOf(settings)
  const timing = scheduledRunTiming(settings)
  const prompt = scheduledRunPrompt(settings)
  if (state !== undefined) {
    const existing = (await ctx.schedule.list({ limit: 500 })).items.find(item => item.id === state.scheduleId)
    if (existing !== undefined) {
      if (state.signature === signature) return
      await ctx.schedule.edit({
        id: existing.id, action: 'update',
        patch: { title: SCHEDULED_RUN_TITLE, prompt, timing, active: true },
      })
      await table.put(RUN_KEY, { scheduleId: existing.id, signature })
      return
    }
  }
  const created = await ctx.schedule.create({
    title: SCHEDULED_RUN_TITLE,
    prompt,
    timing,
    target: { kind: 'new', create: { agentPreset: 'apply' } },
  })
  await table.put(RUN_KEY, { scheduleId: created.id, signature })
}

/**
 * Emit one notification for the latest durable delivery of the managed scheduled run.
 * The dedupe key includes the delivery message identity, so a restart or a
 * repeated schedule change never produces a second notification for one run.
 * @param ctx - Host context carrying `schedule` and optional notification service.
 * @param domain - the open `employment_automation` domain.
 */
export async function observeScheduledRunOutcome(
  ctx: Context,
  domain: Domain<typeof automationDomain>,
): Promise<void> {
  const state = domain.table('runner').get(RUN_KEY)
  if (state === undefined) return
  const listed = await ctx.schedule.list({ limit: 500 })
  const task = listed.items.find(item => item.id === state.scheduleId)
  const delivery = task?.lastDelivery
  if (task === undefined || delivery === undefined) return
  const deepLink = {
    sessionId: delivery.targetSessionId,
    taskId: task.id,
    recordKind: 'schedule_task' as const,
    recordId: task.id,
  }
  await emitNotification(ctx, {
    kind: 'scheduled_run_delivered',
    severity: 'info',
    dedupeKey: `automation:scheduled-run-delivered:${task.id}:${delivery.messageId}`,
    deepLink,
  })
  const actions = ctx.get('employmentActions')?.core
  const blocked = actions?.blockedCheckpoints().some(checkpoint =>
    checkpoint.taskId === delivery.targetSessionId || checkpoint.taskId === `session:${delivery.targetSessionId}`) ?? false
  const session = ctx.get('sessions')?.get(delivery.targetSessionId)
  const lastTurnEnd = session === undefined ? undefined : (await session.readEvents()).findLast(event => event.type === 'turn/end')
  let outcome: { readonly kind: 'scheduled_run_blocked' | 'scheduled_run_completed' | 'scheduled_run_failed'; readonly severity: 'warning' | 'info' | 'error' } | undefined
  if (blocked) {
    outcome = { kind: 'scheduled_run_blocked', severity: 'warning' }
  } else if (lastTurnEnd !== undefined) {
    if (lastTurnEnd.data.reason.kind === 'completed') outcome = { kind: 'scheduled_run_completed', severity: 'info' }
    else if (lastTurnEnd.data.reason.kind === 'blocked') outcome = { kind: 'scheduled_run_blocked', severity: 'warning' }
    else outcome = { kind: 'scheduled_run_failed', severity: 'error' }
  }
  if (outcome === undefined) return
  let outcomeName = 'failed'
  if (outcome.kind === 'scheduled_run_completed') outcomeName = 'completed'
  else if (outcome.kind === 'scheduled_run_blocked') outcomeName = 'blocked'
  await emitNotification(ctx, {
    kind: outcome.kind,
    severity: outcome.severity,
    dedupeKey: `automation:scheduled-run-${outcomeName}:${task.id}:${delivery.messageId}`,
    deepLink,
  })
}

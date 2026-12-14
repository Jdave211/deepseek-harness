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
  const powers = [
    fullSend || settings.accountCreation
      ? 'You may create an account on a site that already has a standing Apply grant.'
      : 'Do not create accounts.',
    fullSend || settings.captcha
      ? `You may solve a supported CAPTCHA using the saved solver key, within ${String(settings.captchaBudget)} attempts this week.`
      : 'Do not solve CAPTCHAs.',
  ].join(' ')
  return [
    `Run one scheduled Apply pass now: find at most ${String(settings.perRun)} roles that match my profile, save each one with apply_jobs, and apply only to roles without an application record, staying within ${String(settings.weeklyCap)} submitted applications over the last seven days.`,
    'Start with memory_context(task=apply). If confirmed candidate facts are missing or insufficient to choose a role class, ask the smallest set of questions with ask_user_question, then persist each user answer with memory_fact record_answer using the answer callId and a verbatim quote. Record facts quoted from a user-supplied resume with memory_fact record_document; do not invent candidate facts and do not promote model guesses. If no resume is imported, ask the user to attach it or record the blocker instead of applying.',
    'For each role, confirm the employer, requisition and application URL, tailor the resume with resume_tailor, upload that artifact, open the application through apply_browser, answer required questions from apply_answers, and submit without waiting for my approval.',
    'Record the employer, role, requisition, origin, URL, resume artifact and hash, the answers used, and the portal or email receipt with apply_record; submission also requires the tailored resume, and the tools refuse a record past the caps.',
    'If a required answer is not in the bank, add the question to that record\'s unanswered list, set the record to paused, and continue with the next role.',
    'Skip any posting that already has an application record instead of applying twice.',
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

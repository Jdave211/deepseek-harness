/** Apply automation policy: autonomy, full-send powers and run limits. @module */
import type { Context, Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
// Type-only: the Loader's `loader/volatile-update` event merge.
import type {} from '@deepseek-ai/cordis-plugin-loader'
import type { ApplyAutomationMode, ApplyAutomationSettings, CaptchaSolverChoice } from './automation-settings.ts'
import type {} from './policy.ts'
import { automationDomain, observeScheduledRunOutcome, reconcileScheduledRun } from './runner.ts'

export type { ApplyPolicy } from './policy.ts'

export const name = 'employment-automation'

/** The recurring run and its durable ownership need storage and the schedule service. */
export const inject = ['storageDomain', 'schedule']

/**
 * Standing Apply automation policy. The settings page edits these fields in
 * place, so the Host reads each reference again instead of capturing a value.
 */
export interface Config {
  /** Autonomy level: review drafts before external actions, or full send. */
  readonly mode: Volatile<ApplyAutomationMode>
  /** Whether a full-send run may create an account on a granted origin. */
  readonly accountCreation: Volatile<boolean>
  /** Whether a full-send run may spend the saved CAPTCHA budget. */
  readonly captcha: Volatile<boolean>
  /** Days between scheduled runs. */
  readonly cadenceDays: Volatile<number>
  /** Applications attempted per run. */
  readonly perRun: Volatile<number>
  /** Applications allowed in one UTC Monday-to-Sunday week. */
  readonly weeklyCap: Volatile<number>
  /** CAPTCHA attempts allowed in one UTC Monday-to-Sunday week. */
  readonly captchaBudget: Volatile<number>
  /** Selected CAPTCHA solver provider; `none` disables automatic solving. */
  readonly captchaSolver: Volatile<CaptchaSolverChoice>
  /** Weekly CAPTCHA spend cap in USD; 0 disables paid solving. */
  readonly captchaSpendCapUSD: Volatile<number>
  /** Per-attempt solver price in USD. */
  readonly captchaAttemptPriceUSD: Volatile<number>
  /** Source of the per-attempt solver price. */
  readonly captchaPriceSource: Volatile<string>
  /** Version of the per-attempt solver price. */
  readonly captchaPriceVersion: Volatile<string>
}

export const Config = Schema.object({
  mode: Schema.union(['review', 'full-send'] as const).default('review').volatile(),
  accountCreation: Schema.boolean().default(false).volatile(),
  captcha: Schema.boolean().default(false).volatile(),
  cadenceDays: Schema.number().min(1).max(30).default(3).volatile(),
  perRun: Schema.number().min(1).max(10).default(2).volatile(),
  weeklyCap: Schema.number().min(1).max(50).default(6).volatile(),
  captchaBudget: Schema.number().min(0).max(100).default(20).volatile(),
  captchaSolver: Schema.union(['none', 'model', 'twocaptcha', 'local'] as const).default('model').volatile(),
  captchaSpendCapUSD: Schema.number().min(0).max(10_000).default(1).volatile(),
  captchaAttemptPriceUSD: Schema.number().min(0).max(1_000).default(0.003).volatile(),
  captchaPriceSource: Schema.string().max(200).default('2captcha-default').volatile(),
  captchaPriceVersion: Schema.string().max(200).default('2026-12').volatile(),
})

/**
 * Read one policy snapshot from the live configuration references.
 * @param config - validated plugin configuration.
 * @returns the plain policy the runner consumes.
 */
function currentPolicy(config: Config): ApplyAutomationSettings {
  return {
    mode: config.mode.get(),
    accountCreation: config.accountCreation.get(),
    captcha: config.captcha.get(),
    cadenceDays: config.cadenceDays.get(),
    perRun: config.perRun.get(),
    weeklyCap: config.weeklyCap.get(),
    captchaBudget: config.captchaBudget.get(),
    captchaSolver: config.captchaSolver.get(),
    captchaSpendCapUSD: config.captchaSpendCapUSD.get(),
    captchaAttemptPriceUSD: config.captchaAttemptPriceUSD.get(),
    captchaPriceSource: config.captchaPriceSource.get(),
    captchaPriceVersion: config.captchaPriceVersion.get(),
  }
}

/**
 * Keep the recurring full-send run in step with the saved policy.
 *
 * Volatile settings update their references in place without remounting this
 * plugin, so the loader's volatile-update event is what notices a saved change.
 * Each pass reads the live references, writes only when the policy signature
 * differs, and keeps a failure from disturbing the settings page.
 * @param ctx - Host services carrying storage and scheduling.
 * @param config - the live automation policy.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  ctx.effect(() => ctx.provide('applyPolicy', { current: () => currentPolicy(config) }), 'employment-automation: policy service')
  const domain = await ctx.storageDomain.open(automationDomain)
  ctx.effect(() => () => domain.close(), 'employment-automation: domain')
  let passing = false
  const observe = async (): Promise<void> => {
    try {
      await observeScheduledRunOutcome(ctx, domain)
    } catch (error: unknown) {
      ctx.logger.warn('employment-automation: the scheduled Apply run outcome could not be observed', error)
    }
  }
  const pass = async (): Promise<void> => {
    if (passing) return
    passing = true
    try {
      await reconcileScheduledRun(ctx, domain, currentPolicy(config))
      await observe()
    } catch (error: unknown) {
      ctx.logger.warn('employment-automation: the scheduled Apply run could not be reconciled', error)
    } finally {
      passing = false
    }
  }
  // A new-conversation target needs the Session controller; waiting for it keeps
  // a Host that composes the controller later from starting without the run.
  ctx.inject(['sessionController'], () => { void pass() })
  ctx.on('loader/volatile-update', () => { void pass() })
  ctx.on('schedule/changed', () => { void observe() })
  ctx.on('session/event', (_session, event) => { if (event.type === 'turn/end') void observe() })
}

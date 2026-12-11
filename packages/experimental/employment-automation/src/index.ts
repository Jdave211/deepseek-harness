/** Apply automation policy: autonomy, full-send powers and run limits. @module */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { ApplyAutomationSettings } from './automation-settings.ts'

export const name = 'employment-automation'

/** Standing Apply automation policy; the settings page edits these fields. */
export type Config = ApplyAutomationSettings

export const Config = Schema.object({
  mode: Schema.union(['review', 'full-send'] as const).default('review').volatile(),
  accountCreation: Schema.boolean().default(false).volatile(),
  captcha: Schema.boolean().default(false).volatile(),
  cadenceDays: Schema.number().min(1).max(30).default(3).volatile(),
  perRun: Schema.number().min(1).max(10).default(2).volatile(),
  weeklyCap: Schema.number().min(1).max(50).default(6).volatile(),
  captchaBudget: Schema.number().min(0).max(100).default(0).volatile(),
})

/** The settings page owns the visible UI; the Host only declares the policy schema. */
export function apply(_ctx: Context, _config: Config): void {}

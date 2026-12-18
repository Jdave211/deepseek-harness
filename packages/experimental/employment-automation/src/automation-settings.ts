/** Apply automation preferences shared by the Host config schema and the settings page. */

/** How much of an application Apply may complete without asking. */
export type ApplyAutomationMode = 'review' | 'full-send'

/** Configured CAPTCHA solver provider choice. */
export type CaptchaSolverChoice = 'none' | 'model' | 'twocaptcha' | 'local'

/** Standing Apply automation policy configured once in Settings. */
export interface ApplyAutomationSettings {
  /** Autonomy level for the automation runner. */
  mode: ApplyAutomationMode
  /** Whether a full-send run may create accounts on granted origins. */
  accountCreation: boolean
  /** Whether a full-send run may spend the CAPTCHA budget. */
  captcha: boolean
  /** Days between scheduled runs. */
  cadenceDays: number
  /** Applications attempted per run. */
  perRun: number
  /** Applications allowed in one UTC Monday-to-Sunday week. */
  weeklyCap: number
  /** CAPTCHA attempts allowed in one UTC Monday-to-Sunday week. */
  captchaBudget: number
  /** Selected CAPTCHA solver provider; `none` disables automatic solving. */
  captchaSolver: CaptchaSolverChoice
  /** Weekly CAPTCHA spend cap in USD; 0 disables paid solving. */
  captchaSpendCapUSD: number
  /** Per-attempt solver price in USD. */
  captchaAttemptPriceUSD: number
  /** Source of the per-attempt solver price. */
  captchaPriceSource: string
  /** Version of the per-attempt solver price. */
  captchaPriceVersion: string
}

/** Values shown before the Host config form has loaded. */
export const DEFAULT_APPLY_AUTOMATION: ApplyAutomationSettings = {
  mode: 'review',
  accountCreation: false,
  captcha: false,
  cadenceDays: 3,
  perRun: 2,
  weeklyCap: 6,
  captchaBudget: 20,
  captchaSolver: 'model',
  captchaSpendCapUSD: 1,
  captchaAttemptPriceUSD: 0.003,
  captchaPriceSource: '2captcha-default',
  captchaPriceVersion: '2026-12',
}

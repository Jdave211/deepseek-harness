/** Weekly and per-run budget identities derived from the Apply automation policy. @module */

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS

/** Configured CAPTCHA solver provider choice. */
export type CaptchaSolverChoice = 'none' | 'model' | 'twocaptcha' | 'local'

/** Policy fields the dispatch budgets read; absent policy leaves every quota uncapped. */
export interface BudgetPolicy {
  readonly perRun: number
  readonly weeklyCap: number
  readonly captchaBudget: number
  /** Selected CAPTCHA solver provider; `none` disables automatic solving. */
  readonly captchaSolver?: CaptchaSolverChoice
  /** Weekly CAPTCHA spend cap in USD; 0 or absent disables paid solving. */
  readonly captchaSpendCapUSD?: number
  /** Per-attempt solver price in USD. */
  readonly captchaAttemptPriceUSD?: number
  /** Source of the configured per-attempt price. */
  readonly captchaPriceSource?: string
  /** Version of the configured per-attempt price. */
  readonly captchaPriceVersion?: string
}

/** One reservation budget derived from the current policy. */
export interface BudgetSpec {
  readonly id: string
  readonly limit: number | null
}

/** One attempt-limited budget derived from the current policy. */
export interface AttemptBudgetSpec {
  readonly id: string
  readonly attemptLimit: number | null
}

/** Monetary basis attached to a weekly CAPTCHA reservation budget. */
export interface CaptchaSpendBudgetSpec {
  /** Maximum confirmed plus reserved spend in micro-USD. */
  readonly limitMicros: number
  /** Per-attempt solver price in micro-USD. */
  readonly unitPriceMicros: number
  readonly priceSource: string
  readonly priceVersion: string
}

/** Validated weekly CAPTCHA attempt and spend budget for one dispatch. */
export interface CaptchaSpendBudget {
  readonly id: string
  readonly attemptLimit: number | null
  readonly solver: Exclude<CaptchaSolverChoice, 'none'>
  readonly estimatedCostMicros: number
  readonly spend: CaptchaSpendBudgetSpec
}

/**
 * Resolve the UTC Monday-to-Sunday week bucket identity for one instant.
 * @param now - epoch milliseconds.
 * @returns the ISO date of the Monday that starts this UTC week.
 */
export function weekBucket(now: number): string {
  const bucket = Math.floor((now + 3 * DAY_MS) / WEEK_MS)
  return new Date(bucket * WEEK_MS - 3 * DAY_MS).toISOString().slice(0, 10)
}

/**
 * Derive the weekly and per-run submission budgets for one dispatch.
 * @param policy - current automation policy, or undefined when no policy plugin is mounted.
 * @param sessionId - Session whose per-run cap applies, when one exists.
 * @param now - epoch milliseconds used to choose the weekly bucket.
 * @returns weekly budget followed by the per-run budget when the session is known.
 */
export function submissionBudgets(
  policy: BudgetPolicy | undefined,
  sessionId: string | undefined,
  now: number,
): readonly [BudgetSpec, ...BudgetSpec[]] {
  const weekly: BudgetSpec = { id: `apply-submissions:week:${weekBucket(now)}`, limit: policy?.weeklyCap ?? null }
  return sessionId === undefined
    ? [weekly]
    : [weekly, { id: `apply-submissions:run:${sessionId}`, limit: policy?.perRun ?? null }]
}

/**
 * Derive the weekly CAPTCHA attempt budget for one dispatch.
 * @param policy - current automation policy, or undefined when no policy plugin is mounted.
 * @param now - epoch milliseconds used to choose the weekly bucket.
 * @returns the attempt-limited weekly budget.
 */
export function captchaBudget(policy: BudgetPolicy | undefined, now: number): AttemptBudgetSpec {
  return { id: `apply-captcha:week:${weekBucket(now)}`, attemptLimit: policy?.captchaBudget ?? null }
}

/**
 * Convert USD to integer micro-USD.
 * @param usd - non-negative finite USD amount.
 * @returns integer micro-USD.
 */
export function usdToMicros(usd: number): number {
  if (!Number.isFinite(usd) || usd < 0) throw new Error('USD amount must be a non-negative finite number')
  return Math.round(usd * 1_000_000)
}

/**
 * Validate the configured CAPTCHA solver, weekly spend cap, per-attempt price
 * and price source/version before any provider attempt. Missing pricing or a
 * disabled solver fails closed with guidance for manual completion.
 * @param policy - current automation policy, or undefined when absent.
 * @param now - epoch milliseconds used to choose the weekly bucket.
 * @returns validated attempt/spend budget and recorded pricing basis.
 */
export function captchaSpendBudget(policy: BudgetPolicy | undefined, now: number): CaptchaSpendBudget {
  if (policy === undefined) {
    throw new Error('CAPTCHA solver is disabled; complete the challenge manually or select a configured solver in Apply automation')
  }
  const solver = policy.captchaSolver ?? 'none'
  if (solver === 'none') {
    throw new Error('CAPTCHA solver is disabled; complete the challenge manually or select a configured solver in Apply automation')
  }
  const source = policy.captchaPriceSource?.trim() ?? ''
  const version = policy.captchaPriceVersion?.trim() ?? ''
  if (source === '' || version === '') {
    throw new Error('CAPTCHA solver is disabled until a price source and version are configured')
  }
  const capUSD = policy.captchaSpendCapUSD ?? 0
  if (!Number.isFinite(capUSD) || capUSD <= 0) {
    throw new Error('CAPTCHA solver is disabled until a positive weekly spend cap is configured')
  }
  const priceUSD = policy.captchaAttemptPriceUSD ?? 0
  if (!Number.isFinite(priceUSD) || priceUSD < 0 || (solver === 'twocaptcha' && priceUSD <= 0)) {
    throw new Error('CAPTCHA solver is disabled until a positive per-attempt price is configured')
  }
  const limitMicros = usdToMicros(capUSD)
  const unitPriceMicros = usdToMicros(priceUSD)
  if (solver === 'twocaptcha' && unitPriceMicros <= 0) {
    throw new Error('per-attempt CAPTCHA price is below micro-USD precision')
  }
  return {
    id: `apply-captcha:week:${weekBucket(now)}`,
    attemptLimit: policy.captchaBudget,
    solver,
    estimatedCostMicros: unitPriceMicros,
    spend: { limitMicros, unitPriceMicros, priceSource: source, priceVersion: version },
  }
}

/**
 * Determine whether an action attempt cap refused a reservation.
 * @param attemptLimit - configured attempt cap, or nullish when uncapped.
 * @param attempted - attempts already counted, including legacy records without the field.
 * @returns true when the prior attempts reached the configured cap.
 */
export function attemptCapReached(
  attemptLimit: number | null | undefined,
  attempted: number | undefined,
): boolean {
  if (attemptLimit === null || attemptLimit === undefined) return false
  return (attempted ?? 0) >= attemptLimit
}

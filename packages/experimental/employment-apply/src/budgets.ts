/** Weekly and per-run budget identities derived from the Apply automation policy. @module */

const DAY_MS = 86_400_000
const WEEK_MS = 7 * DAY_MS

/** Policy fields the dispatch budgets read; absent policy leaves every quota uncapped. */
export interface BudgetPolicy {
  readonly perRun: number
  readonly weeklyCap: number
  readonly captchaBudget: number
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

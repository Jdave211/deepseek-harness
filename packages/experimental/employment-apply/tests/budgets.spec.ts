/** Dispatch budget identities derive from the current automation policy and UTC week. */
import { describe, expect, it } from 'vitest'
import { captchaBudget, submissionBudgets, weekBucket, type BudgetPolicy } from '../src/budgets.ts'

const policy: BudgetPolicy = { perRun: 2, weeklyCap: 6, captchaBudget: 3 }

describe('dispatch budgets', () => {
  it('buckets a UTC week from Monday through Sunday', () => {
    expect(weekBucket(Date.parse('2024-01-01T00:00:00.000Z'))).toBe('2024-01-01')
    expect(weekBucket(Date.parse('2024-01-07T23:59:59.999Z'))).toBe('2024-01-01')
    expect(weekBucket(Date.parse('2024-01-08T00:00:00.000Z'))).toBe('2024-01-08')
    expect(weekBucket(0)).toBe('1969-12-29')
  })

  it('combines weekly and per-run submission budgets for a known session', () => {
    const now = Date.parse('2024-01-03T12:00:00.000Z')
    expect(submissionBudgets(policy, 'session-1', now)).toEqual([
      { id: 'apply-submissions:week:2024-01-01', limit: 6 },
      { id: 'apply-submissions:run:session-1', limit: 2 },
    ])
    expect(submissionBudgets(policy, undefined, now)).toEqual([
      { id: 'apply-submissions:week:2024-01-01', limit: 6 },
    ])
  })

  it('leaves budgets uncapped without a policy and derives the CAPTCHA attempt budget', () => {
    const now = Date.parse('2024-01-03T12:00:00.000Z')
    expect(submissionBudgets(undefined, 'session-1', now)).toEqual([
      { id: 'apply-submissions:week:2024-01-01', limit: null },
      { id: 'apply-submissions:run:session-1', limit: null },
    ])
    expect(captchaBudget(policy, now)).toEqual({ id: 'apply-captcha:week:2024-01-01', attemptLimit: 3 })
    expect(captchaBudget(undefined, now)).toEqual({ id: 'apply-captcha:week:2024-01-01', attemptLimit: null })
  })
})

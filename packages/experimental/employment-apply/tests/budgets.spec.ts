/** Dispatch budget identities derive from the current automation policy and UTC week. */
import { describe, expect, it } from 'vitest'
import { attemptCapReached, captchaBudget, captchaSpendBudget, submissionBudgets, usdToMicros, weekBucket, type BudgetPolicy } from '../src/budgets.ts'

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


  it('validates CAPTCHA spend basis before any paid attempt', () => {
    const now = Date.parse('2024-01-03T12:00:00.000Z')
    expect(() => captchaSpendBudget(undefined, now)).toThrow('solver is disabled')
    expect(() => captchaSpendBudget({ ...policy, captchaSolver: 'none' }, now)).toThrow('solver is disabled')
    expect(() => captchaSpendBudget({
      perRun: 1, weeklyCap: 1, captchaBudget: 1,
    }, now)).toThrow('solver is disabled')
    const configured = {
      ...policy, captchaSolver: 'twocaptcha' as const, captchaSpendCapUSD: 5,
      captchaAttemptPriceUSD: 0.01, captchaPriceSource: ' provider-list ', captchaPriceVersion: '2026-12-17',
    }
    expect(captchaSpendBudget(configured, now)).toEqual({
      id: 'apply-captcha:week:2024-01-01',
      attemptLimit: 3,
      solver: 'twocaptcha',
      estimatedCostMicros: 10_000,
      spend: { limitMicros: 5_000_000, unitPriceMicros: 10_000, priceSource: 'provider-list', priceVersion: '2026-12-17' },
    })
    expect(() => captchaSpendBudget({ ...configured, captchaPriceSource: ' ' }, now)).toThrow('price source and version')
    expect(() => captchaSpendBudget({ perRun: 1, weeklyCap: 1, captchaBudget: 0, captchaSolver: 'local' }, now))
      .toThrow('price source and version')
    expect(() => captchaSpendBudget({
      perRun: 1, weeklyCap: 1, captchaBudget: 0, captchaSolver: 'local',
      captchaPriceSource: 'list', captchaPriceVersion: 'v1',
    }, now)).toThrow('positive weekly spend cap')
    expect(() => captchaSpendBudget({
      perRun: 1, weeklyCap: 1, captchaBudget: 0, captchaSolver: 'local',
      captchaPriceSource: 'list', captchaPriceVersion: 'v1', captchaSpendCapUSD: 5,
      captchaAttemptPriceUSD: Number.NaN,
    }, now)).toThrow('positive per-attempt price')
    expect(captchaSpendBudget({
      perRun: 1, weeklyCap: 1, captchaBudget: 0, captchaSolver: 'local',
      captchaPriceSource: 'list', captchaPriceVersion: 'v1', captchaSpendCapUSD: 5,
    }, now)).toMatchObject({ attemptLimit: 0 })
    expect(captchaSpendBudget({
      perRun: 1, weeklyCap: 1, captchaBudget: 2, captchaSolver: 'local',
      captchaPriceSource: 'list', captchaPriceVersion: 'v1', captchaSpendCapUSD: 5,
    }, now)).toMatchObject({ attemptLimit: 2 })
    expect(() => captchaSpendBudget({ ...configured, captchaPriceVersion: '' }, now)).toThrow('price source and version')
    expect(() => captchaSpendBudget({ ...configured, captchaSpendCapUSD: 0 }, now)).toThrow('positive weekly spend cap')
    expect(() => captchaSpendBudget({ ...configured, captchaSpendCapUSD: Number.NaN }, now)).toThrow('positive weekly spend cap')
    expect(() => captchaSpendBudget({ ...configured, captchaAttemptPriceUSD: 0 }, now)).toThrow('positive per-attempt price')
    expect(() => captchaSpendBudget({ ...configured, captchaAttemptPriceUSD: -1 }, now)).toThrow('positive per-attempt price')
    expect(() => captchaSpendBudget({ ...configured, captchaAttemptPriceUSD: Number.POSITIVE_INFINITY }, now)).toThrow('positive per-attempt price')
    expect(() => captchaSpendBudget({ ...configured, captchaAttemptPriceUSD: 0.00000001 }, now)).toThrow('below micro-USD precision')
    expect(captchaSpendBudget({
      ...configured, captchaSolver: 'local', captchaAttemptPriceUSD: 0, captchaBudget: 0,
    }, now)).toMatchObject({
      id: 'apply-captcha:week:2024-01-01', attemptLimit: 0, solver: 'local', estimatedCostMicros: 0,
      spend: { limitMicros: 5_000_000, unitPriceMicros: 0 },
    })
    expect(captchaSpendBudget({
      ...configured, captchaSolver: 'model', captchaAttemptPriceUSD: 0,
    }, now)).toMatchObject({ solver: 'model', estimatedCostMicros: 0 })
  })

  it('detects CAPTCHA attempt caps across current and legacy budgets', () => {
    expect(attemptCapReached(null, 5)).toBe(false)
    expect(attemptCapReached(undefined, 5)).toBe(false)
    expect(attemptCapReached(3, undefined)).toBe(false)
    expect(attemptCapReached(3, 2)).toBe(false)
    expect(attemptCapReached(3, 3)).toBe(true)
    expect(attemptCapReached(0, 0)).toBe(true)
  })

  it('converts USD to micro-USD with validation', () => {
    expect(usdToMicros(0)).toBe(0)
    expect(usdToMicros(1.234567)).toBe(1_234_567)
    expect(() => usdToMicros(-0.01)).toThrow('non-negative finite')
    expect(() => usdToMicros(Number.NaN)).toThrow('non-negative finite')
    expect(() => usdToMicros(Number.POSITIVE_INFINITY)).toThrow('non-negative finite')
  })
})

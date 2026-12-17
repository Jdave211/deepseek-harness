/** Action reservations, leases, settlement and reconciliation over the atomic domain mutation. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ActionCore } from '../src/core.ts'
import { ActionController } from '../src/controller.ts'
import { ActionRuntime } from '../src/runtime.ts'
import { actionsDomain } from '../src/domain.ts'
import type { ActionId, ReserveActionInput } from '../src/types.ts'

const cleanups: (() => Promise<void>)[] = []
const HASH = 'a'.repeat(64)

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function open(pool = new MemoryMediaPool()) {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(actionsDomain)
  const clock = { now: 1_000 }
  const core = new ActionCore(domain, { now: () => clock.now })
  cleanups.push(async () => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  })
  return { core, domain, pool, clock, facility, ctx }
}

/** One exact apply-submission reservation input. */
function input(idempotencyKey: string): ReserveActionInput {
  return {
    idempotencyKey,
    kind: 'apply_submission',
    target: { roleId: 'role-1', companyId: 'company-1', origin: 'https://jobs.example.test', accountId: 'account-1' },
    budgetId: 'weekly',
    payloadSha256: HASH,
    attachmentSha256s: [HASH],
  }
}

describe('reservation budgets', () => {
  it('supports an explicitly uncapped count budget', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', null)
    for (const key of ['one', 'two', 'three']) {
      expect((await core.reserve(input(key))).kind).toBe('reserved')
    }
    expect(core.getBudget('weekly')).toMatchObject({ limit: null, reserved: 3, confirmed: 0 })
  })

  it('prevents two competing reservations from exceeding the cap', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const [first, second] = await Promise.all([
      core.reserve(input('first')),
      core.reserve(input('second')),
    ])
    expect([first.kind, second.kind].sort()).toEqual(['cap-reached', 'reserved'])
    expect(core.getBudget('weekly')).toMatchObject({ limit: 1, reserved: 1, confirmed: 0 })
    expect(core.listIntents()).toHaveLength(1)
    expect(core.outboxCount()).toBe(1)
  })

  it('leaves no intent, reservation, outbox or idempotency key when the mutation fails', async () => {
    const { core, pool } = await open()
    await core.ensureBudget('weekly', 1)
    pool.failNextWrites = 1
    await expect(core.reserve(input('failed'))).rejects.toThrow('injected write failure')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
    expect(core.listIntents()).toHaveLength(0)
    expect(core.outboxCount()).toBe(0)
    expect(core.idempotencyKeyCount()).toBe(0)
  })

  it('returns the existing intent for a repeated business key without reserving again', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 2)
    const first = await core.reserve(input('same'))
    const second = await core.reserve(input('same'))
    expect(first.kind).toBe('reserved')
    expect(second.kind).toBe('existing')
    expect(second.kind === 'existing' ? second.intent.id : undefined)
      .toBe(first.kind === 'reserved' ? first.intent.id : undefined)
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 1, confirmed: 0 })
    expect(core.listIntents()).toHaveLength(1)
  })
})

describe('dispatch and settlement', () => {
  it('moves a confirmed action from reserved to confirmed and removes the outbox record', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('confirm'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const claim = await core.claim({ actionId: reserved.intent.id, owner: 'host-1', leaseMs: 1_000 })
    const settled = await core.settle({
      actionId: reserved.intent.id,
      owner: 'host-1',
      fencingToken: claim.attempt.fencingToken,
      outcome: 'confirmed',
      providerId: 'provider-1',
      receipt: 'receipt-1',
    })
    expect(settled).toMatchObject({ state: 'confirmed', providerId: 'provider-1', receipt: 'receipt-1' })
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 1 })
    expect(core.getOutbox(reserved.intent.id)).toBeUndefined()
    expect(core.listAttempts(reserved.intent.id)).toEqual([
      expect.objectContaining({ state: 'confirmed', attempt: 1 }),
    ])
  })

  it('keeps the reservation and outbox after an unknown outcome, then releases it on reconciliation', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('unknown'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    await core.claim({ actionId: reserved.intent.id, owner: 'host-1', leaseMs: 1_000 })
    await core.settle({
      actionId: reserved.intent.id,
      owner: 'host-1',
      fencingToken: 1,
      outcome: 'unknown',
      error: 'connection closed after send',
    })
    expect(core.getIntent(reserved.intent.id)?.state).toBe('unknown')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 1, confirmed: 0 })
    expect(core.getOutbox(reserved.intent.id)?.state).toBe('unknown')
    await expect(core.claim({ actionId: reserved.intent.id, owner: 'host-2', leaseMs: 1_000 }))
      .rejects.toThrow(/not claimable/)
    await core.reconcile({ actionId: reserved.intent.id, outcome: 'failed', error: 'provider rejected it' })
    expect(core.getIntent(reserved.intent.id)?.state).toBe('failed')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
    expect(core.getOutbox(reserved.intent.id)).toBeUndefined()
  })

  it('rejects settlement from a stale worker after a newer claim', async () => {
    const { core, clock } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('stale'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const first = await core.claim({ actionId: reserved.intent.id, owner: 'worker-a', leaseMs: 100 })
    clock.now = 1_200
    const second = await core.claim({ actionId: reserved.intent.id, owner: 'worker-b', leaseMs: 1_000 })
    expect(second.attempt.fencingToken).toBe(first.attempt.fencingToken + 1)
    await expect(core.settle({
      actionId: reserved.intent.id,
      owner: 'worker-a',
      fencingToken: first.attempt.fencingToken,
      outcome: 'confirmed',
      providerId: 'provider-1',
    })).rejects.toThrow(/owned by a newer attempt/)
    expect((await core.settle({
      actionId: reserved.intent.id,
      owner: 'worker-b',
      fencingToken: second.attempt.fencingToken,
      outcome: 'failed',
      error: 'worker-b timed out',
    })).state).toBe('failed')
  })

  it('leaves dispatch state untouched when the settlement mutation fails', async () => {
    const { core, pool } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('settle-failure'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const claim = await core.claim({ actionId: reserved.intent.id, owner: 'host-1', leaseMs: 1_000 })
    pool.failNextWrites = 1
    await expect(core.settle({
      actionId: reserved.intent.id,
      owner: 'host-1',
      fencingToken: claim.attempt.fencingToken,
      outcome: 'confirmed',
      providerId: 'provider-1',
    })).rejects.toThrow('injected write failure')
    expect(core.getIntent(reserved.intent.id)?.state).toBe('dispatched')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 1, confirmed: 0 })
    expect(core.getOutbox(reserved.intent.id)?.state).toBe('dispatched')
    expect(core.listAttempts(reserved.intent.id)[0]?.state).toBe('dispatched')
  })
})


describe('restart recovery', () => {
  it('persists checkpoints and unknown actions, then resolves only a missing journal record', async () => {
    const pool = new MemoryMediaPool()
    const first = await open(pool)
    await first.core.ensureBudget('weekly', 2)
    await first.core.saveCheckpoint({ taskId: 'task-1', phase: 'submit', state: 'blocked', blockedReason: 'awaiting receipt', unblockCondition: 'reconcile the action' })
    const reserved = await first.core.reserve(input('restart'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    await first.core.claim({ actionId: reserved.intent.id, owner: 'host-1', leaseMs: 1_000 })
    await first.core.settle({ actionId: reserved.intent.id, owner: 'host-1', fencingToken: 1, outcome: 'unknown', error: 'reply lost' })
    await first.domain.close()
    await first.facility.closeAll()
    await first.ctx.fiber.dispose()

    const second = await open(pool)
    expect(second.core.getCheckpoint('task-1')).toMatchObject({ phase: 'submit', state: 'blocked', revision: 1 })
    const recoverable = second.core.recoverableActions()
    expect(recoverable).toHaveLength(1)
    expect(recoverable[0]).toMatchObject({ id: reserved.intent.id, state: 'unknown' })
    await expect(second.core.claim({ actionId: reserved.intent.id, owner: 'host-2', leaseMs: 1_000 })).rejects.toThrow(/not claimable/)
    const journalReserved = await second.core.resolveWithJournal(reserved.intent.id, 'reserved')
    expect(journalReserved).toMatchObject({ kind: 'unresolved', journalState: 'reserved' })
    if (journalReserved.kind !== 'unresolved') throw new Error('reserved journal state resolved unexpectedly')
    expect(journalReserved.intent.state).toBe('unknown')
    const journalMissing = await second.core.resolveWithJournal(reserved.intent.id, 'missing')
    expect(journalMissing).toMatchObject({ kind: 'unresolved', journalState: 'missing' })
    if (journalMissing.kind !== 'unresolved') throw new Error('missing journal state resolved unexpectedly')
    expect(journalMissing.intent.state).toBe('unknown')
    const resolved = await second.core.resolveWithJournal(reserved.intent.id, 'cancelled')
    expect(resolved).toMatchObject({ kind: 'resolved' })
    if (resolved.kind !== 'resolved') throw new Error('cancelled journal state stayed unresolved')
    expect(resolved.intent.state).toBe('failed')
    expect(second.core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
    expect(second.core.getOutbox(reserved.intent.id)).toBeUndefined()
  })
})

describe('restart controller', () => {
  it('releases only a Main cancellation acknowledgement', async () => {
    const { core, clock } = await open()
    await core.ensureBudget('weekly', 3)
    const missing = await core.reserve(input('missing'))
    if (missing.kind !== 'reserved') throw new Error('reservation failed')
    await core.claim({ actionId: missing.intent.id, owner: 'host-1', leaseMs: 100 })
    clock.now = 1_200
    const recorded = await core.reserve(input('recorded'))
    if (recorded.kind !== 'reserved') throw new Error('reservation failed')
    await core.claim({ actionId: recorded.intent.id, owner: 'host-1', leaseMs: 100 })
    clock.now = 1_400
    const journal = new Map<string, 'cancelled' | 'reserved' | 'dispatched' | 'unknown'>([
      [missing.intent.id, 'cancelled'],
      [recorded.intent.id, 'dispatched'],
    ])
    const controller = new ActionController(core, async id => journal.get(id) ?? 'missing', () => clock.now)
    const outcomes = await controller.recoverAll()
    expect(outcomes).toEqual(expect.arrayContaining([
      expect.objectContaining({ actionId: missing.intent.id, journalState: 'cancelled', resolution: 'failed' }),
      expect.objectContaining({ actionId: recorded.intent.id, journalState: 'dispatched', resolution: 'unresolved' }),
    ]))
    expect(core.getIntent(missing.intent.id)?.state).toBe('failed')
    expect(core.getIntent(recorded.intent.id)?.state).toBe('unknown')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 1, confirmed: 0 })
    expect(core.getOutbox(missing.intent.id)).toBeUndefined()
    expect(core.getOutbox(recorded.intent.id)?.state).toBe('unknown')
  })
})

describe('action runtime', () => {
  it('claims, dispatches and settles a recorded outcome', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('runtime'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const runtime = new ActionRuntime(core, async () => ({ outcome: 'confirmed', providerId: 'portal-1', receipt: 'receipt-1' }))
    const settled = await runtime.run(reserved.intent.id, 'worker-1', 1_000)
    expect(settled).toMatchObject({ state: 'confirmed', providerId: 'portal-1', receipt: 'receipt-1' })
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 1 })
    expect(core.getOutbox(reserved.intent.id)).toBeUndefined()
  })

  it('settles a thrown dispatch unknown and releases only when the journal is missing', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('runtime-failure'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const runtime = new ActionRuntime(core, async () => { throw new Error('connection closed') }, async () => 'cancelled')
    const settled = await runtime.run(reserved.intent.id, 'worker-1', 1_000)
    expect(settled.state).toBe('failed')
    expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
    expect(core.getOutbox(reserved.intent.id)).toBeUndefined()
  })
})


describe('task-local blockers', () => {
  it('blocks only the task whose checkpoint is blocked', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 2)
    const blocked = await core.reserve({ ...input('blocked-task'), taskId: 'task-blocked' })
    const active = await core.reserve({ ...input('active-task'), taskId: 'task-active' })
    if (blocked.kind !== 'reserved' || active.kind !== 'reserved') throw new Error('reservation failed')
    await core.saveCheckpoint({ taskId: 'task-blocked', phase: 'submit', state: 'blocked', blockedReason: 'missing answer' })
    const runtime = new ActionRuntime(core, async () => ({ outcome: 'confirmed', providerId: 'portal-1' }))
    await expect(runtime.run(blocked.intent.id, 'worker-1', 1_000)).rejects.toThrow('missing answer')
    expect((await runtime.run(active.intent.id, 'worker-1', 1_000)).state).toBe('confirmed')
    expect(core.getIntent(blocked.intent.id)?.state).toBe('reserved')
  })
})

describe('budget counters and multi-budget reservations', () => {
  it('counts attempted actions permanently while releasing failed reservations', async () => {
    const { core } = await open()
    await core.ensureBudget('captcha', null, 1)
    const first = await core.reserve({ ...input('first'), budgetId: 'captcha' })
    if (first.kind !== 'reserved') throw new Error('reservation failed')
    const claim = await core.claim({ actionId: first.intent.id, owner: 'host-1', leaseMs: 1_000 })
    await core.settle({
      actionId: first.intent.id, owner: 'host-1', fencingToken: claim.attempt.fencingToken,
      outcome: 'failed', error: 'provider refused',
    })
    expect(core.getBudget('captcha')).toMatchObject({ attemptLimit: 1, attempted: 1, reserved: 0, confirmed: 0 })
    const refused = await core.reserve({ ...input('second'), budgetId: 'captcha' })
    expect(refused.kind).toBe('cap-reached')
    expect(core.listIntents()).toHaveLength(1)
  })

  it('checks and reserves every budget atomically', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 2)
    await core.ensureBudget('run', 1)
    const first = await core.reserve({ ...input('first'), budgetId: 'weekly', budgetIds: ['weekly', 'run'] })
    if (first.kind !== 'reserved') throw new Error('reservation failed')
    expect(first.intent.budgetIds).toEqual(['weekly', 'run'])
    expect(core.getBudget('weekly')).toMatchObject({ attempted: 1, reserved: 1, confirmed: 0 })
    expect(core.getBudget('run')).toMatchObject({ attempted: 1, reserved: 1, confirmed: 0 })
    const refused = await core.reserve({ ...input('second'), budgetId: 'weekly', budgetIds: ['weekly', 'run'] })
    expect(refused.kind).toBe('cap-reached')
    expect(core.getBudget('weekly')).toMatchObject({ attempted: 1, reserved: 1, confirmed: 0 })
    const claim = await core.claim({ actionId: first.intent.id, owner: 'host-1', leaseMs: 1_000 })
    await core.settle({
      actionId: first.intent.id, owner: 'host-1', fencingToken: claim.attempt.fencingToken,
      outcome: 'confirmed', providerId: 'provider-1',
    })
    expect(core.getBudget('weekly')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 1 })
    expect(core.getBudget('run')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 1 })
  })

  it('updates configured limits and rejects invalid attempt limits', async () => {
    const { core } = await open()
    const created = await core.ensureBudget('weekly', 1)
    expect(created).toMatchObject({ limit: 1, attemptLimit: null, attempted: 0, revision: 1 })
    const changed = await core.ensureBudget('weekly', 3, 4)
    expect(changed).toMatchObject({ limit: 3, attemptLimit: 4, revision: 2 })
    expect(await core.ensureBudget('weekly', 3, 4)).toEqual(changed)
    await expect(core.ensureBudget('bad', 1, -1)).rejects.toThrow('attempt limit')
    await expect(core.ensureBudget('bad', -1)).rejects.toThrow('budget limit')
  })

  it('serializes dispatch work per account without blocking another account', async () => {
    const { core } = await open()
    const order: string[] = []
    const gate = Promise.withResolvers<undefined>()
    const first = core.serializeAccount('account-a', async () => {
      order.push('a-start')
      await gate.promise
      order.push('a-end')
    })
    const second = core.serializeAccount('account-a', async () => { order.push('a-next') })
    const other = core.serializeAccount('account-b', async () => { order.push('b') })
    await other
    expect(order).toEqual(['a-start', 'b'])
    gate.resolve(undefined)
    await Promise.all([first, second])
    expect(order).toEqual(['a-start', 'b', 'a-end', 'a-next'])
  })

  it('stores wakeup ownership and lists blocked checkpoints', async () => {
    const { core } = await open()
    const saved = await core.saveWakeup('apply', 'schedule-1')
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1', revision: 1 })
    const delivered = await core.saveWakeup('apply', 'schedule-1', '2026-12-15T00:00:00.000Z')
    expect(delivered).toMatchObject({ scheduleId: 'schedule-1', lastDeliveryAt: '2026-12-15T00:00:00.000Z', revision: 2 })
    expect(saved.revision).toBe(1)
    expect(await core.deleteWakeup('apply')).toBe(true)
    expect(await core.deleteWakeup('apply')).toBe(false)
    await expect(core.saveWakeup('', 'schedule-1')).rejects.toThrow('wakeup')
    await core.saveCheckpoint({ taskId: 'blocked-task', phase: 'apply', state: 'blocked', blockedReason: 'missing answer' })
    await core.saveCheckpoint({ taskId: 'active-task', phase: 'apply', state: 'active' })
    expect(core.blockedCheckpoints()).toEqual([expect.objectContaining({ taskId: 'blocked-task', blockedReason: 'missing answer' })])
  })
})


describe('monetary spend budgets', () => {
  it('validates spend budget configuration and tracks price basis', async () => {
    const { core } = await open()
    await expect(core.ensureBudget(' ', null)).rejects.toThrow('non-empty id')
    await expect(core.ensureBudget('weekly', 1.5)).rejects.toThrow('budget limit')
    await expect(core.ensureBudget('weekly', null, 1.5)).rejects.toThrow('attempt limit')
    await expect(core.ensureBudget('weekly', null, null, {
      limitMicros: -1, unitPriceMicros: 1, priceSource: 'list', priceVersion: 'v1',
    })).rejects.toThrow('budget spend limit')
    await expect(core.ensureBudget('weekly', null, null, {
      limitMicros: 10, unitPriceMicros: 1.5, priceSource: 'list', priceVersion: 'v1',
    })).rejects.toThrow('budget unit price')
    await expect(core.ensureBudget('weekly', null, null, {
      limitMicros: 10, unitPriceMicros: 1, priceSource: ' ', priceVersion: 'v1',
    })).rejects.toThrow('price source and version')

    const spend = { limitMicros: 100, unitPriceMicros: 25, priceSource: 'provider-list', priceVersion: '2026-12-17' }
    const created = await core.ensureBudget('captcha', null, 2, spend)
    expect(created).toMatchObject({
      spendLimitMicros: 100, reservedMicros: 0, confirmedMicros: 0,
      unitPriceMicros: 25, priceSource: 'provider-list', priceVersion: '2026-12-17',
    })
    expect(await core.ensureBudget('captcha', null, 2, spend)).toEqual(created)
    const repriced = await core.ensureBudget('captcha', null, 2, { ...spend, unitPriceMicros: 50 })
    expect(repriced).toMatchObject({ unitPriceMicros: 50, reservedMicros: 0, confirmedMicros: 0 })
    const retried = await core.ensureBudget('captcha', null, 2, { ...spend, unitPriceMicros: 50 })
    expect(retried).toEqual(repriced)
    // Config updates without a spend spec preserve the monetary basis.
    const limitOnly = await core.ensureBudget('captcha', null, 3)
    expect(limitOnly).toMatchObject({ attemptLimit: 3, spendLimitMicros: 100, unitPriceMicros: 50 })
  })

  it('requires an estimate when a spend budget is configured and refuses before provider spend', async () => {
    const { core } = await open()
    await core.ensureBudget('captcha', null, 5, {
      limitMicros: 100, unitPriceMicros: 25, priceSource: 'provider-list', priceVersion: 'v1',
    })
    const base = { ...input('spend-missing'), kind: 'captcha_attempt' as const, target: {}, budgetId: 'captcha' }
    await expect(core.reserve(base)).rejects.toThrow('estimatedCostMicros is required')
    await expect(core.reserve({ ...base, idempotencyKey: 'spend-bad', estimatedCostMicros: -1 }))
      .rejects.toThrow('estimatedCostMicros must be a non-negative integer')
    for (const key of ['spend-one', 'spend-two', 'spend-three', 'spend-four']) {
      const result = await core.reserve({
        ...base, idempotencyKey: key, estimatedCostMicros: 25,
      })
      expect(result.kind).toBe('reserved')
    }
    const exhausted = await core.reserve({ ...base, idempotencyKey: 'spend-five', estimatedCostMicros: 25 })
    expect(exhausted.kind).toBe('cap-reached')
    expect(exhausted.kind === 'cap-reached' ? exhausted.budget.id : undefined).toBe('captcha')
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 100, confirmedMicros: 0, reserved: 4, attempted: 4 })
  })

  it('settles confirmed spend from the actual cost, releases failed estimates and reconciles unknown spend', async () => {
    const { core } = await open()
    await core.ensureBudget('captcha', null, 10, {
      limitMicros: 500, unitPriceMicros: 25, priceSource: 'provider-list', priceVersion: 'v1',
    })
    const base = { ...input('x'), kind: 'captcha_attempt' as const, target: {}, budgetId: 'captcha', estimatedCostMicros: 25 }
    const reserveOne = async (key: string) => {
      const result = await core.reserve({ ...base, idempotencyKey: key })
      if (result.kind !== 'reserved') throw new Error('reservation failed')
      const claim = await core.claim({ actionId: result.intent.id, owner: 'worker', leaseMs: 1000 })
      return { id: result.intent.id, token: claim.attempt.fencingToken, estimated: result.intent.estimatedCostMicros }
    }

    const confirmed = await reserveOne('confirmed')
    expect(confirmed.estimated).toBe(25)
    await expect(core.settle({
      actionId: confirmed.id, owner: 'worker', fencingToken: confirmed.token,
      outcome: 'confirmed', providerId: 'receipt-1', actualCostMicros: -1,
    })).rejects.toThrow('actualCostMicros must be a non-negative integer')
    await core.settle({
      actionId: confirmed.id, owner: 'worker', fencingToken: confirmed.token,
      outcome: 'confirmed', providerId: 'receipt-1', actualCostMicros: 60,
    })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 60, reserved: 0, confirmed: 1 })

    // Confirmation without an explicit cost uses the estimate.
    const defaulted = await reserveOne('defaulted')
    await core.settle({
      actionId: defaulted.id, owner: 'worker', fencingToken: defaulted.token,
      outcome: 'confirmed', receipt: 'receipt-2',
    })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 85 })

    // Failed actions release their reserved spend.
    const failed = await reserveOne('failed')
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 25, confirmedMicros: 85 })
    await core.settle({ actionId: failed.id, owner: 'worker', fencingToken: failed.token, outcome: 'failed', error: 'declined' })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 85 })

    // Unknown keeps the estimate reserved; reconciliation moves it to confirmed or releases it.
    const unknown = await reserveOne('unknown')
    await core.settle({
      actionId: unknown.id, owner: 'worker', fencingToken: unknown.token, outcome: 'unknown', error: 'timeout',
    })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 25, confirmedMicros: 85 })
    await expect(core.reconcile({
      actionId: unknown.id, outcome: 'confirmed', providerId: 'receipt-3', actualCostMicros: -5,
    })).rejects.toThrow('actualCostMicros must be a non-negative integer')
    await core.reconcile({
      actionId: unknown.id, outcome: 'confirmed', providerId: 'receipt-3', actualCostMicros: 15,
    })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 100 })

    // Reconciliation of an unknown outcome to failed releases the reservation.
    const unknownFailed = await reserveOne('unknown-failed')
    await core.settle({
      actionId: unknownFailed.id, owner: 'worker', fencingToken: unknownFailed.token, outcome: 'unknown', error: 'timeout',
    })
    await core.reconcile({ actionId: unknownFailed.id, outcome: 'failed', error: 'not dispatched' })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 100 })

    // Confirming a previously released failed action charges its estimate without double-decrementing.
    const released = await reserveOne('released-then-confirmed')
    await core.settle({ actionId: released.id, owner: 'worker', fencingToken: released.token, outcome: 'failed', error: 'released' })
    const failedIntent = core.getIntent(released.id)
    expect(failedIntent?.state).toBe('failed')
    await core.reconcile({ actionId: released.id, outcome: 'confirmed', providerId: 'receipt-4' })
    expect(core.getBudget('captcha')).toMatchObject({ reservedMicros: 0, confirmedMicros: 125 })
  })

  it('leaves legacy budgets without monetary fields unaffected', async () => {
    const { core } = await open()
    await core.ensureBudget('legacy', 2)
    const reserved = await core.reserve({
      ...input('legacy-1'), budgetId: 'legacy', estimatedCostMicros: 99, grantRevision: 4,
    })
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    expect(core.getBudget('legacy')).toMatchObject({ limit: 2, reserved: 1 })
    expect(core.getBudget('legacy')?.reservedMicros).toBeUndefined()
    const claim = await core.claim({ actionId: reserved.intent.id, owner: 'worker', leaseMs: 1000 })
    await core.settle({
      actionId: reserved.intent.id, owner: 'worker', fencingToken: claim.attempt.fencingToken,
      outcome: 'confirmed', providerId: 'provider',
    })
    expect(core.getBudget('legacy')).toMatchObject({ reserved: 0, confirmed: 1 })
    expect(core.getBudget('legacy')?.confirmedMicros).toBeUndefined()
  })

  it('reads spend fields from partially migrated budgets without defaults', async () => {
    const { core, pool } = await open()
    // Seed a budget that carries a spend limit but predates the micro-USD counters.
    const tables = new Map<string, Map<string, unknown>>([['budgets', new Map<string, unknown>([['partial', {
      id: 'partial', limit: null, attemptLimit: null, attempted: 0, reserved: 0, confirmed: 0,
      revision: 1, updatedAt: 100, spendLimitMicros: 100, unitPriceMicros: 25,
      priceSource: 'list', priceVersion: 'v1',
    }]])]])
    pool.media.set('employment_actions', { tables, global: null })
    pool.versions.set('employment_actions', 2)
    const { core: seeded } = await open(pool)
    const reserved = await seeded.reserve({
      ...input('partial-1'), kind: 'captcha_attempt', target: {}, budgetId: 'partial', estimatedCostMicros: 25,
    })
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    expect(seeded.getBudget('partial')).toMatchObject({ reservedMicros: 25 })
    const claim = await seeded.claim({ actionId: reserved.intent.id, owner: 'worker', leaseMs: 1000 })
    await seeded.settle({
      actionId: reserved.intent.id, owner: 'worker', fencingToken: claim.attempt.fencingToken,
      outcome: 'confirmed', providerId: 'provider', actualCostMicros: 30,
    })
    expect(seeded.getBudget('partial')).toMatchObject({ reservedMicros: 0, confirmedMicros: 30 })
    expect(core).toBeDefined()
  })
})

describe('domain version compatibility', () => {
  it('reads version 1 action and budget records with new defaults and rewrites the current stamp', async () => {
    const pool = new MemoryMediaPool()
    const legacyId = brandString<ActionId>('legacy-action')
    const intents = new Map<string, unknown>([[legacyId, {
      id: legacyId, idempotencyKey: 'legacy-key', kind: 'apply_submission', state: 'dispatched',
      target: { roleId: 'role-1', origin: 'https://jobs.example.test' }, budgetId: 'weekly',
      payloadSha256: HASH, attachmentSha256s: [HASH], attemptCount: 1, fencingToken: 1,
      leaseOwner: 'legacy-owner', leaseExpiresAt: 900, createdAt: 100, updatedAt: 100, revision: 2,
    }]])
    const budgets = new Map<string, unknown>([['weekly', {
      id: 'weekly', limit: 0, reserved: 1, confirmed: 0, revision: 2, updatedAt: 100,
    }]])
    const attempts = new Map<string, unknown>([[`${legacyId}#1`, {
      actionId: legacyId, attempt: 1, state: 'dispatched', fencingToken: 1, owner: 'legacy-owner',
      dispatchedAt: 100, revision: 1,
    }]])
    const outbox = new Map<string, unknown>([[legacyId, {
      actionId: legacyId, kind: 'apply_submission', payloadSha256: HASH, state: 'dispatched',
      createdAt: 100, updatedAt: 100,
    }]])
    const tables = new Map<string, Map<string, unknown>>([
      ['intents', intents], ['attempts', attempts], ['budgets', budgets], ['outbox', outbox],
    ])
    pool.media.set('employment_actions', { tables, global: null })
    pool.versions.set('employment_actions', 1)
    const { core } = await open(pool)
    expect(core.getIntent(legacyId)).toMatchObject({ id: legacyId, budgetId: 'weekly' })
    expect(core.getIntent(legacyId)?.budgetIds).toBeUndefined()
    expect(core.getBudget('weekly')).toMatchObject({ limit: 0, reserved: 1 })
    expect(core.getBudget('weekly')?.attemptLimit).toBeUndefined()
    const reconciled = await core.settle({
      actionId: legacyId, owner: 'legacy-owner', fencingToken: 1, outcome: 'failed', error: 'legacy cancelled',
    })
    expect(reconciled.state).toBe('failed')
    expect(reconciled.budgetIds).toEqual(['weekly'])
    expect(core.getBudget('weekly')).toMatchObject({
      attemptLimit: null, attempted: 0, reserved: 0, confirmed: 0,
    })
    expect(pool.versions.get('employment_actions')).toBe(3)
  })
})

describe('late receipt reconciliation', () => {
  it('confirms a previously failed action from receipt evidence and counts it once', async () => {
    const { core } = await open()
    await core.ensureBudget('weekly', 1)
    const reserved = await core.reserve(input('late-receipt'))
    if (reserved.kind !== 'reserved') throw new Error('reservation failed')
    const claim = await core.claim({ actionId: reserved.intent.id, owner: 'host-1', leaseMs: 1_000 })
    await core.settle({
      actionId: reserved.intent.id, owner: 'host-1', fencingToken: claim.intent.fencingToken,
      outcome: 'failed', error: 'journal missing',
    })
    expect(core.getBudget('weekly')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 0 })
    const reconciled = await core.reconcile({
      actionId: reserved.intent.id, outcome: 'confirmed', providerId: 'provider-late', receipt: 'receipt-late',
    })
    expect(reconciled).toMatchObject({ state: 'confirmed', providerId: 'provider-late', receipt: 'receipt-late' })
    expect(core.getBudget('weekly')).toMatchObject({ attempted: 1, reserved: 0, confirmed: 1 })
    expect(core.listAttempts(reserved.intent.id)).toEqual([expect.objectContaining({ state: 'confirmed' })])
    await expect(core.reconcile({
      actionId: reserved.intent.id, outcome: 'failed', error: 'too late',
    })).rejects.toThrow('not unknown')
  })
})

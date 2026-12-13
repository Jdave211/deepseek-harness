/** Action reservations, leases, settlement and reconciliation over the atomic domain mutation. */
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ActionCore } from '../src/core.ts'
import { ActionController } from '../src/controller.ts'
import { ActionRuntime } from '../src/runtime.ts'
import { actionsDomain } from '../src/domain.ts'
import type { ReserveActionInput } from '../src/types.ts'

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

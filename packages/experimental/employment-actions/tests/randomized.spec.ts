/** Seeded state-machine stress: cancellation, claim, timeout, settlement and recovery invariants. */
import { Context } from '@deepseek-ai/cordis'
import type { JournalState } from '@deepseek-ai/dsh-employment-actions'
import { ActionController } from '../src/controller.ts'
import { ActionCore } from '../src/core.ts'
import { actionsDomain } from '../src/domain.ts'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { expect, it, onTestFinished } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'

/** Deterministic pseudo-random generator. */
function random(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** Main journal double with cancellation tombstones and dispatch refusal. */
class FakeMain {
  readonly states = new Map<string, 'dispatched' | 'unknown' | 'cancelled'>()
  readonly tombstones = new Set<string>()

  cancel(id: string): JournalState {
    const state = this.states.get(id)
    if (state === 'dispatched' || state === 'unknown') return state
    this.states.set(id, 'cancelled')
    this.tombstones.add(id)
    return 'cancelled'
  }

  admit(id: string): boolean {
    if (this.states.has(id)) return false
    this.states.set(id, 'dispatched')
    return true
  }
}

it('keeps cancellation, reservations and settlement consistent across randomized sequences', async () => {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(new MemoryMediaPool())
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(actionsDomain)
  const clock = { now: 1_000 }
  const core = new ActionCore(domain, { now: () => clock.now })
  onTestFinished(async () => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  })
  await core.ensureBudget('unlimited', null)
  const main = new FakeMain()
  const controller = new ActionController(core, async id => main.cancel(id), () => clock.now)
  const next = random(20261213)

  const reserve = async (index: number): Promise<void> => {
    await core.reserve({
      idempotencyKey: `key-${String(index)}`,
      kind: 'apply_submission',
      target: { roleId: `role-${String(index)}`, origin: 'https://jobs.example.test', accountId: 'account-1' },
      budgetId: 'unlimited',
      payloadSha256: 'a'.repeat(64),
    })
  }

  const checkInvariants = (step: number): void => {
    const intents = core.listIntents()
    const budget = core.getBudget('unlimited')
    if (budget === undefined) throw new Error('budget missing')
    const held = intents.filter(intent => intent.state === 'reserved' || intent.state === 'dispatched' || intent.state === 'unknown')
    expect(budget.reserved, `step ${String(step)}: reserved count`).toBe(held.length)
    for (const intent of intents) {
      if (intent.state === 'unknown') expect(budget.reserved, `step ${String(step)}: unknown holds capacity`).toBeGreaterThan(0)
      if (main.tombstones.has(intent.id)) {
        expect(intent.state, `step ${String(step)}: cancelled never dispatches`).not.toBe('dispatched')
        expect(intent.state, `step ${String(step)}: cancelled never confirms`).not.toBe('confirmed')
      }
      if (intent.state === 'confirmed') expect(intent.providerId ?? intent.receipt, `step ${String(step)}: confirmed has evidence`).toBeDefined()
      if (intent.state === 'failed') expect(core.getOutbox(intent.id), `step ${String(step)}: failed has no outbox`).toBeUndefined()
    }
  }

  let index = 0
  for (let step = 0; step < 160; step += 1) {
    const intents = core.listIntents()
    const choice = Math.floor(next() * 7)
    if (choice === 0 || intents.length === 0) {
      await reserve(index++)
    } else if (choice === 1) {
      clock.now += Math.floor(next() * 300)
    } else if (choice === 2) {
      const candidates = intents.filter(intent => intent.state === 'reserved'
        || (intent.state === 'dispatched' && (intent.leaseExpiresAt ?? 0) <= clock.now))
      const target = candidates[Math.floor(next() * candidates.length)]
      if (target !== undefined) await core.claim({ actionId: target.id, owner: `worker-${String(step)}`, leaseMs: 100 })
    } else if (choice === 3) {
      const candidates = intents.filter(intent => intent.state === 'dispatched' && !main.states.has(intent.id))
      const target = candidates[Math.floor(next() * candidates.length)]
      if (target !== undefined) expect(main.admit(target.id)).toBe(true)
    } else if (choice === 4) {
      const candidates = intents.filter(intent => intent.state === 'dispatched' && main.states.get(intent.id) === 'dispatched')
      const target = candidates[Math.floor(next() * candidates.length)]
      if (target !== undefined) {
        const outcome = ['confirmed', 'failed', 'unknown'][Math.floor(next() * 3)] as 'confirmed' | 'failed' | 'unknown'
        await core.settle({
          actionId: target.id,
          owner: target.leaseOwner ?? '',
          fencingToken: target.fencingToken,
          outcome,
          ...outcome === 'confirmed' ? { providerId: `provider-${String(step)}` } : {},
          ...outcome === 'failed' ? { error: 'fixture failure' } : {},
          ...outcome === 'unknown' ? { error: 'fixture uncertainty' } : {},
        })
      }
    } else if (choice === 5) {
      await controller.recoverAll()
    } else {
      const target = intents[Math.floor(next() * intents.length)]
      if (target !== undefined && main.tombstones.has(target.id)) {
        expect(main.admit(target.id), `step ${String(step)}: tombstoned action refuses dispatch`).toBe(false)
      }
    }
    checkInvariants(step)
  }
})

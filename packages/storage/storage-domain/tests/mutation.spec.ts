/** Atomic conditional mutation: competing reservations and all-or-none failure. */
import { Context } from '@deepseek-ai/cordis'
import { afterEach, describe, expect, it } from 'vitest'
import { DomainFacility, defineDomain, domainTable } from '../src/index.ts'
import { MemoryMediaPool, MemoryStorageBackend } from './helpers/memory-backend.ts'
import z from 'zod'

const budgetSchema = z.object({ limit: z.number().int(), used: z.number().int() }).strict()
const reservationSchema = z.object({ id: z.string() }).strict()
const outboxSchema = z.object({ id: z.string() }).strict()

const spec = defineDomain({
  name: 'atomic_demo',
  version: 1,
  tables: {
    budget: domainTable<string, z.infer<typeof budgetSchema>>(budgetSchema),
    reservations: domainTable<string, z.infer<typeof reservationSchema>>(reservationSchema),
    outbox: domainTable<string, z.infer<typeof outboxSchema>>(outboxSchema),
  },
})

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

async function open(pool = new MemoryMediaPool()) {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(spec)
  cleanups.push(async () => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  })
  await domain.table('budget').put('main', { limit: 1, used: 0 })
  return { domain, pool }
}

describe('atomic conditional mutation', () => {
  it('lets only one of two competing reservations pass a cap', async () => {
    const { domain } = await open()
    const budget = domain.table('budget').get('main')
    if (budget === undefined) throw new Error('budget fixture missing')
    const reserve = async (id: string): Promise<boolean> => await domain.applyMutation({
      conditions: [{ table: 'budget', key: 'main', value: budget }],
      writes: [
        { table: 'budget', key: 'main', value: { limit: budget.limit, used: budget.used + 1 } },
        { table: 'reservations', key: id, value: { id } },
        { table: 'outbox', key: id, value: { id } },
      ],
    })
    const results = await Promise.all([reserve('first'), reserve('second')])
    expect(results.filter(Boolean)).toHaveLength(1)
    expect(domain.table('budget').get('main')).toEqual({ limit: 1, used: 1 })
    expect(domain.table('reservations').size).toBe(1)
    expect(domain.table('outbox').size).toBe(1)
  })

  it('leaves no partial intent, reservation or outbox record when the write fails', async () => {
    const { domain, pool } = await open()
    const budget = domain.table('budget').get('main')
    if (budget === undefined) throw new Error('budget fixture missing')
    pool.failNextWrites = 1
    await expect(domain.applyMutation({
      conditions: [{ table: 'budget', key: 'main', value: budget }],
      writes: [
        { table: 'budget', key: 'main', value: { limit: 1, used: 1 } },
        { table: 'reservations', key: 'intent', value: { id: 'intent' } },
        { table: 'outbox', key: 'intent', value: { id: 'intent' } },
      ],
    })).rejects.toThrow('injected write failure')
    expect(domain.table('budget').get('main')).toEqual(budget)
    expect(domain.table('reservations').size).toBe(0)
    expect(domain.table('outbox').size).toBe(0)
  })
})

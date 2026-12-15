/** Durable Schedule wakeups create, consume, restart, and remove recovery tasks. */
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { ActionCore } from '../src/core.ts'
import { actionsDomain } from '../src/domain.ts'
import { RecoveryWakeup, type RecoveryWakeupOptions } from '../src/wakeup.ts'

interface FakeTask {
  readonly id: string
  title: string
  prompt: string
  timing: unknown
  target: unknown
  status: 'active' | 'ended' | 'paused'
  lastDelivery?: { readonly deliveredAt: string }
}

interface FakeCreateRequest {
  readonly title: string
  readonly prompt: string
  readonly timing: unknown
  readonly target: unknown
}

interface FakeEditRequest {
  readonly id: string
  readonly action: 'delete' | 'update'
}

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** A Schedule stand-in recording create, edit, and view calls. */
function fakeSchedule(context: Context) {
  const tasks = new Map<string, FakeTask>()
  let sequence = 0
  const create = vi.fn(async (request: FakeCreateRequest): Promise<FakeTask> => {
    const id = `schedule-${String(++sequence)}`
    const task: FakeTask = { ...request, id, status: 'active' }
    tasks.set(id, task)
    return task
  })
  const edit = vi.fn(async (request: FakeEditRequest) => {
    if (request.action === 'delete') {
      const deleted = tasks.delete(request.id)
      return deleted ? { id: request.id, deleted: true } : { id: request.id, deleted: false, code: 'schedule_not_found' }
    }
    return { id: request.id, code: 'schedule_not_found' }
  })
  const view = vi.fn(async (request: { readonly id: string }) => {
    const task = tasks.get(request.id)
    return task ?? { id: request.id, code: 'schedule_not_found' }
  })
  context.provide('schedule', { create, edit, view })
  return { context, tasks, create, edit, view }
}

/** Open the action core over one in-memory medium. */
async function open(ctx: Context, pool: MemoryMediaPool, clock: { now: number }) {
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(actionsDomain)
  const close = async (): Promise<void> => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  cleanups.push(close)
  return { core: new ActionCore(domain, { now: () => clock.now }), close }
}

function options(overrides: Partial<RecoveryWakeupOptions> = {}): RecoveryWakeupOptions {
  return {
    key: 'apply',
    title: 'Apply action recovery',
    prompt: 'Reconcile in-doubt Apply actions without assuming completion.',
    delaySeconds: 60,
    maxDelaySeconds: 3_600,
    maxDeliveries: 3,
    preset: 'apply',
    hasPending: () => true,
    recover: async () => undefined,
    ...overrides,
  }
}

describe('recovery wakeups', () => {
  it('creates one owned task while pending and removes it after the delivered recovery clears work', async () => {
    const context = new Context()
    const schedule = fakeSchedule(context)
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    let pending = true
    let recoveries = 0
    const wakeup = new RecoveryWakeup(context, core, options({
      hasPending: () => pending,
      recover: async () => {
        recoveries += 1
        pending = false
      },
    }))
    wakeup.start()
    await wakeup.refresh()
    expect(schedule.create).toHaveBeenCalledTimes(1)
    expect(schedule.create.mock.calls[0]?.[0]).toEqual({
      title: 'Apply action recovery',
      prompt: 'Reconcile in-doubt Apply actions without assuming completion.',
      timing: { kind: 'after', after_seconds: 60 },
      target: { kind: 'new', create: { agentPreset: 'apply' } },
    })
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1', revision: 1 })
    expect(recoveries).toBe(0)

    const delivered = schedule.tasks.get('schedule-1')
    if (delivered === undefined) throw new Error('wakeup task was not stored')
    schedule.tasks.set('schedule-1', { ...delivered, status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' } })
    context.emit('schedule/changed')
    await wakeup.refresh()
    expect(recoveries).toBe(1)
    expect(core.getWakeup('apply')).toBeUndefined()
    expect(schedule.tasks.size).toBe(0)
    expect(schedule.edit).toHaveBeenCalledWith({ id: 'schedule-1', action: 'delete' })
    wakeup.stop()
  })

  it('backs off, caps deliveries, and resets after pending work clears', async () => {
    const context = new Context()
    const schedule = fakeSchedule(context)
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    let pending = true
    const recover = vi.fn(async () => undefined)
    const wakeup = new RecoveryWakeup(context, core, options({
      hasPending: () => pending,
      recover,
      maxDelaySeconds: 200,
      maxDeliveries: 3,
    }))
    const deliver = (id: string, deliveredAt: string): void => {
      const task = schedule.tasks.get(id)
      if (task === undefined) throw new Error(`task ${id} was not stored`)
      schedule.tasks.set(id, { ...task, status: 'ended', lastDelivery: { deliveredAt } })
    }
    wakeup.start()
    await wakeup.refresh()
    expect(schedule.create).toHaveBeenCalledTimes(1)
    expect(schedule.create.mock.calls[0]?.[0].timing).toEqual({ kind: 'after', after_seconds: 60 })
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1', handledDeliveries: 0 })

    deliver('schedule-1', '2026-12-15T00:00:00.000Z')
    await wakeup.onScheduleChanged()
    expect(recover).toHaveBeenCalledTimes(1)
    expect(schedule.create.mock.calls[1]?.[0].timing).toEqual({ kind: 'after', after_seconds: 120 })
    expect(core.getWakeup('apply')).toMatchObject({
      scheduleId: 'schedule-2', handledDeliveries: 1, lastDeliveryAt: '2026-12-15T00:00:00.000Z',
    })
    expect(schedule.tasks.has('schedule-1')).toBe(false)

    await wakeup.onScheduleChanged()
    expect(recover).toHaveBeenCalledTimes(1)

    deliver('schedule-2', '2026-12-15T00:02:00.000Z')
    await wakeup.refresh()
    expect(recover).toHaveBeenCalledTimes(2)
    expect(schedule.create.mock.calls[2]?.[0].timing).toEqual({ kind: 'after', after_seconds: 200 })
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-3', handledDeliveries: 2 })

    deliver('schedule-3', '2026-12-15T00:05:20.000Z')
    await wakeup.refresh()
    expect(recover).toHaveBeenCalledTimes(3)
    expect(schedule.create).toHaveBeenCalledTimes(3)
    expect(schedule.tasks.size).toBe(0)
    expect(core.getWakeup('apply')).toMatchObject({
      scheduleId: 'schedule-3', handledDeliveries: 3, lastDeliveryAt: '2026-12-15T00:05:20.000Z',
    })
    await wakeup.refresh()
    expect(schedule.create).toHaveBeenCalledTimes(3)
    expect(recover).toHaveBeenCalledTimes(3)

    pending = false
    await wakeup.refresh()
    expect(core.getWakeup('apply')).toBeUndefined()
    pending = true
    await wakeup.refresh()
    expect(schedule.create).toHaveBeenCalledTimes(4)
    expect(schedule.create.mock.calls[3]?.[0].timing).toEqual({ kind: 'after', after_seconds: 60 })
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-4', handledDeliveries: 0 })
    wakeup.stop()
  })

  it('does not repeat recovery for an already handled delivery', async () => {
    const context = new Context()
    const schedule = fakeSchedule(context)
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    const recover = vi.fn(async () => undefined)
    schedule.tasks.set('schedule-1', {
      id: 'schedule-1', title: 'Wakeup', prompt: 'Recover', timing: {}, target: {},
      status: 'active', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' },
    })
    await core.saveWakeup('apply', 'schedule-1', '2026-12-15T00:00:00.000Z')
    const wakeup = new RecoveryWakeup(context, core, options({ recover }))
    await wakeup.refresh()
    expect(recover).not.toHaveBeenCalled()
    expect(core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1' })
    wakeup.stop()
  })

  it('refreshes when an observed domain change affects pending work', async () => {
    const context = new Context()
    const schedule = fakeSchedule(context)
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    let pending = true
    const wakeup = new RecoveryWakeup(context, core, options({ hasPending: () => pending }))
    wakeup.start()
    await wakeup.refresh()
    expect(schedule.tasks.size).toBe(1)
    pending = false
    context.emit('domain/changed', { domain: 'employment_actions', table: 'budgets', key: 'x', operation: 'put', value: null })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(schedule.tasks.size).toBe(1)
    context.emit('domain/changed', { domain: 'employment_actions', table: 'intents', key: 'x', operation: 'put', value: null })
    await new Promise(resolve => setTimeout(resolve, 10))
    expect(schedule.tasks.size).toBe(0)
    wakeup.stop()
  })

  it('resumes an unhandled Schedule delivery after restart', async () => {
    const pool = new MemoryMediaPool()
    const clock = { now: 1_000 }
    const firstContext = new Context()
    const first = await open(firstContext, pool, clock)
    await first.core.saveWakeup('apply', 'schedule-1')
    await first.close()

    const secondContext = new Context()
    const schedule = fakeSchedule(secondContext)
    schedule.tasks.set('schedule-1', {
      id: 'schedule-1', title: 'Apply action recovery', prompt: 'Recover', timing: {}, target: {},
      status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' },
    })
    const second = await open(secondContext, pool, clock)
    let pending = true
    const recover = vi.fn(async () => { pending = false })
    const wakeup = new RecoveryWakeup(secondContext, second.core, options({
      hasPending: () => pending,
      recover,
    }))
    wakeup.start()
    await wakeup.refresh()
    expect(recover).toHaveBeenCalledTimes(1)
    expect(second.core.getWakeup('apply')).toBeUndefined()
    expect(schedule.tasks.size).toBe(0)
    wakeup.stop()
  })

  it('does nothing without a mounted Schedule service and stops after disposal', async () => {
    const context = new Context()
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    const create = vi.fn()
    const wakeup = new RecoveryWakeup(context, core, options())
    wakeup.start()
    await wakeup.refresh()
    expect(create).not.toHaveBeenCalled()
    expect(core.getWakeup('apply')).toBeUndefined()
    wakeup.stop()
    await wakeup.refresh()
    expect(core.getWakeup('apply')).toBeUndefined()
  })

  it('contains observer failures and leaves the delivery unhandled', async () => {
    const context = new Context()
    const schedule = fakeSchedule(context)
    const warn = vi.spyOn(context.logger, 'warn').mockImplementation(() => {})
    const clock = { now: 1_000 }
    const { core } = await open(context, new MemoryMediaPool(), clock)
    let failWith: Error | string = new Error('recovery unavailable')
    const recover = vi.fn(async () => {
      if (failWith instanceof Error) throw failWith
      throw failWith
    })
    await core.saveWakeup('apply', 'schedule-1')
    schedule.tasks.set('schedule-1', {
      id: 'schedule-1', title: 'Wakeup', prompt: 'Recover', timing: {}, target: {},
      status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' },
    })
    const wakeup = new RecoveryWakeup(context, core, options({ recover }))
    await wakeup.refresh()
    expect(core.getWakeup('apply')?.lastDeliveryAt).toBeUndefined()
    expect(warn).toHaveBeenCalledWith('employment-actions: recovery wakeup apply failed: recovery unavailable')
    failWith = 'plain failure'
    await wakeup.refresh()
    expect(warn).toHaveBeenLastCalledWith('employment-actions: recovery wakeup apply failed: plain failure')
    wakeup.stop()
  })
})

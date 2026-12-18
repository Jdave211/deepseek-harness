/** Apply recovery wakeups reconcile unknown actions from Main through Schedule deliveries. */
import { EventEmitter } from 'node:events'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import EmploymentActions from '@deepseek-ai/dsh-employment-actions'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished, vi } from 'vitest'
import { APPLY_RECOVERY_TITLE, applyRecoveryPrompt, ApplyActionJournal } from '../src/journal.ts'

interface FakeTask {
  readonly id: string
  title: string
  prompt: string
  timing: unknown
  target: unknown
  status: 'active' | 'ended'
  lastDelivery?: { readonly deliveredAt: string }
}

interface FakeCreateRequest {
  readonly title: string
  readonly prompt: string
  readonly timing: unknown
  readonly target: unknown
}

/** A Schedule stand-in recording create, edit, and view calls. */
function fakeSchedule(ctx: Context, tasks = new Map<string, FakeTask>()) {
  let sequence = tasks.size
  const create = vi.fn(async (request: FakeCreateRequest): Promise<FakeTask> => {
    const id = `schedule-${String(++sequence)}`
    const task: FakeTask = { ...request, id, status: 'active' }
    tasks.set(id, task)
    return task
  })
  const edit = vi.fn(async (request: { readonly id: string; readonly action: 'delete' | 'update' }) => {
    const deleted = request.action === 'delete' && tasks.delete(request.id)
    return deleted ? { id: request.id, deleted: true } : { id: request.id, deleted: false, code: 'schedule_not_found' }
  })
  const view = vi.fn(async (request: { readonly id: string }) => tasks.get(request.id) ?? { id: request.id, code: 'schedule_not_found' })
  ctx.provide('schedule', { create, edit, view })
  return { ctx, tasks, create, edit, view }
}

/** Whether a value is a plain object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Install a fake Main broker replying to the journal reconciliation request. */
function installNativeBroker(replyFor: (actionId: string) => string) {
  const sendDescriptor = Object.getOwnPropertyDescriptor(process, 'send')
  const connectedDescriptor = Object.getOwnPropertyDescriptor(process, 'connected')
  const requests: Record<string, unknown>[] = []
  Object.defineProperty(process, 'send', {
    configurable: true,
    writable: true,
    value: (message: unknown, callback?: (error: Error | null) => void): boolean => {
      if (isRecord(message) && message.type === 'employment-apply'
        && message.cancel !== true && isRecord(message.request)) {
        const request = message.request
        requests.push(request)
        const requestId = message.requestId
        if (typeof requestId === 'string' && request.op === 'reconcile' && typeof request.actionId === 'string') {
          EventEmitter.prototype.emit.call(process, 'message', {
            type: 'employment-apply', requestId,
            value: { actionId: request.actionId, state: replyFor(request.actionId) },
          })
        }
        callback?.(null)
      } else {
        callback?.(null)
      }
      return true
    },
  })
  Object.defineProperty(process, 'connected', { configurable: true, value: true })
  onTestFinished(() => {
    if (sendDescriptor === undefined) Reflect.deleteProperty(process, 'send')
    else Object.defineProperty(process, 'send', sendDescriptor)
    if (connectedDescriptor === undefined) Reflect.deleteProperty(process, 'connected')
    else Object.defineProperty(process, 'connected', connectedDescriptor)
  })
  return { requests }
}

/** Open one Host context over the shared pool. */
async function openHost(pool: MemoryMediaPool, tasks?: Map<string, FakeTask>) {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.provide('storageDomain', facility)
  await ctx.plugin(EmploymentActions)
  const close = async (): Promise<void> => {
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  const schedule = fakeSchedule(ctx, tasks)
  return { ctx, close, schedule }
}

/** Wait for queued observer passes to settle. */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 10))
}

/** Create one unknown Apply action with an active reservation. */
async function unknownAction(core: Context['employmentActions']['core'], id: string): Promise<ActionId> {
  await core.ensureBudget('weekly', 1)
  const actionId = brandString<ActionId>(id)
  const reserved = await core.reserve({
    actionId, idempotencyKey: `${id}-key`, kind: 'apply_submission',
    target: { roleId: 'role-1', origin: 'https://jobs.example.test' },
    budgetId: 'weekly', payloadSha256: 'a'.repeat(64),
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  const claim = await core.claim({ actionId, owner: 'apply-submit', leaseMs: 60_000 })
  await core.settle({
    actionId, owner: 'apply-submit', fencingToken: claim.intent.fencingToken,
    outcome: 'unknown', error: 'reply lost',
  })
  return actionId
}

it('arms a Schedule wakeup for an unknown action and reconciles on delivery', async () => {
  const pool = new MemoryMediaPool()
  const host = await openHost(pool)
  onTestFinished(host.close)
  let journalState = 'unknown'
  const broker = installNativeBroker(() => journalState)
  const actionId = await unknownAction(host.ctx.employmentActions.core, 'unknown-action')
  await host.ctx.plugin(ApplyActionJournal, { recoveryIntervalMs: 60_000 })
  await settle()
  expect(broker.requests).toEqual([{ op: 'reconcile', actionId }])
  expect(host.schedule.create).toHaveBeenCalledWith(expect.objectContaining({
    title: APPLY_RECOVERY_TITLE, prompt: applyRecoveryPrompt(),
    timing: { kind: 'after', after_seconds: 60 }, target: { kind: 'new', create: { agentPreset: 'apply' } },
  }))
  expect(host.ctx.employmentActions.core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1' })
  expect(host.ctx.employmentActions.core.getIntent(actionId)?.state).toBe('unknown')

  const delivered = host.schedule.tasks.get('schedule-1')
  if (delivered === undefined) throw new Error('wakeup task was not stored')
  host.schedule.tasks.set('schedule-1', { ...delivered, status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' } })
  journalState = 'cancelled'
  host.ctx.emit('schedule/changed')
  await settle()
  expect(host.ctx.employmentActions.core.getIntent(actionId)?.state).toBe('failed')
  expect(host.ctx.employmentActions.core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
  expect(host.ctx.employmentActions.core.getWakeup('apply')).toBeUndefined()
  expect(host.schedule.tasks.size).toBe(0)
})

it('resumes reconciliation from a delivered wakeup after a restart', async () => {
  const pool = new MemoryMediaPool()
  const host = await openHost(pool)
  let journalState = 'unknown'
  const broker = installNativeBroker(() => journalState)
  const actionId = await unknownAction(host.ctx.employmentActions.core, 'restart-action')
  await host.ctx.plugin(ApplyActionJournal, { recoveryIntervalMs: 1_000 })
  await settle()
  expect(host.ctx.employmentActions.core.getWakeup('apply')).toMatchObject({ scheduleId: 'schedule-1' })
  const tasks = host.schedule.tasks
  await host.close()

  // The one-shot task delivered while the previous Host was stopping.
  const delivered = tasks.get('schedule-1')
  if (delivered === undefined) throw new Error('persisted wakeup task was not found')
  tasks.set('schedule-1', { ...delivered, status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:01.000Z' } })
  journalState = 'cancelled'
  const restarted = await openHost(pool, tasks)
  onTestFinished(restarted.close)
  await restarted.ctx.plugin(ApplyActionJournal, { recoveryIntervalMs: 1_000 })
  await settle()
  expect(broker.requests.length).toBeGreaterThanOrEqual(2)
  expect(restarted.ctx.employmentActions.core.getIntent(actionId)?.state).toBe('failed')
  expect(restarted.ctx.employmentActions.core.getWakeup('apply')).toBeUndefined()
  expect(restarted.schedule.tasks.size).toBe(0)
})

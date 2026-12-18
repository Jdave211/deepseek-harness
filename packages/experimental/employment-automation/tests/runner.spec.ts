/** The managed full-send run follows the saved automation policy across restarts. */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import EmploymentNotifications from '@deepseek-ai/dsh-employment-notifications'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { DEFAULT_APPLY_AUTOMATION, type ApplyAutomationSettings } from '../src/automation-settings.ts'
import { automationDomain, observeScheduledRunOutcome, reconcileScheduledRun, scheduledRunPrompt, SCHEDULED_RUN_TITLE } from '../src/runner.ts'

interface FakeTask {
  id: string
  title: string
  prompt: string
  timing: unknown
  active?: boolean
  lastDelivery?: { readonly messageId: string; readonly targetSessionId: string }
}

type CreateFn = (request: FakeCreateRequest) => Promise<FakeTask>
type EditFn = (request: FakeEditRequest) => Promise<unknown>

/** Request the fake records for one created task. */
interface FakeCreateRequest {
  title: string
  prompt: string
  timing: unknown
  target: unknown
}

/** Edit request the runner sends for an existing task. */
interface FakeEditRequest {
  id: string
  action: 'update' | 'delete'
  patch?: Partial<FakeTask>
}

/** A schedule service recording the calls the runner makes. */
function fakeSchedule(): {
  context: Context
  tasks: Map<string, FakeTask>
  create: ReturnType<typeof vi.fn<CreateFn>>
  edit: ReturnType<typeof vi.fn<EditFn>>
  drop: (id: string) => void
} {
  const tasks = new Map<string, FakeTask>()
  let sequence = 0
  const create = vi.fn<CreateFn>(async (request) => {
    const id = `schedule-${String(++sequence)}`
    tasks.set(id, { ...request, id })
    return { ...request, id }
  })
  const edit = vi.fn<EditFn>(async (request) => {
    if (request.action === 'delete') {
      tasks.delete(request.id)
      return { id: request.id, deleted: true }
    }
    const task = tasks.get(request.id)
    if (task === undefined) return { id: request.id, code: 'schedule_not_found' }
    const updated: FakeTask = { ...task, ...request.patch }
    tasks.set(request.id, updated)
    return updated
  })
  const context = new Context()
  context.provide('schedule', {
    create,
    edit,
    list: async () => ({ items: [...tasks.values()], shown: tasks.size, total: tasks.size, limit: 500, offset: 0 }),
  })
  return { context, tasks, create, edit, drop: (id) => { tasks.delete(id) } }
}

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Join the fake schedule to a real storage facility over a memory medium. */
async function bench(settings: ApplyAutomationSettings = DEFAULT_APPLY_AUTOMATION) {
  const schedule = fakeSchedule()
  const pool = new MemoryMediaPool()
  const backend = new MemoryStorageBackend(pool)
  schedule.context.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(schedule.context, { backend: 'memory' })
  schedule.context.provide('storageDomain', facility)
  cleanups.push(async () => {
    await schedule.context.fiber.dispose()
    await facility.closeAll()
  })
  await schedule.context.plugin(EmploymentNotifications, { inApp: true, desktop: false })
  const domain = await facility.open(automationDomain)
  cleanups.push(async () => { await domain.close() })
  const reconcile = async (next: ApplyAutomationSettings = settings): Promise<void> => {
    await reconcileScheduledRun(schedule.context, domain, next)
  }
  const state = async (): Promise<unknown> => domain.table('runner').get('scheduled-run')
  return { ...schedule, domain, notifications: schedule.context.employmentNotifications, reconcile, state }
}

const fullSend: ApplyAutomationSettings = {
  ...DEFAULT_APPLY_AUTOMATION, mode: 'full-send', perRun: 3, weeklyCap: 9, cadenceDays: 3,
  captchaSolver: 'twocaptcha', captchaBudget: 3, captchaSpendCapUSD: 5, captchaAttemptPriceUSD: 0.01,
  captchaPriceSource: 'provider-list', captchaPriceVersion: '2026-12-17',
}

describe('scheduled full-send runs', () => {
  it('creates nothing while review mode is selected', async () => {
    const benchRun = await bench()
    await benchRun.reconcile()
    expect(benchRun.create).not.toHaveBeenCalled()
    expect(await benchRun.state()).toBeUndefined()
  })

  it('arms one recurring Apply task with the saved limits', async () => {
    const benchRun = await bench(fullSend)
    await benchRun.reconcile()
    expect(benchRun.create).toHaveBeenCalledTimes(1)
    const [request] = benchRun.create.mock.calls[0]!
    expect(request.title).toBe(SCHEDULED_RUN_TITLE)
    expect(request.timing).toEqual({ kind: 'every', every_seconds: 3 * 86_400 })
    expect(request.target).toEqual({ kind: 'new', create: { agentPreset: 'apply' } })
    expect(request.prompt).toContain('at most 3 roles')
    expect(request.prompt).toContain('9 submitted applications')
    expect(request.prompt).toContain('You may create an account when a site requires one.')
    expect(request.prompt).toContain('browser_navigate')
    expect(request.prompt).not.toContain('standing grant')
    expect(request.prompt).toContain('You may solve a supported CAPTCHA using the configured twocaptcha solver, within 3 attempts and $5 estimated spend')
    expect(request.prompt).toContain('price $0.01 per attempt, provider-list 2026-12-17')
    expect(request.prompt).toContain('apply_jobs')
    expect(request.prompt).toContain('apply_submit')
    expect(request.prompt).toContain('reconcile')
    expect(request.prompt).not.toContain('apply_record')
    expect(await benchRun.state()).toEqual(expect.objectContaining({ scheduleId: 'schedule-1' }))
  })

  it('reuses the same task across restarts and rewrites it when a limit changes', async () => {
    const benchRun = await bench(fullSend)
    await benchRun.reconcile()
    await benchRun.reconcile()
    expect(benchRun.create).toHaveBeenCalledTimes(1)
    await benchRun.reconcile({ ...fullSend, perRun: 5 })
    expect(benchRun.create).toHaveBeenCalledTimes(1)
    const [editCall] = benchRun.edit.mock.calls[0]!
    expect(editCall).toMatchObject({ id: 'schedule-1', action: 'update' })
    expect(editCall.patch?.prompt).toContain('at most 5 roles')
  })

  it('removes the managed task when full send is turned off', async () => {
    const benchRun = await bench(fullSend)
    await benchRun.reconcile()
    await benchRun.reconcile({ ...fullSend, mode: 'review' })
    expect(benchRun.tasks.size).toBe(0)
    expect(await benchRun.state()).toBeUndefined()
  })

  it('replaces a task the user deleted', async () => {
    const benchRun = await bench(fullSend)
    await benchRun.reconcile()
    benchRun.drop('schedule-1')
    await benchRun.reconcile()
    expect(benchRun.create).toHaveBeenCalledTimes(2)
    expect(await benchRun.state()).toEqual(expect.objectContaining({ scheduleId: 'schedule-2' }))
  })
})

it('emits one notification for each managed scheduled-run delivery', async () => {
  const benchRun = await bench(fullSend)
  await benchRun.reconcile()
  const task = benchRun.tasks.get('schedule-1')
  if (task === undefined) throw new Error('scheduled task was not created')
  benchRun.tasks.set('schedule-1', {
    ...task,
    lastDelivery: { messageId: 'message-1', targetSessionId: 'session-run-1' },
  })
  await observeScheduledRunOutcome(benchRun.context, benchRun.domain)
  expect(await benchRun.notifications.list()).toEqual([expect.objectContaining({
    kind: 'scheduled_run_delivered',
    severity: 'info',
    dedupeKey: 'automation:scheduled-run-delivered:schedule-1:message-1',
    deepLink: {
      sessionId: 'session-run-1', taskId: 'schedule-1', recordKind: 'schedule_task', recordId: 'schedule-1',
    },
  })])
  await observeScheduledRunOutcome(benchRun.context, benchRun.domain)
  expect(await benchRun.notifications.list()).toHaveLength(1)
  benchRun.tasks.set('schedule-1', {
    ...task,
    lastDelivery: { messageId: 'message-2', targetSessionId: 'session-run-2' },
  })
  await observeScheduledRunOutcome(benchRun.context, benchRun.domain)
  expect(await benchRun.notifications.list()).toHaveLength(2)
})


describe('scheduled run outcome notifications', () => {
  function sessionWith(reason: string | undefined) {
    return {
      readEvents: async () => reason === undefined ? [] : [{
        type: 'turn/end', data: { turn: 1, reason: { kind: reason } },
      }],
    }
  }

  async function outcomeBench(reason: string | undefined, blocked = false) {
    const benchRun = await bench(fullSend)
    await benchRun.reconcile()
    const task = benchRun.tasks.get('schedule-1')
    if (task === undefined) throw new Error('missing scheduled task')
    benchRun.tasks.set('schedule-1', { ...task, lastDelivery: { messageId: 'message-1', targetSessionId: 'session-run-1' } })
    benchRun.context.provide('sessions', {
      get: (id: string) => id === 'session-run-1' ? sessionWith(reason) : undefined,
    })
    benchRun.context.provide('employmentActions', {
      core: { blockedCheckpoints: () => blocked ? [{ taskId: 'session-run-1', state: 'blocked' }] : [] },
    })
    return benchRun
  }

  it('emits completed, failed and blocked outcomes with dedupe and restart-safe keys', async () => {
    const completed = await outcomeBench('completed')
    await observeScheduledRunOutcome(completed.context, completed.domain)
    await observeScheduledRunOutcome(completed.context, completed.domain)
    expect(await completed.notifications.list()).toEqual([
      expect.objectContaining({ kind: 'scheduled_run_delivered' }),
      expect.objectContaining({
        kind: 'scheduled_run_completed', severity: 'info',
        dedupeKey: 'automation:scheduled-run-completed:schedule-1:message-1',
        deepLink: { sessionId: 'session-run-1', taskId: 'schedule-1', recordKind: 'schedule_task', recordId: 'schedule-1' },
      }),
    ])

    const failed = await outcomeBench('error')
    await observeScheduledRunOutcome(failed.context, failed.domain)
    expect(await failed.notifications.list()).toContainEqual(expect.objectContaining({
      kind: 'scheduled_run_failed', severity: 'error',
      dedupeKey: 'automation:scheduled-run-failed:schedule-1:message-1',
    }))

    const blocked = await outcomeBench('completed', true)
    await observeScheduledRunOutcome(blocked.context, blocked.domain)
    expect(await blocked.notifications.list()).toContainEqual(expect.objectContaining({
      kind: 'scheduled_run_blocked', severity: 'warning',
      dedupeKey: 'automation:scheduled-run-blocked:schedule-1:message-1',
    }))

    const turnBlocked = await outcomeBench('blocked')
    await observeScheduledRunOutcome(turnBlocked.context, turnBlocked.domain)
    expect(await turnBlocked.notifications.list()).toContainEqual(expect.objectContaining({ kind: 'scheduled_run_blocked' }))

    const pending = await outcomeBench(undefined)
    await observeScheduledRunOutcome(pending.context, pending.domain)
    expect(await pending.notifications.list()).toHaveLength(1)
  })
})

it('explains disabled CAPTCHA solving when the solver or price basis is missing', () => {
  const enabled = { ...fullSend, captchaSolver: 'none' as const }
  expect(scheduledRunPrompt(enabled)).toContain('no solver is selected')
  const unpriced = { ...fullSend, captchaSolver: 'twocaptcha' as const, captchaSpendCapUSD: 0 }
  expect(scheduledRunPrompt(unpriced)).toContain('positive weekly spend cap')
  const priced = { ...fullSend, captchaSolver: 'local' as const, captchaAttemptPriceUSD: 0 }
  expect(scheduledRunPrompt(priced)).toContain('configured local solver')
  const model = { ...fullSend, captchaSolver: 'model' as const, captchaAttemptPriceUSD: 0 }
  expect(scheduledRunPrompt(model)).toContain('browser_screenshot')
  expect(scheduledRunPrompt(model)).toContain('browser_click_at')
  const off = { ...fullSend, mode: 'review' as const, captcha: false }
  expect(scheduledRunPrompt(off)).toContain('Do not solve CAPTCHAs')
})

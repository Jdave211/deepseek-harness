/** Exercise the real Schedule service over durable in-memory storage: deliver one task and reopen after restart. */
import { Context } from '../../vendor/cordis/src/index.ts'
import AgentRegistry, { type Agent } from '../../packages/core/agent/src/index.ts'
import type { UserMessage } from '../../packages/core/session/src/index.ts'
import type { SessionId } from '../../packages/core/session/src/index.ts'
import { brandString } from '../../packages/util/brand/src/index.ts'
import { createLiveSession, MemorySessionDataService, unsupportedInbox, unsupportedModel } from '../../packages/test-support/agent-loop-testkit/src/index.ts'
import SessionProjectionRegistry from '../../packages/session/session-projection/src/index.ts'
import SessionStore from '../../packages/core/session-store/src/index.ts'
import SystemPrompt from '../../packages/core/system-prompt/src/index.ts'
import ToolRuntime from '../../packages/core/tools/src/index.ts'
import * as NativeToolRegistry from '../../packages/core/tool-registry-native/src/index.ts'
import Storage from '../../packages/storage/storage/src/index.ts'
import { DomainFacility } from '../../packages/storage/storage-domain/src/index.ts'
import { MemoryMediaPool, MemoryStorageBackend } from '../../packages/storage/storage-domain/tests/helpers/memory-backend.ts'
import ScheduleService from '../../packages/schedule/schedule/src/index.ts'
import type { ScheduleId } from '../../packages/schedule/schedule/src/types.ts'

interface CapturingAgent extends Agent {
  followup: ((message: UserMessage) => void) & { readonly calls: UserMessage[] }
}

/** Build a structural Agent stub that records delivered Schedule messages. */
async function makeAgent(ctx: Context, sessionId: string): Promise<CapturingAgent> {
  const session = await createLiveSession(ctx, { id: brandString<SessionId>(sessionId) })
  const calls: UserMessage[] = []
  const followup = Object.assign((message: UserMessage) => { calls.push(message) }, { calls })
  return {
    id: session.id, session, ctx: ctx.extend(), options: {}, status: 'idle', model: unsupportedModel(), inbox: unsupportedInbox(),
    followup, inject() {}, send() {}, steer() {}, cancel() {}, whenIdle: async () => {},
    runMaintenance: operation => operation(new AbortController().signal),
  }
}

/** Mount the real Schedule plugin over an in-memory medium and return its context, agent and delivered captures. */
async function boot(pool: MemoryMediaPool, delivered: readonly string[]): Promise<{ readonly ctx: Context; readonly service: ScheduleService; readonly agent: CapturingAgent }> {
  const ctx = new Context()
  await ctx.plugin(SessionStore)
  await ctx.plugin(MemorySessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(AgentRegistry)
  await ctx.plugin(SystemPrompt, {})
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(Storage)
  const backend = new MemoryStorageBackend(pool)
  ctx.effect(() => ctx.storage.backend.register('fixture', backend))
  ctx.effect(() => async () => { await backend.close() })
  const facility = new DomainFacility(ctx, { backend: 'fixture' })
  ctx.effect(() => {
    const unmount = ctx.storage.mount('domain', facility)
    ctx.provide('storageDomain', facility)
    return async () => { await facility.closeAll(); unmount() }
  })
  const agent = await makeAgent(ctx, delivered[0] ?? 'schedule-check-session')
  const targetId = agent.session.id
  ctx.provide('sessionController', {
    resolveAgent: async (sessionId: SessionId) => {
      if (sessionId !== targetId) throw new Error('missing Session')
      return { agent }
    },
    create: async () => ({ sessionId: targetId }),
  } as never)
  const stat = async (sessionId: SessionId) => ({
    header: { version: 1, id: sessionId, createdAt: 0, isSeeded: false },
    revision: brandString(`check:${sessionId}`),
  })
  ctx.provide('sessionPersistence', { stat } as never)
  ctx.on('session/flush', async () => {})
  await ctx.plugin(ScheduleService, {})
  return { ctx, service: ctx.schedule, agent }
}

async function main(): Promise<void> {
  const pool = new MemoryMediaPool()
  const first = await boot(pool, ['schedule-check-session'])
  const created = await first.service.create({
    title: 'Career Harness schedule check',
    prompt: 'Verify one Schedule delivery and durable receipt.',
    timing: { kind: 'after', after_seconds: 3600 },
    target: { kind: 'session', sessionId: first.agent.session.id },
  })
  const taskId = brandString<ScheduleId>(created.id)
  const run = await first.service.run({ id: taskId })
  const delivered = first.agent.followup.calls
  const view = await first.service.view({ id: taskId })
  const history = await first.service.history({ id: taskId, limit: 10 })
  const firstChecks = {
    deliveredMessage: delivered.length === 1 && delivered[0]?.source.kind === 'schedule',
    recordedReceipt: !('code' in view) && view.lastDelivery !== undefined
      && delivered[0]?.id === view.lastDelivery.messageId,
    historyRecorded: !('code' in history) && history.records.length === 1,
    runAccepted: !('code' in run),
  }
  await first.ctx.fiber.dispose()

  const second = await boot(pool, ['schedule-check-session'])
  const restartedView = await second.service.view({ id: taskId })
  const restartedHistory = await second.service.history({ id: taskId, limit: 10 })
  const restartChecks = {
    taskSurvivedRestart: !('code' in restartedView),
    receiptSurvivedRestart: !('code' in restartedView) && restartedView.lastDelivery !== undefined,
    historySurvivedRestart: !('code' in restartedHistory) && restartedHistory.records.length === 1,
  }
  await second.service.edit({ id: taskId, action: 'delete' })
  await second.ctx.fiber.dispose()
  const passed = Object.values(firstChecks).every(Boolean) && Object.values(restartChecks).every(Boolean)
  console.log(JSON.stringify({
    checkedAt: new Date().toISOString(),
    check: 'real Schedule service delivery and durable reopen',
    passed,
    firstChecks,
    restartChecks,
    note: 'In-process check only; a live Desktop occurrence and missed-occurrence recovery remain manual live validation.',
  }, null, 2))
  if (!passed) process.exitCode = 1
}

await main()

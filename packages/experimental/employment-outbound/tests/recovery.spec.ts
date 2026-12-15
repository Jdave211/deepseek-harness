/** Host-level outbound recovery arms and clears one durable Schedule wakeup. */
import { createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import EmploymentActions from '@deepseek-ai/dsh-employment-actions'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import OutboundStore from '@deepseek-ai/dsh-employment-outbound/store'
import * as OutboundModule from '@deepseek-ai/dsh-employment-outbound'
import {
  hasPendingOutboundRecovery, OUTBOUND_RECOVERY_TITLE, outboundRecoveryPrompt, OutboundRecovery,
} from '@deepseek-ai/dsh-employment-outbound/recovery'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import { expect, it, onTestFinished, vi } from 'vitest'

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
function fakeSchedule(ctx: Context) {
  const tasks = new Map<string, FakeTask>()
  let sequence = 0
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

/** Boot the Host services Outbound recovery needs. */
async function harness() {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  const backend = new MemoryStorageBackend(new MemoryMediaPool())
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.provide('storageDomain', facility)
  await ctx.plugin(EmploymentActions)
  await ctx.plugin(OutboundStore)
  return { ctx, actions: ctx.employmentActions.core, core: ctx.outboundStore.core }
}

/** Wait for queued observer passes to settle. */
async function settle(): Promise<void> {
  await new Promise(resolve => setTimeout(resolve, 10))
}

/** Create one contact and message draft. */
async function draftFixture(core: Context['outboundStore']['core']) {
  const contact = await core.saveContact({ name: 'Ada', address: 'ada@example.test', source: 'company page' })
  return await core.draftMessage({ contactId: contact.id, subject: 'Role', body: 'Hello' })
}

it('arms a wakeup for an in-doubt outbound action and removes it after recovery', async () => {
  const { ctx, actions, core } = await harness()
  const schedule = fakeSchedule(ctx)
  const message = await draftFixture(core)
  await actions.ensureBudget('outbound-sends', null)
  const actionId = brandString<ActionId>(`outbound-${message.id}`)
  const reserved = await actions.reserve({
    actionId, idempotencyKey: `outbound:${message.id}:1`, kind: 'outbound_send',
    target: { recipient: 'ada@example.test', accountId: 'mail-account' },
    budgetId: 'outbound-sends', payloadSha256: message.bodySha256,
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  const claim = await actions.claim({ actionId, owner: 'outbound-send', leaseMs: 60_000 })
  await core.markQueued(message.id, actionId)
  await actions.settle({ actionId, owner: 'outbound-send', fencingToken: claim.intent.fencingToken, outcome: 'unknown', error: 'provider timeout' })
  await core.markSendUnknown(message.id)
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)

  let accepted = false
  ctx.provide('outboundProvider', {
    send: async () => { throw new Error('not used') },
    lookup: async () => { throw new Error('not used') },
    lookupAction: async () => accepted ? {
      accepted: true, providerMessageId: 'provider-recovered', recipient: 'ada@example.test',
      bodySha256: createHash('sha256').update('Hello').digest('hex'),
    } : undefined,
  })
  await ctx.plugin(OutboundRecovery, { recoveryIntervalMs: 5_000 })
  await settle()
  expect(ctx.employmentActions.core.getWakeup('outbound')).toMatchObject({ scheduleId: 'schedule-1' })
  expect(schedule.create).toHaveBeenCalledWith(expect.objectContaining({
    title: OUTBOUND_RECOVERY_TITLE, prompt: outboundRecoveryPrompt(), timing: { kind: 'after', after_seconds: 5 },
    target: { kind: 'new', create: { agentPreset: 'outbound' } },
  }))
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)
  accepted = true
  const wakeupTask = schedule.tasks.get('schedule-1')
  if (wakeupTask === undefined) throw new Error('wakeup task was not stored')
  schedule.tasks.set('schedule-1', {
    ...wakeupTask, status: 'ended', lastDelivery: { deliveredAt: '2026-12-15T00:00:00.000Z' },
  })
  ctx.emit('schedule/changed')
  await settle()
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)
  expect(ctx.employmentActions.core.getWakeup('outbound')).toBeUndefined()
  expect(schedule.tasks.size).toBe(0)
})

it('stays idle when nothing needs recovery and ignores a missing action reference', async () => {
  const { ctx, core } = await harness()
  const schedule = fakeSchedule(ctx)
  const message = await draftFixture(core)
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)
  await ctx.plugin(OutboundRecovery)
  await settle()
  expect(schedule.create).not.toHaveBeenCalled()
  expect(ctx.employmentActions.core.getWakeup('outbound')).toBeUndefined()

  // A missing action reference is ignored by pending detection.
  await core.markQueued(message.id, 'missing-action')
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)
})

it('treats terminal message divergence from the action ledger as pending', async () => {
  const { ctx, actions, core } = await harness()
  const sentMessage = await draftFixture(core)
  const confirmedAction = brandString<ActionId>('confirmed-action')
  await actions.ensureBudget('outbound-sends', null)
  const reserved = await actions.reserve({
    actionId: confirmedAction, idempotencyKey: 'confirmed-key', kind: 'outbound_send',
    target: { recipient: 'ada@example.test', accountId: 'mail-account' },
    budgetId: 'outbound-sends', payloadSha256: sentMessage.bodySha256,
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  const claim = await actions.claim({ actionId: confirmedAction, owner: 'outbound-send', leaseMs: 60_000 })
  await actions.settle({
    actionId: confirmedAction, owner: 'outbound-send', fencingToken: claim.intent.fencingToken,
    outcome: 'confirmed', providerId: 'provider-1',
  })
  await core.markQueued(sentMessage.id, confirmedAction)
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)
  await core.markSent(sentMessage.id, { providerMessageId: 'provider-1', acceptedAt: Date.now() })
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)

  const failedMessage = await draftFixture(core)
  const failedAction = brandString<ActionId>('failed-action')
  const failedReserve = await actions.reserve({
    actionId: failedAction, idempotencyKey: 'failed-key', kind: 'outbound_send',
    target: { recipient: 'ada@example.test', accountId: 'mail-account' },
    budgetId: 'outbound-sends', payloadSha256: failedMessage.bodySha256,
  })
  if (failedReserve.kind !== 'reserved') throw new Error('reservation failed')
  const failedClaim = await actions.claim({ actionId: failedAction, owner: 'outbound-send', leaseMs: 60_000 })
  await actions.settle({
    actionId: failedAction, owner: 'outbound-send', fencingToken: failedClaim.intent.fencingToken,
    outcome: 'failed', error: 'rejected',
  })
  await core.markQueued(failedMessage.id, failedAction)
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)
  await core.markFailed(failedMessage.id, 'rejected')
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)
})

it('recovers a sent message whose action stayed unknown or was still leased', async () => {
  const { ctx, actions, core } = await harness()
  const message = await draftFixture(core)
  await actions.ensureBudget('outbound-sends', null)
  const actionId = brandString<ActionId>('sent-action')
  const reserved = await actions.reserve({
    actionId, idempotencyKey: 'sent-key', kind: 'outbound_send',
    target: { recipient: 'ada@example.test', accountId: 'mail-account' },
    budgetId: 'outbound-sends', payloadSha256: message.bodySha256,
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  const claim = await actions.claim({ actionId, owner: 'outbound-send', leaseMs: 60_000 })
  await actions.settle({
    actionId, owner: 'outbound-send', fencingToken: claim.intent.fencingToken,
    outcome: 'unknown', error: 'lost reply',
  })
  await core.markQueued(message.id, actionId)
  await core.markSent(message.id, { providerMessageId: 'provider-1', acceptedAt: Date.now() })
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)
  const repaired = await OutboundModule.recoverOutbound(ctx)
  expect(repaired).toBe(1)
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)

  const leased = await draftFixture(core)
  const leasedId = brandString<ActionId>('leased-action')
  const leasedReserve = await actions.reserve({
    actionId: leasedId, idempotencyKey: 'leased-key', kind: 'outbound_send',
    target: { recipient: 'ada@example.test', accountId: 'mail-account' },
    budgetId: 'outbound-sends', payloadSha256: leased.bodySha256,
  })
  if (leasedReserve.kind !== 'reserved') throw new Error('reservation failed')
  await actions.claim({ actionId: leasedId, owner: 'outbound-send', leaseMs: 60_000 })
  await core.markQueued(leased.id, leasedId)
  await core.markSent(leased.id, { providerMessageId: 'provider-2', acceptedAt: Date.now() })
  expect(hasPendingOutboundRecovery(ctx)).toBe(true)
  expect(await OutboundModule.recoverOutbound(ctx)).toBe(1)
  expect(hasPendingOutboundRecovery(ctx)).toBe(false)
})

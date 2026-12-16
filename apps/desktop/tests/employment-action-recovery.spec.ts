/** Delayed dispatch, expired lease and Main cancellation acknowledgement leave zero effects. */
import { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ActionId } from '@deepseek-ai/dsh-employment-actions'
import { ActionController } from '@deepseek-ai/dsh-employment-actions/src/controller.ts'
import { ActionCore } from '@deepseek-ai/dsh-employment-actions/src/core.ts'
import { actionsDomain } from '@deepseek-ai/dsh-employment-actions/src/domain.ts'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { expect, it, onTestFinished } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../packages/storage/storage-domain/tests/helpers/memory-backend.ts'
import { EmploymentVault } from '../src/employment-vault.ts'

it('cancels an undispatched delayed action before releasing capacity', async () => {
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

  const vault = new EmploymentVault('/tmp/does-not-matter.json', { seal: value => value, open: value => value })
  const origin = 'https://jobs.example.test'
  const grant = vault.grant(origin, ['apply'], 1, 1, 0)
  await core.ensureBudget('weekly', 1)
  const actionId = brandString<ActionId>('delayed-action')
  const reserved = await core.reserve({
    actionId,
    idempotencyKey: 'delayed-key',
    kind: 'apply_submission',
    target: { roleId: 'role-1', origin, accountId: 'account-1' },
    budgetId: 'weekly',
    payloadSha256: 'a'.repeat(64),
  })
  if (reserved.kind !== 'reserved') throw new Error('reservation failed')
  await core.claim({ actionId, owner: 'delayed-worker', leaseMs: 100 })
  clock.now = 1_200

  const controller = new ActionController(core, async id => vault.cancelUndispatched(id), () => clock.now)
  const outcomes = await controller.recoverAll()
  expect(outcomes).toEqual([expect.objectContaining({ actionId, journalState: 'cancelled', resolution: 'failed' })])

  let effects = 0
  expect(() => {
    vault.reserve(origin, 'apply', 'late-operation', actionId)
    effects += 1
  }).toThrow('APPLY_ACTION_CANCELLED')
  expect(effects).toBe(0)
  expect(vault.journalState(actionId)).toBe('cancelled')
  expect(vault.state().grants[0]?.usedActions).toBe(0)
  expect(core.getIntent(actionId)?.state).toBe('failed')
  expect(core.getBudget('weekly')).toMatchObject({ reserved: 0, confirmed: 0 })
  expect(core.getOutbox(actionId)).toBeUndefined()
  expect(grant.usedActions).toBe(0)
})

/** Durable notification emission, deduplication, acknowledgement, channels and watch delivery. */
import { readFileSync } from 'node:fs'
import { afterEach, describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { DomainFacility, type Domain } from '@deepseek-ai/dsh-storage-domain'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../storage/storage-domain/tests/helpers/memory-backend.ts'
import EmploymentNotifications, { type Config as NotificationConfig } from '../src/index.ts'
import { NotificationCore } from '../src/core.ts'
import { notificationsDomain } from '../src/domain.ts'
import type { NotificationInput } from '../src/types.ts'

/** Shared result accepted by the durable notifications suite. */
interface OpenNotifications {
  readonly ctx: Context
  readonly service: EmploymentNotifications
  readonly close: () => Promise<void>
}

const cleanups: (() => Promise<void>)[] = []

afterEach(async () => {
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
})

/** Open one notification service over a memory medium. */
async function open(
  pool = new MemoryMediaPool(),
  config: Partial<NotificationConfig> = {},
): Promise<OpenNotifications> {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  ctx.provide('storageDomain', facility)
  await ctx.plugin(EmploymentNotifications, { inApp: true, desktop: false, mutedKinds: [], ...config })
  const close = async (): Promise<void> => {
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  cleanups.push(close)
  return { ctx, service: ctx.employmentNotifications, close }
}

/** Open one notification domain directly for deterministic clock checks. */
async function openDomain(pool = new MemoryMediaPool()): Promise<{
  readonly domain: Domain<typeof notificationsDomain>
  readonly close: () => Promise<void>
}> {
  const ctx = new Context()
  const backend = new MemoryStorageBackend(pool)
  ctx.provide('storage', { backend: { get: () => backend } })
  const facility = new DomainFacility(ctx, { backend: 'memory', routes: {} })
  const domain = await facility.open(notificationsDomain)
  const close = async (): Promise<void> => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  }
  cleanups.push(close)
  return { domain, close }
}

const event: NotificationInput = {
  kind: 'draft_blocked',
  severity: 'warning',
  dedupeKey: 'apply:draft-blocked:draft-1:2',
  deepLink: { sessionId: 'session-1', taskId: 'task-1', recordKind: 'draft', recordId: 'draft-1' },
}

/** Pull one value from an async iterator and fail when the stream ended early. */
async function nextValue<T>(iterator: AsyncIterator<T>): Promise<T> {
  const item = await iterator.next()
  if (item.done) throw new Error('expected one notification snapshot')
  return item.value
}

describe('durable notifications', () => {
  it('pins one notification payload against the keyless fixture', async () => {
    const fixture = JSON.parse(readFileSync(new URL('./fixtures/notification-payload.json', import.meta.url), 'utf8')) as {
      input: NotificationInput
      channels: ('in-app' | 'desktop')[]
      now: number
      expected: unknown
    }
    const { domain } = await openDomain()
    const core = new NotificationCore(domain, { now: () => fixture.now })
    const result = await core.emit(fixture.input, fixture.channels)
    expect(result).toMatchObject({ duplicate: false, deliveredChannels: ['in-app'] })
    expect(JSON.parse(JSON.stringify(result.notification))).toEqual(fixture.expected)
  })

  it('deduplicates by business key, keeps acknowledgement and survives restart', async () => {
    const pool = new MemoryMediaPool()
    const first = await open(pool)
    const emitted = await first.service.emit(event)
    expect(emitted.notification).toMatchObject({
      id: NotificationCore.idFor(event.dedupeKey),
      kind: 'draft_blocked',
      severity: 'warning',
      dedupeKey: event.dedupeKey,
      deepLink: event.deepLink,
      channels: ['in-app'],
    })
    expect(emitted.deliveredChannels).toEqual(['in-app'])
    const repeated = await first.service.emit(event)
    expect(repeated).toMatchObject({ duplicate: true, deliveredChannels: [] })
    expect(repeated.notification?.id).toBe(emitted.notification?.id)
    expect(await first.service.list()).toHaveLength(1)

    const acknowledged = await first.service.acknowledge(emitted.notification?.id ?? '')
    expect(acknowledged?.acknowledgedAt).toBeTypeOf('number')
    const again = await first.service.acknowledge(emitted.notification?.id ?? '')
    expect(again?.acknowledgedAt).toBe(acknowledged?.acknowledgedAt)
    expect(await first.service.acknowledge('missing')).toBeNull()
    expect(await first.service.list()).toEqual([])
    await first.close()
    cleanups.pop()

    const second = await open(pool)
    expect(await second.service.list()).toEqual([])
    const afterRestart = await second.service.emit(event)
    expect(afterRestart).toMatchObject({ duplicate: true, deliveredChannels: [] })
    expect(afterRestart.notification).toMatchObject({
      id: emitted.notification?.id,
      acknowledgedAt: acknowledged?.acknowledgedAt,
    })
    expect(second.service.core.list({ includeAcknowledged: true })).toHaveLength(1)
    const fresh = await second.service.emit({
      kind: 'interview_recording_completed',
      severity: 'info',
      dedupeKey: 'interview:recording-completed:recording-1:1',
      deepLink: { recordKind: 'interview_recording', recordId: 'recording-1' },
    })
    expect(fresh.duplicate).toBe(false)
    expect(await second.service.list()).toHaveLength(1)
  })

  it('delivers nothing when every channel is disabled', async () => {
    const { service } = await open(new MemoryMediaPool(), { inApp: false, desktop: false })
    expect(await service.emit(event)).toEqual({ notification: null, duplicate: false, deliveredChannels: [] })
    expect(await service.emit(event)).toEqual({ notification: null, duplicate: false, deliveredChannels: [] })
    expect(service.core.list({ includeAcknowledged: true })).toEqual([])
    expect(service.channels).toEqual([])
  })

  it('records only enabled channels for delivery', async () => {
    const desktop = await open(new MemoryMediaPool(), { inApp: false, desktop: true })
    expect(desktop.service.channels).toEqual(['desktop'])
    const delivered = await desktop.service.emit({
      kind: 'outbound_send_unknown',
      severity: 'warning',
      dedupeKey: 'outbound:send-unknown:message-1:action-1',
      deepLink: { recordKind: 'outbound_message', recordId: 'message-1' },
    })
    expect(delivered).toMatchObject({ deliveredChannels: ['desktop'], notification: { channels: ['desktop'] } })
    const both = await open(new MemoryMediaPool(), { inApp: true, desktop: true })
    expect(both.service.channels).toEqual(['in-app', 'desktop'])
  })

  it('mutes configured kinds without creating records and resumes on unmute', async () => {
    const pool = new MemoryMediaPool()
    const muted = await open(pool, { mutedKinds: ['draft_blocked'] })
    expect(await muted.service.emit(event)).toEqual({ notification: null, duplicate: false, deliveredChannels: [] })
    expect(muted.service.core.list({ includeAcknowledged: true })).toEqual([])
    const other = await muted.service.emit({
      kind: 'outbound_send_unknown', severity: 'warning', dedupeKey: 'outbound:send-unknown:message-1:action-1',
      deepLink: { recordKind: 'outbound_message', recordId: 'message-1' },
    })
    expect(other.notification).not.toBeNull()
    expect(muted.service.core.list({ includeAcknowledged: true })).toHaveLength(1)
    await muted.close()
    cleanups.pop()
    const unmuted = await open(pool)
    expect(await unmuted.service.emit(event)).toMatchObject({ duplicate: false, deliveredChannels: ['in-app'] })
    expect(unmuted.service.core.list({ includeAcknowledged: true })).toHaveLength(2)
  })

  it('restricts client publish to client-owned interview completion kinds', async () => {
    const { service } = await open()
    await expect(service.publish(event)).rejects.toThrow('client-owned interview completion kinds')
    const recording = await service.publish({
      kind: 'interview_recording_completed', severity: 'info', dedupeKey: 'interview:recording-completed:r1:1',
      deepLink: { recordKind: 'interview_recording', recordId: 'r1' },
    })
    expect(recording).toMatchObject({ duplicate: false, deliveredChannels: ['in-app'] })
    expect(await service.publish({
      kind: 'interview_transcription_completed', severity: 'info', dedupeKey: 'interview:transcription-completed:r1:1',
      deepLink: { recordKind: 'interview_transcription', recordId: 'r1' },
    })).toMatchObject({ duplicate: false, deliveredChannels: ['in-app'] })
  })

  it('rejects an empty dedupe key', async () => {
    const { service } = await open()
    await expect(service.emit({ ...event, dedupeKey: '   ' })).rejects.toThrow('non-empty dedupeKey')
  })

  it('streams the baseline, then new notifications and cleared acknowledgements', async () => {
    const { service } = await open()
    const abort = new AbortController()
    const iterator = service.watch(abort.signal)[Symbol.asyncIterator]()
    expect((await nextValue(iterator)).notifications).toEqual([])
    const emitted = await service.emit(event)
    const changed = await nextValue(iterator)
    expect(changed.notifications).toEqual([emitted.notification])
    await service.acknowledge(emitted.notification?.id ?? '')
    const cleared = await nextValue(iterator)
    expect(cleared.notifications).toEqual([])
    abort.abort()
    expect(await iterator.next()).toEqual({ done: true, value: undefined })
  })
})

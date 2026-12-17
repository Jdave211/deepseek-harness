// @vitest-environment jsdom
/** Two-task browser ownership: explicit leases, account+origin partitions and broker context isolation. */
import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { ApplyBrokerContext } from '@deepseek-ai/dsh-employment-apply/types'
import type { DesktopBrowserLeaseId, DesktopBrowserReservation } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'

const electron = vi.hoisted(() => ({
  partitions: [] as string[],
  safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString: (value: string) => Buffer.from(value, 'utf8').toString('base64'),
    decryptString: (bytes: Buffer) => Buffer.from(bytes.toString('utf8'), 'base64').toString('utf8'),
  },
}))

vi.mock('electron', () => ({
  app: { isPackaged: true },
  safeStorage: electron.safeStorage,
  session: {
    fromPartition: (partition: string) => {
      electron.partitions.push(partition)
      return {
        setPermissionRequestHandler: vi.fn(), setPermissionCheckHandler: vi.fn(), setDevicePermissionHandler: vi.fn(),
        setDisplayMediaRequestHandler: vi.fn(), on: vi.fn(), webRequest: { onBeforeRequest: vi.fn() },
      }
    },
  },
}))

const { DesktopBrowserGuests } = await import('../src/browser-guests.ts')
const { DesktopEmploymentApply } = await import('../src/employment-apply.ts')

type Owner = EventEmitter & { isDestroyed: () => boolean }
type Window = EventEmitter & { webContents: Owner; isDestroyed: () => boolean }
type GuestsFixture = {
  acquire(owner: Owner, request: unknown): DesktopBrowserReservation
  bind(window: Window, attachInput: (guest: EventEmitter, name: DesktopBrowserLeaseId) => () => void): void
  owned(owner: Owner, context?: {
    readonly taskId: string
    readonly sessionId: string
    readonly accountId?: string
    readonly origin?: string
  }): readonly {
    readonly lease: string
    readonly taskId?: string
    readonly sessionId?: string
    readonly accountId?: string
    readonly origin?: string
  }[]
}

function browserWindow(): Window {
  const webContents = Object.assign(new EventEmitter(), { isDestroyed: () => false })
  return Object.assign(new EventEmitter(), { webContents, isDestroyed: () => false })
}

function attach(window: Window, reservation: { readonly lease: string; readonly partition: string }) {
  const frame = { url: `about:blank#${reservation.lease}` }
  const guest = Object.assign(new EventEmitter(), {
    getURL: () => frame.url,
    isDestroyed: () => false,
    close: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    send: vi.fn(),
  })
  const event = { preventDefault: vi.fn() }
  window.webContents.emit('will-attach-webview', event, {}, { src: frame.url, partition: reservation.partition })
  expect(event.preventDefault).not.toHaveBeenCalled()
  window.webContents.emit('did-attach-webview', {}, guest)
  guest.emit('dom-ready')
  return guest
}

it('binds tab leases to task + session + account and keys persistent partitions by account + origin', () => {
  const window = browserWindow()
  const guests = new DesktopBrowserGuests(() => undefined, true) as GuestsFixture
  guests.bind(window, () => () => {})
  const contextA = { taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a', origin: 'https://jobs.example.test' }
  const contextB = { taskId: 'task-b', sessionId: 'session-b', accountId: 'account-b', origin: 'https://jobs.example.test' }
  const first = guests.acquire(window.webContents, contextA)
  const sameAccountOtherTask = guests.acquire(window.webContents, { ...contextA, taskId: 'task-c', sessionId: 'session-c' })
  const otherAccount = guests.acquire(window.webContents, contextB)
  expect(first.partition).toBe(sameAccountOtherTask.partition)
  expect(first.partition).toMatch(/^persist:employment-browser-[a-f0-9]{64}$/u)
  expect(otherAccount.partition).not.toBe(first.partition)
  expect(electron.partitions.filter(value => value === first.partition)).toHaveLength(1)
  expect(() => guests.acquire(window.webContents, { taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a' })).toThrow('requires an origin')
  expect(() => guests.acquire(window.webContents, { taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a', origin: 'http://public.example' })).toThrow('invalid ownership origin')
  expect(() => guests.acquire(window.webContents, { workspace: 'cwd:/x', taskId: 'task-a' })).toThrow('task and session identities are required')

  attach(window, first)
  attach(window, otherAccount)
  expect(guests.owned(window.webContents, contextA)).toEqual([expect.objectContaining({
    lease: first.lease, taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a', origin: 'https://jobs.example.test',
  })])
  expect(guests.owned(window.webContents, contextB).map(item => item.lease)).toEqual([otherAccount.lease])
  expect(guests.owned(window.webContents, { ...contextA, taskId: 'task-b' })).toEqual([])
  expect(guests.owned(window.webContents, { ...contextA, accountId: 'account-b' })).toEqual([])
  expect(guests.owned(window.webContents, { ...contextA, origin: 'https://other.example.test' })).toEqual([])
})

it('isolates two task contexts on the Main broker envelope without crossing tabs or accounts', async () => {
  const root = mkdtempSync(join(tmpdir(), 'employment-ownership-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const origin = 'https://jobs.example.test'
  const makeGuest = (url: string, title: string) => ({
    getURL: () => url,
    getTitle: () => title,
    loadURL: async () => {},
    isDestroyed: () => false,
    executeJavaScript: async () => ({ url, title, text: `${title} body`, controls: [] }),
    close: () => {},
    debugger: { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => ({}) },
  })
  const opened: unknown[] = []
  const entries = [
    { lease: 'lease-a', guest: makeGuest(`${origin}/a`, 'Task A'), taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a' },
    { lease: 'lease-b', guest: makeGuest(`${origin}/b`, 'Task B'), taskId: 'task-b', sessionId: 'session-b', accountId: 'account-b' },
  ]
  const broker = new DesktopEmploymentApply({
    guests: () => entries,
    open: (request) => { opened.push(request) },
    storagePath: join(root, 'vault.json'), artifactRoot: join(root, 'resumes'), profilePatch: join(root, 'profile.patch.yml'),
  })
  broker.user({ op: 'grant', origin, actions: ['apply', 'create_account'], hours: 1, maxActions: 20, maxCaptchaAttempts: 1 })
  const contextA: ApplyBrokerContext = { taskId: 'task-a', sessionId: 'session-a', accountId: 'account-a' }
  const contextB: ApplyBrokerContext = { taskId: 'task-b', sessionId: 'session-b', accountId: 'account-b' }
  const signal = new AbortController().signal
  const tabsA = await broker.agent({ op: 'tabs' }, signal, contextA) as readonly { lease: string }[]
  expect(tabsA.map(item => item.lease)).toEqual(['lease-a'])
  expect((await broker.agent({ op: 'tabs' }, signal, contextB) as readonly { lease: string }[]).map(item => item.lease)).toEqual(['lease-b'])
  const snapshotA = await broker.agent({ op: 'snapshot', lease: 'lease-a' }, signal, contextA)
  expect(snapshotA).toMatchObject({ title: 'Task A', text: 'Task A body' })
  await expect(broker.agent({ op: 'snapshot', lease: 'lease-a' }, signal, contextB)).rejects.toThrow('APPLY_BROWSER_TARGET_NOT_FOUND')
  await expect(broker.agent({ op: 'snapshot', lease: 'lease-a' }, signal, { ...contextA, accountId: 'account-b' })).rejects.toThrow('APPLY_BROWSER_TARGET_NOT_FOUND')
  await expect(broker.agent({ op: 'snapshot', lease: 'lease-a' }, signal, { ...contextA, taskId: 'task-b' })).rejects.toThrow('APPLY_BROWSER_TARGET_NOT_FOUND')
  await broker.agent({ op: 'open', url: `${origin}/new` }, signal, contextA)
  expect(opened).toEqual([{ url: `${origin}/new`, context: { ...contextA, origin } }])
  expect(JSON.stringify(await broker.agent({ op: 'probe-account', origin }, signal, contextA))).not.toContain('password')
})

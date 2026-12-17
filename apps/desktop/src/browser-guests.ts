/** Main-process ownership and fixed isolation policy for Sidebar webview guests. */
import { createHash, randomUUID } from 'node:crypto'
import { app, session, type BrowserWindow, type Session, type WebContents } from 'electron'
import type { DesktopBrowserAcquireRequest, DesktopBrowserLeaseId, DesktopBrowserOpenRequest, DesktopBrowserReservation } from '@deepseek-ai/dsh-client-ui-sidebar-browser/types'
import { DESKTOP_IPC } from './ipc.ts'

interface GuestBinding {
  readonly taskId: string
  readonly sessionId: string
  readonly accountId?: string | undefined
  readonly origin?: string | undefined
}

interface GuestLease {
  readonly owner: WebContents
  readonly partition: string
  readonly binding?: GuestBinding | undefined
  attached: boolean
  guest?: WebContents
  releaseInput?: () => void
}

const field = (value: unknown): string | undefined => {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || value.length === 0 || value.length > 4096) throw new Error('desktop browser: invalid ownership identity')
  return value
}

/** Validate one ownership request from IPC and normalize its origin. */
function parseAcquireRequest(request: unknown): { readonly workspace?: string; readonly binding?: GuestBinding } {
  if (typeof request === 'string') {
    if (request.length === 0 || request.length > 4096) throw new Error('desktop browser: a workspace storage identity is required')
    return { workspace: request }
  }
  if (typeof request !== 'object' || request === null) throw new Error('desktop browser: a workspace storage identity is required')
  const input = request as DesktopBrowserAcquireRequest
  const workspace = field(input.workspace)
  const taskId = field(input.taskId)
  const sessionId = field(input.sessionId)
  const accountId = field(input.accountId)
  const rawOrigin = field(input.origin)
  if (taskId !== undefined || sessionId !== undefined || accountId !== undefined || rawOrigin !== undefined) {
    if (taskId === undefined || sessionId === undefined) throw new Error('desktop browser: task and session identities are required')
    const origin = rawOrigin === undefined ? undefined : normalizeOrigin(rawOrigin)
    if (accountId !== undefined && origin === undefined) throw new Error('desktop browser: an account partition requires an origin')
    return {
      ...workspace === undefined ? {} : { workspace },
      binding: { taskId, sessionId, ...accountId === undefined ? {} : { accountId }, ...origin === undefined ? {} : { origin } },
    }
  }
  if (workspace === undefined) throw new Error('desktop browser: a workspace storage identity is required')
  return { workspace }
}

/** Normalize a portal URL to its exact HTTP(S) origin for partition selection. */
function normalizeOrigin(value: string): string {
  if (!URL.canParse(value)) throw new Error('desktop browser: invalid ownership origin')
  const url = new URL(value)
  if (url.username !== '' || url.password !== '' || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    throw new Error('desktop browser: invalid ownership origin')
  }
  return url.origin
}

/** Owns workspace storage partitions independently from individual tab guests. */
export class DesktopBrowserGuests {
  private readonly partitions = new Map<string, string>()
  private readonly leases = new Map<DesktopBrowserLeaseId, GuestLease>()

  /** @param hostUrl - current authenticated DSH Host, which guests cannot request. */
  constructor(private readonly hostUrl: () => string | undefined, private readonly persistent = false) {}

  /**
   * Reserve one guest in a workspace or Employment account partition.
   *
   * Employment contexts bind the lease to task + session + account and select a
   * persistent partition keyed by account + origin, so another task or account
   * cannot reach the tab or its cookies while the account keeps its login.
   * @param owner - authenticated primary application WebContents.
   * @param request - workspace string or structured ownership request from IPC.
   * @returns opaque lease and the partition approved for it.
   */
  acquire(owner: WebContents, request: unknown): DesktopBrowserReservation {
    const parsed = parseAcquireRequest(request)
    const binding = parsed.binding
    const accountId = binding?.accountId
    const origin = binding?.origin
    const accountPartition = binding !== undefined && accountId !== undefined && origin !== undefined
    let partitionKey = parsed.workspace
    if (accountPartition) partitionKey = `account:${accountId}\norigin:${origin}`
    else if (binding !== undefined) partitionKey = `task:${binding.taskId}\nsession:${binding.sessionId}\norigin:${origin ?? ''}`
    if (partitionKey === undefined) throw new Error('desktop browser: a workspace storage identity is required')
    let partition = this.partitions.get(partitionKey)
    if (partition === undefined) {
      const persistent = this.persistent && (binding === undefined || accountPartition)
      const hash = createHash('sha256').update(partitionKey).digest('hex')
      let next: string
      if (persistent) next = `persist:employment-browser-${hash}`
      else if (this.persistent) next = `dsh-sidebar-browser-${hash}`
      else next = `dsh-sidebar-browser-${randomUUID()}`
      partition = next
      this.configureSession(session.fromPartition(partition))
      this.partitions.set(partitionKey, partition)
    }
    const lease = randomUUID() as DesktopBrowserLeaseId
    this.leases.set(lease, { owner, partition, binding: parsed.binding, attached: false })
    return { lease, partition }
  }

  /**
   * Resolve attached guests owned by the trusted product window.
   * @param owner - authenticated primary application WebContents.
   * @param context - optional task/session/account binding; when present only matching Employment leases are visible.
   * @returns matching leases with their attachment and binding metadata.
   */
  owned(owner: WebContents, context?: Pick<GuestBinding, 'taskId' | 'sessionId' | 'accountId' | 'origin'>): readonly {
    readonly lease: string
    readonly guest: WebContents
    readonly taskId?: string
    readonly sessionId?: string
    readonly accountId?: string
    readonly origin?: string
  }[] {
    return [...this.leases].flatMap(([lease, value]) => {
      if (value.owner !== owner || value.guest === undefined || value.guest.isDestroyed()) return []
      if (context !== undefined) {
        const binding = value.binding
        if (binding === undefined || binding.taskId !== context.taskId || binding.sessionId !== context.sessionId) return []
        if (context.accountId !== undefined && binding.accountId !== context.accountId) return []
        if (context.origin !== undefined && binding.origin !== normalizeOrigin(context.origin)) return []
      }
      return [{ lease, guest: value.guest,
        ...value.binding === undefined ? {} : { taskId: value.binding.taskId, sessionId: value.binding.sessionId },
        ...value.binding?.accountId === undefined ? {} : { accountId: value.binding.accountId },
        ...value.binding?.origin === undefined ? {} : { origin: value.binding.origin } }]
    })
  }

  /**
   * Release only a lease issued to this application window; workspace storage survives.
   * @param owner - authenticated IPC sender.
   * @param id - lease received over IPC.
   */
  async release(owner: WebContents, id: unknown): Promise<void> {
    if (typeof id !== 'string') throw new Error('desktop browser: invalid guest lease')
    const key = id as DesktopBrowserLeaseId
    const lease = this.leases.get(key)
    if (lease === undefined) return
    if (lease.owner !== owner) throw new Error('desktop browser: guest belongs to another window')
    lease.releaseInput?.()
    this.leases.delete(key)
    const guest = lease.guest
    if (guest !== undefined && !guest.isDestroyed()) {
      const destroyed = new Promise<void>((resolve) => { guest.once('destroyed', resolve) })
      guest.close({ waitForBeforeUnload: false })
      await destroyed
    }
  }

  /**
   * Install attachment checks before the application document can create a webview.
   * @param window - primary application window.
   * @param attachInput - attaches native input after guest ownership is verified and returns its disposer.
   */
  bind(window: BrowserWindow, attachInput: (guest: WebContents, name: DesktopBrowserLeaseId) => () => void): void {
    const owner = window.webContents
    owner.on('will-attach-webview', (event, preferences, params) => {
      const id = typeof params.src === 'string' && params.src.startsWith('about:blank#')
        ? params.src.slice('about:blank#'.length) : ''
      const lease = this.leases.get(id as DesktopBrowserLeaseId)
      if (lease === undefined || lease.owner !== owner || lease.attached || params.partition !== lease.partition) {
        event.preventDefault()
        return
      }
      lease.attached = true
      // Keep Electron's allowpopups dispatch flag; the guest handler still denies native windows.
      for (const key of Object.keys(preferences)) {
        if (key !== 'disablePopups') Reflect.deleteProperty(preferences, key)
      }
      Object.assign(preferences, {
        partition: lease.partition,
        nodeIntegration: false, nodeIntegrationInWorker: false, nodeIntegrationInSubFrames: false,
        contextIsolation: true, sandbox: true, webSecurity: true, allowRunningInsecureContent: false,
        webviewTag: false, plugins: false, navigateOnDragDrop: false, disableDialogs: true,
        devTools: !app.isPackaged,
      })
      params.httpreferrer = ''
    })
    owner.on('did-attach-webview', (_event, guest) => {
      let attachedLease: DesktopBrowserLeaseId | undefined
      // The first document is an inert about:blank carrying the approved lease.
      // Bind on the main-process event before the renderer can navigate the ready guest.
      guest.once('dom-ready', () => {
        const url = guest.getURL()
        const id = (url.startsWith('about:blank#') ? url.slice('about:blank#'.length) : '') as DesktopBrowserLeaseId
        const lease = this.leases.get(id)
        if (lease === undefined || lease.owner !== owner || lease.guest !== undefined) {
          guest.close({ waitForBeforeUnload: false })
          return
        }
        lease.guest = guest
        attachedLease = id
        lease.releaseInput = attachInput(guest, id)
        guest.once('destroyed', () => { lease.releaseInput?.(); this.leases.delete(id) })
      })
      guest.setWindowOpenHandler(({ url, postBody }) => {
        const lease = attachedLease === undefined ? undefined : this.leases.get(attachedLease)
        if (attachedLease !== undefined && lease?.guest === guest && lease.owner === owner && !owner.isDestroyed()
          && postBody === undefined && this.allowedNavigation(url)) {
          const request: DesktopBrowserOpenRequest = { lease: attachedLease, url: new URL(url).href }
          owner.send(DESKTOP_IPC.browserOpenRequested, request)
        }
        return { action: 'deny' }
      })
      guest.on('will-frame-navigate', (event) => {
        if (event.isMainFrame && !this.allowedNavigation(event.url)) event.preventDefault()
      })
      guest.on('will-redirect', (event, url, _inPlace, mainFrame) => {
        if (mainFrame && !this.allowedNavigation(url)) event.preventDefault()
      })
      guest.on('will-attach-webview', (event) => { event.preventDefault() })
      guest.on('login', (event, _details, _authInfo, callback) => { event.preventDefault(); callback() })
    })
    const releaseAll = (): void => {
      for (const [id, lease] of this.leases) {
        if (lease.owner === owner) void this.release(owner, id).catch((error: unknown) => { console.error(error) })
      }
    }
    owner.on('did-start-navigation', (_event, _url, inPlace, mainFrame) => {
      if (mainFrame && !inPlace) releaseAll()
    })
    owner.on('render-process-gone', releaseAll)
    owner.once('destroyed', releaseAll)
  }

  private configureSession(browserSession: Session): void {
    browserSession.setPermissionRequestHandler((_contents, _permission, callback) => { callback(false) })
    browserSession.setPermissionCheckHandler(() => false)
    browserSession.setDevicePermissionHandler(() => false)
    browserSession.setDisplayMediaRequestHandler((_request, callback) => { callback({}) })
    browserSession.on('will-download', (event) => { event.preventDefault() })
    browserSession.webRequest.onBeforeRequest((details, callback) => {
      const url = new URL(details.url)
      const network = ['http:', 'https:', 'ws:', 'wss:'].includes(url.protocol)
      callback({ cancel: network
        ? url.username !== '' || url.password !== '' || this.isApplicationHost(url)
        : !['about:', 'data:', 'blob:'].includes(url.protocol) })
    })
  }

  private allowedNavigation(value: string): boolean {
    if (!URL.canParse(value)) return false
    const url = new URL(value)
    return ['http:', 'https:'].includes(url.protocol) && url.username === '' && url.password === ''
      && !this.isApplicationHost(url)
  }

  private isApplicationHost(url: URL): boolean {
    const value = this.hostUrl()
    if (value === undefined) return false
    const host = new URL(value)
    return url.port === host.port
      && (url.hostname === host.hostname || ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
  }
}

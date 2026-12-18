/** Main-only Apply browser broker. No operation returns a password or puts it on the clipboard. @module */
import type { ApplyBrokerContext, ApplySecretRef } from '@deepseek-ai/dsh-employment-apply/types'
import { browserLoginScript } from './browser-login-fill.ts'
import type { ImportedBrowserLogin } from './browser-password-import.ts'
import { ApplyOperationError } from './employment-errors.ts'
import { safeStorage } from 'electron'
import { readFileSync } from 'node:fs'
import { existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, relative, isAbsolute } from 'node:path'
import { z } from 'zod'
import type { DesktopHostChannel } from './host-process.ts'
import { applyOrigin, EmploymentVault } from './employment-vault.ts'
import { solveEmploymentCaptcha } from './employment-captcha.ts'
import { solveEmploymentLocalCaptcha } from './employment-captcha-local.ts'
import { saveEmploymentConnectionConfig } from './employment-connections.ts'
import { browserInterruption } from './browser-interruption.ts'

const id = z.string().min(1).max(200)
const url = z.url().max(4096)
const selector = z.string().min(1).max(1000)
const purpose = z.enum(['create_account', 'apply'])
const brokerContext = z.object({
  taskId: z.string().min(1).max(200),
  sessionId: z.string().min(1).max(200),
  accountId: z.string().min(1).max(200).optional(),
  origin: z.string().min(1).max(4096).optional(),
}).strict()
const userRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('state') }).strict(),
  z.object({ op: z.literal('put-secret'), label: z.string().min(1).max(120), origin: url,
    kind: z.enum(['password', 'captcha-key']), value: z.string().min(1).max(4096) }).strict(),
  z.object({ op: z.literal('delete-secret'), id }).strict(),
  z.object({ op: z.literal('import-resume'), name: z.string().max(200), bytes: z.array(z.number().int().min(0).max(255)).max(8_388_608) }).strict(),
  z.object({ op: z.literal('configure-google'), clientId: z.string().regex(/^[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$/u),
    clientSecretConfigured: z.boolean() }).strict(),
  z.object({ op: z.literal('configure-agentmail'), mode: z.enum(['oauth', 'api-key']) }).strict(),
])
const agentRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('state') }).strict(),
  z.object({ op: z.literal('resume-context') }).strict(),
  z.object({ op: z.literal('import-resume'), name: z.string().max(200), bytes: z.array(z.number().int().min(0).max(255)).max(8_388_608) }).strict(),
  z.object({ op: z.literal('open'), url }).strict(),
  z.object({ op: z.literal('tabs') }).strict(),
  z.object({ op: z.literal('snapshot'), lease: id }).strict(),
  z.object({ op: z.literal('generate-password'), origin: url, label: z.string().min(1).max(120) }).strict(),
  z.object({ op: z.literal('probe-account'), origin: url }).strict(),
  z.object({ op: z.literal('fill-password'), lease: id, selector,
    secretRef: id, purpose }).strict(),
  z.object({ op: z.literal('fill'), lease: id, selector, value: z.string().max(20_000), purpose }).strict(),
  z.object({ op: z.literal('click'), lease: id, selector, purpose, operationId: id, actionId: id.optional(),
    captureEvidence: z.boolean().optional(), receiptSelector: selector.optional() }).strict(),
  z.object({ op: z.literal('upload'), lease: id, selector, artifactPath: z.string().min(1),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u), purpose, postingId: id, roleId: id,
    jdSha256: z.string().regex(/^[a-f0-9]{64}$/u), parsedSelector: selector.optional(),
    factRevisions: z.array(z.object({ factId: id, version: z.number().int().positive() }).strict()).min(1) }).strict(),
  z.object({ op: z.literal('captcha'), lease: id, kind: z.enum(['recaptcha-v2', 'turnstile']), siteKey: id,
    keyRef: id.optional(), operationId: id, actionId: id.optional(), solver: z.enum(['twocaptcha', 'local']).optional() }).strict(),
  z.object({ op: z.literal('reconcile'), actionId: id }).strict(),
  z.object({ op: z.literal('evidence'), lease: id, receiptSelector: selector.optional() }).strict(),
  z.object({ op: z.literal('browser-list') }).strict(),
  z.object({ op: z.literal('browser-navigate'), targetId: id.optional(), url }).strict(),
  z.object({ op: z.literal('browser-snapshot'), targetId: id.optional() }).strict(),
  z.object({ op: z.literal('browser-click'), targetId: id.optional(), uid: z.number().int().min(1) }).strict(),
  z.object({ op: z.literal('browser-click-at'), targetId: id.optional(),
    x: z.number().min(0), y: z.number().min(0) }).strict(),
  z.object({ op: z.literal('browser-fill'), targetId: id.optional(), uid: z.number().int().min(1),
    value: z.string().max(20_000) }).strict(),
  z.object({ op: z.literal('browser-eval'), targetId: id.optional(), expression: z.string().max(20_000) }).strict(),
  z.object({ op: z.literal('browser-screenshot'), targetId: id.optional() }).strict(),
])

/** One accessibility node with the stable UID a follow-up click or fill names. */
interface AxSnapshotNode {
  readonly uid: number
  readonly role: string
  readonly name: string
  readonly value?: string
  readonly backendNodeId: number
  children: AxSnapshotNode[]
}

/** Raw accessibility node fields this broker reads. */
interface AxRawNode {
  readonly nodeId?: string
  readonly role?: { readonly value?: unknown }
  readonly name?: { readonly value?: unknown }
  readonly value?: { readonly value?: unknown }
  readonly ignored?: boolean
  readonly childIds?: readonly string[]
  readonly backendDOMNodeId?: number
}

/** One node captured for a target, keyed by its snapshot UID. */
interface AxCachedNode {
  readonly backendNodeId: number
  readonly name: string
}

/** Rendered accessibility tree for one target. */
interface AxSnapshot {
  readonly text: string
  readonly nodes: Map<number, AxCachedNode>
}

/** One Main-owned browser guest with its trusted lease binding, when present. */
export interface ApplyBrowserGuestEntry {
  readonly lease: string
  readonly guest: ApplyBrowserGuest
  readonly taskId?: string
  readonly sessionId?: string
  readonly accountId?: string
  readonly origin?: string
}

/** Native feature dependencies; the UI opener remains owned by the existing sidebar. */
export interface EmploymentApplyHost {
  guests(context?: ApplyBrokerContext): readonly ApplyBrowserGuestEntry[]
  open(request: { readonly url: string; readonly context?: ApplyBrokerContext }): void
  readonly storagePath: string
  readonly artifactRoot: string
  readonly profilePatch: string
}

/** Minimal native browser operations used by this broker; Electron owns their implementation. */
export interface ApplyBrowserGuest {
  getURL(): string
  getTitle(): string
  /** Load a URL in this tab; resolves once the navigation settles. */
  loadURL(url: string): Promise<void>
  isDestroyed(): boolean
  executeJavaScript(source: string): Promise<unknown>
  close(options: { waitForBeforeUnload: boolean }): void
  readonly debugger: {
    isAttached(): boolean
    attach(version: string): void
    detach(): void
    sendCommand(method: string, parameters?: object): Promise<unknown>
  }
}

/** Electron owns decrypted values; the Host sends only references and scoped operations. */
export class DesktopEmploymentApply {
  private vaultInstance: EmploymentVault | undefined
  private readonly queues = new Map<string, Promise<unknown>>()

  /** @param host - Desktop-owned storage and current browser ownership. */
  constructor(private readonly host: EmploymentApplyHost) {}

  private get vault(): EmploymentVault {
    return this.vaultInstance ??= new EmploymentVault(this.host.storagePath, {
      seal: (value) => {
        if (!safeStorage.isEncryptionAvailable()) throw new ApplyOperationError('APPLY_OS_ENCRYPTION_REQUIRED')
        return safeStorage.encryptString(value).toString('base64')
      },
      open: (ciphertext) => {
        if (!safeStorage.isEncryptionAvailable()) throw new ApplyOperationError('APPLY_OS_ENCRYPTION_REQUIRED')
        return safeStorage.decryptString(Buffer.from(ciphertext, 'base64'))
      },
    })
  }

  /** @param logins - Main-only browser reader output. @returns encrypted import counts. */
  importBrowserLogins(logins: readonly ImportedBrowserLogin[]): { added: number; skipped: number } {
    return this.vault.importLogins(logins)
  }

  /** @param origin - current guest origin. @returns matching credential metadata, never passwords. */
  browserLogins(origin: string): readonly (ApplySecretRef & { readonly username?: string })[] {
    return this.vault.browserLogins(origin)
  }

  /**
   * Fill an explicitly selected login in its current top-level document without submitting the form.
   * @param guest - Main-owned browser guest.
   * @param ref - user-selected password reference.
   * @param origin - origin observed before showing the native login picker.
   * @returns after filling; navigation or ambiguous login fields rejects the operation.
   */
  async fillBrowserLogin(guest: ApplyBrowserGuest, ref: string, origin: string): Promise<void> {
    const login = this.browserLogins(origin).find(item => item.id === ref)
    if (login === undefined || guest.isDestroyed() || new URL(guest.getURL()).origin !== origin) throw new ApplyOperationError('APPLY_SECRET_ORIGIN_MISMATCH')
    await this.vault.use(ref, origin, 'password', async (password) => {
      const filled = await guest.executeJavaScript(browserLoginScript(origin, login.username, password))
      if (filled !== true || guest.isDestroyed() || new URL(guest.getURL()).origin !== origin) throw new ApplyOperationError('APPLY_SECRET_ORIGIN_MISMATCH')
    })
  }

  /** Accept user input only after Main's existing top-frame sender check. */
  user(input: unknown): unknown {
    const request = userRequest.parse(input)
    switch (request.op) {
      case 'state': break
      case 'put-secret': this.vault.put(request.label, request.origin, request.kind, request.value); break
      case 'delete-secret': this.vault.remove(request.id); break
      case 'import-resume': this.importResume(request.name, request.bytes); break
      case 'configure-google':
        saveEmploymentConnectionConfig(this.host.profilePatch, ['gmail', 'google-calendar'].map(id => ({ id,
          config: { clientId: request.clientId, clientSecretRef: request.clientSecretConfigured ? 'GOOGLE_OAUTH_CLIENT_SECRET' : '' } })))
        break
      case 'configure-agentmail':
        saveEmploymentConnectionConfig(this.host.profilePatch, [{ id: 'agentmail', config: { authMode: request.mode } }])
        break
    }
    return { ...this.vault.state(), resumes: this.sources() }
  }

  private sources(): readonly { id: string; name: string; sha256: string }[] {
    const root = join(this.host.artifactRoot, 'imports')
    if (!existsSync(root)) return []
    return readdirSync(root).filter(name => /^[a-f0-9]{64}\.json$/u.test(name)).map(name =>
      z.object({ id: z.string(), name: z.string(), sha256: z.string() }).parse(JSON.parse(readFileSync(join(root, name), 'utf8'))))
  }

  /** Store exact PDF bytes without granting any browser or credential authority. */
  private importResume(name: string, input: readonly number[]): { id: string; name: string; sha256: string } {
    const bytes = Buffer.from(input)
    if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new ApplyOperationError('APPLY_PDF_REQUIRED')
    const hash = createHash('sha256').update(bytes).digest('hex')
    const root = join(this.host.artifactRoot, 'imports')
    mkdirSync(root, { recursive: true, mode: 0o700 })
    writeFileSync(join(root, `${hash}.pdf`), bytes, { mode: 0o600 })
    const source = { id: hash, name, sha256: hash }
    writeFileSync(join(root, `${hash}.json`), JSON.stringify(source), { mode: 0o600 })
    return source
  }

  /**
   * Validate the disjoint model protocol; authority and plaintext-secret writes have no route here.
   * @param input - untrusted broker request body.
   * @param signal - caller cancellation.
   * @param context - trusted task/session/account identity carried on the Main envelope.
   * @returns the credential-free operation result.
   */
  async agent(input: unknown, signal: AbortSignal, context?: ApplyBrokerContext): Promise<unknown> {
    const request = agentRequest.parse(input)
    const owner = context === undefined ? undefined : brokerContext.parse(context) as ApplyBrokerContext
    signal.throwIfAborted()
    if (request.op === 'browser-list' || request.op === 'browser-navigate' || request.op === 'browser-snapshot'
      || request.op === 'browser-click' || request.op === 'browser-click-at' || request.op === 'browser-fill'
      || request.op === 'browser-eval' || request.op === 'browser-screenshot') {
      return await this.browser(request, signal, owner)
    }
    if (request.op === 'import-resume') return this.importResume(request.name, request.bytes)
    if (request.op === 'resume-context') {
      mkdirSync(this.host.artifactRoot, { recursive: true, mode: 0o700 })
      return { root: this.host.artifactRoot, sources: this.sources() }
    }
    if (request.op === 'reconcile') return { actionId: request.actionId, state: this.vault.cancelUndispatched(request.actionId) }
    if (request.op === 'state') return { ...this.vault.state(), resumes: this.sources() }
    if (request.op === 'probe-account') return this.vault.probeAccount(request.origin)
    if (request.op === 'generate-password') return this.vault.generate(request.origin, request.label)
    if (request.op === 'open') {
      const origin = applyOrigin(request.url)
      this.host.open({ url: request.url, ...owner === undefined ? {} : { context: { ...owner, origin } } })
      return { state: 'opening', url: request.url, next: 'Read tabs after the visible browser attaches.' }
    }
    if (request.op === 'tabs') return this.visibleGuests(owner).map(({ lease, guest, accountId }) => ({
      lease, url: this.vault.redact(guest.getURL()), title: this.vault.redact(guest.getTitle()),
      ...accountId === undefined ? {} : { accountId },
    }))
    const queueKey = `${owner?.taskId ?? ''}\n${owner?.sessionId ?? ''}\n${request.lease}`
    const previous = this.queues.get(queueKey) ?? Promise.resolve()
    const task = previous.catch((_error: unknown) => { /* A failed operation does not poison the tab queue. */ })
      .then(async () => {
        signal.throwIfAborted()
        const target = this.leaseTarget(request.lease, owner)
        const guest = target.guest
        const origin = applyOrigin(guest.getURL())
        const run = async (source: string): Promise<unknown> => {
          signal.throwIfAborted()
          // Check origin in the same renderer task that operates on its DOM.
          const abort = (): void => { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }) }
          signal.addEventListener('abort', abort, { once: true })
          try { return await guest.executeJavaScript(`(() => { if (location.origin !== ${JSON.stringify(origin)}) throw Error('origin changed'); ${source} })()`) }
          finally { signal.removeEventListener('abort', abort) }
        }
        const pollReceipt = async (selector: string | undefined): Promise<string | undefined> => {
          let receiptText: string | undefined
          const deadline = Date.now() + 5_000
          while (receiptText === undefined && Date.now() < deadline) {
            const source = selector === undefined
              ? `/*submission-receipt*/ const text=String(document.body.innerText||'').normalize('NFKC').replace(/\\s+/gu,' ').trim();
                const match=text.match(/(?:application\\s+(?:has\\s+been\\s+)?(?:received|submitted)|thank\\s+you\\s+for\\s+applying|successfully\\s+submitted|we(?:'ve|\\s+have)\\s+received\\s+your\\s+application|submission\\s+(?:received|confirmed))[^.]{0,160}/i);
                return match ? {text:match[0]} : null;`
              : `/*submission-receipt*/ const e=document.querySelector(${JSON.stringify(selector)}); if(!e) return null;
                const text=String(e.innerText||e.textContent||'').normalize('NFKC').replace(/\\s+/gu,' ').trim(); return text ? {text} : null;`
            const value = z.object({ text: z.string().min(1) }).safeParse(await run(source))
            if (value.success) receiptText = value.data.text.normalize('NFKC').replace(/\s+/gu, ' ').trim()
            if (receiptText === undefined) await new Promise(resolve => setTimeout(resolve, 100))
          }
          return receiptText
        }
        if (request.op === 'evidence') {
          const receiptText = await pollReceipt(request.receiptSelector)
          const page = z.object({ url: z.string().min(1), title: z.string(), text: z.string() }).parse(
            await run('return {url: location.href, title: document.title, text: document.body.innerText.slice(0,20000)};'))
          const text = page.text.normalize('NFKC').replace(/\s+/gu, ' ').trim()
          return { url: page.url, title: page.title, text,
            textSha256: createHash('sha256').update(text).digest('hex'),
            ...receiptText === undefined ? {} : { receiptText }, capturedAt: Date.now() }
        }
        if (request.op === 'snapshot') {
          const page = await run(`return {url: location.href, title: document.title,
            text: document.body.innerText.slice(0,24000), controls: [...document.querySelectorAll('input,textarea,button,select,a')].slice(0,200).map((e,i)=>{
              e.setAttribute('data-employment-control', String(i)); return {selector:'[data-employment-control="'+i+'"]', tag:e.tagName,
              type:e.getAttribute('type'), name:e.getAttribute('name'), text:(e.innerText||e.getAttribute('aria-label')||e.getAttribute('placeholder')||'').slice(0,200),
              value: e.type==='password'||/pass|token|secret|credential|csrf/i.test(e.name||'') ? '[protected]' : String(e.value||'').slice(0,2000)} })};`)
          const redact = (value: unknown): unknown => {
            if (typeof value === 'string') return this.vault.redact(value)
            if (Array.isArray(value)) return value.map(redact)
            if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, child]) => [key, redact(child)]))
            return value
          }
          const parsed = z.object({ url: z.string(), title: z.string(), text: z.string() }).loose().safeParse(page)
          if (parsed.success) {
            const interruption = browserInterruption(parsed.data.url, parsed.data.title, parsed.data.text)
            if (interruption !== undefined) return redact({ ...parsed.data, interruption })
          }
          return redact(page)
        }
        if (request.op !== 'captcha') {
          const text = await run('return document.body.innerText.slice(0,24000);')
          const interruption = browserInterruption(guest.getURL(), guest.getTitle(), typeof text === 'string' ? text : '')
          if (interruption !== undefined && interruption.kind !== 'authentication') throw new ApplyOperationError('APPLY_BROWSER_VERIFICATION_REQUIRED', interruption)
        }
        const field = `const e=document.querySelector(${JSON.stringify('selector' in request ? request.selector : '')}); if(!e) throw Error('field missing');`
        if (request.op === 'fill-password') {
          await this.vault.use(request.secretRef, origin, 'password', async (value) => {
            await run(`${field} if(!(e instanceof HTMLInputElement)||e.type!=='password') throw Error('password field required');
              Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(value)});
              e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;`)
          })
          return { filled: true, secretRef: request.secretRef }
        }
        if (request.op === 'fill') {
          await run(`${field} if(e instanceof HTMLSelectElement) { e.value=${JSON.stringify(request.value)}; }
            else { if(!(e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement)||e.type==='password'||e.type==='file') throw Error('public field required');
            Object.getOwnPropertyDescriptor(e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(request.value)}); }
            e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); return true;`)
          return { filled: true }
        }
        if (request.op === 'upload') {
          const subpath = relative(this.host.artifactRoot, request.artifactPath)
          if (subpath.startsWith('..') || isAbsolute(subpath)) throw new ApplyOperationError('APPLY_VERIFIED_RESUME_REQUIRED')
          const bytes = readFileSync(request.artifactPath)
          const audit = z.object({
            sha256: z.string(), uploadReady: z.literal(true),
            binding: z.object({ postingId: id, roleId: id, jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
              factRevisions: z.array(z.object({ factId: id, version: z.number().int().positive() }).loose()) }).loose(),
          }).loose().parse(JSON.parse(readFileSync(`${request.artifactPath}.audit.json`, 'utf8')))
          if (audit.sha256 !== request.sha256 || createHash('sha256').update(bytes).digest('hex') !== request.sha256) {
            throw new ApplyOperationError('APPLY_RESUME_BYTES_CHANGED')
          }
          const boundRevisions = [...audit.binding.factRevisions]
            .map(revision => ({ factId: revision.factId, version: revision.version }))
            .sort((left, right) => left.factId.localeCompare(right.factId) || left.version - right.version)
          const requestedRevisions = [...request.factRevisions]
            .sort((left, right) => left.factId.localeCompare(right.factId) || left.version - right.version)
          if (audit.binding.postingId !== request.postingId || audit.binding.roleId !== request.roleId
            || audit.binding.jdSha256 !== request.jdSha256
            || JSON.stringify(boundRevisions) !== JSON.stringify(requestedRevisions)) {
            throw new ApplyOperationError('APPLY_RESUME_BINDING_MISMATCH')
          }
          await run(`${field} if(!(e instanceof HTMLInputElement)||e.type!=='file') throw Error('file field required'); return true;`)
          const attached = guest.debugger.isAttached()
          if (!attached) guest.debugger.attach('1.3')
          try {
            const document = await guest.debugger.sendCommand('DOM.getDocument') as { root: { nodeId: number } }
            const node = await guest.debugger.sendCommand('DOM.querySelector', { nodeId: document.root.nodeId, selector: request.selector }) as { nodeId: number }
            if (applyOrigin(guest.getURL()) !== origin) throw new ApplyOperationError('APPLY_ORIGIN_CHANGED')
            await guest.debugger.sendCommand('DOM.setFileInputFiles', { files: [request.artifactPath], nodeId: node.nodeId })
          } finally { if (!attached && guest.debugger.isAttached()) guest.debugger.detach() }
          const parsed = z.object({ name: z.string().min(1), size: z.number().int().nonnegative(), type: z.string() }).parse(
            await run(`const e=document.querySelector(${JSON.stringify(request.selector)});
              if(!(e instanceof HTMLInputElement)||e.type!=='file') throw Error('file field required');
              const f=e.files&&e.files[0]; if(!f) throw Error('file field missing');
              return {name:String(f.name),size:f.size,type:String(f.type)};`))
          if (parsed.size !== bytes.length) throw new ApplyOperationError('APPLY_RESUME_BYTES_CHANGED')
          let parsedFields: string | undefined
          if (request.parsedSelector !== undefined) {
            const readFields = async (): Promise<string | undefined> => {
              const observed = await run(`/*parsed-fields*/ const e=document.querySelector(${JSON.stringify(request.parsedSelector)});
                if(!e) return null;
                const text=String(e.innerText||e.textContent||'').normalize('NFKC').replace(/\s+/gu,' ').trim();
                return text ? {text} : null;`)
              const fields = z.object({ text: z.string().min(1) }).safeParse(observed)
              return fields.success ? fields.data.text.normalize('NFKC').replace(/\s+/gu, ' ').trim() : undefined
            }
            const deadline = Date.now() + 5_000
            while (parsedFields === undefined && Date.now() < deadline) {
              parsedFields = await readFields()
              if (parsedFields === undefined) await new Promise(resolve => setTimeout(resolve, 100))
            }
          }
          parsedFields ??= 'Portal did not render parsed resume fields.'
          return { uploaded: true, sha256: request.sha256, parsed, parsedFields,
            parsedFieldsSha256: createHash('sha256').update(parsedFields).digest('hex'),
            binding: { postingId: audit.binding.postingId, roleId: audit.binding.roleId, jdSha256: audit.binding.jdSha256 },
            next: 'Inspect portal-parsed fields and receipt evidence before submission.' }
        }
        const action = request.op === 'captcha' ? 'captcha' : request.purpose
        const journal = this.vault.reserve(origin, action, request.operationId, request.actionId)
        // Admit dispatch before touching the page: recovery can no longer
        // cancel this ID as undispatched, and a crash from here on is unknown.
        this.vault.settle(journal, 'dispatched')
        try {
          if (request.op === 'captcha') {
            const inject = async (token: string): Promise<void> => {
              await run(`const names=${JSON.stringify(request.kind === 'turnstile' ? ['cf-turnstile-response'] : ['g-recaptcha-response'])};
                const fields=names.flatMap(name=>[...document.getElementsByName(name)]); if(fields.length===0) throw Error('challenge response field missing');
                for(const e of fields){ e.value=${JSON.stringify(token)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); } return true;`)
            }
            if (request.solver === 'local') {
              const solved = await solveEmploymentLocalCaptcha(
                { kind: request.kind, url: guest.getURL(), siteKey: request.siteKey }, signal,
              )
              signal.throwIfAborted()
              await inject(solved.token)
            } else {
              if (request.keyRef === undefined) throw new ApplyOperationError('APPLY_INVALID_SECRET')
              await this.vault.use(request.keyRef, 'https://api.2captcha.com', 'captcha-key', async (key) => {
                const solved = await solveEmploymentCaptcha(key, request.kind, guest.getURL(), request.siteKey, signal)
                signal.throwIfAborted()
                await inject(solved.token)
              })
            }
          } else {
            await run(`${field} e.click(); return true;`)
          }
          if (request.op === 'click' && request.captureEvidence === true) {
            await new Promise(resolve => setTimeout(resolve, 250))
            const receiptText = await pollReceipt(request.receiptSelector)
            const page = z.object({ url: z.string().min(1), title: z.string(), text: z.string() }).parse(
              await run('return {url: location.href, title: document.title, text: document.body.innerText.slice(0,20000)};'))
            const text = page.text.normalize('NFKC').replace(/\s+/gu, ' ').trim()
            return { actionId: request.actionId ?? journal, journalId: journal, state: 'dispatched', portalAcceptanceVerified: false,
              evidence: { url: page.url, title: page.title, text,
                textSha256: createHash('sha256').update(text).digest('hex'),
                ...receiptText === undefined ? {} : { receiptText }, capturedAt: Date.now() },
              next: 'Receipt text confirms the portal response; without it the outcome stays uncertain.' }
          }
          return { actionId: request.actionId ?? journal, journalId: journal, state: 'dispatched', portalAcceptanceVerified: false,
            next: 'Read the resulting page or receipt; dispatch alone does not prove acceptance. Do not retry an uncertain submission.' }
        } catch (_error) {
          this.vault.settle(journal, 'unknown')
          throw new ApplyOperationError('APPLY_UNKNOWN_OUTCOME_RECONCILE_BEFORE_RETRY')
        }
      })
    this.queues.set(queueKey, task)
    try { return await task } finally { if (this.queues.get(queueKey) === task) this.queues.delete(queueKey) }
  }

  /** Latest accessibility snapshot per target; click and fill name its UIDs. */
  private readonly snapshots = new Map<string, AxSnapshot>()

  /**
   * Drive the visible inline browser like opencode-browser: list targets,
   * navigate, snapshot the accessibility tree with UIDs, click or fill by UID,
   * evaluate script, and capture a screenshot.
   * @param request - one browser operation from the Host tools.
   * @param signal - caller lifetime.
   * @returns the operation's plain result.
   */
  private async browser(
    request: Extract<z.infer<typeof agentRequest>, { op: 'browser-list' | 'browser-navigate' | 'browser-snapshot'
      | 'browser-click' | 'browser-click-at' | 'browser-fill' | 'browser-eval' | 'browser-screenshot' }>,
    signal: AbortSignal,
    context?: ApplyBrokerContext,
  ): Promise<unknown> {
    signal.throwIfAborted()
    if (request.op === 'browser-list') {
      return {
        targets: this.visibleGuests(context).map(({ lease, guest, accountId }) => ({
          targetId: lease,
          url: this.vault.redact(guest.getURL()),
          title: this.vault.redact(guest.getTitle()),
          ...accountId === undefined ? {} : { accountId },
        })),
      }
    }
    if (request.op === 'browser-navigate') {
      const origin = applyOrigin(request.url)
      const existing = this.visibleGuests(context)
      let target = request.targetId === undefined ? existing[0] : this.leaseTarget(request.targetId, context)
      if (target === undefined) {
        this.host.open({ url: request.url, ...context === undefined ? {} : { context: { ...context, origin } } })
        const deadline = Date.now() + 10_000
        while (target === undefined && Date.now() < deadline) {
          signal.throwIfAborted()
          const visible = this.visibleGuests(context)
          target = visible.find(item => !existing.some(previous => previous.lease === item.lease)) ?? visible[0]
          if (target === undefined) await new Promise<void>((resolve) => { setTimeout(resolve, 100) })
        }
        if (target === undefined) throw new ApplyOperationError('APPLY_BROWSER_GUEST_UNAVAILABLE')
      }
      await target.guest.loadURL(request.url)
      return { targetId: target.lease, url: this.vault.redact(target.guest.getURL()), title: this.vault.redact(target.guest.getTitle()),
        ...target.accountId === undefined ? {} : { accountId: target.accountId } }
    }
    const target = request.targetId === undefined
      ? this.visibleGuests(context)[0]
      : this.leaseTarget(request.targetId, context)
    if (target === undefined) throw new ApplyOperationError('APPLY_BROWSER_GUEST_UNAVAILABLE')
    if (request.op === 'browser-snapshot') {
      const snapshot = await this.captureSnapshot(target.guest)
      this.snapshots.set(target.lease, snapshot)
      const interruption = browserInterruption(target.guest.getURL(), target.guest.getTitle(), snapshot.text)
      return { targetId: target.lease, snapshot: snapshot.text, ...interruption === undefined ? {} : { interruption } }
    }
    if (request.op === 'browser-click-at') {
      await this.withCdp(target.guest, async (send) => {
        await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: request.x, y: request.y })
        await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: request.x, y: request.y, button: 'left', clickCount: 1 })
        await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: request.x, y: request.y, button: 'left', clickCount: 1 })
      })
      return { clicked: true, x: request.x, y: request.y, targetId: target.lease, mode: 'pointer' }
    }
    const cached = this.snapshots.get(target.lease)
    if ((request.op === 'browser-click' || request.op === 'browser-fill') && cached === undefined) {
      throw new ApplyOperationError('APPLY_BROWSER_SNAPSHOT_REQUIRED')
    }
    const node = request.op === 'browser-click' || request.op === 'browser-fill' ? cached?.nodes.get(request.uid) : undefined
    if ((request.op === 'browser-click' || request.op === 'browser-fill') && node === undefined) {
      throw new ApplyOperationError('APPLY_BROWSER_UID_NOT_FOUND')
    }
    if (request.op === 'browser-click' || request.op === 'browser-fill') {
      const interruption = browserInterruption(target.guest.getURL(), target.guest.getTitle(), cached?.text)
      if (interruption !== undefined && interruption.kind !== 'authentication') throw new ApplyOperationError('APPLY_BROWSER_VERIFICATION_REQUIRED', interruption)
      // A mutation consumes its snapshot even when the outcome is uncertain; retries need a new observation.
      this.snapshots.delete(target.lease)
    }
    if (request.op === 'browser-click' && node !== undefined) {
      return await this.withCdp(target.guest, async (send) => {
        const objectId = await this.resolveNode(send, node.backendNodeId)
        const box = await send('DOM.getBoxModel', { backendNodeId: node.backendNodeId })
        const content = (box as { model?: { content?: readonly number[] } }).model?.content
        if (content !== undefined && content.length >= 8) {
          const at = (index: number): number => content[index] ?? 0
          const x = (at(0) + at(2) + at(4) + at(6)) / 4
          const y = (at(1) + at(3) + at(5) + at(7)) / 4
          await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
          await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
          return { clicked: true, uid: request.uid, name: node.name, mode: 'pointer' }
        }
        await send('Runtime.callFunctionOn', { objectId,
          functionDeclaration: 'function() { this.scrollIntoView({ block: \'center\' }); this.click() }' })
        return { clicked: true, uid: request.uid, name: node.name, mode: 'script' }
      })
    }
    if (request.op === 'browser-fill' && node !== undefined) {
      return await this.withCdp(target.guest, async (send) => {
        const objectId = await this.resolveNode(send, node.backendNodeId)
        const kind = await send('Runtime.callFunctionOn', { objectId, returnByValue: true,
          functionDeclaration: 'function() { return this.type || \'\' }' })
        const inputType = (kind as { result?: { value?: unknown } }).result?.value
        if (inputType === 'password' || inputType === 'file') throw new ApplyOperationError('APPLY_PUBLIC_FIELD_REQUIRED')
        await send('Runtime.callFunctionOn', { objectId,
          functionDeclaration: 'function() { this.focus(); this.value = \'\'; this.dispatchEvent(new Event(\'input\', { bubbles: true })) }' })
        for (const character of request.value) {
          await send('Input.dispatchKeyEvent', { type: 'keyDown', key: character, text: character })
          await send('Input.dispatchKeyEvent', { type: 'keyUp', key: character })
        }
        return { filled: true, uid: request.uid, name: node.name }
      })
    }
    if (request.op === 'browser-eval') {
      const result = await this.withCdp(target.guest, async send => await send('Runtime.evaluate', {
        expression: request.expression, returnByValue: true, awaitPromise: true,
      }))
      const exception = (result as { exceptionDetails?: { text?: unknown } }).exceptionDetails
      if (exception !== undefined) return { error: typeof exception.text === 'string' ? this.vault.redact(exception.text) : 'Evaluation failed' }
      const value = (result as { result?: { value?: unknown } }).result?.value
      return { result: this.vault.redact(typeof value === 'string' ? value : JSON.stringify(value ?? null)) }
    }
    const captured = await this.withCdp(target.guest, async (send) => {
      const metrics = await send('Page.getLayoutMetrics') as {
        cssVisualViewport?: { clientWidth?: number; clientHeight?: number }
        layoutViewport?: { clientWidth?: number; clientHeight?: number }
      }
      const viewport = metrics.cssVisualViewport ?? metrics.layoutViewport
      const width = viewport?.clientWidth ?? 0
      const height = viewport?.clientHeight ?? 0
      if (width > 0 && height > 0) {
        return await send('Page.captureScreenshot', {
          format: 'png', clip: { x: 0, y: 0, width: Math.ceil(width), height: Math.ceil(height), scale: 1 },
        })
      }
      return await send('Page.captureScreenshot', { format: 'png' })
    })
    const data = (captured as { data?: string }).data
    if (data === undefined) throw new ApplyOperationError('APPLY_BROWSER_SCREENSHOT_FAILED')
    const directory = join(dirname(this.host.storagePath), 'browser-shots')
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    const path = join(directory, `browser-${String(Date.now())}.png`)
    const image = Buffer.from(data, 'base64')
    writeFileSync(path, image, { mode: 0o600 })
    const png = image.length >= 24 && image.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return { path, bytes: image.length, width: png ? image.readUInt32BE(16) : 0, height: png ? image.readUInt32BE(20) : 0 }
  }

  /** List only guests whose trusted lease binding matches the supplied task/session/account context. */
  private visibleGuests(context?: ApplyBrokerContext): readonly ApplyBrowserGuestEntry[] {
    const guests = this.host.guests(context)
    if (context === undefined) return guests
    return guests.filter((item) => {
      const bound = item.taskId !== undefined || item.sessionId !== undefined || item.accountId !== undefined
      if (!bound) return true
      if (item.taskId !== context.taskId || item.sessionId !== context.sessionId) return false
      return context.accountId === undefined || item.accountId === context.accountId
    })
  }

  /** Resolve one lease only inside its exact task/session/account binding. */
  private leaseTarget(lease: string, context?: ApplyBrokerContext): ApplyBrowserGuestEntry {
    const target = this.visibleGuests(context).find(item => item.lease === lease)
    if (target === undefined) throw new ApplyOperationError('APPLY_BROWSER_TARGET_NOT_FOUND')
    if (context !== undefined && target.accountId !== undefined && context.accountId !== target.accountId) {
      throw new ApplyOperationError('APPLY_BROWSER_TARGET_NOT_FOUND')
    }
    return target
  }

  /**
   * Run one CDP sequence, attaching Electron's debugger only for this operation.
   * @param guest - tab to inspect.
   * @param body - commands issued before detaching.
   * @returns the body's result.
   */
  private async withCdp<T>(
    guest: ApplyBrowserGuest,
    body: (send: (method: string, params?: object) => Promise<unknown>) => Promise<T>,
  ): Promise<T> {
    const attached = guest.debugger.isAttached()
    if (!attached) guest.debugger.attach('1.3')
    try {
      return await body(async (method, params) => await guest.debugger.sendCommand(method, params))
    } finally {
      if (!attached && !guest.isDestroyed() && guest.debugger.isAttached()) guest.debugger.detach()
    }
  }

  /** @param send - CDP command channel. @param backendNodeId - accessibility node identity. @returns its remote object. */
  private async resolveNode(send: (method: string, params?: object) => Promise<unknown>, backendNodeId: number): Promise<string> {
    const resolved = await send('DOM.resolveNode', { backendNodeId })
    const objectId = (resolved as { object?: { objectId?: string } }).object?.objectId
    if (objectId === undefined) throw new ApplyOperationError('APPLY_BROWSER_UID_NOT_FOUND')
    return objectId
  }

  /**
   * Capture the accessibility tree with UIDs, following the opencode-browser
   * snapshot rules; an empty tree falls back to visible page text.
   * @param guest - tab to snapshot.
   * @returns rendered tree and the UID map for later actions.
   */
  private async captureSnapshot(guest: ApplyBrowserGuest): Promise<AxSnapshot> {
    return await this.withCdp(guest, async (send) => {
      await send('Accessibility.enable')
      const tree = await send('Accessibility.getFullAXTree')
      const raw = (tree as { nodes?: readonly AxRawNode[] }).nodes ?? []
      const indexed = new Map<string, AxRawNode>()
      for (const node of raw) if (node.nodeId !== undefined) indexed.set(node.nodeId, node)
      const nodes = new Map<number, AxCachedNode>()
      let counter = 0
      // Chrome marks layout wrappers ignored without a name; flattening them
      // keeps their children visible instead of dropping the subtree.
      const walk = (node: AxRawNode): AxSnapshotNode[] => {
        const role = typeof node.role?.value === 'string' ? node.role.value : ''
        const name = typeof node.name?.value === 'string' ? node.name.value : ''
        const value = typeof node.value?.value === 'string' ? node.value.value : undefined
        const children = (node.childIds ?? []).flatMap((childId) => {
          const child = indexed.get(childId)
          return child === undefined ? [] : walk(child)
        })
        if (name === '' && value === undefined && (node.ignored === true || role === 'generic' || role === 'none')) {
          return children
        }
        const uid = ++counter
        const backendNodeId = node.backendDOMNodeId ?? 0
        nodes.set(uid, { backendNodeId, name })
        return [{ uid, role, name, ...value === undefined ? {} : { value }, backendNodeId, children }]
      }
      const root = raw[0]
      const rendered = root === undefined ? [] : walk(root)
      const render = (items: readonly AxSnapshotNode[], depth = 0): string[] => items.flatMap((node) => {
        const parts = [`[${String(node.uid)}]`, node.role]
        if (node.name !== '') parts.push(`"${node.name}"`)
        if (node.value !== undefined && node.value !== '') parts.push(`value="${node.value}"`)
        return [`${'  '.repeat(depth)}${parts.join(' ')}`, ...render(node.children, depth + 1)]
      })
      const text = render(rendered).join('\n')
      if (text === '') {
        const fallback = await send('Runtime.evaluate', {
          expression: 'document.body?.innerText?.substring(0, 3000) ?? ""', returnByValue: true,
        })
        const pageText = (fallback as { result?: { value?: unknown } }).result?.value
        return { text: `Page text:\n${typeof pageText === 'string' && pageText !== '' ? pageText : '(empty)'}`, nodes }
      }
      return { text: this.vault.redact(text), nodes }
    })
  }

  /** Private child-process requests cannot use renderer-only password-input operations. */
  channel(): DesktopHostChannel {
    return { attach: (child, host) => {
      const running = new Map<string, AbortController>()
      return (message) => {
        if (typeof message !== 'object' || message === null || !('type' in message) || message.type !== 'employment-apply') return false
        const envelope = z.object({ type: z.literal('employment-apply'), requestId: z.uuid(), context: brokerContext.optional(),
          request: z.unknown().optional(), cancel: z.boolean().optional() }).safeParse(message)
        if (!envelope.success) { host.fail(new Error('Invalid Apply broker envelope')); return true }
        const { requestId, request, cancel, context } = envelope.data
        if (cancel === true) { running.get(requestId)?.abort(); return true }
        if (context === undefined) { host.fail(new Error('Invalid Apply broker envelope: missing ownership context')); return true }
        const controller = new AbortController(); running.set(requestId, controller)
        const deadline = setTimeout(() => { controller.abort() }, 125_000)
        void this.agent(request, AbortSignal.any([controller.signal, host.signal]), context as ApplyBrokerContext).then((value) => {
          if (child.connected) child.send({ type: 'employment-apply', requestId, value }, (error) => { if (error) host.fail(error) })
        }, (error: unknown) => {
          // Foreign errors may contain page text or provider credentials. Return only stable, secret-free codes.
          const failure = error instanceof ApplyOperationError ? error : undefined
          if (child.connected) child.send({ type: 'employment-apply', requestId,
            error: failure?.code ?? 'APPLY_OPERATION_FAILED_CHECK_RECONCILE',
            ...failure?.interruption === undefined ? {} : { interruption: failure.interruption } },
          (error) => { if (error) host.fail(error) })
        }).finally(() => { clearTimeout(deadline); running.delete(requestId) })
          .catch((error: unknown) => { host.fail(error instanceof Error ? error : new Error('Apply reply failed')) })
        return true
      }
    } }
  }
}

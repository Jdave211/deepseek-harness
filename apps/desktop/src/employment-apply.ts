/** Main-only Apply browser broker. No operation returns a password or puts it on the clipboard. @module */
import { ApplyOperationError } from './employment-errors.ts'
import { safeStorage } from 'electron'
import { readFileSync } from 'node:fs'
import { existsSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, isAbsolute } from 'node:path'
import { z } from 'zod'
import type { DesktopHostChannel } from './host-process.ts'
import { applyOrigin, EmploymentVault } from './employment-vault.ts'
import { solveEmploymentCaptcha } from './employment-captcha.ts'
import { saveEmploymentConnectionConfig } from './employment-connections.ts'

const id = z.string().min(1).max(200)
const url = z.url().max(4096)
const selector = z.string().min(1).max(1000)
const purpose = z.enum(['create_account', 'apply'])
const userRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('state') }).strict(),
  z.object({ op: z.literal('put-secret'), label: z.string().min(1).max(120), origin: url,
    kind: z.enum(['password', 'captcha-key']), value: z.string().min(1).max(4096) }).strict(),
  z.object({ op: z.literal('delete-secret'), id }).strict(),
  z.object({ op: z.literal('grant'), origin: url, actions: z.array(z.enum(['create_account', 'apply', 'captcha'])),
    hours: z.number(), maxActions: z.number(), maxCaptchaAttempts: z.number() }).strict(),
  z.object({ op: z.literal('revoke'), id }).strict(),
  z.object({ op: z.literal('import-resume'), name: z.string().max(200), bytes: z.array(z.number().int().min(0).max(255)).max(8_388_608) }).strict(),
  z.object({ op: z.literal('configure-google'), clientId: z.string().regex(/^[A-Za-z0-9_.-]+\.apps\.googleusercontent\.com$/u),
    clientSecretConfigured: z.boolean() }).strict(),
  z.object({ op: z.literal('configure-agentmail'), mode: z.enum(['oauth', 'api-key']) }).strict(),
])
const agentRequest = z.discriminatedUnion('op', [
  z.object({ op: z.literal('state') }).strict(),
  z.object({ op: z.literal('resume-context') }).strict(),
  z.object({ op: z.literal('open'), url }).strict(),
  z.object({ op: z.literal('tabs') }).strict(),
  z.object({ op: z.literal('snapshot'), lease: id }).strict(),
  z.object({ op: z.literal('generate-password'), origin: url, label: z.string().min(1).max(120) }).strict(),
  z.object({ op: z.literal('fill-password'), lease: id, selector, secretRef: id, purpose }).strict(),
  z.object({ op: z.literal('fill'), lease: id, selector, value: z.string().max(20_000), purpose }).strict(),
  z.object({ op: z.literal('click'), lease: id, selector, purpose, operationId: id }).strict(),
  z.object({ op: z.literal('upload'), lease: id, selector, artifactPath: z.string().min(1), sha256: z.string().regex(/^[a-f0-9]{64}$/u), purpose }).strict(),
  z.object({ op: z.literal('captcha'), lease: id, kind: z.enum(['recaptcha-v2', 'turnstile']), siteKey: id,
    keyRef: id, operationId: id }).strict(),
])

/** Native feature dependencies; the UI opener remains owned by the existing sidebar. */
export interface EmploymentApplyHost {
  guests(): readonly { readonly lease: string; readonly guest: ApplyBrowserGuest }[]
  open(url: string): void
  readonly storagePath: string
  readonly artifactRoot: string
  readonly profilePatch: string
}

/** Minimal native browser operations used by this broker; Electron owns their implementation. */
export interface ApplyBrowserGuest {
  getURL(): string
  getTitle(): string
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

  /** Accept user input only after Main's existing top-frame sender check. */
  user(input: unknown): unknown {
    const request = userRequest.parse(input)
    switch (request.op) {
      case 'state': break
      case 'put-secret': this.vault.put(request.label, request.origin, request.kind, request.value); break
      case 'delete-secret': this.vault.remove(request.id); break
      case 'grant': this.vault.grant(request.origin, request.actions, request.hours, request.maxActions, request.maxCaptchaAttempts); break
      case 'revoke': this.vault.revoke(request.id); break
      case 'import-resume': {
        const bytes = Buffer.from(request.bytes)
        if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new ApplyOperationError('APPLY_PDF_REQUIRED')
        const hash = createHash('sha256').update(bytes).digest('hex')
        const root = join(this.host.artifactRoot, 'imports')
        mkdirSync(root, { recursive: true, mode: 0o700 })
        writeFileSync(join(root, `${hash}.pdf`), bytes, { mode: 0o600 })
        writeFileSync(join(root, `${hash}.json`), JSON.stringify({ id: hash, name: request.name, sha256: hash }), { mode: 0o600 })
        break
      }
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

  /** Validate the disjoint model protocol; authority and plaintext-secret writes have no route here. */
  async agent(input: unknown, signal: AbortSignal): Promise<unknown> {
    const request = agentRequest.parse(input)
    signal.throwIfAborted()
    if (request.op === 'resume-context') {
      mkdirSync(this.host.artifactRoot, { recursive: true, mode: 0o700 })
      return { root: this.host.artifactRoot, sources: this.sources() }
    }
    if (request.op === 'state') return { ...this.vault.state(), resumes: this.sources() }
    if (request.op === 'generate-password') return this.vault.generate(request.origin, request.label)
    if (request.op === 'open') {
      this.vault.authorize(request.url)
      this.host.open(request.url)
      return { state: 'opening', url: request.url, next: 'Read tabs after the visible browser attaches.' }
    }
    if (request.op === 'tabs') return this.host.guests().flatMap(({ lease, guest }) => {
      try {
        this.vault.authorize(guest.getURL())
        return [{ lease, url: this.vault.redact(guest.getURL()), title: this.vault.redact(guest.getTitle()) }]
      }
      catch (_error) { return [] /* Ungranted tabs never leave Main. */ }
    })
    const previous = this.queues.get(request.lease) ?? Promise.resolve()
    const task = previous.catch((_error: unknown) => { /* A failed operation does not poison the tab queue. */ })
      .then(async () => {
        signal.throwIfAborted()
        const target = this.host.guests().find(item => item.lease === request.lease)
        if (target === undefined) throw new ApplyOperationError('APPLY_BROWSER_GUEST_UNAVAILABLE')
        const guest = target.guest
        const origin = applyOrigin(guest.getURL())
        let admittedPurpose: 'create_account' | 'apply' | 'captcha' | undefined
        if (request.op === 'captcha') admittedPurpose = 'captcha'
        else if ('purpose' in request) admittedPurpose = request.purpose
        const admitted = this.vault.authorize(origin, admittedPurpose)
        const run = async (source: string): Promise<unknown> => {
          signal.throwIfAborted()
          this.vault.assertActive(admitted.id, origin, admittedPurpose)
          // Check origin in the same renderer task that operates on its DOM.
          const abort = (): void => { if (!guest.isDestroyed()) guest.close({ waitForBeforeUnload: false }) }
          signal.addEventListener('abort', abort, { once: true })
          try { return await guest.executeJavaScript(`(() => { if (location.origin !== ${JSON.stringify(origin)}) throw Error('origin changed'); ${source} })()`) }
          finally { signal.removeEventListener('abort', abort) }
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
          return redact(page)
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
          const audit = z.object({ sha256: z.string(), uploadReady: z.literal(true) }).loose()
            .parse(JSON.parse(readFileSync(`${request.artifactPath}.audit.json`, 'utf8')))
          if (audit.sha256 !== request.sha256 || createHash('sha256').update(bytes).digest('hex') !== request.sha256) {
            throw new ApplyOperationError('APPLY_RESUME_BYTES_CHANGED')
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
          return { uploaded: true, sha256: request.sha256, next: 'Inspect portal-parsed fields before submission.' }
        }
        const action = request.op === 'captcha' ? 'captcha' : request.purpose
        const journal = this.vault.reserve(origin, action, request.operationId)
        try {
          if (request.op === 'captcha') {
            await this.vault.use(request.keyRef, 'https://api.2captcha.com', 'captcha-key', async (key) => {
              const solved = await solveEmploymentCaptcha(key, request.kind, guest.getURL(), request.siteKey, signal)
              signal.throwIfAborted()
              await run(`const names=${JSON.stringify(request.kind === 'turnstile' ? ['cf-turnstile-response'] : ['g-recaptcha-response'])};
                const fields=names.flatMap(name=>[...document.getElementsByName(name)]); if(fields.length===0) throw Error('challenge response field missing');
                for(const e of fields){ e.value=${JSON.stringify(solved.token)}; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); } return true;`)
            })
          } else {
            await run(`${field} e.click(); return true;`)
          }
          this.vault.settle(journal, 'dispatched')
          return { actionId: journal, state: 'dispatched', portalAcceptanceVerified: false,
            next: 'Read the resulting page or receipt; dispatch alone does not prove acceptance. Do not retry an uncertain submission.' }
        } catch (_error) {
          this.vault.settle(journal, 'unknown')
          throw new ApplyOperationError('APPLY_UNKNOWN_OUTCOME_RECONCILE_BEFORE_RETRY')
        }
      })
    this.queues.set(request.lease, task)
    try { return await task } finally { if (this.queues.get(request.lease) === task) this.queues.delete(request.lease) }
  }

  /** Private child-process requests cannot use renderer-only grant or password-input operations. */
  channel(): DesktopHostChannel {
    return { attach: (child, host) => {
      const running = new Map<string, AbortController>()
      return (message) => {
        if (typeof message !== 'object' || message === null || !('type' in message) || message.type !== 'employment-apply') return false
        const envelope = z.object({ type: z.literal('employment-apply'), requestId: z.uuid(),
          request: z.unknown().optional(), cancel: z.boolean().optional() }).safeParse(message)
        if (!envelope.success) { host.fail(new Error('Invalid Apply broker envelope')); return true }
        const { requestId, request, cancel } = envelope.data
        if (cancel === true) { running.get(requestId)?.abort(); return true }
        const controller = new AbortController(); running.set(requestId, controller)
        const deadline = setTimeout(() => { controller.abort() }, 125_000)
        void this.agent(request, AbortSignal.any([controller.signal, host.signal])).then((value) => {
          if (child.connected) child.send({ type: 'employment-apply', requestId, value }, (error) => { if (error) host.fail(error) })
        }, (error: unknown) => {
          // Foreign errors may contain page text or provider credentials. Return only stable, secret-free codes.
          if (child.connected) child.send({ type: 'employment-apply', requestId, error: error instanceof ApplyOperationError ? error.code : 'APPLY_OPERATION_FAILED_CHECK_GRANT_OR_RECONCILE' },
            (error) => { if (error) host.fail(error) })
        }).finally(() => { clearTimeout(deadline); running.delete(requestId) })
          .catch((error: unknown) => { host.fail(error instanceof Error ? error : new Error('Apply reply failed')) })
        return true
      }
    } }
  }
}

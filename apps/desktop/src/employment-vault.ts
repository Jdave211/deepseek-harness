/** Encrypted Apply passwords, standing grants and dispatch journal owned by Electron Main. @module */
import type { ImportedBrowserLogin } from './browser-password-import.ts'
import { ApplyOperationError } from './employment-errors.ts'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { z } from 'zod'
import type { ApplyAction, ApplyGrant, ApplySecretRef, ApplyState } from '@deepseek-ai/dsh-employment-apply/types'

const action = z.enum(['create_account', 'apply', 'captcha'])
/** Imported usernames are optional in vault generation 1; older password records remain readable. */
const secretRecord = z.object({
  id: z.string(), label: z.string(), origin: z.string(), kind: z.enum(['password', 'captcha-key']), ciphertext: z.string(), username: z.string().optional() })
const grantRecord = z.object({ id: z.string(), origin: z.string(), actions: z.array(action), expiresAt: z.number(),
  maxActions: z.number().int(),
  maxCaptchaAttempts: z.number().int(), usedActions: z.number().int(), usedCaptchaAttempts: z.number().int() })
const journalRecord = z.object({
  id: z.string(), origin: z.string(), action, actionId: z.string().optional(), state: z.enum(['reserved', 'dispatched', 'unknown', 'cancelled']) })
const disk = z.object({
  version: z.literal(1), secrets: z.array(secretRecord), grants: z.array(grantRecord), actions: z.array(journalRecord),
  cancelled: z.array(z.string()).default([]) })
type Disk = z.infer<typeof disk>

/** Encryption supplied by Electron safeStorage; implementations must refuse unavailable OS encryption. */
export interface ApplyEncryption {
  seal(value: string): string
  open(ciphertext: string): string
}

/** Validate an exact HTTPS origin; loopback HTTP is reserved for controlled local fixtures. */
export function applyOrigin(value: string): string {
  const url = new URL(value)
  if (url.username !== '' || url.password !== '' || (url.protocol !== 'https:'
    && !(url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    throw new ApplyOperationError('APPLY_INVALID_ORIGIN')
  }
  return url.origin
}

/** Durable private authority and secrets. Callers receive metadata or execute a callback inside Main. */
export class EmploymentVault {
  private data: Disk

  /** @param path - Private state file. @param encryption - OS-backed encryption provider. */
  constructor(private readonly path: string, private readonly encryption: ApplyEncryption) {
    this.data = existsSync(path) ? disk.parse(JSON.parse(readFileSync(path, 'utf8')))
      : { version: 1, secrets: [], grants: [], actions: [], cancelled: [] }
  }

  /** @returns A credential-free view for the user and model tools. */
  state(): ApplyState {
    return { resumes: [], secrets: this.data.secrets.map(({ ciphertext: _ciphertext, username: _username, ...ref }) => ref),
      grants: this.data.grants.map(grant => ({ ...grant, actions: [...grant.actions] })),
      actions: this.data.actions.map(item => ({ ...item })) }
  }

  /** Save a user-provided value; only the encrypted bytes reach disk. */
  put(label: string, origin: string, kind: ApplySecretRef['kind'], value: string): ApplySecretRef {
    if (value.length < 1 || value.length > 4096 || label.length < 1 || label.length > 120) throw new ApplyOperationError('APPLY_INVALID_SECRET')
    const ref = { id: randomUUID(), label, origin: applyOrigin(origin), kind }
    const ciphertext = this.encryption.seal(value)
    return this.commit(() => { this.data.secrets.push({ ...ref, ciphertext }); return ref })
  }

  /**
   * Encrypt a complete browser import before committing; existing origin/username pairs stay unchanged.
   * @param logins - Main-only decrypted reader output.
   * @returns counts without plaintext or ciphertext.
   */
  importLogins(logins: readonly ImportedBrowserLogin[]): { added: number; skipped: number } {
    const seen = new Set(this.data.secrets.filter(item => item.kind === 'password').map(item => `${item.origin}\n${item.label}`))
    const additions: Disk['secrets'] = []
    let skipped = 0
    for (const login of logins) {
      let origin: string
      try { origin = applyOrigin(login.url) }
      catch (_unsupportedOrigin) { skipped++; continue }
      const label = login.username || new URL(origin).hostname
      const identity = `${origin}\n${label}`
      if (seen.has(identity) || label.length > 120 || login.password.length === 0 || login.password.length > 4096) { skipped++; continue }
      additions.push({ id: randomUUID(), label, origin, kind: 'password', username: login.username, ciphertext: this.encryption.seal(login.password) })
      seen.add(identity)
    }
    if (additions.length === 0) return { added: 0, skipped }
    return this.commit(() => { this.data.secrets.push(...additions); return { added: additions.length, skipped } })
  }

  /**
   * Read origin-matched login metadata inside Main; legacy password labels are not treated as usernames.
   * @param origin - current browser origin.
   * @returns credential references with an optional imported username.
   */
  browserLogins(origin: string): readonly (ApplySecretRef & { readonly username?: string })[] {
    return this.data.secrets.filter(item => item.kind === 'password' && item.origin === applyOrigin(origin))
      .map(({ ciphertext: _ciphertext, username, ...login }) => ({ ...login, ...username === undefined ? {} : { username } }))
  }

  /**
   * Probe Main-side credentials for one portal tenant without revealing any value.
   * @param origin - exact portal origin.
   * @returns existing state plus credential references and login labels only.
   */
  probeAccount(origin: string): { readonly origin: string; readonly state: 'existing' | 'unknown'; readonly credentialRef?: string; readonly credentialRefs: readonly string[] } {
    const normalized = applyOrigin(origin)
    const credentialRefs = this.data.secrets
      .filter(item => item.kind === 'password' && item.origin === normalized)
      .map(item => item.id)
    return { origin: normalized, state: credentialRefs.length > 0 ? 'existing' : 'unknown',
      ...credentialRefs[0] === undefined ? {} : { credentialRef: credentialRefs[0] }, credentialRefs }
  }

  /** Remove one saved credential reference. */
  remove(id: string): void { this.commit(() => { this.data.secrets = this.data.secrets.filter(item => item.id !== id) }) }

  /** Generate an account password without returning it to a caller. */
  generate(origin: string, label: string): ApplySecretRef {
    this.authorize(origin, 'create_account')
    return this.put(label, origin, 'password', `${randomBytes(24).toString('base64url')}aA1!`)
  }

  /** Execute a private operation with the password inside Main; never return it across the broker. */
  async use<T>(id: string, origin: string, kind: ApplySecretRef['kind'], operation: (value: string) => Promise<T>): Promise<T> {
    const secret = this.data.secrets.find(item => item.id === id && item.origin === applyOrigin(origin) && item.kind === kind)
    if (secret === undefined) throw new ApplyOperationError('APPLY_SECRET_ORIGIN_MISMATCH')
    return await operation(this.encryption.open(secret.ciphertext))
  }

  /** Redact saved values from untrusted page output before it leaves Main. */
  redact(value: string): string {
    let result = value
    for (const secret of this.data.secrets) {
      const plaintext = this.encryption.open(secret.ciphertext)
      const form = new URLSearchParams({ value: plaintext }).toString().slice(6)
      const variants = new Set([plaintext, JSON.stringify(plaintext).slice(1, -1), encodeURIComponent(plaintext), form])
      for (const variant of variants) result = result.split(variant).join('[protected]')
    }
    return result
  }

  /** Create a user-owned, expiring grant; an agent request never calls this method. */
  grant(origin: string, actions: readonly ApplyAction[], hours: number, maxActions: number, maxCaptchaAttempts: number): ApplyGrant {
    const input = z.object({ actions: z.array(action).min(1).max(3), hours: z.number().min(0.01).max(720),
      maxActions: z.number().int().min(1).max(1000), maxCaptchaAttempts: z.number().int().min(0).max(100) })
      .parse({ actions, hours, maxActions, maxCaptchaAttempts })
    const grant = { id: randomUUID(), origin: applyOrigin(origin), actions: input.actions, expiresAt: Date.now() + input.hours * 3_600_000,
      maxActions, maxCaptchaAttempts, usedActions: 0, usedCaptchaAttempts: 0 }
    return this.commit(() => { this.data.grants.push(grant); return grant })
  }

  /** Revoke one grant immediately. */
  revoke(id: string): void { this.commit(() => { this.data.grants = this.data.grants.filter(item => item.id !== id) }) }

  /** Resolve current authority on every operation, including after an awaited browser step. */
  authorize(origin: string, purpose?: ApplyAction): z.infer<typeof grantRecord> {
    const normalized = applyOrigin(origin)
    const grant = this.data.grants.find(item => item.origin === normalized && item.expiresAt > Date.now()
      && (purpose === undefined || item.usedActions < item.maxActions) && (purpose === undefined || item.actions.includes(purpose))
      && (purpose !== 'captcha' || item.usedCaptchaAttempts < item.maxCaptchaAttempts))
    if (grant === undefined) throw new ApplyOperationError('APPLY_GRANT_REQUIRED')
    return grant
  }

  /** Recheck an already admitted operation without charging or rechecking its consumed quota. */
  assertActive(id: string, origin: string, purpose?: ApplyAction): void {
    const grant = this.data.grants.find(item => item.id === id && item.origin === applyOrigin(origin)
      && item.expiresAt > Date.now() && (purpose === undefined || item.actions.includes(purpose)))
    if (grant === undefined) throw new ApplyOperationError('APPLY_GRANT_REQUIRED')
  }

  /**
   * Reserve before dispatch; a duplicate operation or Host action remains blocked after success, timeout or restart.
   * @param origin - exact action origin.
   * @param purpose - admitted grant action.
   * @param operationId - stable operation identity within that origin and purpose.
   * @param actionId - Host action identity carried across the broker boundary.
   * @returns the Main journal identity.
   */
  reserve(origin: string, purpose: ApplyAction, operationId: string, actionId?: string): string {
    if (actionId !== undefined && this.data.cancelled.includes(actionId)) throw new ApplyOperationError('APPLY_ACTION_CANCELLED')
    const grant = this.authorize(origin, purpose)
    const id = createHash('sha256').update(`${applyOrigin(origin)}\n${purpose}\n${operationId}`).digest('hex')
    if (this.data.actions.some(item => item.id === id || (actionId !== undefined && item.actionId === actionId))) {
      throw new ApplyOperationError('APPLY_RECONCILE_REQUIRED')
    }
    return this.commit(() => {
      grant.usedActions++; if (purpose === 'captcha') grant.usedCaptchaAttempts++
      this.data.actions.push({ id, origin: grant.origin, action: purpose, ...actionId === undefined ? {} : { actionId }, state: 'reserved' }); return id
    })
  }

  /**
   * Read the journal state for one Host action without changing it.
   * @param actionId - Host action identity.
   * @returns `missing` when Main never recorded it, otherwise the durable journal state.
   */
  journalState(actionId: string): 'missing' | 'reserved' | 'dispatched' | 'unknown' | 'cancelled' {
    return this.data.actions.find(item => item.actionId === actionId)?.state
      ?? (this.data.cancelled.includes(actionId) ? 'cancelled' : 'missing')
  }

  /**
   * Cancel an undispatched action ID in Main before the Host releases capacity.
   *
   * A reserved journal entry is marked cancelled and its grant usage is
   * released. An absent entry becomes a durable cancellation tombstone, so a
   * delayed dispatch carrying this Host action ID is refused. A dispatched or
   * unknown entry is returned unchanged because external work may have
   * occurred.
   * @param actionId - Host action identity.
   * @returns the resulting journal state.
   */
  cancelUndispatched(actionId: string): 'cancelled' | 'dispatched' | 'unknown' {
    const item = this.data.actions.find(candidate => candidate.actionId === actionId)
    if (item !== undefined) {
      if (item.state === 'reserved') {
        return this.commit(() => {
          item.state = 'cancelled'
          const grant = this.data.grants.find(candidate => candidate.origin === item.origin
            && candidate.actions.includes(item.action))
          if (grant !== undefined) {
            grant.usedActions = Math.max(0, grant.usedActions - 1)
            if (item.action === 'captcha') grant.usedCaptchaAttempts = Math.max(0, grant.usedCaptchaAttempts - 1)
          }
          return 'cancelled'
        })
      }
      if (item.state === 'dispatched') return 'dispatched'
      if (item.state === 'cancelled') return 'cancelled'
      return 'unknown'
    }
    return this.commit(() => {
      if (!this.data.cancelled.includes(actionId)) this.data.cancelled.push(actionId)
      return 'cancelled'
    })
  }

  /** Persist dispatch or an unknown outcome; neither means a portal accepted an application. */
  settle(id: string, state: 'dispatched' | 'unknown'): void {
    const item = this.data.actions.find(candidate => candidate.id === id)
    if (item === undefined) throw new ApplyOperationError('APPLY_UNKNOWN_OPERATION')
    if (item.state === 'cancelled') throw new ApplyOperationError('APPLY_ACTION_CANCELLED')
    this.commit(() => { item.state = state })
  }

  private commit<T>(edit: () => T): T {
    const previous = structuredClone(this.data)
    try { const value = edit(); this.save(); return value }
    catch (_error) { this.data = previous; throw new ApplyOperationError('APPLY_PERSISTENCE_FAILED') }
  }

  private save(): void {
    mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 })
    const temporary = `${this.path}.${randomUUID()}.tmp`
    writeFileSync(temporary, JSON.stringify(this.data), { mode: 0o600 })
    renameSync(temporary, this.path)
  }
}

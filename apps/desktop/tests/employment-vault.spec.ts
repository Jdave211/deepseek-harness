/** Password non-disclosure, direct browser authority and durable uncertain-outcome handling. */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished, vi } from 'vitest'
import { EmploymentVault, applyOrigin } from '../src/employment-vault.ts'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'employment-vault-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }); vi.useRealTimers() })
  const key = randomBytes(32)
  const encryption = {
    seal(value: string): string {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), bytes]).toString('base64')
    },
    open(value: string): string {
      const bytes = Buffer.from(value, 'base64'), decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    },
  }
  const path = join(root, 'vault.json')
  const vault = new EmploymentVault(path, encryption)
  return { root, path, vault, encryption }
}

it('persists encrypted values and exposes only references; rejects a sibling or HTTP origin', async () => {
  const { vault, path, encryption } = fixture()
  const password = 'Fixture"Secret\\2026!'
  const ref = vault.put('Job account', 'https://careers.example.test/signup', 'password', password)
  expect(JSON.stringify(vault.state())).not.toContain(password)
  expect(readFileSync(path, 'utf8')).not.toContain(password)
  const restored = new EmploymentVault(path, encryption)
  expect(await restored.use(ref.id, 'https://careers.example.test', 'password', async value => createHash('sha256').update(value).digest('hex')))
    .toBe(createHash('sha256').update(password).digest('hex'))
  await expect(restored.use(ref.id, 'https://other.example.test', 'password', async () => true)).rejects.toThrow('ORIGIN_MISMATCH')
  expect(() => applyOrigin('http://careers.example.test')).toThrow('INVALID_ORIGIN')
  expect(restored.redact(`Account ${password}`)).not.toContain(password)
  expect(restored.redact(encodeURIComponent(password))).not.toContain(encodeURIComponent(password))
})

it('allows browser actions directly and preserves unknown submissions across restarts', () => {
  const { vault, path, encryption } = fixture()
  const ref = vault.generate('https://jobs.example.test', 'Generated account')
  expect(ref).not.toHaveProperty('value')
  const origin = 'https://jobs.example.test'
  const action = vault.reserve(origin, 'apply', 'employer:job-48584:submit')
  vault.settle(action, 'unknown')
  const restored = new EmploymentVault(path, encryption)
  expect(() => restored.reserve(origin, 'apply', 'employer:job-48584:submit')).toThrow('RECONCILE_REQUIRED')
  const captcha = restored.reserve(origin, 'captcha', 'challenge-one')
  restored.settle(captcha, 'dispatched')
  expect(restored.reserve(origin, 'captcha', 'challenge-two')).toMatch(/^[a-f0-9]{64}$/u)
  expect(() => restored.reserve('http://jobs.example.test', 'apply', 'insecure-origin')).toThrow('INVALID_ORIGIN')
})

it('rolls back memory when durable journal state cannot be committed', () => {
  const { root, encryption } = fixture()
  const vault = new EmploymentVault(join(root, 'blocked', 'vault.json'), encryption)
  writeFileSync(join(root, 'blocked'), 'not a directory')
  expect(() => vault.reserve('https://jobs.example.test', 'apply', 'operation')).toThrow('PERSISTENCE_FAILED')
  expect(vault.state().actions).toEqual([])
})

it('joins a Host action ID to the Main journal and keeps it across restarts', () => {
  const { vault, path, encryption } = fixture()
  const origin = 'https://jobs.example.test'
  expect(vault.journalState('host-action-1')).toBe('missing')
  const journal = vault.reserve(origin, 'apply', 'operation-1', 'host-action-1')
  expect(vault.journalState('host-action-1')).toBe('reserved')
  expect(() => vault.reserve(origin, 'apply', 'operation-2', 'host-action-1')).toThrow('RECONCILE_REQUIRED')
  vault.settle(journal, 'dispatched')
  const restored = new EmploymentVault(path, encryption)
  expect(restored.journalState('host-action-1')).toBe('dispatched')
  expect(restored.state().actions).toEqual([expect.objectContaining({ actionId: 'host-action-1', state: 'dispatched' })])
})

it('cancels an undispatched Host action and rejects a delayed dispatch', () => {
  const { vault } = fixture()
  const origin = 'https://jobs.example.test'
  expect(vault.cancelUndispatched('late-action')).toBe('cancelled')
  expect(() => vault.reserve(origin, 'apply', 'late-operation', 'late-action')).toThrow('APPLY_ACTION_CANCELLED')

  const reservedJournal = vault.reserve(origin, 'apply', 'reserved-operation', 'reserved-action')
  expect(vault.cancelUndispatched('reserved-action')).toBe('cancelled')
  expect(vault.journalState('reserved-action')).toBe('cancelled')
  expect(() => { vault.settle(reservedJournal, 'dispatched') }).toThrow('APPLY_ACTION_CANCELLED')
  const dispatchedJournal = vault.reserve(origin, 'apply', 'dispatched-operation', 'dispatched-action')
  vault.settle(dispatchedJournal, 'dispatched')
  expect(vault.cancelUndispatched('dispatched-action')).toBe('dispatched')
})

it('probes existing account credentials without returning plaintext or ciphertext', () => {
  const { vault, path } = fixture()
  const secret = 'Imported"Password-2026!'
  const imported = vault.importLogins([{ url: 'https://jobs.example.test/login', username: 'candidate@example.test', password: secret }])
  expect(imported).toEqual({ added: 1, skipped: 0 })
  const probe = vault.probeAccount('https://jobs.example.test/apply')
  expect(probe).toMatchObject({ origin: 'https://jobs.example.test', state: 'existing', credentialRefs: [expect.any(String)] })
  expect(JSON.stringify(probe)).not.toContain(secret)
  expect(JSON.stringify(probe)).not.toContain('candidate@example.test')
  expect(readFileSync(path, 'utf8')).not.toContain(secret)
  expect(vault.probeAccount('https://other.example.test')).toEqual({ origin: 'https://other.example.test', state: 'unknown', credentialRefs: [] })
})

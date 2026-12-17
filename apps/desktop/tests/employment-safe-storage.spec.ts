/** Main-owned vault refuses plaintext fallback when Electron safeStorage is unavailable. */
import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { ApplyBrowserGuest } from '../src/employment-apply.ts'

const state = vi.hoisted(() => ({
  available: true,
  key: Buffer.alloc(32, 7),
}))

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => state.available,
    encryptString(value: string) {
      const iv = randomBytes(12)
      const cipher = createCipheriv('aes-256-gcm', state.key, iv)
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), bytes])
    },
    decryptString(bytes: Buffer) {
      const decipher = createDecipheriv('aes-256-gcm', state.key, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    },
  },
}))

const { DesktopEmploymentApply } = await import('../src/employment-apply.ts')

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'employment-safe-storage-'))
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true })
    state.available = true
  })
  const broker = new DesktopEmploymentApply({
    guests: () => [], open: () => {}, storagePath: join(root, 'vault.json'),
    artifactRoot: join(root, 'resumes'), profilePatch: join(root, 'profile.patch.yml'),
  })
  return { root, broker }
}

it('fails closed when sealing a secret without OS encryption', () => {
  const { broker } = fixture()
  state.available = false
  expect(() => broker.user({
    op: 'put-secret', label: 'Portal', origin: 'https://jobs.example.test', kind: 'password', value: 'fixture-secret',
  })).toThrow('APPLY_OS_ENCRYPTION_REQUIRED')
  state.available = true
  const published = broker.user({
    op: 'put-secret', label: 'Portal', origin: 'https://jobs.example.test', kind: 'password', value: 'fixture-secret',
  }) as { secrets: { id: string }[] }
  expect(JSON.stringify(published)).not.toContain('fixture-secret')
})

it('fails closed when opening a saved secret without OS encryption', async () => {
  const { broker } = fixture()
  state.available = true
  const published = broker.user({
    op: 'put-secret', label: 'Portal', origin: 'https://jobs.example.test', kind: 'password', value: 'fixture-secret',
  }) as { secrets: { id: string }[] }
  const ref = published.secrets[0]!.id
  state.available = false
  const guest: ApplyBrowserGuest = {
    getURL: () => 'https://jobs.example.test/login', getTitle: () => 'Portal',
    loadURL: async () => {}, isDestroyed: () => false,
    executeJavaScript: async () => true, close: () => {},
    debugger: { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => ({}) },
  }
  await expect(broker.fillBrowserLogin(guest, ref, 'https://jobs.example.test'))
    .rejects.toThrow('APPLY_OS_ENCRYPTION_REQUIRED')
})

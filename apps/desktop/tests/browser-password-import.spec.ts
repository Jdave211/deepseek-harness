/** Synthetic source passwords only: database decryption, export parsing and encrypted vault import. */
import { createCipheriv, pbkdf2Sync } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { expect, it, onTestFinished } from 'vitest'
import { readChromiumLoginDatabase, readPasswordCsv } from '../src/browser-password-import.ts'
import { EmploymentVault } from '../src/employment-vault.ts'

async function fixture() {
  const root = await mkdtemp(join(tmpdir(), 'harness-password-test-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  return root
}

it('reads a Chromium WAL transaction without mutating the source and rejects wrong keys or unsupported versions', async () => {
  const file = join(await fixture(), 'Login Data')
  const db = new DatabaseSync(file)
  onTestFinished(() => { db.close() })
  db.exec('PRAGMA journal_mode=WAL; CREATE TABLE logins (origin_url TEXT, username_value TEXT, password_value BLOB, blacklisted_by_user INTEGER)')
  const key = pbkdf2Sync('fixture-key', 'saltysalt', 1003, 16, 'sha1')
  const cipher = createCipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
  const encrypted = Buffer.concat([Buffer.from('v10'), cipher.update('synthetic-only-password'), cipher.final()])
  db.prepare('INSERT INTO logins VALUES (?, ?, ?, 0)').run('https://jobs.example/login', 'user@example.test', encrypted)
  expect(readChromiumLoginDatabase(file, 'fixture-key')).toEqual([{ url: 'https://jobs.example/login', username: 'user@example.test', password: 'synthetic-only-password' }])
  expect(() => readChromiumLoginDatabase(file, 'wrong-key')).toThrow('Could not unlock this password database')
  db.prepare('INSERT INTO logins VALUES (?, ?, ?, 0)').run('https://other.example', 'user', Buffer.from('v20unsupported'))
  expect(() => readChromiumLoginDatabase(file, 'fixture-key')).toThrow('Could not unlock this password database')
  expect(db.prepare('SELECT COUNT(*) AS count FROM logins').get()?.['count']).toBe(2)
})

it('parses quoted Chrome and Apple exports, refuses malformed CSV, and keeps imports encrypted and idempotent', async () => {
  const root = await fixture()
  const csv = join(root, 'export.csv')
  await writeFile(csv, '\uFEFFTitle,URL,Username,Password,Notes\r\nExample,https://jobs.example/login,user@example.test,"with,comma\nand newline",\r\n')
  const logins = await readPasswordCsv(csv)
  expect(logins[0]?.password).toBe('with,comma\nand newline')
  const path = join(root, 'vault.json')
  const encryption = { seal: (value: string) => Buffer.from(value).toString('base64'), open: (value: string) => Buffer.from(value, 'base64').toString() }
  const vault = new EmploymentVault(path, encryption)
  expect(vault.importLogins(logins)).toEqual({ added: 1, skipped: 0 })
  expect(vault.importLogins(logins)).toEqual({ added: 0, skipped: 1 })
  expect(await readFile(path, 'utf8')).not.toContain(logins[0]!.password)
  expect(JSON.stringify(vault.state())).not.toContain(logins[0]!.password)
  expect(vault.redact(logins[0]!.password)).toBe('[protected]')
  expect(vault.redact(JSON.stringify({ password: logins[0]!.password }))).toBe('{"password":"[protected]"}')
  expect(new EmploymentVault(path, encryption).browserLogins('https://jobs.example')).toMatchObject([{ username: 'user@example.test' }])
  expect(vault.importLogins([{ url: 'javascript:alert(1)', username: 'u', password: 'p' }])).toEqual({ added: 0, skipped: 1 })
  await writeFile(csv, 'url,username,password\nhttps://jobs.example,"unterminated,password')
  await expect(readPasswordCsv(csv)).rejects.toMatchObject({ code: 'BROWSER_PASSWORD_CSV' })
})

it('does not persist a partial import if OS encryption refuses a later login', async () => {
  const path = join(await fixture(), 'vault.json')
  const vault = new EmploymentVault(path, { seal: (value) => { if (value === 'denied') throw new Error('OS denied'); return 'sealed' }, open: () => 'unused' })
  expect(() => vault.importLogins([
    { url: 'https://one.example', username: 'u', password: 'first' },
    { url: 'https://two.example', username: 'u', password: 'denied' },
  ])).toThrow('OS denied')
  expect(vault.state().secrets).toEqual([])
})

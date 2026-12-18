/** Native browser password readers. Plaintext exists only in Main until the vault encrypts it. @module */
import { execFile } from 'node:child_process'
import { createDecipheriv, pbkdf2Sync } from 'node:crypto'
import { readFile, stat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { promisify } from 'node:util'
import Papa from 'papaparse'
import { HarnessError } from '@deepseek-ai/dsh-error'

const execute = promisify(execFile)

/** A login passed directly from the native reader to the encrypted vault, never over IPC. */
export interface ImportedBrowserLogin {
  readonly url: string
  readonly username: string
  readonly password: string
}

/**
 * Read Chrome-family macOS logins after an explicit user import action. macOS owns Keychain consent.
 * @param source - trusted profile path and Keychain service resolved by browser discovery.
 * @returns logins decrypted in Main; unsupported encryption rejects the entire import.
 */
export async function readBrowserPasswords(source: { file: string; keychain: string }): Promise<readonly ImportedBrowserLogin[]> {
  if (process.platform !== 'darwin') throw new HarnessError('Use a browser password CSV export on this platform', 'BROWSER_PASSWORD_PLATFORM')
  let password: string
  try {
    const { stdout } = await execute('/usr/bin/security', ['find-generic-password', '-w', '-s', source.keychain], { maxBuffer: 16_384 })
    password = stdout.replace(/\r?\n$/u, '')
  } catch (_deniedOrMissingKey) {
    // Process errors can contain command output; neither the error nor its cause leaves this reader.
    throw new HarnessError('Keychain access was denied or the browser key was unavailable. Import a password CSV instead.', 'BROWSER_PASSWORD_KEYCHAIN')
  }
  return readChromiumLoginDatabase(source.file, password)
}

/**
 * Read a consistent SQLite transaction, including the source browser's committed WAL records.
 * @param file - resolved profile's Login Data file.
 * @param keychainPassword - browser key obtained privately from macOS.
 * @returns decrypted login rows; a locked, corrupt or unsupported database fails without partial import.
 */
export function readChromiumLoginDatabase(file: string, keychainPassword: string): readonly ImportedBrowserLogin[] {
  let db: DatabaseSync | undefined
  const key = pbkdf2Sync(keychainPassword, 'saltysalt', 1003, 16, 'sha1')
  try {
    db = new DatabaseSync(file, { readOnly: true })
    db.exec('BEGIN')
    const rows = db.prepare('SELECT origin_url, username_value, password_value FROM logins WHERE blacklisted_by_user = 0').all()
    const logins: ImportedBrowserLogin[] = []
    for (const row of rows) {
      if (typeof row.origin_url !== 'string' || typeof row.username_value !== 'string' || !(row.password_value instanceof Uint8Array)) {
        throw new Error('Invalid login row')
      }
      const bytes = Buffer.from(row.password_value)
      if (bytes.length === 0) continue
      if (bytes.subarray(0, 3).toString() !== 'v10') throw new Error('Unsupported browser encryption')
      const decipher = createDecipheriv('aes-128-cbc', key, Buffer.alloc(16, 0x20))
      const plaintext = Buffer.concat([decipher.update(bytes.subarray(3)), decipher.final()])
      const secret = new TextDecoder('utf-8', { fatal: true }).decode(plaintext)
      if (secret.includes('\0')) throw new Error('Invalid decrypted login')
      logins.push({ url: row.origin_url, username: row.username_value, password: secret })
    }
    return logins
  } catch (_unreadableDatabase) {
    throw new HarnessError('Could not unlock this password database. Close the source browser or import its password CSV export.', 'BROWSER_PASSWORD_DATABASE')
  } finally {
    key.fill(0)
    db?.close()
  }
}

/**
 * Read a Chrome, Safari/Apple Passwords or Firefox password export chosen in a native file dialog.
 * @param file - native chooser path; never supplied by a renderer.
 * @returns parsed logins for immediate encryption. Malformed CSV rejects before storing anything.
 */
export async function readPasswordCsv(file: string): Promise<readonly ImportedBrowserLogin[]> {
  if ((await stat(file)).size > 32 * 1024 * 1024) throw new HarnessError('Password export exceeds 32 MB', 'BROWSER_PASSWORD_FILE_SIZE')
  const parsed = Papa.parse<Record<string, string>>(await readFile(file, 'utf8'), {
    header: true, skipEmptyLines: 'greedy', transformHeader: header => header.replace(/^\uFEFF/u, '').trim().toLowerCase(),
  })
  if (parsed.errors.length > 0 || !['url', 'username', 'password'].every(key => parsed.meta.fields?.includes(key))) {
    throw new HarnessError('Choose a browser password CSV with URL, username and password columns', 'BROWSER_PASSWORD_CSV')
  }
  return parsed.data.map(row => ({ url: row['url'] ?? '', username: row['username'] ?? '', password: row['password'] ?? '' }))
}

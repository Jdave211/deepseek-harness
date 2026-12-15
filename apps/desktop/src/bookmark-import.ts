/**
 * Main-process browser bookmark import: installed macOS browser discovery,
 * Chromium JSON and Safari plist bookmark reading, and the app-owned bookmark
 * store the Browser settings page reports on. Electron exposes no cross-browser
 * import API, so this module owns the only real path available: read a browser's
 * bookmark file and keep the HTTP(S) destinations in employment's own store.
 * Nothing here writes to another browser.
 */
import { execFile } from 'node:child_process'
import { mkdir, readdir, readFile, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type {
  DesktopBookmarkImportResult,
  DesktopBookmarkSource,
  DesktopImportedBookmark,
} from '@deepseek-ai/dsh-client-ui-settings-general/types'

const execFileAsync = promisify(execFile)

/** Bookmark store generation written by this module. */
const STORE_VERSION = 1 as const

/** Stable store file name under the shell's employment directory. */
const STORE_FILE = 'browser-bookmarks.json'

/** One Chromium-family browser this shell knows how to read. */
interface ChromiumBrowser {
  /** Stable route key; part of every source id it produces. */
  readonly key: string
  /** Human-facing browser name. */
  readonly name: string
  /** Bundle filenames that prove the browser is installed. */
  readonly bundles: readonly string[]
  /** Application Support path segments holding profiles and `Local State`. */
  readonly support: readonly string[]
  /** macOS Keychain service protecting this browser's login database. */
  readonly keychain?: string
}

/** A bookmark destination before it is attributed to its source. */
interface BookmarkEntry {
  /** Bookmark title, or its URL host when the source names no title. */
  readonly title: string
  /** Absolute HTTP(S) destination. */
  readonly url: string
}

/** A bookmark file discovered on this machine. */
interface DetectedSource {
  /** Main-issued identity handed to the renderer. */
  readonly id: string
  /** Human-facing browser name. */
  readonly browser: string
  /** Browser profile display name, when the browser names one. */
  readonly profile?: string
  /** Absolute bookmark file path; empty when the browser kept none. */
  readonly file: string
  /** Bookmark file format. */
  readonly format: 'chromium' | 'safari'
  readonly loginFile?: string
  readonly keychain?: string
  /** Readable HTTP(S) bookmarks in the file. */
  readonly count: number
  /** Why an existing file could not be read. */
  readonly unavailable?: 'permission' | 'read'
}

/** Stored bookmark document, written atomically after every import. */
interface BookmarkDocument {
  readonly version: typeof STORE_VERSION
  readonly bookmarks: readonly DesktopImportedBookmark[]
}

/** Chromium's bookmark tree node. */
interface ChromiumBookmarkNode {
  readonly type?: string
  readonly name?: string
  readonly url?: string
  readonly children?: readonly ChromiumBookmarkNode[]
}

/** Safari's bookmark plist node. */
interface SafariBookmarkNode {
  readonly WebBookmarkType?: string
  readonly URLString?: string
  readonly URIDictionary?: { readonly title?: string }
  readonly Children?: readonly SafariBookmarkNode[]
}

/** Chromium-family browsers readable from a standard bookmark file. */
const CHROMIUM_BROWSERS: readonly ChromiumBrowser[] = [
  { keychain: 'Dia Safe Storage', key: 'dia', name: 'Dia', bundles: ['Dia.app'], support: ['Dia', 'User Data'] },
  { keychain: 'Arc Safe Storage', key: 'arc', name: 'Arc', bundles: ['Arc.app'], support: ['Arc', 'User Data'] },
  { keychain: 'Brave Safe Storage', key: 'brave', name: 'Brave', bundles: ['Brave Browser.app'], support: ['BraveSoftware', 'Brave-Browser'] },
  { keychain: 'Chrome Safe Storage', key: 'chrome', name: 'Google Chrome', bundles: ['Google Chrome.app'], support: ['Google', 'Chrome'] },
  { keychain: 'Chrome Safe Storage', key: 'chrome-beta', name: 'Google Chrome Beta', bundles: ['Google Chrome Beta.app'], support: ['Google', 'Chrome Beta'] },
  { keychain: 'Chrome Safe Storage', key: 'chrome-canary', name: 'Google Chrome Canary', bundles: ['Google Chrome Canary.app'], support: ['Google', 'Chrome Canary'] },
  { keychain: 'Chromium Safe Storage', key: 'chromium', name: 'Chromium', bundles: ['Chromium.app'], support: ['Chromium'] },
  { keychain: 'Microsoft Edge Safe Storage', key: 'edge', name: 'Microsoft Edge', bundles: ['Microsoft Edge.app'], support: ['Microsoft Edge'] },
  { keychain: 'Vivaldi Safe Storage', key: 'vivaldi', name: 'Vivaldi', bundles: ['Vivaldi.app'], support: ['Vivaldi'] },
  { keychain: 'Opera Safe Storage', key: 'opera', name: 'Opera', bundles: ['Opera.app'], support: ['com.operasoftware.Opera'] },
]

/**
 * List the `.app` bundle filenames installed for this user.
 * @returns bundle filenames found in the standard application directories.
 */
async function installedBundles(): Promise<ReadonlySet<string>> {
  const bundles = new Set<string>()
  for (const directory of ['/Applications', '/System/Applications', join(homedir(), 'Applications')]) {
    let entries
    try { entries = await readdir(directory, { withFileTypes: true }) }
    catch (_absentDirectory) { continue /* An application directory this machine does not have is not a failure. */ }
    for (const entry of entries) {
      // App bundles can be symlinked (Safari on recent macOS), so the filename alone identifies one.
      if (entry.name.toLowerCase().endsWith('.app')) bundles.add(entry.name)
    }
  }
  return bundles
}

/** Read a JSON file, or undefined when it is absent or unreadable. */
async function readJson(path: string): Promise<unknown> {
  try { return JSON.parse(await readFile(path, 'utf8')) as unknown }
  catch (_absentOrInvalid) { return undefined }
}

/** Whether a path exists. */
async function exists(path: string): Promise<boolean> {
  try { await stat(path); return true }
  catch (_absent) { return false }
}

/** Chromium profile directories with their browser display names. */
async function chromiumProfiles(root: string): Promise<readonly { directory: string; name?: string }[]> {
  const state = await readJson(join(root, 'Local State')) as
    | { profile?: { info_cache?: Record<string, { name?: unknown }>; profiles_order?: readonly string[] } }
    | undefined
  const cache = state?.profile?.info_cache ?? {}
  const ordered = state?.profile?.profiles_order ?? []
  let directories: string[] = []
  try {
    directories = (await readdir(root, { withFileTypes: true }))
      .filter(entry => entry.isDirectory())
      .map(entry => entry.name)
  } catch (_absentSupport) {
    // A browser without an Application Support directory keeps only its empty row.
  }
  const candidates = new Set([...ordered, ...Object.keys(cache)])
  for (const directory of directories) {
    if (cache[directory] !== undefined || /^(Default|Profile \d+|Guest Profile)$/u.test(directory)
      || await exists(join(root, directory, 'Bookmarks'))) candidates.add(directory)
  }
  return [...candidates].filter(directory => directory !== '.' && directory !== '..' && !/[\\/]/u.test(directory)).map((directory) => {
    const name = cache[directory]?.name
    return {
      directory,
      ...typeof name === 'string' && name.trim() !== '' ? { name: name.trim() } : {},
    }
  })
}

/**
 * Read one Chromium bookmark file into HTTP(S) entries.
 * @param file - absolute `Bookmarks` path.
 * @returns readable entries in file order, or undefined when the file is absent.
 */
async function readChromiumBookmarks(file: string): Promise<readonly BookmarkEntry[] | undefined> {
  if (!(await exists(file))) return undefined
  let raw: string
  try { raw = await readFile(file, 'utf8') }
  catch (error) { throw new HarnessError('Browser bookmark file is unreadable', 'BROWSER_IMPORT_READ', { cause: error }) }
  let document: { roots?: Record<string, ChromiumBookmarkNode> }
  try { document = JSON.parse(raw) as typeof document }
  catch (error) { throw new HarnessError('Browser bookmark file is unreadable', 'BROWSER_IMPORT_PARSE', { cause: error }) }
  const bookmarks: BookmarkEntry[] = []
  const walk = (node: ChromiumBookmarkNode): void => {
    if (typeof node.url === 'string') {
      const url = httpUrl(node.url)
      if (url !== undefined) bookmarks.push({ title: titleOf(node.name, url), url })
    }
    for (const child of node.children ?? []) walk(child)
  }
  for (const root of Object.values(document.roots ?? {})) walk(root)
  return bookmarks
}

/**
 * Read Safari's `Bookmarks.plist`, converting the binary plist to JSON in the OS.
 * @param file - absolute `Bookmarks.plist` path.
 * @returns readable entries in file order, or undefined when the file is absent.
 */
async function readSafariBookmarks(file: string): Promise<readonly BookmarkEntry[] | undefined> {
  if (!(await exists(file))) return undefined
  let json: string
  try {
    ({ stdout: json } = await execFileAsync('/usr/bin/plutil', ['-convert', 'json', '-o', '-', file]))
  } catch (error) {
    throw new HarnessError('Safari bookmark file is unreadable', 'BROWSER_IMPORT_READ', { cause: error })
  }
  let document: { Children?: readonly SafariBookmarkNode[] }
  try { document = JSON.parse(json) as typeof document }
  catch (error) { throw new HarnessError('Safari bookmark file is unreadable', 'BROWSER_IMPORT_PARSE', { cause: error }) }
  const bookmarks: BookmarkEntry[] = []
  const walk = (node: SafariBookmarkNode): void => {
    if (typeof node.URLString === 'string') {
      const url = httpUrl(node.URLString)
      if (url !== undefined) bookmarks.push({ title: titleOf(node.URIDictionary?.title, url), url })
    }
    for (const child of node.Children ?? []) walk(child)
  }
  for (const child of document.Children ?? []) walk(child)
  return bookmarks
}

/** Normalize one candidate destination to an absolute HTTP(S) URL. */
function httpUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch (_invalid) { return undefined }
}

/** A bookmark's visible name, falling back to its host. */
function titleOf(raw: string | undefined, url: string): string {
  const title = typeof raw === 'string' ? raw.trim() : ''
  return title === '' ? new URL(url).host : title
}

/** Read the bookmark file a source names. */
async function readSource(source: DetectedSource): Promise<readonly BookmarkEntry[]> {
  if (source.file === '') return []
  return (source.format === 'safari' ? await readSafariBookmarks(source.file) : await readChromiumBookmarks(source.file)) ?? []
}

/** Whether a failed read names denied access rather than an unreadable file. */
function permissionDenied(error: unknown): boolean {
  const cause = error instanceof Error ? error.cause : undefined
  if (typeof cause !== 'object' || cause === null) return false
  const code = (cause as NodeJS.ErrnoException).code
  if (code === 'EACCES' || code === 'EPERM') return true
  const stderr = (cause as { stderr?: unknown }).stderr
  return typeof stderr === 'string' && /permission|couldn.t be opened/iu.test(stderr)
}

/** Read one source's count without letting an inaccessible file hide the other browsers. */
async function countSource(source: DetectedSource): Promise<{ count: number; unavailable?: 'permission' | 'read' }> {
  try {
    return { count: (await readSource(source)).length }
  } catch (error) {
    return { count: 0, unavailable: permissionDenied(error) ? 'permission' : 'read' }
  }
}

/**
 * Discover every readable bookmark source on this machine.
 * @returns installed browsers with their profile rows and bookmark counts.
 */
async function detectSources(): Promise<readonly DetectedSource[]> {
  const bundles = await installedBundles()
  const support = join(homedir(), 'Library', 'Application Support')
  const sources: DetectedSource[] = []
  for (const browser of CHROMIUM_BROWSERS) {
    if (!browser.bundles.some(bundle => bundles.has(bundle))) continue
    const root = join(support, ...browser.support)
    const profiles = await chromiumProfiles(root)
    for (const profile of profiles.length === 0 ? [{ directory: '' }] : profiles) {
      const file = profile.directory === '' ? '' : join(root, profile.directory, 'Bookmarks')
      const source: DetectedSource = {
        id: profile.directory === '' ? browser.key : `${browser.key}:${profile.directory}`,
        browser: browser.name,
        ...profile.name === undefined ? {} : { profile: profile.name },
        file,
        format: 'chromium',
        ...profile.directory !== '' && await exists(join(root, profile.directory, 'Login Data'))
          ? { loginFile: join(root, profile.directory, 'Login Data'), keychain: browser.keychain } : {},
        count: 0,
      }
      sources.push({ ...source, ...await countSource(source) })
    }
  }
  if (bundles.has('Safari.app')) {
    const source: DetectedSource = {
      id: 'safari',
      browser: 'Safari',
      file: join(homedir(), 'Library', 'Safari', 'Bookmarks.plist'),
      format: 'safari',
      count: 0,
    }
    sources.push({ ...source, ...await countSource(source) })
  }
  return sources
}

/** Renderer-facing source view without filesystem paths. */
function publicSource(source: DetectedSource): DesktopBookmarkSource {
  return {
    id: source.id,
    browser: source.browser,
    ...source.profile === undefined ? {} : { profile: source.profile },
    count: source.count,
    ...source.loginFile === undefined ? {} : { passwords: true },
    ...source.unavailable === undefined ? {} : { unavailable: source.unavailable },
  }
}

/** Atomic, single-shell bookmark store under the employment directory. */
export class DesktopBookmarkStore {
  private readonly directory: string

  /** @param userData - Electron userData root, which owns the employment directory. */
  constructor(userData: string, private readonly icon?: (path: string) => Promise<string>) {
    this.directory = join(userData, 'employment')
  }

  /** @returns readable bookmark sources for the settings page. */
  async sources(): Promise<readonly DesktopBookmarkSource[]> {
    return Promise.all((await detectSources()).map(async (source) => {
      const view = publicSource(source)
      if (this.icon === undefined) return view
      const bundles = source.format === 'safari' ? ['Safari.app'] : CHROMIUM_BROWSERS.find(browser => source.id.split(':')[0] === browser.key)?.bundles ?? []
      for (const directory of ['/Applications', '/System/Applications', join(homedir(), 'Applications')]) {
        for (const bundle of bundles) {
          const path = join(directory, bundle)
          if (!await exists(path)) continue
          try { return { ...view, icon: await this.icon(path) } }
          catch (_iconUnavailable) { /* Missing artwork does not prevent data import. */ }
        }
      }
      return view
    }))
  }

  /**
   * Copy one source's HTTP(S) bookmarks into this shell's store.
   * @param source - a renderer-supplied source id from the latest detection.
   * @returns what the import added, skipped, and now holds.
   */
  async importSource(source: string): Promise<DesktopBookmarkImportResult> {
    if (typeof source !== 'string' || source === '') {
      throw new HarnessError('Browser bookmark source is required', 'BROWSER_IMPORT_SOURCE_UNKNOWN')
    }
    const detected = (await detectSources()).find(candidate => candidate.id === source)
    if (detected === undefined) throw new HarnessError('Browser bookmark source is unavailable', 'BROWSER_IMPORT_SOURCE_UNKNOWN')
    const incoming = (await readSource(detected)).map(entry => ({
      ...entry,
      browser: detected.browser,
      ...detected.profile === undefined ? {} : { profile: detected.profile },
    }))
    return this.merge(detected.id, incoming)
  }

  /**
   * Resolve an installed profile's password database without exposing paths to the renderer.
   * @param id - source identity from detection.
   * @returns private database and Keychain service, or rejects unsupported sources.
   */
  async passwordSource(id: string): Promise<{ file: string; keychain: string }> {
    const source = (await detectSources()).find(candidate => candidate.id === id)
    if (source?.loginFile === undefined || source.keychain === undefined) {
      throw new HarnessError('No supported password database for this profile', 'BROWSER_PASSWORD_SOURCE')
    }
    return { file: source.loginFile, keychain: source.keychain }
  }

  /** @returns every bookmark this shell has imported. */
  async imported(): Promise<readonly DesktopImportedBookmark[]> {
    return (await this.read()).bookmarks
  }

  /**
   * Add unseen URLs under one file lock and one atomic replacement.
   * @param source - the imported source id.
   * @param incoming - normalized entries from one source.
   * @returns counts for the renderer.
   */
  private async merge(source: string, incoming: readonly DesktopImportedBookmark[]): Promise<DesktopBookmarkImportResult> {
    const file = join(this.directory, STORE_FILE)
    await mkdir(this.directory, { recursive: true, mode: 0o700 })
    return withFileLock(file, async () => {
      const current = await this.read()
      const seen = new Set(current.bookmarks.map(bookmark => bookmark.url))
      const added: DesktopImportedBookmark[] = []
      let skipped = 0
      for (const bookmark of incoming) {
        if (seen.has(bookmark.url)) { skipped += 1; continue }
        seen.add(bookmark.url)
        added.push(bookmark)
      }
      const bookmarks = [...current.bookmarks, ...added]
      if (added.length > 0) {
        const document: BookmarkDocument = { version: STORE_VERSION, bookmarks }
        await writeFileAtomic(file, `${JSON.stringify(document)}\n`, { mode: 0o600, dirMode: 0o700 })
      }
      return { source, added: added.length, skipped, total: bookmarks.length }
    })
  }

  /** @returns the stored document; a missing file is an empty store. */
  private async read(): Promise<BookmarkDocument> {
    const file = join(this.directory, STORE_FILE)
    let raw: string
    try { raw = await readFile(file, 'utf8') }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: STORE_VERSION, bookmarks: [] }
      throw new HarnessError('Browser bookmark store is unreadable', 'BROWSER_IMPORT_STORE', { cause: error })
    }
    let parsed: unknown
    try { parsed = JSON.parse(raw) }
    catch (error) { throw new HarnessError('Browser bookmark store is unreadable', 'BROWSER_IMPORT_STORE', { cause: error }) }
    if (typeof parsed !== 'object' || parsed === null || !Array.isArray((parsed as { bookmarks?: unknown }).bookmarks)) {
      throw new HarnessError('Browser bookmark store is unreadable', 'BROWSER_IMPORT_STORE')
    }
    const bookmarks = (parsed as { bookmarks: unknown[] }).bookmarks.filter((entry): entry is DesktopImportedBookmark =>
      typeof entry === 'object' && entry !== null
      && typeof (entry as { url?: unknown }).url === 'string'
      && typeof (entry as { title?: unknown }).title === 'string'
      && typeof (entry as { browser?: unknown }).browser === 'string')
    return { version: STORE_VERSION, bookmarks }
  }
}

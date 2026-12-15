/** Type-only Electron update and browser-import declarations shared by the settings UI and Desktop compatibility checks. */

/** Classified failure copy selected by the Web locale without exposing raw updater diagnostics. */
export type DesktopUpdateFailureKind =
  | 'configuration'
  | 'check'
  | 'check-network'
  | 'download'
  | 'download-network'
  | 'download-space'
  | 'download-permission'
  | 'download-busy'
  | 'install'
  | 'install-network'
  | 'stop-failed'
  | 'tasks-changed'
  | 'tasks-unavailable'
  | 'fullscreen-timeout'

/** Public semantic preload fields consumed by the settings row. */
export interface DesktopUpdatePresentation {
  readonly phase: 'idle' | 'checking' | 'available' | 'downloading' | 'verifying' | 'installing' | 'ready' | 'error'
  readonly version?: string
  readonly percent?: number
  readonly failure?: DesktopUpdateFailureKind
  readonly configurationError?: DesktopChannelState['error']
}

/** Optional carrier API; it cannot select artifacts or authorize installation. */
export interface DesktopUpdateBridge {
  readonly channels?: DesktopChannelBridge
  status(): Promise<DesktopUpdatePresentation>
  open(): Promise<void>
  subscribe(listener: (state: DesktopUpdatePresentation) => void): () => void
}

/** Shared carrier status for the account row and collapsed sidebar badge. */
export interface DesktopUpdateView {
  readonly presentation?: DesktopUpdatePresentation
  readonly failed: boolean
  readonly opening: boolean
}

/** Shell-owned channel choices exposed through the isolated preload. */
export type DesktopUpdateChannel = 'nightly' | 'stable' | 'develop'

/** Current runtime selection and application status; failure never implies a successful switch. */
export interface DesktopChannelState {
  readonly channel: DesktopUpdateChannel | null
  readonly unlocked: boolean
  readonly changing: boolean
  readonly error?: 'read' | 'format' | 'channel' | 'cleanup'
}

/** Outcome of one UI action; failures are not global updater state. */
export type DesktopChannelChangeResult =
  | { readonly kind: 'applied' | 'unchanged'; readonly state: DesktopChannelState }
  | { readonly kind: 'failed'; readonly state: DesktopChannelState; readonly reason: 'save' | 'format' | 'permission' | 'apply' | 'uncertain' }

/** UI choices persist in the shell configuration, independently of Host settings. */
export interface DesktopChannelBridge {
  /** @returns Current shell selection and application status, without reading disk again. */
  get(): Promise<DesktopChannelState>
  /**
   * @param channel - Explicit user choice to persist and apply.
   * @returns The resulting selection or failure; it does not authorize installation.
   */
  set(channel: DesktopUpdateChannel): Promise<DesktopChannelChangeResult>
  /** @returns The result of explicitly confirming nightly eligibility and selecting nightly. */
  unlockNightly(): Promise<DesktopChannelChangeResult>
  /**
   * @param listener - Receives changes made from any Desktop window.
   * @returns Removes this window's subscription.
   */
  subscribe(listener: (state: DesktopChannelState) => void): () => void
}

/**
 * One installed browser profile whose bookmark file the Desktop shell can read.
 * `id` is main-issued and stable for the detection that produced it; it is the
 * only value the renderer may send back to import that profile.
 */
export interface DesktopBookmarkSource {
  /** Main-issued identity of this browser profile. */
  readonly id: string
  /** Installed browser's display name, such as `Dia` or `Safari`. */
  readonly browser: string
  /** Native application icon from the installed bundle; no remote image request. */
  readonly icon?: string
  /** The browser profile's own display name, when the browser names one. */
  readonly profile?: string
  /** Readable HTTP(S) bookmarks in this profile's bookmark file. */
  readonly count: number
  /** Whether the profile has a Chromium login database; unlocking happens only on import. */
  readonly passwords?: boolean
  /** Why the bookmark file could not be read, when it exists but access was denied or failed. */
  readonly unavailable?: 'permission' | 'read'
}

/** Outcome of importing one browser profile into employment's bookmark store. */
export interface DesktopBookmarkImportResult {
  /** The imported profile's main-issued identity. */
  readonly source: string
  /** New URLs added by this import. */
  readonly added: number
  /** Bookmarks already stored by employment, left unchanged. */
  readonly skipped: number
  /** Stored bookmarks after the import. */
  readonly total: number
}

/** One bookmark employment imported from another browser. */
export interface DesktopImportedBookmark {
  /** Bookmark title, or its URL host when the source names no title. */
  readonly title: string
  /** Absolute HTTP(S) destination. */
  readonly url: string
  /** Installed browser's display name. */
  readonly browser: string
  /** The browser profile's display name, when the browser names one. */
  readonly profile?: string
}

/** Desktop-only bookmark import; absent in the Web client. */
export interface DesktopBookmarkImportBridge {
  /** @returns Installed macOS browsers whose bookmark files can be read. */
  sources(): Promise<readonly DesktopBookmarkSource[]>
  /** @param source - a `DesktopBookmarkSource.id` from the latest detection. @returns what the import changed. */
  importSource(source: string): Promise<DesktopBookmarkImportResult>
  /** @returns every bookmark employment imported, newest source first. */
  imported(): Promise<readonly DesktopImportedBookmark[]>
  /** @param source - main-issued browser profile id. @returns password import counts; never secret values. */
  importPasswords?(source: string): Promise<DesktopPasswordImportResult>
  /** @returns counts after a native CSV file selection, or undefined when cancelled. */
  importPasswordFile?(): Promise<DesktopPasswordImportResult | undefined>
}

/** Password import metadata; decrypted values never leave Electron Main. */
export interface DesktopPasswordImportResult {
  /** Newly encrypted logins. */
  readonly added: number
  /** Existing or unsupported login entries left unchanged. */
  readonly skipped: number
}

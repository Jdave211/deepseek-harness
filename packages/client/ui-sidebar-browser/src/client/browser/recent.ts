/**
 * Most recently visited pages for the inline browser's start page. Entries are
 * newest first, deduplicated by URL, and capped so the list stays a small
 * launchpad rather than a history feature.
 * @module
 */

/** One remembered page. */
export interface RecentVisit {
  readonly url: string
  readonly title: string
  /** URL host, also the favicon lookup key. */
  readonly host: string
}

/** Number of retained pages. */
export const RECENT_LIMIT = 5

const STORAGE_KEY = 'dsh.sidebar-browser.recent.v1'

const listeners = new Set<() => void>()

let cache: readonly RecentVisit[] | undefined

/** @returns whether a persisted value is a usable visit. */
function isVisit(value: unknown): value is RecentVisit {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.url === 'string' && typeof record.title === 'string'
    && typeof record.host === 'string' && /^https?:/u.test(record.url)
}

/**
 * Read the retained pages, loading storage once per page lifetime.
 * @returns the newest-first visits.
 */
export function recentVisits(): readonly RecentVisit[] {
  if (cache !== undefined) return cache
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(STORAGE_KEY)
    const parsed: unknown = raw === null ? [] : JSON.parse(raw)
    cache = Array.isArray(parsed) ? parsed.filter(isVisit).slice(0, RECENT_LIMIT) : []
  } catch (_unavailableStorage) {
    cache = []
  }
  return cache
}

/**
 * Notify the start page about retained-page changes.
 * @param listener - invalidation callback.
 * @returns unsubscribe callback.
 */
export function subscribeRecent(listener: () => void): () => void {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

/**
 * Canonical visit identity: Google search results change their URL with
 * session parameters after load, so their query alone identifies the visit.
 * @param raw - committed page URL.
 * @returns the canonical URL, or undefined for non-HTTP pages.
 */
export function canonicalVisitUrl(raw: string): string | undefined {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return undefined
    if (url.hostname.replace(/^www\./u, '') === 'google.com' && url.pathname === '/search') {
      const query = url.searchParams.get('q')
      if (query !== null && query !== '') {
        const clean = new URL('https://www.google.com/search')
        clean.searchParams.set('q', query)
        return clean.href
      }
    }
    return url.href
  } catch (_invalidUrl) {
    return undefined
  }
}

/**
 * Record one committed navigation. A known URL keeps its place and gains the
 * final page title; a new URL joins the front of the list.
 * @param url - committed page URL.
 * @param title - page title, or the host while the title is not known.
 */
export function rememberVisit(raw: string, title: string): void {
  const url = canonicalVisitUrl(raw)
  if (url === undefined) return
  let host: string
  try {
    host = new URL(url).host
  } catch (_invalidUrl) {
    return
  }
  const name = title.trim() === '' ? host : title.trim()
  const current = recentVisits()
  const existing = current.find(visit => visit.url === url)
  if (existing !== undefined) {
    if (existing.title === name) return
    write(current.map(visit => visit.url === url ? { ...visit, title: name } : visit))
    return
  }
  write([{ url, title: name, host }, ...current].slice(0, RECENT_LIMIT))
}

/** @param visits - the new retained list. */
function write(visits: readonly RecentVisit[]): void {
  cache = visits
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(STORAGE_KEY, JSON.stringify(visits))
  } catch (_unavailableStorage) {
    // Storage may be denied; the in-memory list still serves this page lifetime.
  }
  for (const listener of listeners) listener()
}

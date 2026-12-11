/** Address parsing for the Sidebar browser's HTTP(S) allowlist. */

/** Maximum accepted address length; this bounds persisted navigation state. */
export const MAX_BROWSER_URL_LENGTH = 16 * 1024

/** A normalized Browser navigation target. */
export type BrowserTarget =
  | { readonly kind: 'https'; readonly url: string; readonly title: string }
  | { readonly kind: 'http'; readonly url: string; readonly title: string }

/** Why an address was refused before navigation. */
export type BrowserAddressFailure = 'empty' | 'invalid' | 'protocol' | 'credentials' | 'application-origin'

/** Result of parsing an address-bar value. */
export type BrowserAddressResult =
  | { readonly ok: true; readonly target: BrowserTarget }
  | { readonly ok: false; readonly reason: BrowserAddressFailure }

/**
 * Whether one address-bar token is a URL candidate rather than a search query.
 * Spaced text, single words, and anything without a host signal search.
 * @param value - trimmed address-bar input.
 * @returns true when the value names a host or carries a scheme.
 */
function looksLikeAddress(value: string): boolean {
  if (/\s/u.test(value)) return false
  if (/^[A-Za-z][A-Za-z\d+.-]*:/u.test(value)) return true
  const authority = value.split(/[/?#]/u)[0] ?? ''
  const host = authority.replace(/:\d+$/u, '')
  if (host === '') return false
  return host === 'localhost' || /^\d{1,3}(?:\.\d{1,3}){3}$/u.test(host)
    || /^\[[0-9a-fA-F:]+\]$/u.test(host) || host.includes('.')
}

/** Google search endpoint used for address-bar queries. */
const SEARCH_ENDPOINT = 'https://www.google.com/search'

/**
 * Resolve an address-bar value like a browser omnibox: a host or URL opens
 * directly, any other text becomes a Google search. Refusals keep their
 * strict reasons for credential, protocol, and application-origin input.
 * @param input - user-typed address or query.
 * @param applicationOrigin - current DSH document origin, blocked for HTTPS.
 * @returns the navigation target or a refusal reason.
 */
export function parseBrowserEntry(input: string, applicationOrigin?: string): BrowserAddressResult {
  const trimmed = input.trim()
  if (trimmed.length > MAX_BROWSER_URL_LENGTH) return { ok: false, reason: 'invalid' }
  if (looksLikeAddress(trimmed)) return parseBrowserAddress(trimmed, applicationOrigin)
  if (trimmed === '') return { ok: false, reason: 'empty' }
  const url = new URL(SEARCH_ENDPOINT)
  url.searchParams.set('q', trimmed)
  return { ok: true, target: { kind: 'https', url: url.href, title: trimmed.slice(0, 120) } }
}

/**
 * Parse one address-bar value into the fixed protocol allowlist.
 * @param input - user or typed-open input.
 * @param applicationOrigin - current DSH document origin, blocked for HTTPS.
 * @returns a canonical target or the refusal reason.
 */
export function parseBrowserAddress(input: string, applicationOrigin?: string): BrowserAddressResult {
  const trimmed = input.trim()
  if (trimmed === '') return { ok: false, reason: 'empty' }
  if (trimmed.length > MAX_BROWSER_URL_LENGTH) return { ok: false, reason: 'invalid' }
  const explicitScheme = /^[A-Za-z][A-Za-z\d+.-]*:(?!\d+(?:[/?#]|$))/u.test(trimmed)
  const candidate = explicitScheme ? trimmed : `https://${trimmed}`
  let url: URL
  try { url = new URL(candidate) } catch { return { ok: false, reason: 'invalid' } }
  if (url.username !== '' || url.password !== '') return { ok: false, reason: 'credentials' }
  if (url.protocol === 'https:' || url.protocol === 'http:') {
    if (applicationOrigin !== undefined && applicationOrigin !== 'null') {
      try {
        if (url.origin === new URL(applicationOrigin).origin) return { ok: false, reason: 'application-origin' }
      } catch (_invalidApplicationOrigin) {
        // An unavailable application origin cannot grant access to a target.
      }
    }
    return { ok: true, target: { kind: url.protocol === 'https:' ? 'https' : 'http', url: url.href, title: url.hostname } }
  }
  return { ok: false, reason: 'protocol' }
}

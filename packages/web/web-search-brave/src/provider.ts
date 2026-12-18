/**
 * Brave Search API provider: one direct HTTP request per search. The key is read
 * through the credential-reference seam at each operation, never from profile YAML.
 * @module @deepseek-ai/dsh-web-search-brave/provider
 */
import { normalizeApiKey, type CredentialRef } from '@deepseek-ai/dsh-credentials'
import { WebError } from '@deepseek-ai/dsh-web'
import type { WebSearchProvider, WebSearchRequest, WebSearchResult, WebSearchSource } from '@deepseek-ai/dsh-web'

/** Stable id this provider registers under. */
export const BRAVE_SEARCH_PROVIDER_ID = 'brave-search'

/** Default Brave Search API base; `/web/search` is appended. */
export const BRAVE_SEARCH_DEFAULT_BASE_URL = 'https://api.search.brave.com/res/v1'

/** Default credential reference holding the Brave Search API subscription token. */
export const BRAVE_SEARCH_DEFAULT_API_KEY_ENV = 'BRAVE_SEARCH_API_KEY'

/** Default number of results requested per search. */
export const BRAVE_SEARCH_DEFAULT_COUNT = 10

/** Brave's maximum web result count in one response. */
export const BRAVE_SEARCH_MAX_COUNT = 20

/** Safe-search filtering choices accepted by the Brave Search API. */
export type BraveSafeSearch = 'off' | 'moderate' | 'strict'

/** Provider picker description, localized for every configured UI locale. */
export const BRAVE_SEARCH_DESCRIPTION: NonNullable<WebSearchProvider['description']> = {
  en: 'Incurs Brave Search API charges. Requires a Brave Search subscription token.',
  zh: '会产生 Brave Search API 费用。需要 Brave Search 订阅令牌。',
  ja: 'Brave Search API の料金が発生します。Brave Search のサブスクトークンが必要です。',
  es: 'Genera cargos de la API de Brave Search. Requiere un token de suscripción de Brave Search.',
  fr: 'Entraîne des frais de l’API Brave Search. Nécessite un jeton d’abonnement Brave Search.',
  de: 'Verursacht Kosten der Brave Search API. Erfordert ein Brave-Search-Abonnementtoken.',
  ru: 'Взимает плату за Brave Search API. Требуется токен подписки Brave Search.',
  pt: 'Gera cobranças da API Brave Search. Requer um token de assinatura do Brave Search.',
}

/** Options snapshotted for one Brave search operation. */
export interface BraveSearchProviderOptions {
  /** Credential reference holding the Brave Search subscription token. */
  readonly apiKeyEnv: CredentialRef
  /** Brave Search API base; `/web/search` is appended. */
  readonly baseURL: string
  /** Requested result count, from 1 through 20. */
  readonly count: number
  /** Safe-search filter. */
  readonly safesearch: BraveSafeSearch
  /** Resolve the subscription token for this operation. */
  readonly resolveApiKey: () => Promise<string | undefined>
}

/**
 * Validate a Brave response payload and project its web results into the seam vocabulary.
 * @param payload - untrusted JSON returned by Brave Search.
 * @returns deduplicated sources with optional title, snippet and publication date.
 */
export function mapBraveResponse(payload: unknown): WebSearchResult {
  if (!isRecord(payload) || !isRecord(payload.web) || !Array.isArray(payload.web.results)) {
    throw invalidResponse()
  }
  const seen = new Set<string>()
  const sources: WebSearchSource[] = []
  for (const item of payload.web.results) {
    if (!isRecord(item) || typeof item.url !== 'string' || item.url.length === 0) throw invalidResponse()
    if (seen.has(item.url)) continue
    if (item.title !== undefined && typeof item.title !== 'string') throw invalidResponse()
    if (item.description !== undefined && typeof item.description !== 'string') throw invalidResponse()
    if (item.page_age !== undefined && typeof item.page_age !== 'string') throw invalidResponse()
    seen.add(item.url)
    sources.push({
      url: item.url,
      ...item.title !== undefined && item.title.length > 0 ? { title: item.title } : {},
      ...item.description !== undefined && item.description.length > 0 ? { snippet: item.description } : {},
      ...item.page_age !== undefined && item.page_age.length > 0 ? { publishedAt: item.page_age } : {},
    })
  }
  return { sources, truncated: false }
}

/**
 * Parse and validate the configured API base, rejecting embedded credentials.
 * @param raw - configured base URL; blank falls back to the official endpoint.
 * @returns the parsed URL, or undefined when invalid.
 */
export function braveBaseURL(raw: string | undefined): URL | undefined {
  const value = raw === undefined || raw.trim() === '' ? BRAVE_SEARCH_DEFAULT_BASE_URL : raw.trim()
  let parsed: URL
  try {
    parsed = new URL(value)
  } catch (_invalidURL) {
    return undefined
  }
  if ((parsed.protocol !== 'https:' && parsed.protocol !== 'http:') || parsed.username !== '' || parsed.password !== '') return undefined
  return parsed
}

/**
 * Whether a result count is within Brave's supported range.
 * @param count - requested result count.
 * @returns true for an integer from 1 through 20.
 */
export function validBraveCount(count: number): boolean {
  return Number.isInteger(count) && count >= 1 && count <= BRAVE_SEARCH_MAX_COUNT
}

/** The Brave-backed search provider. */
export class BraveSearchProvider implements WebSearchProvider {
  readonly id = BRAVE_SEARCH_PROVIDER_ID
  readonly title = 'Brave Search'
  readonly description = BRAVE_SEARCH_DESCRIPTION

  /**
   * @param resolveOptions - options for the next operation, read once at its entry.
   */
  constructor(private readonly resolveOptions: () => BraveSearchProviderOptions) {}

  available(): boolean {
    try {
      const options = this.resolveOptions()
      return braveBaseURL(options.baseURL) !== undefined && validBraveCount(options.count)
    } catch (_invalidOptions) {
      return false
    }
  }

  async search(request: WebSearchRequest, signal?: AbortSignal): Promise<WebSearchResult> {
    const options = this.resolveOptions()
    const base = braveBaseURL(options.baseURL)
    if (base === undefined) throw new WebError('Brave Search base URL is invalid', 'WEB_PROVIDER_ERROR')
    if (!validBraveCount(options.count)) throw new WebError('Brave Search count must be between 1 and 20', 'WEB_PROVIDER_ERROR')
    let rawKey: string | undefined
    try {
      rawKey = await options.resolveApiKey()
    } catch (error) {
      throw new WebError('Brave Search credential resolution failed', 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (rawKey === undefined) {
      throw new WebError(
        `Brave Search API key is not configured; set the ${JSON.stringify(options.apiKeyEnv)} credential reference`,
        'WEB_PROVIDER_CREDENTIAL_MISSING',
      )
    }
    const checked = normalizeApiKey(rawKey)
    if (!checked.ok) {
      if (checked.reason === 'empty') {
        throw new WebError(
          `Brave Search API key is empty; set the ${JSON.stringify(options.apiKeyEnv)} credential reference`,
          'WEB_PROVIDER_CREDENTIAL_MISSING',
        )
      }
      throw new WebError(
        `Brave Search API key from ${JSON.stringify(options.apiKeyEnv)} is not a valid HTTP header value`,
        'WEB_PROVIDER_ERROR',
      )
    }
    const stoppedBeforeRequest = interruption(signal)
    if (stoppedBeforeRequest !== undefined) throw stoppedBeforeRequest
    const endpoint = new URL(`${base.pathname.replace(/\/+$/u, '')}/web/search`, base.origin)
    endpoint.searchParams.set('q', request.query)
    endpoint.searchParams.set('count', String(Math.min(options.count, request.maxResults ?? options.count)))
    endpoint.searchParams.set('safesearch', options.safesearch)
    let response: Response
    try {
      response = await fetch(endpoint, {
        method: 'GET',
        redirect: 'error',
        headers: {
          accept: 'application/json',
          'x-subscription-token': checked.value,
          'user-agent': 'deepseek-harness/0.0.1',
        },
        ...signal === undefined ? {} : { signal },
      })
    } catch (error) {
      const stopped = interruption(signal, error)
      if (stopped !== undefined) throw stopped
      throw new WebError('Brave Search request failed', 'WEB_PROVIDER_ERROR', { cause: error })
    }
    if (!response.ok) {
      if (response.status === 401 || response.status === 403) {
        throw new WebError(
          `Brave Search rejected the configured credential (HTTP ${String(response.status)}); check ${JSON.stringify(options.apiKeyEnv)}`,
          'WEB_PROVIDER_ERROR',
        )
      }
      throw new WebError(`Brave Search request failed (HTTP ${String(response.status)})`, 'WEB_PROVIDER_ERROR')
    }
    try {
      const payload: unknown = await response.json()
      const stopped = interruption(signal)
      if (stopped !== undefined) throw stopped
      return mapBraveResponse(payload)
    } catch (error) {
      if (error instanceof WebError) throw error
      const stopped = interruption(signal, error)
      if (stopped !== undefined) throw stopped
      throw new WebError('Brave Search returned an invalid response body', 'WEB_PROVIDER_ERROR', { cause: error })
    }
  }
}

/** Return the cancellation error when the caller's signal is aborted. */
function interruption(signal: AbortSignal | undefined, cause?: unknown): WebError | undefined {
  return signal?.aborted === true ? aborted(signal, cause) : undefined
}

/** Build the cancellation error for an aborted search. */
function aborted(signal: AbortSignal, cause?: unknown): WebError {
  return new WebError('Brave search aborted', 'WEB_ABORTED', { cause: cause ?? signal.reason })
}

/** Report a malformed Brave response without exposing response content. */
function invalidResponse(): WebError {
  return new WebError('Brave Search returned an invalid response body', 'WEB_PROVIDER_ERROR')
}

/** Whether an untrusted value is a plain record. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

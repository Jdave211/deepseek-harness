/** Bounded, secret-free HTTP transport shared by mail provider adapters. @module */

/** Fetch implementation accepted by the adapters so tests can supply an HTTP double. */
export type MailFetch = (url: string, init: RequestInit) => Promise<Response>

/** Bounded retry and timeout configuration for one adapter. */
export interface MailHttpOptions {
  readonly fetch?: MailFetch | undefined
  readonly timeoutMs?: number | undefined
  readonly maxRetries?: number | undefined
  readonly sleep?: ((ms: number, signal: AbortSignal) => Promise<void>) | undefined
}

/** One provider HTTP request. */
export interface MailRequestOptions {
  readonly method: 'GET' | 'POST'
  readonly url: string
  readonly headers?: Readonly<Record<string, string>> | undefined
  readonly body?: string | undefined
  /** Request content type; JSON when a body is present and this is omitted. */
  readonly contentType?: string | undefined
  readonly signal?: AbortSignal | undefined
  /** Retry transient failures only for idempotent reads and credential issuance. */
  readonly retry?: boolean | undefined
  readonly label: string
}

const DEFAULT_TIMEOUT_MS = 20_000
const DEFAULT_MAX_RETRIES = 2
const MAX_RESPONSE_CHARS = 4_000_000

/**
 * Sleep abortably between bounded retry attempts.
 * @param ms - delay in milliseconds.
 * @param signal - cancellation that rejects the wait.
 * @returns a promise resolving after the delay.
 */
export async function defaultSleep(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    const reason: unknown = signal.reason
    throw reason instanceof Error ? reason : new Error('mail request cancelled')
  }
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { signal.removeEventListener('abort', abort); resolve() }, ms)
    const abort = (): void => {
      clearTimeout(timer)
      const reason: unknown = signal.reason
      reject(reason instanceof Error ? reason : new Error('mail request cancelled'))
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** Extract a short provider error code without echoing arbitrary response text. */
function errorDetail(body: string): string {
  try {
    const parsed: unknown = JSON.parse(body)
    if (typeof parsed !== 'object' || parsed === null) return ''
    const record = parsed as Record<string, unknown>
    if (typeof record.code === 'string' && /^[A-Za-z0-9_.-]{1,80}$/u.test(record.code)) return record.code
    if (typeof record.name === 'string' && /^[A-Za-z0-9_.-]{1,80}$/u.test(record.name)) return record.name
    const error = record.error
    if (typeof error === 'object' && error !== null) {
      const inner = error as Record<string, unknown>
      if (typeof inner.status === 'string' && /^[A-Za-z0-9_.-]{1,80}$/u.test(inner.status)) return inner.status
      if (typeof inner.code === 'number' && Number.isInteger(inner.code)) return String(inner.code)
    }
  } catch (_invalidJson) { return '' }
  return ''
}

/** HTTP status failure carrying only the status and a short provider code. */
class MailHttpError extends Error {
  readonly status: number
  readonly retryable: boolean

  constructor(message: string, status: number) {
    super(message)
    this.name = 'MailHttpError'
    this.status = status
    this.retryable = status === 429 || status === 502 || status === 503 || status === 504
  }
}

/**
 * Execute one bounded provider request and return its raw response text.
 * Bodies, credentials and headers never appear in thrown errors.
 * @param options - request identity, bounded retry policy and transport doubles.
 * @param http - fetch, timeout, retry and sleep configuration.
 * @returns response text from a 2xx response.
 */
export async function mailRequest(options: MailRequestOptions, http: MailHttpOptions = {}): Promise<string> {
  const fetchImpl: MailFetch = http.fetch ?? ((url, init) => globalThis.fetch(url, init))
  const timeoutMs = http.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxAttempts = options.retry === true ? Math.max(1, (http.maxRetries ?? DEFAULT_MAX_RETRIES) + 1) : 1
  const sleep = http.sleep ?? defaultSleep
  let lastError: unknown
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const signal = options.signal === undefined
      ? AbortSignal.timeout(timeoutMs)
      : AbortSignal.any([options.signal, AbortSignal.timeout(timeoutMs)])
    signal.throwIfAborted()
    try {
      const response = await fetchImpl(options.url, {
        method: options.method,
        headers: {
          accept: 'application/json',
          ...options.body === undefined ? {} : { 'content-type': options.contentType ?? 'application/json' },
          ...options.headers,
        },
        ...options.body === undefined ? {} : { body: options.body },
        signal,
        redirect: 'error',
      })
      const text = await response.text()
      if (text.length > MAX_RESPONSE_CHARS) throw new Error(`${options.label} response exceeds the bounded size`)
      if (response.ok) return text
      const detail = errorDetail(text)
      const failure = new MailHttpError(
        `${options.label} request failed (HTTP ${String(response.status)}${detail === '' ? '' : `: ${detail}`})`,
        response.status,
      )
      if (!failure.retryable || attempt === maxAttempts) throw failure
      lastError = failure
    } catch (error) {
      if (error instanceof MailHttpError) {
        throw error
      } else if (options.signal?.aborted === true) {
        throw options.signal.reason instanceof Error ? options.signal.reason : error
      } else if (attempt === maxAttempts) {
        throw error
      }
      lastError = error
    }
    await sleep(Math.min(2_000, 200 * 2 ** (attempt - 1)), options.signal ?? new AbortController().signal)
  }
  /* v8 ignore next -- loop either returns or throws */
  throw lastError instanceof Error ? lastError : new Error(`${options.label} request failed`)
}

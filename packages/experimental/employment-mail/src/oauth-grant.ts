/** Read and refresh connector OAuth grants stored by the MCP credential path. @module */

import { z } from 'zod'
import {
  parseCredentialKey, type CredentialKey, type CredentialProvider, type CredentialRecord,
} from '@deepseek-ai/dsh-credentials'
import { mailRequest, type MailFetch } from './http.ts'

const GrantSchema = z.object({
  version: z.literal(1),
  type: z.literal('mcp-oauth-grant'),
  id: z.string().min(1),
  serverUrl: z.string().min(1),
  issuer: z.string().min(1),
  clientKey: z.string().min(1),
  clientId: z.string().min(1),
  configuredClientId: z.string().optional(),
  configuredScope: z.string().optional(),
  configuredClientSecretRef: z.string().optional(),
  resource: z.string().optional(),
  metadata: z.object({
    token_endpoint: z.string().optional(),
  }).loose().optional(),
  tokens: z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().optional(),
    token_type: z.string().optional(),
    scope: z.string().optional(),
    expires_in: z.number().optional(),
  }).loose(),
  expiresAt: z.number().optional(),
}).loose()

const ClientSchema = z.object({
  version: z.literal(1),
  type: z.literal('mcp-oauth-client'),
  issuer: z.string(),
  information: z.object({
    client_id: z.string().min(1),
    client_secret: z.string().optional(),
  }).loose(),
}).loose()

const TokenResponseSchema = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().optional(),
  token_type: z.string().optional(),
  scope: z.string().optional(),
  expires_in: z.number().optional(),
}).loose()

/** Parsed connector grant token returned to a provider adapter. */
export interface ResolvedOAuthGrant {
  readonly token: string
  readonly scopes: readonly string[]
  readonly expiresAt?: number | undefined
}

/** Options controlling one grant token read. */
export interface OAuthGrantOptions {
  readonly label: string
  readonly requiredScopes?: readonly string[] | undefined
  /** Custom refusal message when a required scope is missing. */
  readonly missingScopeMessage?: string | undefined
  readonly fetch?: MailFetch | undefined
  readonly now?: (() => number) | undefined
  readonly timeoutMs?: number | undefined
  readonly maxRetries?: number | undefined
  /** Force a refresh even before the recorded expiry, such as after a 401. */
  readonly forceRefresh?: boolean | undefined
  readonly signal?: AbortSignal | undefined
}

function parseGrant(record: CredentialRecord | undefined, label: string) {
  if (record === undefined) throw new Error(`${label} authorization is not connected; connect it in Plugins first`)
  if (record.kind !== 'grant') throw new Error(`${label} authorization record is incompatible; reconnect it in Plugins`)
  const parsed = GrantSchema.safeParse(record.payload)
  if (!parsed.success) throw new Error(`${label} authorization record is incompatible; reconnect it in Plugins`)
  return parsed.data
}

function tokenScopes(grant: z.infer<typeof GrantSchema>): string[] {
  const scope = grant.tokens.scope ?? grant.configuredScope ?? ''
  return scope.split(/\s+/u).filter(value => value !== '')
}

async function refreshGrant(
  credentials: CredentialProvider,
  key: CredentialKey,
  keyText: string,
  grant: z.infer<typeof GrantSchema>,
  options: OAuthGrantOptions,
): Promise<string> {
  const tokenEndpoint = grant.metadata?.token_endpoint
  if (tokenEndpoint === undefined || tokenEndpoint === '') {
    throw new Error(`${options.label} authorization expired; reconnect it in Plugins`)
  }
  if (grant.tokens.refresh_token === undefined) {
    throw new Error(`${options.label} authorization expired without a refresh token; reconnect it in Plugins`)
  }
  const client = await credentials.readRecord(parseCredentialKey(grant.clientKey))
  const parsedClient = client?.kind === 'grant' ? ClientSchema.safeParse(client.payload) : undefined
  if (parsedClient === undefined || !parsedClient.success) {
    throw new Error(`${options.label} OAuth client registration is missing or incompatible; reconnect in Plugins`)
  }
  const form = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: grant.tokens.refresh_token,
    client_id: parsedClient.data.information.client_id,
  })
  if (parsedClient.data.information.client_secret !== undefined) {
    form.set('client_secret', parsedClient.data.information.client_secret)
  }
  const text = await mailRequest({
    method: 'POST',
    url: tokenEndpoint,
    body: form.toString(),
    contentType: 'application/x-www-form-urlencoded',
    retry: true,
    label: `${options.label} token refresh`,
    ...options.signal === undefined ? {} : { signal: options.signal },
  }, {
    ...options.fetch === undefined ? {} : { fetch: options.fetch },
    ...options.timeoutMs === undefined ? {} : { timeoutMs: options.timeoutMs },
    ...options.maxRetries === undefined ? {} : { maxRetries: options.maxRetries },
  })
  let decoded: unknown
  try { decoded = JSON.parse(text) } catch (_invalidJson) {
    throw new Error(`${options.label} token refresh returned invalid JSON`)
  }
  const tokens = TokenResponseSchema.parse(decoded)
  const now = options.now?.() ?? Date.now()
  const expiresAt = tokens.expires_in === undefined ? undefined : now + tokens.expires_in * 1000
  await credentials.modifyRecord(key, (current) => {
    const currentGrant = parseGrant(current, options.label)
    if (currentGrant.id !== grant.id || currentGrant.tokens.access_token !== grant.tokens.access_token) return Promise.resolve(undefined)
    const { expiresAt: _previousExpiresAt, ...retained } = currentGrant
    const nextPayload = {
      ...retained,
      tokens: {
        ...currentGrant.tokens,
        ...tokens,
        refresh_token: tokens.refresh_token ?? currentGrant.tokens.refresh_token,
        scope: tokens.scope ?? currentGrant.tokens.scope ?? currentGrant.configuredScope,
      },
      ...expiresAt === undefined ? {} : { expiresAt },
    }
    const payload: unknown = JSON.parse(JSON.stringify(nextPayload))
    return Promise.resolve({ kind: 'grant' as const, payload })
  })
  // Re-read after a concurrent writer so the caller returns the committed token.
  const committed = parseGrant(await credentials.readRecord(parseCredentialKey(keyText)), options.label)
  return committed.tokens.access_token
}

/**
 * Resolve one connector grant's bearer token, checking required scopes and
 * refreshing an expired token through its recorded metadata and client key.
 * @param credentials - credential service holding the grant and client records.
 * @param key - credential record key such as `mcp-client/gmail`.
 * @param options - provider label, required scopes and transport doubles.
 * @returns bearer token and granted scopes.
 */
export async function resolveOAuthGrantToken(
  credentials: CredentialProvider,
  key: string,
  options: OAuthGrantOptions,
): Promise<ResolvedOAuthGrant> {
  const keyBrand = parseCredentialKey(key)
  const initial = parseGrant(await credentials.readRecord(keyBrand), options.label)
  const scopes = tokenScopes(initial)
  if (options.requiredScopes !== undefined) {
    const missing = options.requiredScopes.filter(scope => !scopes.includes(scope))
    if (missing.length > 0) {
      throw new Error(options.missingScopeMessage
        ?? `${options.label} authorization lacks required scope ${missing.join(', ')}; reconnect it in Plugins`)
    }
  }
  const now = options.now?.() ?? Date.now()
  let token = initial.tokens.access_token
  let expiresAt = initial.expiresAt
  if (options.forceRefresh === true || (expiresAt !== undefined && expiresAt <= now)) {
    token = await refreshGrant(credentials, keyBrand, key, initial, options)
    const refreshed = parseGrant(await credentials.readRecord(keyBrand), options.label)
    expiresAt = refreshed.expiresAt
  }
  return { token, scopes, ...expiresAt === undefined ? {} : { expiresAt } }
}

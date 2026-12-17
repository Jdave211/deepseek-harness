/**
 * Employment mail adapter plugin: mounts AgentMail or Gmail behind the
 * outbound send and bounded read-only inbound polling seams. No provider is
 * enabled by default; selection and account identity live in plugin config and
 * secrets stay in credential references or connector OAuth grants.
 * @module @deepseek-ai/dsh-employment-mail
 */

import type { Context, Volatile } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import {
  credentialRef, isCredentialRefName, parseCredentialKey, resolveCredentialRef,
} from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-employment-outbound'
import type { OutboundInboundPoller, OutboundProvider } from '@deepseek-ai/dsh-employment-outbound'
import type {} from '@deepseek-ai/cordis-plugin-loader'
import { createAgentMailAdapter } from './agentmail.ts'
import { createGmailAdapter, GMAIL_READONLY_SCOPE, GMAIL_SEND_SCOPE } from './gmail.ts'
import { resolveOAuthGrantToken } from './oauth-grant.ts'

export const name = 'employment-mail'

import type { AgentMailAuthMode, MailProviderChoice, MailSettings } from './mail-settings.ts'
export type { AgentMailAuthMode, MailProviderChoice, MailSettings } from './mail-settings.ts'

/** Volatile provider and account selection; secrets are never configuration fields. */
export interface Config {
  /** Selected send and inbound provider; `none` mounts no adapter. */
  readonly provider: Volatile<MailProviderChoice>
  /** AgentMail inbox id or Gmail account path (`me` or an email address). */
  readonly accountId: Volatile<string>
  /** AgentMail credential source: API key reference, connector OAuth, or key first. */
  readonly authMode: Volatile<AgentMailAuthMode>
  /** Credential reference holding the AgentMail API key. */
  readonly credentialRef: Volatile<string>
  /** Credential record key of the AgentMail connector OAuth grant. */
  readonly agentmailGrantKey: Volatile<string>
  /** Credential record key of the Gmail connector OAuth grant. */
  readonly gmailGrantKey: Volatile<string>
  /** AgentMail REST API base URL. */
  readonly agentmailBaseUrl: Volatile<string>
  /** Gmail REST API base URL. */
  readonly gmailBaseUrl: Volatile<string>
  /** Per-request HTTP timeout in milliseconds. */
  readonly timeoutMs: Volatile<number>
  /** Bounded retries for idempotent provider reads. */
  readonly maxRetries: Volatile<number>
}

/** Defaults shown before the settings document loads. */
const DEFAULT_MAIL_SETTINGS: MailSettings = {
  provider: 'none',
  accountId: '',
  authMode: 'auto',
  credentialRef: 'AGENTMAIL_API_KEY',
  agentmailGrantKey: 'mcp-client/agentmail',
  gmailGrantKey: 'mcp-client/gmail',
  agentmailBaseUrl: 'https://api.agentmail.to/v0',
  gmailBaseUrl: 'https://gmail.googleapis.com/gmail/v1',
  timeoutMs: 20_000,
  maxRetries: 2,
}

/** Loader validation for mail provider selection and credential references. */
export const Config = Schema.object({
  provider: Schema.union(['none', 'agentmail', 'gmail'] as const).default(DEFAULT_MAIL_SETTINGS.provider).volatile(),
  accountId: Schema.string().max(320).default(DEFAULT_MAIL_SETTINGS.accountId).volatile(),
  authMode: Schema.union(['auto', 'api-key', 'oauth'] as const).default(DEFAULT_MAIL_SETTINGS.authMode).volatile(),
  credentialRef: Schema.string().max(200).default(DEFAULT_MAIL_SETTINGS.credentialRef).volatile(),
  agentmailGrantKey: Schema.string().max(200).default(DEFAULT_MAIL_SETTINGS.agentmailGrantKey).volatile(),
  gmailGrantKey: Schema.string().max(200).default(DEFAULT_MAIL_SETTINGS.gmailGrantKey).volatile(),
  agentmailBaseUrl: Schema.string().max(500).default(DEFAULT_MAIL_SETTINGS.agentmailBaseUrl).volatile(),
  gmailBaseUrl: Schema.string().max(500).default(DEFAULT_MAIL_SETTINGS.gmailBaseUrl).volatile(),
  timeoutMs: Schema.number().step(1).min(1_000).max(120_000).default(DEFAULT_MAIL_SETTINGS.timeoutMs).volatile(),
  maxRetries: Schema.number().step(1).min(0).max(5).default(DEFAULT_MAIL_SETTINGS.maxRetries).volatile(),
})

function httpOptions(config: Config) {
  return { timeoutMs: config.timeoutMs.get(), maxRetries: config.maxRetries.get() }
}

function resolveAgentMailAuth(ctx: Context, config: Config): (signal?: AbortSignal) => Promise<string> {
  return async (signal) => {
    const mode = config.authMode.get()
    const refText = config.credentialRef.get()
    if (mode !== 'oauth') {
      if (!isCredentialRefName(refText)) {
        throw new Error('AgentMail credentialRef must be a POSIX environment reference name such as AGENTMAIL_API_KEY')
      }
      const value = await resolveCredentialRef(ctx, credentialRef(refText))
      if (value !== undefined) return value
      if (mode === 'api-key') {
        throw new Error(`AgentMail API key is not configured (${refText}); save it in Mail settings or switch to OAuth`)
      }
    }
    const credentials = ctx.get('credentials')
    if (credentials === undefined) throw new Error('credentials service is unavailable; cannot read AgentMail OAuth authorization')
    const resolved = await resolveOAuthGrantToken(credentials, config.agentmailGrantKey.get(), {
      label: 'AgentMail',
      ...httpOptions(config),
      ...signal === undefined ? {} : { signal },
    })
    return resolved.token
  }
}

function resolveGmailAuth(ctx: Context, config: Config) {
  return async (mode: 'read' | 'send', forceRefresh = false, signal?: AbortSignal): Promise<string> => {
    const credentials = ctx.get('credentials')
    if (credentials === undefined) throw new Error('credentials service is unavailable; cannot read Gmail authorization')
    const requiredScopes = mode === 'send'
      ? [GMAIL_READONLY_SCOPE, GMAIL_SEND_SCOPE]
      : [GMAIL_READONLY_SCOPE]
    const resolved = await resolveOAuthGrantToken(credentials, config.gmailGrantKey.get(), {
      label: 'Gmail',
      requiredScopes,
      ...mode === 'send' ? {
        missingScopeMessage: 'Gmail account is connected read-only (missing gmail.send); reconnect it in Plugins > Gmail with gmail.readonly and gmail.send scopes before sending',
      } : {},
      forceRefresh,
      ...httpOptions(config),
      ...signal === undefined ? {} : { signal },
    })
    return resolved.token
  }
}

function validateSelection(config: Config): void {
  const provider = config.provider.get()
  const timeout = config.timeoutMs.get()
  if (!Number.isInteger(timeout) || timeout < 1_000 || timeout > 120_000) {
    throw new Error('employment-mail timeoutMs must be an integer between 1000 and 120000')
  }
  const maxRetries = config.maxRetries.get()
  if (!Number.isInteger(maxRetries) || maxRetries < 0 || maxRetries > 5) {
    throw new Error('employment-mail maxRetries must be an integer between 0 and 5')
  }
  if (provider === 'agentmail') {
    const mode = config.authMode.get()
    if (mode !== 'oauth' && !isCredentialRefName(config.credentialRef.get())) {
      throw new Error('AgentMail credentialRef must be a POSIX environment reference name such as AGENTMAIL_API_KEY')
    }
    if (mode !== 'api-key') parseCredentialKey(config.agentmailGrantKey.get())
  }
  if (provider === 'gmail') parseCredentialKey(config.gmailGrantKey.get())
}

/**
 * Mount dynamic mail adapters according to the live provider selection.
 * Disabled selection mounts neither provider nor poller, so outbound sends
 * refuse before creating an action instead of recording an unknown outcome.
 * @param ctx - Host services carrying optional credentials.
 * @param config - volatile provider and account selection.
 */
export function apply(ctx: Context, config: Config): void {
  let disposeAdapters: (() => void) | undefined
  const reconcile = (): void => {
    disposeAdapters?.()
    disposeAdapters = undefined
    validateSelection(config)
    const provider = config.provider.get()
    if (provider === 'none') return
    let adapter: OutboundProvider & OutboundInboundPoller
    if (provider === 'agentmail') {
      const auth = resolveAgentMailAuth(ctx, config)
      adapter = createAgentMailAdapter({
        inboxId: config.accountId.get(),
        auth,
        baseUrl: config.agentmailBaseUrl.get(),
        http: httpOptions(config),
      })
    } else {
      adapter = createGmailAdapter({
        accountId: config.accountId.get() === '' ? 'me' : config.accountId.get(),
        auth: resolveGmailAuth(ctx, config),
        baseUrl: config.gmailBaseUrl.get(),
        http: httpOptions(config),
      })
    }
    const disposeProvider = ctx.provide('outboundProvider', adapter)
    const disposePoller = ctx.provide('outboundInboundPoller', adapter)
    disposeAdapters = () => { disposePoller(); disposeProvider() }
  }
  ctx.effect(() => {
    reconcile()
    return () => { disposeAdapters?.(); disposeAdapters = undefined }
  }, 'employment-mail: adapters')
  ctx.on('loader/volatile-update', reconcile)
}

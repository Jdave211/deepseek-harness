/** Management-only sign-in for the pinned Google and Microsoft connection helpers. */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-tools'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import type { IntegrationSignInResult, LocalIntegration } from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Account authorization through the configured local integration helpers. */
    integrationSignIn: IntegrationSignIn
  }
}

const microsoftResponse = z.object({ success: z.boolean().optional(), error: z.string().optional(), message: z.string().optional() })

/**
 * Extract only a provider's sign-in page; tool text and arbitrary links never reach the browser.
 * @param text - the helper's authentication response.
 * @param provider - the account being connected.
 * @returns a verified provider URL, or undefined when no supported sign-in page is present.
 */
export function signInUrl(text: string, provider: LocalIntegration): string | undefined {
  for (const match of text.matchAll(/https:\/\/[^\s<>"')\]]+/gu)) {
    if (!URL.canParse(match[0])) continue
    const url = new URL(match[0])
    if (url.username !== '' || url.password !== '' || url.port !== '') continue
    if (provider === 'google-workspace' && url.hostname === 'accounts.google.com' && url.pathname.startsWith('/o/oauth2/')) return url.href
    if (provider === 'microsoft-365' && ['microsoft.com', 'www.microsoft.com'].includes(url.hostname) && url.pathname === '/devicelogin') return url.href
  }
  return undefined
}

/** Owns bounded helper calls; only fixed authentication and account-check tools are callable from this Remote. */
export class IntegrationSignIn extends TypertRemoteService {
  static inject = ['tools']
  private readonly host: Context
  private readonly lifetime = new AbortController()
  private readonly pending = new Set<LocalIntegration>()

  /** @param ctx - Host context with the standard tool registry and execution pipeline. */
  constructor(ctx: Context) {
    super(ctx, 'integrationSignIn')
    this.host = ctx
    ctx.effect(() => () => { this.lifetime.abort() }, 'integration sign-in: pending requests')
  }

  /**
   * Start sign-in or check the account without exposing tokens or running a model turn.
   * Helper-owned browser flows can outlive the initial response; the MCP server owns their callback and expiry.
   * @param provider - one of the pinned local helpers.
   * @param action - begin authorization or verify it through a read-only provider request.
   * @param email - Google account email; unused by Microsoft.
   * @param signal - cancels the management request.
   * @returns provider-verified account state or a provider URL and optional device code.
   * @throws RemoteError when setup is missing, another request is active, or the helper refuses the request.
   */
  @Remote
  async run(provider: LocalIntegration, action: 'begin' | 'check', email: string, signal: AbortSignal): Promise<IntegrationSignInResult> {
    if (this.pending.has(provider)) throw this.failure(provider, 'busy')
    if (provider === 'google-workspace' && !z.email().safeParse(email).success) throw this.failure(provider, 'email')
    const combined = AbortSignal.any([signal, this.lifetime.signal])
    this.pending.add(provider)
    try {
      let tool: string
      let args: Record<string, string | number | boolean> = {}
      if (provider === 'microsoft-365') tool = action === 'begin' ? 'login' : 'verify-login'
      else if (action === 'begin') { tool = 'start_google_auth'; args = { service_name: 'drive', user_google_email: email } }
      else { tool = 'list_drive_items'; args = { user_google_email: email, page_size: 1, detailed: false, include_items_from_all_drives: false } }
      const name = `mcp__${provider}__${tool}`
      const loader = `mcp__${provider}__load_tools`
      if (this.host.tools.get(name) === undefined && this.host.tools.get(loader) !== undefined) {
        await this.call(provider, loader, { tools: [tool] }, combined)
      }
      if (this.host.tools.get(name) === undefined) throw this.failure(provider, 'not-ready')
      const text = await this.call(provider, name, args, combined)
      if (provider === 'microsoft-365') {
        const data = microsoftResponse.parse(JSON.parse(text))
        if (data.success === true) return { phase: 'connected' }
        if (data.success === false && action === 'check') return { phase: 'not-connected' }
        if (data.error !== 'device_code_required') throw this.failure(provider, 'failed')
        const url = signInUrl(data.message ?? '', provider)
        const code = /enter the code\s+([A-Z0-9-]+)/u.exec(data.message ?? '')?.[1]
        if (url !== undefined && code !== undefined) return { phase: 'waiting', url, code }
      } else {
        const url = signInUrl(text, provider)
        if (url !== undefined) return { phase: 'waiting', url }
        if (action === 'check' && /^(?:Found \d+ items in folder |No items found in folder )/mu.test(text)) return { phase: 'connected' }
      }
      throw this.failure(provider, 'failed')
    } catch (error) {
      if (combined.aborted) throw combined.reason
      if (error instanceof RemoteError && error.code === 'integration-sign-in/failed') throw error
      throw this.failure(provider, 'failed')
    } finally {
      this.pending.delete(provider)
    }
  }

  private failure(provider: LocalIntegration, reason: 'busy' | 'email' | 'not-ready' | 'failed'): RemoteError {
    return new RemoteError('integration-sign-in/failed', 'Account sign-in did not complete', { provider, reason })
  }

  private async call(provider: LocalIntegration, name: string, args: object, signal: AbortSignal): Promise<string> {
    const batch = await this.host.tools.execute({ calls: [{ type: 'tool-call', id: brandString<ToolCallId>(randomUUID()), name, arguments: JSON.stringify(args) }], signal })
    const result = batch.results[0]?.result
    if (result === undefined || result.isError) throw this.failure(provider, 'failed')
    return result.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
  }
}

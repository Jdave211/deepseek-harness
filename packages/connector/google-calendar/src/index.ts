/** Google Calendar connection on the Employment Plugins page. @module */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { mountMcpConnector } from '@deepseek-ai/dsh-employment-mcp'

/** Connector endpoint, optional registered OAuth client, and tool loading. */
export interface Config {
  /** Hosted MCP endpoint. */
  url: string
  /** Public OAuth client ID; Google requires a registered desktop client when dynamic registration is unavailable. */
  clientId: string
  /** Credential-store reference for an optional registered client secret. */
  clientSecretRef: string
  /** Initially requested OAuth permissions. */
  scope: string
  /** Agent tool loading policy. */
  toolLoading: 'eager' | 'on-demand'
}
export const name = 'google-calendar'
export const inject = ['mcpManager', 'systemPrompt']
export const Config: z<Partial<Config>, Config> = z.object({
  url: z.string().default('https://calendarmcp.googleapis.com/mcp/v1'),
  clientId: z.string().default(''),
  clientSecretRef: z.string().default(''),
  scope: z.string().default('https://www.googleapis.com/auth/calendar.readonly'),
  toolLoading: z.union(['eager', 'on-demand']).default('on-demand'),
})

/**
 * Register the provider and its account controls for this plugin lifetime.
 * @param ctx - Host connector services.
 * @param config - Connection and authorization settings.
 */
export function apply(ctx: Context, config: Config): void {
  mountMcpConnector(ctx, { url: config.url, clientId: config.clientId, clientSecretRef: config.clientSecretRef, scope: config.scope, toolLoading: config.toolLoading, requiresClientId: true, server: 'google-calendar', label: 'Google Calendar', packageName: '@deepseek-ai/dsh-google-calendar' })
}

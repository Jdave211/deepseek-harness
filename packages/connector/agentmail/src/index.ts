/** AgentMail connection on the Employment Plugins page. @module */
import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { mountMcpConnector } from '@deepseek-ai/dsh-employment-mcp'

/** Connector endpoint, optional registered OAuth client, and tool loading. */
export interface Config {
  /** Hosted MCP endpoint. */
  url: string
  /** Public OAuth client ID; Google requires a registered desktop client when dynamic registration is unavailable. */
  clientId: string
  /** Account connection method. */
  authMode: 'oauth' | 'api-key'
  /** Initially requested OAuth permissions. */
  scope: string
  /** Agent tool loading policy. */
  toolLoading: 'eager' | 'on-demand'
}
export const name = 'agentmail'
export const inject = ['mcpManager', 'systemPrompt']
export const Config: z<Partial<Config>, Config> = z.object({
  url: z.string().default('https://mcp.agentmail.to/mcp'),
  clientId: z.string().default(''),
  authMode: z.union(['oauth', 'api-key']).default('oauth'),
  scope: z.string().default(''),
  toolLoading: z.union(['eager', 'on-demand']).default('on-demand'),
})

/**
 * Register the provider and its account controls for this plugin lifetime.
 * @param ctx - Host connector services.
 * @param config - Connection and authorization settings.
 */
export function apply(ctx: Context, config: Config): void {
  mountMcpConnector(ctx, { url: config.url, clientId: config.clientId, scope: config.scope, toolLoading: config.toolLoading, ...config.authMode === 'api-key' ? { apiKeyRef: 'AGENTMAIL_API_KEY' } : {}, server: 'agentmail', label: 'AgentMail', packageName: '@deepseek-ai/dsh-agentmail' })
}

/** Shared account presentation for Employment's hosted MCP connectors. @module */
import type { Context } from '@deepseek-ai/cordis'
import type { McpAccountCopy } from '@deepseek-ai/dsh-mcp-account'
import type {} from '@deepseek-ai/dsh-client-ui-connector-account'
import type { ConnectorAccountSource, ConnectorAccountView } from '@deepseek-ai/dsh-client-ui-connector-account/types'
import type {} from '@deepseek-ai/dsh-mcp-manager'
import type {} from '@deepseek-ai/dsh-system-prompt'

/** One independently installed connector's connection settings. */
export interface McpConnectorOptions {
  readonly server: string
  readonly label: string
  readonly packageName: string
  readonly url: string
  readonly clientId: string
  readonly scope: string
  /** Product name the provider shows on consent and callback pages; this deployment's brand. */
  readonly clientName?: string
  readonly toolLoading: 'eager' | 'on-demand'
  readonly apiKeyRef?: string
  readonly clientSecretRef?: string
  readonly requiresClientId?: boolean
}

/**
 * Supply account text without exposing credentials to the page.
 * @param label - Provider's proper name.
 * @returns Shared account presentation.
 */
export function connectorCopy(label: string): McpAccountCopy {
  const text = (en: string, zh: string) => ({ en, zh })
  return {
    title: text(`${label} account`, `${label} 账号`), connect: text(`Connect ${label}`, `连接 ${label}`),
    activation: { title: text(`Connect ${label}`, `连接 ${label}`),
      body: text('Authorize the account to make its tools available in Employment.', '授权账号后，可在 Employment 中使用其工具。') },
    detail: {
      disconnected: text(`Connect your ${label} account.`, `请连接 ${label} 账号。`),
      waitingBrowser: text('Complete authorization in the opened browser.', '请在打开的浏览器中完成授权。'),
      authorizing: text('Finishing authorization.', '正在完成授权。'),
      connecting: text('Connecting.', '正在连接。'), connected: text('Connected. Tools are available to authorized tasks.', '已连接。工具可供已授权的任务使用。'),
      rejected: text('The provider rejected the saved authorization. Reconnect your account.', '提供商拒绝了已保存的授权，请重新连接。'),
      scope: text('The saved authorization lacks a required permission.', '已保存的授权缺少所需权限。'),
    },
    signOut: { title: text(`Disconnect ${label}?`, `断开 ${label}？`),
      body: text('Remove the saved connection from Employment.', '从 Employment 移除已保存的连接。') },
    notice: { connected: text(`${label} connected`, `${label} 已连接`), signedOut: text(`${label} disconnected`, `${label} 已断开`) },
  }
}

/**
 * Register an OAuth MCP server and an account section on its own plugin page.
 * @param ctx - Connector plugin scope.
 * @param options - Provider identity and transport configuration.
 */
export function mountMcpConnector(ctx: Context, options: McpConnectorOptions): void {
  const apiKey = options.apiKeyRef !== undefined
  const oauth: { credentialKey: string; clientName: string; clientId?: string; clientSecretRef?: string; scope?: string } = {
    credentialKey: `mcp-client/${options.server}`,
    clientName: options.clientName ?? 'Employment',
  }
  if (options.clientId !== '') oauth.clientId = options.clientId
  if (options.clientSecretRef !== undefined && options.clientSecretRef !== '') oauth.clientSecretRef = options.clientSecretRef
  if (options.scope !== '') oauth.scope = options.scope
  const auth = apiKey
    ? { headers: { 'x-api-key': '${credential:' + options.apiKeyRef + '}' } }
    : { oauth }
  ctx.mcpManager.register(options.server, {
    transport: 'streamable-http', url: options.url, toolLoading: options.toolLoading, ...auth,
  })
  ctx.systemPrompt.section({ name: `employment-${options.server}`, order: ctx.systemPrompt.getSectionOrder('MCP_SERVERS'),
    text: `Tools named mcp__${options.server}__* belong to ${options.label}. If unavailable, connect ${options.label} in Plugins. Connection alone does not authorize sending mail, creating accounts, or inviting attendees.` })
  if (options.requiresClientId === true && options.clientId === '') {
    const source: ConnectorAccountSource<ConnectorAccountView<null, 'configure', 'idle'>> = {
      snapshot: () => ({ account: null }), observe: () => () => {}, refresh: () => {},
      start: () => { throw new Error('App registration must be configured in Plugins first') }, cancel: async () => {},
    }
    ctx.inject(['connectorAccounts'], scope => scope.effect(() => scope.connectorAccounts.register({
      key: `app-setup:${options.server}`, packageName: options.packageName, source, operations: [],
      copy: { title: { en: `${options.label} account`, zh: `${options.label} 账号` },
        hint: { en: 'App registration is separate from each user’s Google account.', zh: '应用注册与每位用户的 Google 账号分别管理。' },
        activation: { title: { en: 'Google app setup required', zh: '需要 Google 应用设置' },
          body: { en: 'The app maintainer must configure a Google client registration once. Users can then connect their own accounts.',
            zh: '应用维护者需先配置 Google 客户端注册，此后每位用户可以连接自己的账号。' },
          connect: { en: 'Open setup', zh: '打开设置' } } },
      present: () => ({ phase: 'unavailable', status: { en: 'App setup required', zh: '需要应用设置' },
        detail: { en: 'Open advanced Google app setup below. No user account is connected yet.', zh: '请打开下方高级 Google 应用设置。目前尚未连接用户账号。' },
        buttons: [], notes: [] }),
    }), `${options.server}: app registration state`))
    return
  }
  ctx.inject(['mcpAccounts'], scope => scope.effect(() => scope.mcpAccounts.register({
    server: options.server, packageName: options.packageName, copy: connectorCopy(options.label),
  }), `${options.server}: Plugins account`))
}

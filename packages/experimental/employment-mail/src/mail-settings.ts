/** Shared mail provider settings shape for Host config and client preferences. @module */

/** Configured mail provider selection. */
export type MailProviderChoice = 'none' | 'agentmail' | 'gmail'

/** AgentMail credential source selection. */
export type AgentMailAuthMode = 'auto' | 'api-key' | 'oauth'

/** Values editable through the shared config form; secrets are never fields here. */
export interface MailSettings {
  provider: MailProviderChoice
  accountId: string
  authMode: AgentMailAuthMode
  credentialRef: string
  agentmailGrantKey: string
  gmailGrantKey: string
  agentmailBaseUrl: string
  gmailBaseUrl: string
  timeoutMs: number
  maxRetries: number
}

/** Defaults shown before the settings document loads. Disabled until a provider is selected. */
export const DEFAULT_MAIL_SETTINGS: MailSettings = {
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

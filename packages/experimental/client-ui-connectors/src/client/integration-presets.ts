/** Integration templates use local adapters or vendor endpoints with credential-backed account setup. */
import { emptyDraft, type ServerDraft } from '../server-form.ts'

/** Connection templates for local adapters and hosted MCP servers. */
export type IntegrationPreset = 'apollo' | 'perplexity' | 'firecrawl' | 'google-workspace' | 'microsoft-365' | 'github' | 'hunter' | 'calendly' | 'linkedin'

/** Catalogue order of supported connection templates. */
export const integrationPresets: readonly IntegrationPreset[] = [
  'google-workspace', 'microsoft-365', 'github', 'firecrawl', 'apollo', 'perplexity', 'hunter', 'calendly', 'linkedin',
]

/**
 * Prepare an editable connection without credentials or an enabled server.
 * @param id - the official integration to configure.
 * @returns the draft for the existing server editor.
 */
export function presetDraft(id: IntegrationPreset): ServerDraft {
  if (id === 'google-workspace') return {
    ...emptyDraft(), name: id, transport: 'stdio', command: 'uvx',
    args: ['--from', 'workspace-mcp==2.10.1', 'workspace-mcp', '--transport', 'stdio', '--tools', 'drive', 'docs', 'sheets', 'contacts', '--tool-tier', 'complete'],
    env: [{ key: 'GOOGLE_OAUTH_CLIENT_ID', value: '', secret: false },
      { key: 'GOOGLE_OAUTH_CLIENT_SECRET', value: '', secret: true }],
  }
  if (id === 'microsoft-365') return {
    ...emptyDraft(), name: id, transport: 'stdio', command: 'npx',
    args: ['-y', '@softeria/ms-365-mcp-server@0.205.1', '--enabled-tools',
      '^(login|verify-login|list-accounts|select-account|.*mail.*|.*calendar.*|.*event.*|.*drive.*|.*file.*|.*folder.*|.*workbook.*|.*worksheet.*|.*range.*|.*table.*|.*excel.*|get-current-user)$'],
  }
  if (id === 'linkedin') return { ...emptyDraft(), name: id, url: 'https://api.unipile.com/mcp', auth: 'oauth', scope: 'mcp:read mcp:write' }
  if (id === 'github') return { ...emptyDraft(), name: id, url: 'https://api.githubcopilot.com/mcp/readonly', auth: 'token' }
  return {
    ...emptyDraft(), name: id,
    url: { apollo: 'https://mcp.apollo.io/mcp', perplexity: 'https://api.perplexity.ai/mcp', firecrawl: 'https://mcp.firecrawl.dev/v2/mcp-oauth',
      hunter: 'https://mcp.hunter.io/mcp', calendly: 'https://mcp.calendly.com' }[id],
    auth: id === 'perplexity' ? 'token' : 'oauth',
  }
}

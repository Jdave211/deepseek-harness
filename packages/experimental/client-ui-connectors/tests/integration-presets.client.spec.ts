/** Official integration presets use the server editor's credential separation. */
import { expect, it } from 'vitest'
import { presetDraft } from '../src/client/integration-presets.ts'
import { entryFromDraft, validateDraft } from '../src/server-form.ts'

it('prepares Apollo OAuth against the vendor endpoint without creating a grant', () => {
  const draft = presetDraft('apollo')
  expect(validateDraft(draft, [])).toEqual([])
  expect(entryFromDraft(draft)).toEqual({ entry: {
    serverName: 'apollo', transport: 'streamable-http', url: 'https://mcp.apollo.io/mcp', headers: {}, oauth: { credentialKey: 'mcp-client/apollo' },
  }, secrets: [] })
})

it('requires a Perplexity key and keeps the entered key outside the saved server config', () => {
  const draft = presetDraft('perplexity')
  expect(validateDraft(draft, [])).toContain('token-missing')
  const filled = { ...draft, token: 'synthetic-test-key' }
  expect(validateDraft(filled, [])).toEqual([])
  const result = entryFromDraft(filled)
  expect(result.entry).toEqual({ serverName: 'perplexity', transport: 'streamable-http', url: 'https://api.perplexity.ai/mcp', headers: { Authorization: 'Bearer ${credential:MCP_PERPLEXITY_TOKEN}' } })
  expect(result.secrets).toEqual([{ ref: 'MCP_PERPLEXITY_TOKEN', value: 'synthetic-test-key' }])
  expect(JSON.stringify(result.entry)).not.toContain('synthetic-test-key')
})


it('prepares Firecrawl account sign-in against the official hosted OAuth server', () => {
  const draft = presetDraft('firecrawl')
  expect(validateDraft(draft, [])).toEqual([])
  expect(entryFromDraft(draft)).toEqual({ entry: {
    serverName: 'firecrawl', transport: 'streamable-http', url: 'https://mcp.firecrawl.dev/v2/mcp-oauth', headers: {},
    oauth: { credentialKey: 'mcp-client/firecrawl' },
  }, secrets: [] })
})


it.each([['hunter', 'https://mcp.hunter.io/mcp'], ['calendly', 'https://mcp.calendly.com']] as const)('uses the official %s account sign-in endpoint', (id, url) => {
  const draft = presetDraft(id)
  expect(validateDraft(draft, [])).toEqual([])
  expect(entryFromDraft(draft).entry).toMatchObject({ serverName: id, url, oauth: { credentialKey: `mcp-client/${id}` } })
})

it('uses the GitHub read-only remote and separates its access token', () => {
  const draft = { ...presetDraft('github'), token: 'synthetic-github-token' }
  const { entry, secrets } = entryFromDraft(draft)
  expect(entry).toMatchObject({ url: 'https://api.githubcopilot.com/mcp/readonly' })
  expect(JSON.stringify(entry)).not.toContain(draft.token)
  expect(secrets[0]?.value).toBe(draft.token)
})

it('pins the Google adapter and protects its client secret in saved configuration', () => {
  const draft = presetDraft('google-workspace')
  expect(draft.args).toContain('workspace-mcp==2.10.1')
  const populated = { ...draft, env: draft.env.map(row => ({ ...row, value: row.secret ? 'synthetic-secret' : 'synthetic-client' })) }
  const result = entryFromDraft(populated)
  expect(result.entry).toMatchObject({ transport: 'stdio', command: 'uvx' })
  expect(JSON.stringify(result.entry)).not.toContain('synthetic-secret')
  expect(result.secrets.some(row => row.value === 'synthetic-secret')).toBe(true)
})

it('pins Microsoft 365 with user sign-in, Outlook, Calendar, OneDrive and Excel tool discovery', () => {
  const draft = presetDraft('microsoft-365')
  expect(draft.args).toContain('@softeria/ms-365-mcp-server@0.205.1')
  const enabled = new RegExp(draft.args.at(-1)!)
  for (const name of ['login', 'verify-login', 'list-mail-messages', 'list-calendar-events', 'list-drive-files', 'create-excel-chart']) expect(enabled.test(name)).toBe(true)
  expect(enabled.test('graph-batch')).toBe(false)
})

it('prepares Unipile User MCP with OAuth and no developer API key', () => {
  const draft = presetDraft('linkedin')
  expect(validateDraft(draft, [])).toEqual([])
  expect(entryFromDraft(draft)).toEqual({ entry: {
    serverName: 'linkedin', transport: 'streamable-http', url: 'https://api.unipile.com/mcp', headers: {},
    oauth: { credentialKey: 'mcp-client/linkedin', scope: 'mcp:read mcp:write' },
  }, secrets: [] })
})

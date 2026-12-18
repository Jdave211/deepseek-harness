/** Report local source and credential presence; never connect or perform an external action. */
import { readFileSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, join } from 'node:path'

const directory = dirname(fileURLToPath(import.meta.url))
const root = resolve(directory, '../..')
const catalog = JSON.parse(readFileSync(join(directory, 'catalog.json'), 'utf8'))
const tools = catalog.tools.map(tool => ({
  id: tool.id,
  capability: tool.capability,
  status: tool.status,
  ...(tool.sourcePath ? { localSourcePresent: existsSync(join(root, tool.sourcePath)) } : {}),
  credentialPresence: Object.fromEntries((tool.credentialEnv ?? []).map(name => [name, Boolean(process.env[name])])),
  authenticatedConnectionVerified: false,
  remaining: tool.requires,
}))
console.log(JSON.stringify({ checkedAt: new Date().toISOString(), externalRequests: 0,
  note: 'Credential presence does not verify credentials, authorization, or an operational integration.', tools }, null, 2))

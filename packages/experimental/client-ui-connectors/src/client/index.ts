/** The primary Plugins catalogue and its credential-backed custom server editors. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import remote from '@deepseek-ai/dsh-client-ui-connectors/remote'
import type { ConnectorsActionOwnerProps, IntegrationConnectionOwnerProps } from './ConnectorsTab.tsx'
import type { CustomServersOwnerProps } from './CustomServersSection.tsx'
import type { ConnectorsLocaleKey } from './locales.ts'
import { mountConnectors } from './mount.ts'

export { inject } from './mount.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Integration catalogue copy. */
    connectors: ConnectorsLocaleKey
  }
  interface SlotMap {
    /** Optional actions for custom server creation. */
    'connectors.actions': { kind: 'list'; scope: 'root'; owner: ConnectorsActionOwnerProps }
    /** Service-specific setup without server configuration fields. */
    'connectors.integration': { kind: 'single'; scope: 'root'; owner: IntegrationConnectionOwnerProps }
    /** LinkedIn account setup through Unipile User MCP. */
    'connectors.linkedin': { kind: 'single'; scope: 'root'; owner: ConnectorsActionOwnerProps }
    /** The connection editor selected by the catalogue, with navigation back to the list. */
    'connectors.custom': { kind: 'single'; scope: 'root'; owner: CustomServersOwnerProps }
  }
}

/**
 * Contribute the catalogue and connection editors for this plugin’s lifetime.
 * @param ctx - the browser plugin context.
 * @returns the disposer that withdraws the section and its add action before the generated Remote.
 */
export async function apply(ctx: ClientContext): Promise<() => Promise<void>> {
  return await mountConnectors(ctx, remote)
}

/** The Plugins catalogue and connection editors over the generated `connectors` Remote. */
import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-connectors/remote'
import type { TypertRemoteContribution } from '@deepseek-ai/dsh-typert-protocol'
import { AddServerAction } from './AddServerAction.tsx'
import { ConnectorsController } from './connectors-store.ts'
import { IntegrationConnection } from './IntegrationConnection.tsx'
import { IntegrationSignInController } from './integration-sign-in-store.ts'
import { LinkedInConnection } from './LinkedInConnection.tsx'
import { ConnectorsTab } from './ConnectorsTab.tsx'
import { CustomServersController } from './custom-servers-store.ts'
import { CustomServersSection } from './CustomServersSection.tsx'
import { en, ja, es, fr, de, ru, pt, zh } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
const NS = 'connectors'
/** The add action's id in `connectors.actions`. */
const ADD_SERVER = 'add-server'

/** Services the tab and its state reads need. */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginManager']

/**
 * Contribute the catalogue while the connector and MCP Remotes are available, and follow Host bundle changes.
 * @param ctx - the browser plugin context.
 * @param contribution - the generated `connectors` Remote definitions.
 * @returns the disposer that withdraws the section and its add action before their Remote.
 */
export async function mountConnectors(ctx: ClientContext, contribution: TypertRemoteContribution): Promise<() => Promise<void>> {
  ctx.effect(() => ctx.locale.register(NS, { zh, en, ja, es, fr, de, ru, pt }), 'connectors: dictionaries')
  const controller = new ConnectorsController(ctx)
  ctx.effect(() => () => { controller.dispose() }, 'connectors: controller')
  ctx.effect(() => {
    const disposers = [
      ctx.remote.$on('plugin-manager/changed', () => { controller.changed() }),
      ctx.on('connection/reset', () => { controller.changed() }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'connectors: host invalidations')
  const face = controller.face(process.env.DSH_CLIENT_VERSION)
  const unmountRemote = await ctx.remote.$mount(contribution)
  const custom = ctx.inject(['remote.connectors', 'remote.mcpManager', 'remote.integrationSignIn'], (scope) => {
    const servers = new CustomServersController(scope)
    scope.effect(() => async () => { await servers.dispose() }, 'connectors: custom servers')
    const section = servers.face()
    const signIn = new IntegrationSignInController(scope)
    scope.effect(() => () => { signIn.dispose() }, 'connectors: integration sign-in')
    const account = signIn.face()
    scope.slots.inject('plugins.catalogue', () => scope.slots.register({
      name: 'plugins.catalogue', locale: NS,
      inject: () => ({ ...face, hooks: { ...face.hooks, ...section.hooks }, ensureCustom: section.ensure, retryCustom: section.retry }),
      children: { 'connectors.actions': { kind: 'list', scope: 'root' }, 'connectors.custom': { kind: 'single', scope: 'root' }, 'connectors.linkedin': { kind: 'single', scope: 'root' }, 'connectors.integration': { kind: 'single', scope: 'root' } },
    }, ConnectorsTab))
    scope.slots.inject('connectors.integration', () => scope.slots.register({
      name: 'connectors.integration', locale: NS,
      inject: () => ({ ...section, ...account, hooks: { ...section.hooks, ...account.hooks, ...face.hooks },
        version: face.version, ensureBundles: face.ensure, retryBundles: face.retry, enableBundle: face.setEnabled }),
    }, IntegrationConnection))
    scope.slots.inject('connectors.linkedin', () => scope.slots.register({
      name: 'connectors.linkedin', locale: NS, inject: () => section,
    }, LinkedInConnection))
    scope.slots.inject('connectors.custom', () => scope.slots.register({
      name: 'connectors.custom', locale: NS, inject: () => section,
    }, CustomServersSection))
    scope.slots.inject('connectors.actions', () => scope.slots.register({
      name: 'connectors.actions', id: ADD_SERVER, locale: NS, inject: () => section,
    }, AddServerAction))
  })
  return async () => {
    await custom.dispose()
    await unmountRemote()
  }
}

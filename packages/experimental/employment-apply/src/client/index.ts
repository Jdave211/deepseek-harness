/** Apply configuration uses the existing Plugins page and native browser sidebar. @module */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ApplyDesktopBridge } from '../types.ts'
import { ApplySetup } from './Setup.tsx'
import { ApplySetupController } from './controller.ts'
import { en, zh, type ApplyLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.apply': ApplyLocaleKey }
}

export const inject = ['slots', 'locale', 'sidebarRight', 'remote.credentials']

/**
 * Fill the existing plugin detail section and route agent-opened URLs to the visible sidebar browser.
 * @param ctx - Browser plugin services.
 */
export function apply(ctx: Context): void {
  const bridge = (globalThis as { dshDesktop?: { apply?: ApplyDesktopBridge } }).dshDesktop?.apply
  const controller = new ApplySetupController(bridge, async (reference, value) => (await ctx.remote.credentials.set(reference, value)).ok)
  ctx.effect(() => ctx.locale.register('employment.apply', { en, zh }), 'employment.apply: copy')
  ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
    name: 'plugins.detail.section', id: 'employment.apply', locale: 'employment.apply', order: -20,
    inject: () => ({ controller, hooks: { setup: controller.state } }),
  }, ApplySetup))
  if (bridge !== undefined) ctx.effect(() => bridge.onOpen((url) => { ctx.sidebarRight.openTab('browser', { params: { url } }) }), 'employment.apply: visible browser')
}

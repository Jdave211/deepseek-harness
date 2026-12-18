/** Apply capabilities on the Plugins page, the visible browser route, and the pipeline Remote. @module */
import type { Context } from '@deepseek-ai/cordis'
import remote from '@deepseek-ai/dsh-employment-apply/remote'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-browser/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ApplyApplication, ApplyDesktopBridge } from '@deepseek-ai/dsh-employment-apply/types'
import { ApplySetup } from './Setup.tsx'
import { ApplySetupController } from './controller.ts'
import { en, zh, ja, es, fr, de, ru, pt, type ApplyLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.apply': ApplyLocaleKey }
}

/**
 * Application records the pipeline page reads. Declared here rather than in the
 * page's package so the page stays free of this experimental dependency.
 */
export interface ApplyPipelineSource {
  /** @returns every stored application record, newest first. */
  list(): Promise<readonly ApplyApplication[]>
}

/**
 * Mount the Apply Remote, publish its records for the pipeline, and fill the existing plugin detail section.
 * @param ctx - Browser plugin services.
 * @returns the disposer that withdraws the Apply Remote.
 */
export async function registerApplySetup(ctx: Context): Promise<() => Promise<void>> {
  const unmountApplyRemote = await ctx.remote.$mount(remote)
  // A mounted namespace is a scoped service: read it from a context that declares the injection.
  ctx.inject(['remote.apply'], (child) => {
    ctx.provide('applyPipeline', {
      list: async (): Promise<readonly ApplyApplication[]> => {
        const result = await child.remote.apply.applications()
        return result.ok ? result.value : []
      },
    })
  })
  const bridge = (globalThis as { dshDesktop?: { apply?: ApplyDesktopBridge } }).dshDesktop?.apply
  const controller = new ApplySetupController(bridge, async (reference, value) => (await ctx.remote.credentials.set(reference, value)).ok)
  ctx.effect(() => ctx.locale.register('employment.apply', { en, zh, ja, es, fr, de, ru, pt }), 'employment.apply: copy')
  ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
    name: 'plugins.detail.section', id: 'employment.apply', locale: 'employment.apply', order: -20,
    inject: () => ({ controller, hooks: { setup: controller.state } }),
  }, ApplySetup))
  if (bridge !== undefined) ctx.effect(() => bridge.onOpen((request) => { ctx.sidebarRight.openTab('browser', { params: { url: request.url, ...request.context === undefined ? {} : { owner: request.context } } }) }), 'employment.apply: visible browser')
  return async () => { await unmountApplyRemote() }
}

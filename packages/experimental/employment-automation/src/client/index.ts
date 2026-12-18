/** Apply automation settings and the Apply capabilities page. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar-right/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { ApplyAutomationSettings } from '../automation-settings.ts'
import { AutomationSection, type AutomationInjected } from './AutomationSection.tsx'
import { registerApplySetup } from './apply/register.ts'
import { en, zh, ja, es, fr, de, ru, pt, type AutomationLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.automation': AutomationLocaleKey }
}

export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.credentials', 'sidebarRight']

/**
 * Register the Apply automation policy page and the Apply capabilities section.
 * @param ctx - browser plugin services.
 * @returns the disposer that withdraws the Apply Remote.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  let unmountApplyRemote: (() => Promise<void>) | undefined
  try {
    unmountApplyRemote = await registerApplySetup(ctx)
  } catch (error: unknown) {
    // The settings page stays usable; the capabilities section reports its own state.
    ctx.logger.warn('employment-automation: Apply capabilities failed to mount', error)
  }
  ctx.effect(() => ctx.locale.register('employment.automation', { en, zh, ja, es, fr, de, ru, pt }), 'employment.automation: copy')
  const automation = ctx.configForms.get<ApplyAutomationSettings>('employment-automation')
  const injected = (): AutomationInjected => ({
    hooks: { automation },
    save: (field, value) => automation.set(field, value),
  })
  ctx.effect(() => ctx.configForms.whileServed(['employment-automation'], () => {
    return ctx.slots.inject('settings.general.group', () => ctx.slots.register({
      name: 'settings.general.group', id: 'employment-automation', order: 5,
      label: () => ctx.locale.bind('employment.automation')('automationNav'),
      locale: 'employment.automation', inject: injected,
    }, AutomationSection))
  }), 'employment.automation: preferences group')
  return async () => { await unmountApplyRemote?.() }
}

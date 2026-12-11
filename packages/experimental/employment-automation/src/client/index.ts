/** Apply automation settings registration. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type { ApplyAutomationSettings } from '../automation-settings.ts'
import { AutomationSection, type AutomationInjected } from './AutomationSection.tsx'
import { en, zh, type AutomationLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.automation': AutomationLocaleKey }
}

export const inject = ['slots', 'locale', 'configForms']

/**
 * Register the Apply automation policy page.
 * @param ctx - browser plugin services.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('employment.automation', { en, zh }), 'employment.automation: copy')
  const automation = ctx.configForms.get<ApplyAutomationSettings>('employment-automation')
  const injected = (): AutomationInjected => ({
    hooks: { automation },
    save: (field, value) => automation.set(field, value),
  })
  ctx.effect(() => ctx.configForms.whileServed(['employment-automation'], () => {
    return ctx.slots.inject('settings.section', () => ctx.slots.register({
      name: 'settings.section', id: 'employment-automation', order: 5,
      label: () => ctx.locale.bind('employment.automation')('automationNav'),
      locale: 'employment.automation', inject: injected,
    }, AutomationSection))
  }), 'employment.automation: settings section')
}

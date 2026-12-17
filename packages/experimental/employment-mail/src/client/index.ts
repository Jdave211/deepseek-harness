/** Mail provider settings page registration. @module */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { MailSettings } from '../mail-settings.ts'
import { MailSection, type MailInjected } from './MailSection.tsx'
import { en, zh, ja, es, fr, de, ru, pt, type MailLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.mail': MailLocaleKey }
}

export const inject = ['slots', 'locale', 'configForms', 'remote', 'remote.credentials']

/**
 * Register the Mail preferences group and credential status callbacks.
 * @param ctx - Browser plugin services.
 */
export function apply(ctx: Context): void {
  ctx.effect(() => ctx.locale.register('employment.mail', { en, zh, ja, es, fr, de, ru, pt }), 'employment.mail: copy')
  const mail = ctx.configForms.get<MailSettings>('employment-mail')
  const injected = (): MailInjected => ({
    hooks: { mail },
    save: (field, value) => mail.set(field, value),
    describeCredential: async (reference) => {
      const result = await ctx.remote.credentials.describe([reference])
      return result.ok ? result.value[reference]?.configured === true : undefined
    },
    saveCredential: async (reference, value) => (await ctx.remote.credentials.set(reference, value)).ok,
  })
  ctx.effect(() => ctx.configForms.whileServed(['employment-mail'], () => {
    return ctx.slots.inject('settings.general.group', () => ctx.slots.register({
      name: 'settings.general.group', id: 'employment-mail', order: 6,
      label: () => ctx.locale.bind('employment.mail')('mailNav'),
      locale: 'employment.mail', inject: injected,
    }, MailSection))
  }), 'employment.mail: preferences group')
}

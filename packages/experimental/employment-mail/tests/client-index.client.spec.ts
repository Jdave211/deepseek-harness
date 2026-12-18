// @vitest-environment jsdom
/** Browser plugin registration binds configForm writes and credential status/save callbacks. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { apply, inject } from '../src/client/index.ts'
import { en } from '../src/client/locales.ts'
import { DEFAULT_MAIL_SETTINGS } from '../src/mail-settings.ts'

describe('employment-mail client registration', () => {
  it('registers the preferences group and wires credential status/save callbacks', async () => {
    expect(inject).toContain('configForms')
    const ctx = new Context()
    const registerLocale = vi.fn(() => () => {})
    const set = vi.fn(async () => true)
    const describe = vi.fn(async () => ({ ok: true as const, value: { MY_KEY: { configured: true, writable: true } } }))
    const setCredential = vi.fn(async () => ({ ok: true as const, value: undefined }))
    let registered: {
      readonly slot: string
      readonly options: { readonly label: () => string; readonly inject: () => unknown }
      readonly component: unknown
    } | undefined
    ctx.provide('locale', { register: registerLocale, bind: () => (key: string) => key })
    ctx.provide('configForms', {
      get: () => ({ set }),
      whileServed: (_names: readonly string[], callback: () => unknown) => { callback(); return () => {} },
    })
    ctx.provide('slots', {
      inject: (_slot: string, callback: () => unknown) => callback(),
      register: (
        options: { readonly name: string; readonly id: string; readonly label: () => string; readonly inject: () => unknown },
        component: unknown,
      ) => {
        registered = { slot: options.name, options, component }
        return () => {}
      },
    })
    ctx.provide('remote', { credentials: { describe, set: setCredential } })
    apply(ctx)
    expect(registerLocale).toHaveBeenCalledWith('employment.mail', expect.objectContaining({ en }))
    expect(registered).toBeDefined()
    expect(registered?.slot).toBe('settings.general.group')
    expect(registered?.options.label()).toBe('mailNav')
    const injected = registered?.options.inject() as {
      readonly save: (field: keyof typeof DEFAULT_MAIL_SETTINGS, value: unknown) => Promise<boolean>
      readonly describeCredential: (reference: string) => Promise<boolean | undefined>
      readonly saveCredential: (reference: string, value: string) => Promise<boolean>
    }
    expect(await injected.save('provider', 'gmail')).toBe(true)
    expect(set).toHaveBeenCalledWith('provider', 'gmail')
    expect(await injected.describeCredential('MY_KEY')).toBe(true)
    expect(await injected.saveCredential('MY_KEY', 'secret')).toBe(true)
    expect(setCredential).toHaveBeenCalledWith('MY_KEY', 'secret')
    describe.mockResolvedValueOnce({ ok: false as const, error: { message: 'nope' } } as never)
    expect(await injected.describeCredential('MISSING')).toBeUndefined()
    setCredential.mockResolvedValueOnce({ ok: false as const, error: { message: 'nope' } } as never)
    expect(await injected.saveCredential('MY_KEY', 'secret')).toBe(false)
    await ctx.fiber.dispose()
  })
})

/** Interview capture: composer control plus the saved-recording library on the Plugins page. @module */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewDesktopBridge } from '../types.ts'
import { InterviewController } from './controller.ts'
import { InterviewRecorder } from './InterviewRecorder.tsx'
import { InterviewLibrary } from './InterviewLibrary.tsx'
import { en, zh, type InterviewLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.interview': InterviewLocaleKey }
}

export const inject = ['slots', 'locale']

/**
 * Register the capture control and its library.
 *
 * Capture needs the desktop bridge; without it the control renders nothing and the library stays
 * empty rather than offering a save that cannot complete.
 * @param ctx - Browser plugin services.
 */
export function apply(ctx: Context): void {
  const bridge = (globalThis as { dshDesktop?: { interview?: InterviewDesktopBridge } }).dshDesktop?.interview
  const controller = new InterviewController(bridge)
  ctx.effect(() => ctx.locale.register('employment.interview', { en, zh }), 'employment.interview: copy')
  ctx.effect(() => () => { controller.dispose() }, 'employment.interview: capture')
  const injectFace = () => ({ controller, hooks: { interview: controller.state } })
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock', id: 'employment-interview', order: 20, locale: 'employment.interview', inject: injectFace,
  }, InterviewRecorder))
  ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
    name: 'plugins.detail.section', id: 'employment-interview', locale: 'employment.interview', order: -19, inject: injectFace,
  }, InterviewLibrary))
}

/** Interview capture, the Interviewing practice room and the saved-recording library. @module */
import type { Context } from '@deepseek-ai/cordis'
import speechRemote from '@deepseek-ai/dsh-experimental-api-speech-to-text/remote'
import interviewRemote from '@deepseek-ai/dsh-employment-interview/remote'
import type {} from '@deepseek-ai/dsh-experimental-api-speech-to-text/remote'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-employment-notifications/remote'
import type { NotificationInput } from '@deepseek-ai/dsh-employment-notifications/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-plugin-manager/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-session-panel/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { InterviewContextView, InterviewDesktopBridge } from '../types.ts'
import { InterviewController, type InterviewContextSource, type InterviewSpeech, type StartPractice } from './controller.ts'
import { createInterviewNotifications } from './notifications.ts'
import { InterviewStudio } from './InterviewStudio.tsx'
import { InterviewRecorder } from './InterviewRecorder.tsx'
import { InterviewLibrary } from './InterviewLibrary.tsx'
import { PracticeRoom } from './PracticeRoom.tsx'
import { PracticeDock } from './PracticeDock.tsx'
import { PracticeSidebar } from './PracticeSidebar.tsx'
import { RealtimeSection, type RealtimeInjected } from './RealtimeSection.tsx'
import { en as realtimeEn, zh as realtimeZh, ja as realtimeJa, es as realtimeEs, fr as realtimeFr, de as realtimeDe, ru as realtimeRu, pt as realtimePt } from './realtime-locales.ts'
import type { InterviewRealtimeSettings } from '../realtime-settings.ts'
import { en, zh, ja, es, fr, de, ru, pt, type InterviewLocaleKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.interview': InterviewLocaleKey }
}

export const inject = ['slots', 'locale', 'configForms', 'remote', 'uiConversation', 'sessions']

/**
 * Register the practice room, capture controls, recording library and the speech Remote they call.
 *
 * Capture needs the desktop bridge; without it the controls render nothing and the library stays
 * empty rather than offering a save that cannot complete.
 * @param ctx - Browser plugin services.
 * @returns joined Remote and capture cleanup.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const bridge = (globalThis as { dshDesktop?: { interview?: InterviewDesktopBridge } }).dshDesktop?.interview
  const disposeRemote = await ctx.remote.$mount(speechRemote)
  const disposeInterviewRemote = await ctx.remote.$mount(interviewRemote)
  const interviewRemoteNamespace = ctx.get('remote.interview') as {
    context(): Promise<{ readonly ok: true; readonly value: InterviewContextView } | { readonly ok: false; readonly error: Error }>
  } | undefined
  if (interviewRemoteNamespace === undefined) throw new Error('employment-interview: context remote is unavailable')
  const contextSource: InterviewContextSource = {
    context: async () => {
      const result = await interviewRemoteNamespace.context()
      if (!result.ok) throw result.error
      return result.value
    },
  }
  const speech: InterviewSpeech = {
    catalog: async () => {
      const result = await ctx.remote.speech.catalog()
      if (!result.ok) throw result.error
      return result.value
    },
    prepare: async (providerId) => {
      const result = await ctx.remote.speech.prepare(providerId)
      if (!result.ok) throw result.error
    },
    transcribe: async (request, signal) => {
      const result = await ctx.remote.speech.transcribe(request, signal)
      if (!result.ok) throw result.error
      return result.value
    },
  }
  const startPractice: StartPractice = (prompt) => {
    ctx.get('uiWorkspace')?.startSession(undefined, { agentPreset: 'interviewing', prompt, whenDraftExists: 'append' })
  }
  const publishNotification = (input: NotificationInput): void => {
    const remote = ctx.get('remote.notifications') as typeof ctx.remote.notifications | undefined
    if (remote === undefined) return
    void remote.publish(input).then((result) => {
      if (!result.ok) ctx.logger.warn(`employment-interview: notification publish failed: ${result.error.message}`)
    }, (error: unknown) => {
      ctx.logger.warn(`employment-interview: notification publish failed: ${error instanceof Error ? error.message : String(error)}`)
    })
  }
  const notifications = createInterviewNotifications(publishNotification)
  const controller = new InterviewController(bridge, speech, startPractice, contextSource, notifications)
  ctx.effect(() => ctx.locale.register('employment.interview', { en, zh, ja, es, fr, de, ru, pt }), 'employment.interview: copy')
  ctx.effect(() => ctx.locale.register('employment.interview.realtime', {
    en: realtimeEn, zh: realtimeZh, ja: realtimeJa, es: realtimeEs, fr: realtimeFr, de: realtimeDe, ru: realtimeRu, pt: realtimePt,
  }), 'employment.interview.realtime: copy')
  const realtime = ctx.configForms.get<InterviewRealtimeSettings>('employment-interview-realtime')
  const realtimeInjected = (): RealtimeInjected => ({
    hooks: { realtime },
    save: (field, value) => realtime.set(field, value),
  })
  ctx.effect(() => ctx.configForms.whileServed(['employment-interview-realtime'], () => {
    return ctx.slots.inject('settings.general.group', () => ctx.slots.register({
      name: 'settings.general.group', id: 'employment-interview-realtime', order: 7,
      label: () => ctx.locale.bind('employment.interview.realtime')('realtimeNav'),
      locale: 'employment.interview.realtime', inject: realtimeInjected,
    }, RealtimeSection))
  }), 'employment.interview.realtime: preferences group')
  ctx.effect(() => () => { controller.dispose() }, 'employment.interview: capture')
  const injectFace = () => ({ controller, hooks: { interview: controller.state } })
  ctx.slots.inject('conversation.hero.home', () => ctx.slots.register({
    name: 'conversation.hero.home',
    select: ({ preset }: { readonly preset: string | undefined }) => preset === 'interviewing' ? { preset } : null,
    locale: 'employment.interview',
    inject: injectFace,
  }, PracticeRoom))
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock', id: 'employment-interview', order: 20, locale: 'employment.interview', inject: injectFace,
  }, InterviewRecorder))
  ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
    name: 'conversation.composer.dock', id: 'employment-interview-practice', order: 21, locale: 'employment.interview', inject: injectFace,
  }, PracticeDock))
  ctx.slots.inject('conversation.session.panel.section', () => ctx.slots.register({
    name: 'conversation.session.panel.section', id: 'employment-interview', order: -10,
    label: () => ctx.locale.bind('employment.interview')('practiceTitle'),
    locale: 'employment.interview', inject: injectFace,
  }, PracticeSidebar))
  ctx.slots.inject('plugins.detail.section', () => ctx.slots.register({
    name: 'plugins.detail.section', id: 'employment-interview', locale: 'employment.interview', order: -19, inject: injectFace,
  }, InterviewLibrary))
  // The studio replaces the chat tab for an Interviewing Session; its conversation
  // stays in the right-hand rail.
  ctx.slots.inject('conversation.view', () => ctx.slots.register({
    name: 'conversation.view', id: 'interview', order: -10,
    label: () => ctx.locale.bind('employment.interview')('studioTitle'),
    locale: 'employment.interview',
    inject: () => ({
      controller,
      hooks: { interview: controller.state },
    }),
  }, InterviewStudio))
  // Select the studio once per Interviewing Session instead of forcing it back
  // when the user later chooses Chat.
  const selectedStudios = new Set<string>()
  const selectStudio = (): void => {
    const list = ctx.sessions.list.getSnapshot()
    const main = list.ids.find(id => (list.byId[id]?.retainedBy.mainView ?? 0) > 0)
    if (main === undefined || selectedStudios.has(main)) return
    const preset: unknown = list.byId[main]?.projectionValues?.agentPreset
    if (preset !== 'interviewing') return
    selectedStudios.add(main)
    ctx.uiConversation.selectView(main, 'interview')
  }
  ctx.effect(() => ctx.sessions.list.subscribe(selectStudio), 'employment.interview: studio view selection')
  selectStudio()
  return async () => {
    controller.dispose()
    await disposeInterviewRemote()
    await disposeRemote()
  }
}

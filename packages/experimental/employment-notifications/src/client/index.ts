/** Browser notification inbox/toast, optional desktop OS delivery and deep-link navigation. @module */
import type { Context } from '@deepseek-ai/cordis'
import { RemoteStreamCarrierError } from '@deepseek-ai/dsh-api-gateway/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import notificationsRemote from '@deepseek-ai/dsh-employment-notifications/remote'
import type { EmploymentNotification, NotificationDeepLink, NotificationSnapshot } from '../types.ts'
import { en, notificationCopy, zh, ja, es, fr, de, ru, pt, type NotificationLocaleKey } from './locales.ts'
import { NotificationsToast, type NotificationsToastInjected } from './NotificationsToast.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.notifications': NotificationLocaleKey }
}

export const inject = ['slots', 'locale', 'remote', 'uiWorkspace']

/**
 * Mount the notification Remote and inbox/toast delivery, including optional desktop notifications.
 * @param ctx - Client plugin services.
 * @returns disposer withdrawing the stream, UI and Remote.
 */
export async function apply(ctx: Context): Promise<() => Promise<void>> {
  const unmountRemote = await ctx.remote.$mount(notificationsRemote)
  const notifications = ctx.get('remote.notifications') as typeof ctx.remote.notifications | undefined
  if (notifications === undefined) throw new Error('employment-notifications: notifications remote is unavailable')
  ctx.effect(() => ctx.locale.register('employment.notifications', { en, zh, ja, es, fr, de, ru, pt }), 'employment.notifications: dictionaries')
  const t = ctx.locale.bind('employment.notifications')
  const current = createSnapshotStore<EmploymentNotification | null>(null)
  const skipped = new Set<string>()
  const desktopShown = new Set<string>()
  let snapshot: readonly EmploymentNotification[] = []
  const desktopBridge = (globalThis as typeof globalThis & {
    dshDesktop?: {
      notifications?: {
        show(request: unknown): Promise<boolean>
        onClick(listener: (event: { readonly id: string; readonly deepLink: NotificationDeepLink }) => void): () => void
      }
    }
  }).dshDesktop?.notifications
  const stopDesktopOpen = desktopBridge?.onClick((event) => {
    acknowledge(event.id)
    openDeepLink(event.deepLink)
  })

  const copy = (notification: EmploymentNotification): { title: string; body: string } => {
    const keys = notificationCopy[notification.kind]
    return { title: t(keys.title), body: t(keys.body) }
  }
  const openDeepLink = (link: NotificationDeepLink): void => {
    if (link.sessionId !== undefined) ctx.uiWorkspace.openSession(link.sessionId as SessionId)
  }
  const acknowledge = (id: string): void => {
    skipped.add(id)
    current.set(snapshot.find(notification => notification.channels.includes('in-app') && !skipped.has(notification.id)) ?? null)
    void notifications.acknowledge(id).then((result) => {
      if (result.ok) return
      ctx.logger.warn(`employment-notifications: acknowledge failed: ${result.error.message}`)
    })
  }
  const open = (id: string): void => {
    const notification = snapshot.find(candidate => candidate.id === id)
    acknowledge(id)
    if (notification !== undefined) openDeepLink(notification.deepLink)
  }
  const publish = (): void => {
    current.set(snapshot.find(notification => notification.channels.includes('in-app') && !skipped.has(notification.id)) ?? null)
    for (const notification of snapshot) {
      if (!notification.channels.includes('desktop') || desktopShown.has(notification.id)) continue
      desktopShown.add(notification.id)
      const text = copy(notification)
      if (desktopBridge !== undefined) {
        void desktopBridge.show({
          id: notification.id, title: text.title, body: text.body, deepLink: notification.deepLink,
        }).catch((error: unknown) => {
          ctx.logger.warn('employment-notifications: desktop notification failed', error)
        })
        continue
      }
      const DesktopNotification = globalThis.Notification
      if (typeof DesktopNotification !== 'function' || DesktopNotification.permission !== 'granted') continue
      const shown = new DesktopNotification(text.title, { body: text.body })
      shown.onclick = () => {
        acknowledge(notification.id)
        openDeepLink(notification.deepLink)
      }
    }
  }

  const stream = ctx.remote.$stream<NotificationSnapshot>({
    name: 'Employment notifications',
    open: signal => notifications.watch(signal),
    ended: () => new RemoteStreamCarrierError('Employment notifications stream ended'),
    carrierFailed: () => undefined,
  })
  const following = (async () => {
    for await (const item of stream) {
      snapshot = item.value.notifications
      item.accept()
      publish()
    }
  })()

  const injected: NotificationsToastInjected = {
    hooks: { notifications: current },
    open,
    acknowledge,
    skip: (id) => {
      skipped.add(id)
      current.set(snapshot.find(notification => notification.channels.includes('in-app') && !skipped.has(notification.id)) ?? null)
    },
  }
  ctx.slots.inject('shell.overlay', () => ctx.slots.register({
    name: 'shell.overlay', id: 'employment-notifications', locale: 'employment.notifications', inject: () => injected,
  }, NotificationsToast))
  return async () => {
    stopDesktopOpen?.()
    await stream.dispose()
    await following.catch(() => undefined)
    await unmountRemote()
  }
}

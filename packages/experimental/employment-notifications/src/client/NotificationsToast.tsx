/** In-app toast showing one unacknowledged Career Harness notification at a time. @module */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Notification toast actions use the current notification identity. */
import type { ReactNode } from 'react'
import { IconWarningOutlineRegular, Toast } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { EmploymentNotification } from '../types.ts'
import { notificationCopy } from './locales.ts'

/** Dependencies injected into the notification toast entry. */
export interface NotificationsToastInjected {
  readonly hooks: { readonly notifications: HostObservable<EmploymentNotification | null> }
  /** Acknowledge and open the linked Session, when the notification has one. */
  readonly open: (id: string) => void
  /** Acknowledge one notification. */
  readonly acknowledge: (id: string) => void
  /** Hide one notification for this client session without acknowledging it yet. */
  readonly skip: (id: string) => void
}

/** Props of the `shell.overlay` notification toast. */
export type NotificationsToastProps = PropsRuntime<'shell.overlay'>
  & PropsLocale<'employment.notifications'>
  & InjectFace<NotificationsToastInjected>

/**
 * Render the first unacknowledged in-app notification with open and acknowledge actions.
 * @param props - notification hook, actions and locale seat.
 * @returns the toast, or null while the inbox is clear.
 */
export function NotificationsToast({ useNotifications, open, acknowledge, skip, t }: NotificationsToastProps): ReactNode {
  const notification = useNotifications(current => current)
  if (notification === null) return null
  const copy = notificationCopy[notification.kind]
  const canOpen = notification.deepLink.sessionId !== undefined
  const actions = [
    ...canOpen ? [{ label: t('open'), onClick: () => { open(notification.id) } }] : [],
    { label: t('acknowledge'), onClick: () => { acknowledge(notification.id) } },
  ]
  return <Toast
    key={notification.id}
    text={`${t(copy.title)} ${t(copy.body)}`}
    {...notification.severity === 'info' ? {} : { icon: <IconWarningOutlineRegular /> }}
    holdMs={canOpen ? 12_000 : 8_000}
    actions={actions}
    onDone={() => { skip(notification.id) }}
  />
}

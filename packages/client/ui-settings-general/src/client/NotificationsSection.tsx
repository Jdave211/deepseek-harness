/** Notifications page: permission choices and notification-related preferences. */
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './GeneralSection.module.css'

/** Composed props: the section owner share, the notifications seat, and shell copy. */
export type NotificationsSectionProps =
  PropsRuntime<'settings.section'>
  & PropsRenderSlots<'settings.general.group.notifications.item'>
  & PropsLocale<'settings'>

/**
 * Render the Notifications preferences.
 * @param props - the authorized item renderer and shell copy.
 * @returns the Notifications page.
 */
export function NotificationsSection({ renderSlot, t }: NotificationsSectionProps) {
  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('notifications.nav')}</h2>
      <p className={css.intro}>{t('notifications.intro')}</p>
      <div className={css.card}>{renderSlot('settings.general.group.notifications.item', {})}</div>
    </div>
  )
}

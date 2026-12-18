/** Appearance page: the theme and font preferences owned by the theme plugin. */
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './GeneralSection.module.css'

/** Composed props: the section owner share, the appearance seat, and shell copy. */
export type AppearanceSectionProps =
  PropsRuntime<'settings.section'>
  & PropsRenderSlots<'settings.appearance.item'>
  & PropsLocale<'settings'>

/**
 * Render the Appearance preferences.
 * @param props - the authorized item renderer and shell copy.
 * @returns the Appearance page.
 */
export function AppearanceSection({ renderSlot, t }: AppearanceSectionProps) {
  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('appearance.nav')}</h2>
      <p className={css.intro}>{t('appearance.intro')}</p>
      <div className={css.card}>{renderSlot('settings.appearance.item', {})}</div>
    </div>
  )
}

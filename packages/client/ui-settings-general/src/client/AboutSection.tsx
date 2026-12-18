/** About page: build identity and the release/update controls. */
import type { PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './GeneralSection.module.css'

/** Composed props: the section owner share, the update seat, and shell copy. */
export type AboutSectionProps =
  PropsRuntime<'settings.section'>
  & PropsRenderSlots<'settings.general.group.updates.item'>
  & PropsLocale<'settings'>

/**
 * Render the build identity and update controls.
 * @param props - the authorized update renderer and shell copy.
 * @returns the About page.
 */
export function AboutSection({ renderSlot, t }: AboutSectionProps) {
  const version = process.env.DSH_CLIENT_VERSION
  const commit = process.env.DSH_CLIENT_COMMIT_HASH
  const build = process.env.DSH_CLIENT_BUILD_PROFILE
  const absent = t('about.unavailable')
  const rows: readonly { label: string; value: string }[] = [
    { label: t('about.version'), value: version ?? absent },
    { label: t('about.commit'), value: commit ?? absent },
    { label: t('about.build'), value: build ?? absent },
  ]
  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('about.nav')}</h2>
      <p className={css.intro}>{t('about.intro')}</p>
      <div className={css.card}>
        <dl className={css.aboutList}>
          {rows.map(row => (
            <div key={row.label} className={css.aboutRow}>
              <dt className={css.aboutLabel}>{row.label}</dt>
              <dd className={css.aboutValue}>{row.value}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className={css.card}>{renderSlot('settings.general.group.updates.item', {})}</div>
    </div>
  )
}

/** Browser page: link handling, the current page origin, and Remote connection settings. */
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './GeneralSection.module.css'

/** Injected navigation to the existing Remote connection page. */
export interface BrowserSectionInjected {
  /** Open the Remote connection settings section. */
  openRemoteConnection: () => void
}

/** Composed props: the section owner share, navigation, and shell copy. */
export type BrowserSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings'>
  & InjectFace<BrowserSectionInjected>

/**
 * Render the Browser preferences.
 * @param props - the Remote connection navigation and shell copy.
 * @returns the Browser page.
 */
export function BrowserSection({ openRemoteConnection, t }: BrowserSectionProps) {
  const origin = typeof location === 'undefined' ? undefined : location.origin
  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('browser.nav')}</h2>
      <p className={css.intro}>{t('browser.intro')}</p>
      <div className={css.card}>
        <div className={css.pageRow}>
          <span className={css.pageRowCopy}>
            <span className={css.pageRowTitle}>{t('browser.origin')}</span>
            <span className={css.pageRowDetail}>{origin ?? t('browser.originUnavailable')}</span>
          </span>
        </div>
        <div className={css.pageRow}>
          <button type="button" className={css.pageAction} onClick={openRemoteConnection}>
            {t('browser.remoteConnection')}
          </button>
        </div>
      </div>
    </div>
  )
}

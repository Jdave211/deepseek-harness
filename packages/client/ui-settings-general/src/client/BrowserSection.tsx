/**
 * Browser settings page: installed-browser bookmark import, extension entry,
 * the link-opening preference, and the Advanced disclosure.
 */
import { useCallback, useEffect, useId, useState } from 'react'
import type { ObservableSnapshot } from '@deepseek-ai/dsh-client-store'
import {
  Button, IconChevronDownOutlineRegular, IconGlobeOutlineRegular, IconPlusOutlineRegular, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {
  DesktopBookmarkImportBridge, DesktopBookmarkSource, DesktopImportedBookmark,
} from '../types.ts'
import type { en } from './locales.ts'
import css from './BrowserSection.module.css'

/**
 * Persisted Chat link destination this page toggles. The Host schema accepts
 * exactly these two values; `sidebar` is the in-app browser.
 */
export type BrowserLinkOpening = 'sidebar' | 'new-tab'

/** Which browser rows the page could read, and why it could not when it failed. */
type SourcesState =
  | { readonly status: 'loading' }
  | { readonly status: 'unavailable' }
  | { readonly status: 'failed' }
  | { readonly status: 'ready'; readonly sources: readonly DesktopBookmarkSource[] }

/** One source's import progress and last outcome. */
type ImportState =
  | { readonly status: 'idle' }
  | { readonly status: 'importing' }
  | { readonly status: 'done'; readonly added: number }
  | { readonly status: 'none' }
  | { readonly status: 'failed' }

/** Injected page dependencies and behavior. */
export interface BrowserSectionInjected {
  /** Open the Remote connection settings section. */
  openRemoteConnection: () => void
  /** Open the Chrome Web Store in the in-app browser, or a new tab when it has no home. */
  openExtensionStore: () => void
  /** Open one destination under the saved link-opening preference. */
  openUrl: (url: string) => void
  /** Persist the in-app-browser preference for ordinary links. */
  setOpenLinksInEmployment: (enabled: boolean) => void
  /** Desktop-only bookmark import; absent in the Web client. */
  readonly bookmarks?: DesktopBookmarkImportBridge
  hooks: {
    /** Saved destination for ordinary Chat links, bound as useLinkOpening. */
    linkOpening: ObservableSnapshot<BrowserLinkOpening>
    /** Whether the right Sidebar can hold a browser tab, bound as useBrowserAvailable. */
    browserAvailable: ObservableSnapshot<boolean>
  }
}

/** Composed props: the section owner share, behavior, and shell copy. */
export type BrowserSectionProps =
  PropsRuntime<'settings.section'>
  & PropsLocale<'settings'>
  & InjectFace<BrowserSectionInjected>

/** The installed browser's native application logo, with a neutral globe while unavailable. */
function browserMark(source: DesktopBookmarkSource) {
  return <span className={css.mark} aria-hidden>{source.icon === undefined
    ? <IconGlobeOutlineRegular size={16} /> : <img src={source.icon} alt="" width={18} height={18} />}</span>
}

/** Source name plus its profile, matching how the browser labels itself. */
function sourceLabel(source: DesktopBookmarkSource): string {
  return source.profile === undefined ? source.browser : `${source.browser} ${source.profile}`
}

/** One browser profile row: mark, self-given name, readable count, and its Import action. */
function SourceRow({ source, state, t, onImport, onPasswords }: {
  readonly source: DesktopBookmarkSource
  readonly state: ImportState
  readonly t: (key: keyof typeof en) => string
  readonly onImport: (source: DesktopBookmarkSource) => void
  readonly onPasswords?: (source: DesktopBookmarkSource) => void
}) {
  const unavailable = source.unavailable
  const empty = unavailable === undefined && source.count === 0
  const run = useCallback(() => { onImport(source) }, [onImport, source])
  const passwords = useCallback(() => { onPasswords?.(source) }, [onPasswords, source])
  let detail = t('browser.import.count').replace('{count}', String(source.count))
  if (unavailable === 'permission') detail = t('browser.import.permission')
  else if (unavailable === 'read') detail = t('browser.import.unreadable')
  else if (empty) detail = t('browser.import.none')
  return (
    <div className={css.sourceRow}>
      {browserMark(source)}
      <span className={css.sourceCopy}>
        <span className={css.sourceHeading}>
          <span className={css.sourceName}>{source.browser}</span>
          {source.profile === undefined ? null : <span className={css.profileTag}>{source.profile}</span>}
        </span>
        <span className={css.sourceDetail} aria-live="polite">
          {detail}
          {state.status === 'done'
            ? ` · ${t('browser.import.result').replace('{browser}', sourceLabel(source)).replace('{count}', String(state.added))}`
            : null}
          {state.status === 'none' ? ` · ${t('browser.import.noNew')}` : null}
          {state.status === 'failed' ? ` · ${t('browser.import.error')}` : null}
        </span>
      </span>
      {source.passwords === true && onPasswords !== undefined && <Button variant="outline" size="sm"
        disabled={state.status === 'importing'} onClick={passwords}>{t('browser.passwords.action')}</Button>}
      <Button
        variant="outline"
        size="sm"
        disabled={unavailable !== undefined || empty || state.status === 'importing'}
        onClick={run}
      >
        {state.status === 'importing' ? t('browser.import.importing') : t('browser.import.action')}
      </Button>
    </div>
  )
}

/** One stored bookmark, opened under the saved link preference. */
function ImportedBookmarkRow({ bookmark, onOpen }: {
  readonly bookmark: DesktopImportedBookmark
  readonly onOpen: (url: string) => void
}) {
  const open = useCallback(() => { onOpen(bookmark.url) }, [bookmark.url, onOpen])
  return (
    <li>
      <button
        type="button"
        className={css.bookmarkRow}
        title={bookmark.url}
        onClick={open}
      >
        <IconGlobeOutlineRegular size={14} className={css.bookmarkIcon} />
        <span className={css.bookmarkTitle}>{bookmark.title}</span>
        <span className={css.bookmarkOrigin}>{bookmark.browser}</span>
      </button>
    </li>
  )
}

/**
 * Render the Browser preferences.
 * @param props - bookmark import, link opening, Advanced navigation, and shell copy.
 * @returns the Browser page.
 */
export function BrowserSection({
  bookmarks, useLinkOpening, useBrowserAvailable, setOpenLinksInEmployment,
  openExtensionStore, openUrl, openRemoteConnection, t,
}: BrowserSectionProps) {
  const linkOpening = useLinkOpening(value => value)
  const browserAvailable = useBrowserAvailable(value => value)
  const headingId = useId()
  const [sources, setSources] = useState<SourcesState>({ status: 'loading' })
  const [imports, setImports] = useState<Readonly<Record<string, ImportState>>>({})
  const [imported, setImported] = useState<readonly DesktopImportedBookmark[]>([])
  const [importedOpen, setImportedOpen] = useState(false)
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [passwordStatus, setPasswordStatus] = useState('')
  const [passwordBusy, setPasswordBusy] = useState(false)

  const loadSources = useCallback((bridge: DesktopBookmarkImportBridge): void => {
    setSources({ status: 'loading' })
    void bridge.sources().then(
      (entries) => { setSources({ status: 'ready', sources: entries }) },
      () => { setSources({ status: 'failed' }) },
    )
  }, [])

  useEffect(() => {
    if (bookmarks === undefined) {
      setSources({ status: 'unavailable' })
      return
    }
    loadSources(bookmarks)
    void bookmarks.imported().then(setImported, () => {
      // A damaged store is reported when the user imports again; the page keeps working.
    })
  }, [bookmarks, loadSources])

  const runImport = useCallback((source: DesktopBookmarkSource): void => {
    if (bookmarks === undefined) return
    setImports(current => ({ ...current, [source.id]: { status: 'importing' } }))
    void bookmarks.importSource(source.id).then(
      (result) => {
        setImports(current => ({
          ...current,
          [source.id]: result.added > 0
            ? { status: 'done', added: result.added }
            : { status: 'none' },
        }))
        return bookmarks.imported().then(setImported, () => {
          // The successful import is already reported; the list refreshes on the next visit.
        })
      },
      () => { setImports(current => ({ ...current, [source.id]: { status: 'failed' } })) },
    )
  }, [bookmarks])

  const importPasswords = useCallback((source?: DesktopBookmarkSource): void => {
    const bridge = bookmarks
    if (bridge === undefined) return
    const readProfile = bridge.importPasswords?.bind(bridge)
    const readFile = bridge.importPasswordFile?.bind(bridge)
    let run: (() => ReturnType<NonNullable<typeof readFile>>) | undefined
    if (source === undefined) {
      if (readFile !== undefined) run = () => readFile()
    } else if (readProfile !== undefined) {
      run = () => readProfile(source.id)
    }
    if (run === undefined || passwordBusy) return
    setPasswordBusy(true)
    setPasswordStatus(t('browser.passwords.importing'))
    void run().then((result) => {
      setPasswordStatus(result === undefined ? '' : t('browser.passwords.result').replace('{count}', String(result.added)).replace('{skipped}', String(result.skipped)))
    }, () => { setPasswordStatus(t('browser.passwords.error')) }).finally(() => { setPasswordBusy(false) })
  }, [bookmarks, passwordBusy, t])

  const importPasswordFile = useCallback(() => { importPasswords() }, [importPasswords])

  const retrySources = useCallback((): void => {
    if (bookmarks !== undefined) loadSources(bookmarks)
  }, [bookmarks, loadSources])
  const toggleImported = useCallback((): void => { setImportedOpen(value => !value) }, [])
  const toggleAdvanced = useCallback((): void => { setAdvancedOpen(value => !value) }, [])
  const changeOpenLinks = useCallback((next: boolean): void => { setOpenLinksInEmployment(next) }, [setOpenLinksInEmployment])
  const origin = typeof location === 'undefined' ? undefined : location.origin
  const visibleImports = imported.length

  return (
    <div className={css.section}>
      <h2 className={css.title}>{t('browser.nav')}</h2>

      <section className={css.group} aria-labelledby={`${headingId}-import`}>
        <h3 id={`${headingId}-import`} className={css.groupTitle}>{t('browser.import.title')}</h3>
        <div className={css.card}>
          {sources.status === 'loading' ? <p className={css.rowNote}>{t('browser.import.loading')}</p> : null}
          {sources.status === 'unavailable' ? <p className={css.rowNote}>{t('browser.import.unavailable')}</p> : null}
          {sources.status === 'failed'
            ? (
              <div className={css.row}>
                <p className={css.rowNote} role="alert">{t('browser.import.failed')}</p>
                <Button variant="outline" size="sm" onClick={retrySources}>
                  {t('browser.import.retry')}
                </Button>
              </div>
            )
            : null}
          {sources.status === 'ready' && sources.sources.length === 0
            ? <p className={css.rowNote}>{t('browser.import.empty')}</p>
            : null}
          {sources.status === 'ready'
            ? sources.sources.map(source => (
              <SourceRow
                key={source.id}
                source={source}
                state={imports[source.id] ?? { status: 'idle' }}
                t={t}
                onImport={runImport} {...bookmarks?.importPasswords === undefined ? {} : { onPasswords: importPasswords }}
              />
            ))
            : null}
        </div>
        {visibleImports > 0 && (
          <div className={css.card}>
            <button
              type="button"
              className={css.disclosureRow}
              aria-expanded={importedOpen}
              onClick={toggleImported}
            >
              <span>{t('browser.import.stored').replace('{count}', String(imported.length))}</span>
              <IconChevronDownOutlineRegular
                size={14}
                className={importedOpen ? css.chevronOpen : undefined}
              />
            </button>
            {importedOpen
              ? (
                <ul className={css.bookmarkList}>
                  {imported.slice(0, 200).map(bookmark => (
                    <ImportedBookmarkRow key={bookmark.url} bookmark={bookmark} onOpen={openUrl} />
                  ))}
                </ul>
              )
              : null}
            {importedOpen && imported.length > 200
              ? <p className={css.bookmarkMore}>{t('browser.import.more')}</p>
              : null}
          </div>
        )}
      </section>

      {bookmarks?.importPasswordFile !== undefined && <section className={css.group}>
        <h3 className={css.groupTitle}>{t('browser.passwords.title')}</h3>
        <div className={css.card}><div className={css.row}>
          <span className={css.rowCopy}><span className={css.rowTitle}>{t('browser.passwords.csv')}</span>
            <span className={css.rowDescription}>{t('browser.passwords.help')}</span></span>
          <Button variant="outline" size="sm" disabled={passwordBusy} onClick={importPasswordFile}>{t('browser.import.action')}</Button>
        </div></div>
        {passwordStatus !== '' && <p className={css.groupNote} role="status">{passwordStatus}</p>}
      </section>}

      <section className={css.group} aria-labelledby={`${headingId}-extensions`}>
        <h3 id={`${headingId}-extensions`} className={css.groupTitle}>{t('browser.extensions.title')}</h3>
        <div className={css.card}>
          <div className={css.row}>
            <span className={css.rowCopy}>
              <span className={css.rowTitle}>{t('browser.extensions.add')}</span>
              <span className={css.rowDescription}>{t('browser.extensions.description')}</span>
            </span>
            <Button
              variant="outline"
              size="sm"
              icon={<IconPlusOutlineRegular size={12} />}
              onClick={openExtensionStore}
            >
              {t('browser.extensions.action')}
            </Button>
          </div>
        </div>
        <p className={css.groupNote}>{t('browser.extensions.note')}</p>
        <p className={css.groupNote}>{t('browser.extensions.unavailable')}</p>
      </section>

      <section className={css.group} aria-label={t('browser.openLinks.title')}>
        <div className={css.card}>
          <div className={css.row}>
            <span className={css.rowCopy}>
              <span className={css.rowTitle}>{t('browser.openLinks.title')}</span>
              <span className={css.rowDescription}>{t('browser.openLinks.description')}</span>
            </span>
            <Switch
              checked={browserAvailable && linkOpening === 'sidebar'}
              disabled={!browserAvailable}
              label={t('browser.openLinks.title')}
              onChange={changeOpenLinks}
            />
          </div>
        </div>
        {browserAvailable ? null : <p className={css.groupNote}>{t('browser.openLinks.unavailable')}</p>}
      </section>

      <section className={css.group} aria-label={t('browser.advanced.title')}>
        <div className={css.card}>
          <button
            type="button"
            className={css.disclosureRow}
            aria-expanded={advancedOpen}
            onClick={toggleAdvanced}
          >
            <span>{t('browser.advanced.title')}</span>
            <IconChevronDownOutlineRegular size={14} className={advancedOpen ? css.chevronOpen : undefined} />
          </button>
          {advancedOpen
            ? (
              <>
                <div className={css.row}>
                  <span className={css.rowCopy}>
                    <span className={css.rowTitle}>{t('browser.advanced.remote')}</span>
                  </span>
                  <Button variant="outline" size="sm" onClick={openRemoteConnection}>
                    {t('browser.remoteConnection')}
                  </Button>
                </div>
                <div className={css.advancedRow}>
                  <span className={css.rowTitle}>{t('browser.origin')}</span>
                  <span className={css.rowDescription}>{origin ?? t('browser.originUnavailable')}</span>
                </div>
                <div className={css.advancedRow}>
                  <span className={css.rowTitle}>{t('browser.advanced.permissions')}</span>
                  <span className={css.rowDescription}>{t('browser.advanced.permissionsValue')}</span>
                </div>
                <div className={css.advancedRow}>
                  <span className={css.rowTitle}>{t('browser.advanced.data')}</span>
                  <span className={css.rowDescription}>{t('browser.advanced.dataValue')}</span>
                </div>
                <div className={css.advancedRow}>
                  <span className={css.rowTitle}>{t('browser.advanced.cookies')}</span>
                  <span className={css.rowDescription}>{t('browser.advanced.cookiesValue')}</span>
                </div>
              </>
            )
            : null}
        </div>
      </section>
    </div>
  )
}

/** One searchable catalogue for integrations, custom servers and installed plugins. */
import { useCallback, useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import { Button, Input, IconPlusOutlineRegular, IconRefreshOutlineRegular, IconSettingsOutlineRegular, IconChevronDownOutlineRegular, Menu, MenuItemButton } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRenderSlots, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ConnectorsFace } from './connectors-store.ts'
import type { CustomServersFace } from './custom-servers-store.ts'
import type { CustomServersView } from './CustomServersSection.tsx'
import { CONNECTORS, type ConnectorId } from './connectors.ts'
import { integrationPresets, type IntegrationPreset } from './integration-presets.ts'
import { INTEGRATION_ARTWORK, type IntegrationId } from './integration-artwork.ts'
import { ConnectorLogo } from './ConnectorLogo.tsx'
import css from './ConnectorsTab.module.css'

type UseCase = 'documents' | 'outreach' | 'research' | 'scheduling' | 'custom'

const USE_CASES: Readonly<Record<ConnectorId | IntegrationPreset, UseCase>> = {
  'google-workspace': 'documents', 'microsoft-365': 'documents', notion: 'documents',
  'tencent-docs': 'documents', linear: 'documents',
  apollo: 'outreach', hunter: 'outreach', agentmail: 'outreach', gmail: 'outreach', linkedin: 'outreach',
  firecrawl: 'research', perplexity: 'research', github: 'research',
  'google-calendar': 'scheduling', calendly: 'scheduling', 'tencent-meeting': 'scheduling',
}
const HIDDEN_PACKAGES = new Set(['@deepseek-ai/dsh-employment-apply', '@deepseek-ai/dsh-employment-resume', '@deepseek-ai/dsh-feishu', '@deepseek-ai/dsh-wecom', '@deepseek-ai/dsh-dingtalk'])
const USE_CASE_ORDER: readonly UseCase[] = ['documents', 'outreach', 'research', 'scheduling', 'custom']

/** Actions receive the catalogue's current server navigation. */
export interface ConnectorsActionOwnerProps {
  readonly setView: (view: CustomServersView) => void
}

/** Guided setup owns only service selection, installation and navigation. */
export interface IntegrationConnectionOwnerProps extends ConnectorsActionOwnerProps {
  readonly integration: IntegrationId
  readonly install: PropsRuntime<'plugins.catalogue'>['install']
  readonly openPackage: PropsRuntime<'plugins.catalogue'>['openPackage']
}

/** Catalogue state and credential-backed server state share the existing Host controllers. */
export type ConnectorsTabProps = PropsRuntime<'plugins.catalogue'> & PropsRenderSlots<'connectors.actions' | 'connectors.custom' | 'connectors.linkedin' | 'connectors.integration'>
  & PropsLocale<'connectors'> & InjectFace<ConnectorsFace & {
    readonly hooks: CustomServersFace['hooks']
    readonly ensureCustom: () => void
    readonly retryCustom: () => void
  }>

interface CatalogueItem {
  readonly useCase: UseCase
  readonly id: string
  readonly title: string
  readonly description: string
  readonly icon?: string
  readonly installed: boolean
  readonly disabled?: boolean
  readonly action: () => void
}

/**
 * Render the primary Plugins catalogue, keeping technical settings on detail pages.
 * @param props - installation, navigation, locale and Host-backed integration state.
 * @returns searchable integration rows or a selected connection editor.
 */
export function ConnectorsTab(props: ConnectorsTabProps): ReactNode {
  const { t, page, openPage, closePage, ensure, ensureCustom } = props
  const state = props.useConnectors(snapshot => snapshot)
  const custom = props.useCustomServers(snapshot => snapshot)
  const [query, setQuery] = useState('')
  const [adding, setAdding] = useState(false)
  useEffect(() => { ensure(); ensureCustom() }, [ensure, ensureCustom])
  const setView = useCallback((view: CustomServersView): void => {
    if (view.kind === 'list') closePage()
    else if (view.kind === 'new') openPage(view.preset === undefined ? 'new' : `new:${view.preset}`)
    else openPage(`server:${view.id}`)
  }, [closePage, openPage])
  const changeQuery = useCallback((event: ChangeEvent<HTMLInputElement>): void => { setQuery(event.target.value) }, [])
  const dismissAdd = useCallback((): void => { setAdding(false) }, [])
  const toggleAdd = useCallback((): void => { setAdding(value => !value) }, [])
  const addPackage = useCallback((): void => { setAdding(false); props.addPlugin() }, [props.addPlugin])
  const addServer = useCallback((): void => { setAdding(false); setView({ kind: 'new' }) }, [setView])
  const retry = useCallback((): void => { props.retry(); props.retryCustom() }, [props.retry, props.retryCustom])
  const refresh = useCallback((): void => { props.refresh(); retry() }, [props.refresh, retry])
  const integration: IntegrationId | undefined = [...integrationPresets, ...CONNECTORS.map(item => item.id)]
    .find(id => page === `integration:${id}` || page === `new:${id}` || page === id)
  if (integration !== undefined) return <section className={`${css.detail} ${css.integrationDetail}`} data-connectors>
    <Button variant="ghost" size="sm" onClick={closePage}>{t('catalogue.back')}</Button>
    {props.renderSlot('connectors.integration', { integration, setView, install: props.install, openPackage: props.openPackage })}
  </section>
  if (page !== undefined) {
    let view: CustomServersView = { kind: 'new' }
    if (page.startsWith('server:')) view = { kind: 'server', id: page.slice(7) }
    return <section className={css.detail} data-connectors>
      <Button variant="ghost" size="sm" onClick={closePage}>{t('catalogue.back')}</Button>
      {props.renderSlot('connectors.custom', { view, setView })}
    </section>
  }
  const official: CatalogueItem[] = CONNECTORS.map((connector) => {
    const title = t(`${connector.id}.title`)
    const status = state.connectors[connector.packageName]
    const installed = status === 'installed' || status === 'enabled'
    return {
      id: connector.id, useCase: USE_CASES[connector.id], title, description: t(`${connector.id}.description`), icon: INTEGRATION_ARTWORK[connector.id], installed,
      disabled: state.busy.includes(connector.packageName) || (!installed && (status !== 'missing' || props.version === undefined)),
      action: () => { openPage(`integration:${connector.id}`) },
    }
  })
  const integrations: CatalogueItem[] = integrationPresets.map((id) => {
    const server = custom.servers.find(server => server.name === id)
    return {
      id, useCase: USE_CASES[id], title: t(`${id}.title`), description: t(`${id}.description`),
      icon: INTEGRATION_ARTWORK[id],
      installed: server !== undefined, disabled: custom.status !== 'ready',
      action: () => { openPage(`integration:${id}`) },
    }
  })
  const otherServers: CatalogueItem[] = custom.servers
    .filter(server => !integrationPresets.some(id => id === server.name))
    .map((server) => {
      let descriptionKey: 'catalogue.enabled' | 'catalogue.failed' | 'catalogue.disabled' = 'catalogue.disabled'
      if (server.state === 'on') descriptionKey = 'catalogue.enabled'
      else if (server.state === 'failed') descriptionKey = 'catalogue.failed'
      return {
        id: `server:${server.id}`, useCase: 'custom', title: server.name,
        description: t(descriptionKey),
        installed: true, action: () => { setView({ kind: 'server', id: server.id }) },
      }
    })
  const external: CatalogueItem[] = props.installed
    .filter(pkg => !HIDDEN_PACKAGES.has(pkg.name) && !CONNECTORS.some(connector => connector.packageName === pkg.name)).map(pkg => ({
      id: pkg.name, useCase: 'custom', title: pkg.title, description: t('catalogue.plugin'), installed: true,
      action: () => { props.openPackage(pkg.name) },
    }))
  const catalogue = [...integrations, ...official, ...otherServers, ...external]
  const installed = [...official, ...integrations, ...otherServers, ...external].filter(item => item.installed)
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const matches = (item: CatalogueItem): boolean => `${item.title} ${item.description}`.toLocaleLowerCase().includes(normalizedQuery)
  const row = (item: CatalogueItem): ReactNode => <li key={item.id} className={css.row} data-connector={item.id}>
    <ConnectorLogo id={item.id} src={item.icon} />
    <div className={css.main}><button type="button" className={css.title} onClick={item.action} disabled={item.disabled}>{item.title}</button><span className={css.description}>{item.description}</span></div>
    <Button variant="ghost" size="sm" className={css.rowAction} disabled={item.disabled}
      aria-label={t(item.installed ? 'openTitle' : 'catalogue.connectTitle', { name: item.title })} onClick={item.action}
      icon={item.installed ? <IconSettingsOutlineRegular size={16} /> : <IconPlusOutlineRegular size={18} />} />
  </li>
  const group = (key: UseCase): ReactNode => {
    const shown = catalogue.filter(item => item.useCase === key && matches(item))
    if (shown.length === 0) return null
    return <section key={key} className={css.group} aria-labelledby={`catalogue-${key}`}>
      <h2 id={`catalogue-${key}`}>{t(`catalogue.${key}`)}</h2>
      <ul className={css.list}>{shown.map(row)}</ul>
    </section>
  }
  return <section className={css.catalogue} data-connectors data-plugin-catalogue>
    <aside className={css.sidebar}>
      <h2>{t('catalogue.installed')}</h2>
      {installed.length === 0 ? <p className={css.empty}>{t('catalogue.noneInstalled')}</p> : <nav aria-label={t('catalogue.installed')}>
        {installed.filter(matches).map(item => <button key={item.id} type="button" onClick={item.action} className={css.sidebarItem}>
          <ConnectorLogo id={item.id} src={item.icon} compact /><span>{item.title}</span>
        </button>)}
      </nav>}
    </aside>
    <div className={css.content}>
      <header className={css.header}>
        <div className={css.heading}><h1>{t('catalogue.title')}</h1><p>{t('catalogue.intro')}</p></div>
        <div className={css.toolbar}>
          <Input type="search" value={query} onChange={changeQuery} placeholder={t('catalogue.search')} aria-label={t('catalogue.search')} className={css.search ?? ''} />
          <Button variant="ghost" size="sm" aria-label={t('catalogue.refresh')} disabled={props.refreshing} onClick={refresh} icon={<IconRefreshOutlineRegular size={16} />} />
          <Button variant="ghost" size="sm" aria-label={t('catalogue.advanced')} onClick={props.openAdvanced} icon={<IconSettingsOutlineRegular size={16} />} />
          <Menu open={adding} onClose={dismissAdd} align="end" portal autoFocus anchor={
            <Button variant="primary" size="sm" aria-haspopup="menu" aria-expanded={adding} onClick={toggleAdd}>
              {t('catalogue.add')}<IconChevronDownOutlineRegular size={12} />
            </Button>
          }>
            <MenuItemButton onSelect={addPackage}>{t('catalogue.addPlugin')}</MenuItemButton>
            <MenuItemButton onSelect={addServer}>{t('custom.add')}</MenuItemButton>
          </Menu>
        </div>
      </header>
      {state.status === 'error' || custom.status === 'error' ? <p className={css.notice} role="alert">{t('loadFailed')}<Button variant="ghost" size="sm" onClick={retry}>{t('retry')}</Button></p> : null}
      {state.status === 'loading' || custom.status === 'loading' ? <p role="status" className={css.empty}>{t('catalogue.loading')}</p> : null}
      {USE_CASE_ORDER.map(group)}
      {normalizedQuery !== '' && !catalogue.some(matches) ? <p role="status" className={css.empty}>{t('catalogue.noResults')}</p> : null}
    </div>
  </section>
}

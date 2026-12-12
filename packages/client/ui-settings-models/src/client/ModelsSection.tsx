/**
 * Models settings page: which catalog models the model picker offers.
 *
 * The page lists one collapsible group per connected provider and a switch per
 * catalog model. Several models of one provider may stay enabled; selecting a
 * model in the composer still sets exactly one model for the next prompt.
 * The enabled ids are stored by `@deepseek-ai/dsh-util-model-visibility`, so
 * the provider catalogs and request routing stay untouched. Search filters
 * model names, ids, and descriptions across every group. An absent or empty
 * selection means every model is enabled, so the last enabled model cannot be
 * turned off.
 */
import { useCallback, useId, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import {
  IconChevronDownOutlineRegular, IconChevronRightOutlineRegular, Switch,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelProviderGroup } from '@deepseek-ai/dsh-api-settings-controller/types'
import type { ModelVisibilitySource } from '@deepseek-ai/dsh-util-model-visibility'
import { enabledModelIds, modelEnabled } from '@deepseek-ai/dsh-util-model-visibility'
import { TextSearchIndex } from '@deepseek-ai/dsh-util-text-search'
import type { ModelsSettingsStore, ProviderRow } from './store.ts'
import { providerUsable } from './store.ts'
import type { en } from './locales.ts'
import styles from './ModelsSection.module.css'

/** Injected dependencies of {@link ModelsSection}. */
export interface ModelsSectionInjected {
  /** The shared page store (loaded on mount, refreshed on pushed invalidations). */
  controller: ModelsSettingsStore
  hooks: {
    /** Page snapshot bound by the UI renderer as useSnapshot. */
    snapshot: ModelsSettingsStore['store']
    /** Picker visibility bound by the UI renderer as useVisibility. */
    visibility: ModelVisibilitySource
  }
  /** Enable or disable one model of one provider. */
  setModelEnabled: (provider: string, model: string, enabled: boolean, allModelIds: readonly string[]) => void
  /** Section copy. */
  t: (key: keyof typeof en) => string
}

/** Props delivered by the slot outlet: the inject face spread flat. */
export type ModelsSectionProps = Partial<InjectFace<ModelsSectionInjected>>

type ModelsSectionFace = InjectFace<ModelsSectionInjected>

/** One connected provider group the page renders. */
interface ConnectedGroup {
  id: string
  name: string
  models: ModelProviderGroup['models']
}

/** One provider group with its own search index. */
interface IndexedGroup extends ConnectedGroup {
  index: TextSearchIndex<ModelProviderGroup['models'][number]>
}

/**
 * Render the Models settings page.
 * @param props - slot-delivered injected dependencies.
 * @returns the page, or null while the shell has not injected yet.
 */
export function ModelsSection(props: ModelsSectionProps): ReactNode {
  const { controller, useSnapshot, useVisibility, setModelEnabled, t } = props
  if (
    controller === undefined || useSnapshot === undefined || useVisibility === undefined
    || setModelEnabled === undefined || t === undefined
  ) return null
  return (
    <Loaded
      injected={{ controller, useSnapshot, useVisibility, setModelEnabled, t }}
    />
  )
}

/** One catalog model row: its name, description, and visibility switch. */
function VisibilityRow({ provider, providerName, model, allIds, enabled, last, onSetModelEnabled, t }: {
  readonly provider: string
  readonly providerName: string
  readonly model: ModelProviderGroup['models'][number]
  readonly allIds: readonly string[]
  readonly enabled: boolean
  readonly last: boolean
  readonly onSetModelEnabled: ModelsSectionInjected['setModelEnabled']
  readonly t: (key: keyof typeof en) => string
}) {
  const change = useCallback((next: boolean): void => {
    onSetModelEnabled(provider, model.id, next, allIds)
  }, [allIds, model.id, onSetModelEnabled, provider])
  return (
    <li className={styles['modelRow']}>
      <span className={styles['modelRowCopy']}>
        <span className={styles['modelRowName']}>{model.name}</span>
        {model.description === undefined
          ? null
          : <span className={styles['modelRowDescription']}>{model.description}</span>}
      </span>
      <Switch
        checked={enabled}
        label={`${providerName}: ${model.name}`}
        disabled={last}
        title={last ? t('keepOneModel') : undefined}
        onChange={change}
      />
    </li>
  )
}

function Loaded({ injected }: { injected: ModelsSectionFace }): ReactNode {
  const { controller, useSnapshot, useVisibility, setModelEnabled, t } = injected
  const snapshot = useSnapshot(value => value)
  const visibility = useVisibility(value => value)
  const state = {
    ...snapshot,
    rows: snapshot.rows.map(row => row.entry.provider === 'deepseek-account'
      ? { ...row, entry: { ...row.entry, displayName: t('deepSeekAccount') } }
      : row),
  }
  /** A new or failed surface waits for a current snapshot; background refreshes preserve local state. */
  const [hasReadySnapshot, setHasReadySnapshot] = useState(state.status === 'ready')
  if (state.status === 'ready' && !hasReadySnapshot) setHasReadySnapshot(true)
  if (state.status === 'error' && hasReadySnapshot) setHasReadySnapshot(false)
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set())
  const headingId = useId()

  const connected = useMemo<ConnectedGroup[]>(() => {
    const catalog = new Map(state.groups.map(group => [group.id, group]))
    return state.rows.flatMap((row: ProviderRow) => {
      if (!row.configured && !providerUsable(row) && row.entry.provider !== 'deepseek-account') return []
      const group = catalog.get(row.entry.provider)
      if (group === undefined || group.models.length === 0) return []
      return [{
        id: row.entry.provider,
        name: row.entry.provider === 'deepseek-account' ? t('deepSeekAccount') : row.entry.displayName,
        models: group.models,
      }]
    })
  }, [state.rows, state.groups, t])

  const indexed = useMemo<IndexedGroup[]>(() => connected.map(group => ({
    ...group,
    index: new TextSearchIndex(group.models, model => ({
      fuzzy: [model.name, model.id],
      substring: model.description === undefined ? [] : [model.description],
    })),
  })), [connected])
  const shown = indexed
    .map(group => ({ group, models: group.index.search(query) }))
    .filter(entry => entry.models.length > 0)

  if (state.status === 'idle') void controller.load()
  if (state.status === 'error') {
    /* v8 ignore next -- an error status always carries text; the fallback satisfies the nullable type */
    const errorText = state.error ?? ''
    return (
      <div className={styles['section']}>
        <p className={styles['error']}>{`${t('loadFailed')}: ${errorText}`}</p>
        <button type="button" className={styles['secondaryButton']} onClick={() => { void controller.load() }}>
          {t('retry')}
        </button>
      </div>
    )
  }
  if (!hasReadySnapshot && state.status !== 'ready') {
    return (
      <div className={styles['section']}>
        <h2 className={styles['title']}>{t('modelsTitle')}</h2>
        <p className={styles['intro']}>{t('modelsIntro')}</p>
      </div>
    )
  }

  return (
    <div className={styles['section']}>
      <div className={styles['sectionHeader']}>
        <h2 className={styles['title']}>{t('modelsTitle')}</h2>
        <p className={styles['intro']}>{t('modelsIntro')}</p>
      </div>
      <div className={styles['modelSearchRow']}>
        <input
          className={styles['input']}
          type="search"
          value={query}
          placeholder={t('modelSearch')}
          aria-label={t('modelSearch')}
          onChange={(event) => { setQuery(event.target.value) }}
        />
      </div>
      {connected.length === 0 ? <p className={styles['groupEmpty']}>{t('modelsNoProviders')}</p> : null}
      {connected.length !== 0 && shown.length === 0
        ? <p className={styles['groupEmpty']} role="status">{t('modelSearchEmpty')}</p>
        : null}
      {shown.map(({ group, models }) => {
        const allIds = group.models.map(model => model.id)
        const enabled = enabledModelIds(visibility, group.id, allIds)
        const open = !collapsed.has(group.id)
        const panelId = `${headingId}-${encodeURIComponent(group.id)}`
        return (
          <section key={group.id} className={styles['modelGroup']} aria-label={group.name}>
            <div className={styles['modelGroupHead']}>
              <button
                type="button"
                className={styles['foldToggle']}
                aria-expanded={open}
                aria-controls={panelId}
                onClick={() => {
                  setCollapsed((previous) => {
                    const next = new Set(previous)
                    if (!next.delete(group.id)) next.add(group.id)
                    return next
                  })
                }}
              >
                {group.name}
                {open ? <IconChevronDownOutlineRegular /> : <IconChevronRightOutlineRegular />}
              </button>
              <span className={styles['foldMeta']}>
                {t('enabledCount').replace('{enabled}', String(enabled.length)).replace('{total}', String(allIds.length))}
              </span>
            </div>
            <ul id={panelId} className={styles['modelRows']} hidden={!open}>
              {models.map((model) => {
                const on = modelEnabled(visibility, group.id, model.id)
                const last = on && enabled.length === 1
                return (
                  <VisibilityRow
                    key={model.id}
                    provider={group.id}
                    providerName={group.name}
                    model={model}
                    allIds={allIds}
                    enabled={on}
                    last={last}
                    onSetModelEnabled={setModelEnabled}
                    t={t}
                  />
                )
              })}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

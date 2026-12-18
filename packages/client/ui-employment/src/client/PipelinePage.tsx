/** Full interactive application pipeline page. */
import { useEffect, useMemo, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { monthsOf, seedApplications, STAGES, withinMonth, type PipelineApplication, type PipelineStage } from './pipeline-data.ts'
import { PipelineChart } from './PipelineChart.tsx'
import type { PipelineLocaleKey } from './pipeline-locales.ts'
import css from './Pipeline.module.css'

/** Locale key per stage. */
const STAGE_LABELS: Readonly<Record<PipelineStage, PipelineLocaleKey>> = {
  applied: 'applied', replied: 'replied', 'no-reply': 'noReply', 'rejected-early': 'rejectedEarly',
  initial: 'initial', 'too-late': 'tooLate', task: 'task', 'no-task': 'noTask',
  'rejected-by-me': 'rejectedByMe', 'rejected-interview': 'rejectedInterview',
  final: 'final', offer: 'offer', 'rejected-before-offer': 'rejectedBeforeOffer',
  accepted: 'accepted', 'rejected-offer': 'rejectedOffer',
}

/** Page actions supplied by the registration. */
export interface PipelinePageInjected {
  /** Return to the previous main panel. */
  readonly close: () => void
  /** Read the stored applications; omitted in previews, which show the seed. */
  readonly load?: () => Promise<readonly PipelineApplication[]>
}

type Props = PropsRuntime<'main'>
  & PropsLocale<'employment.pipeline'>
  & InjectFace<PipelinePageInjected>

/** One company logo with a remote source and a local initial fallback. */
function CompanyLogo({ company, domain }: { readonly company: string; readonly domain: string }) {
  const [attempt, setAttempt] = useState(0)
  const sources = [
    `https://logo.clearbit.com/${domain}`,
    `https://www.google.com/s2/favicons?sz=64&domain=${domain}`,
  ]
  const source = sources[attempt]
  if (source === undefined) return <span className={css.logoFallback} aria-hidden="true">{company.slice(0, 1)}</span>
  return <img
    className={css.logo}
    src={source}
    alt=""
    loading="lazy"
    referrerPolicy="no-referrer"
    onError={() => { setAttempt(value => value + 1) }}
  />
}

/**
 * Render the month selector, chart, and the applications behind the selected stage.
 * @param props - panel owner, locale seat and close action.
 */
export function PipelinePage({ close, load, t }: Props) {
  const [stored, setStored] = useState<readonly PipelineApplication[] | null>(
    load === undefined ? seedApplications() : null,
  )
  const [sample, setSample] = useState(load === undefined)
  const [loadFailed, setLoadFailed] = useState(false)
  useEffect(() => {
    if (load === undefined) return undefined
    let live = true
    void load().then((rows) => {
      if (!live) return
      // No stored applications yet: keep the sample flow visible until the first record exists.
      setStored(rows.length === 0 ? seedApplications() : rows)
      setSample(rows.length === 0)
    }, () => { if (live) { setStored([]); setLoadFailed(true) } })
    return () => { live = false }
  }, [load])
  const applications = useMemo(() => stored ?? [], [stored])
  const months = useMemo(() => monthsOf(applications), [applications])
  const [month, setMonth] = useState('all')
  const [selected, setSelected] = useState<PipelineStage>('applied')
  const filtered = useMemo(() => withinMonth(applications, month), [applications, month])
  const selectedApplications = filtered.filter(application => application.path.includes(selected))
  return <div className={css.page}>
    <header className={css.pageHeader}>
      <div>
        <h1>{t('title')}</h1>
        <p>{t('total', { count: filtered.length })}{sample ? ` · ${t('sampleData')}` : ''}</p>
      </div>
      <div className={css.pageActions}>
        <label className={css.timeline}>
          <span>{t('timeline')}</span>
          <select value={month} onChange={(event) => { setMonth(event.target.value) }}>
            <option value="all">{t('allTime')}</option>
            {months.map(entry => <option key={entry.id} value={entry.id}>{entry.label}</option>)}
          </select>
        </label>
        <Button onClick={close}>{t('close')}</Button>
      </div>
    </header>
    <div className={css.pageBody}>
      <div className={css.chartPane}>
        {loadFailed ? <p role="alert" className={css.hint}>{t('loadFailed')}</p> : null}
        {stored === null ? <p className={css.hint}>{t('loading')}</p> : null}
        <PipelineChart applications={filtered} width={1120} height={620} selected={selected} t={t}
          onSelect={setSelected} />
      </div>
      <aside className={css.selection} aria-label={t('selectionTitle')}>
        <div className={css.selectionHeader}>
          <h2>{t('selectionTitle')}</h2>
          <p className={css.selectionMeta}>
            <span className={css.stageDot} style={{ background: STAGES[selected].color }} aria-hidden="true" />
            <span>{t(STAGE_LABELS[selected])}</span>
            <strong>{selectedApplications.length}</strong>
          </p>
        </div>
        {selectedApplications.length === 0 ? <p className={css.hint}>{t('emptySelection')}</p>
          : <ul className={css.applicationList} tabIndex={0}
            onWheel={(event) => { event.currentTarget.scrollLeft += event.deltaY }}>
            {selectedApplications.map(application => <li key={application.id} className={css.application} data-application>
              <CompanyLogo company={application.company} domain={application.domain} />
              <span className={css.applicationText}>
                <strong>{application.company}</strong>
                <span>{application.role}</span>
                <small>{t('appliedOn')} {new Date(application.appliedAt).toLocaleDateString()} · {t(STAGE_LABELS[application.path.at(-1) ?? 'applied'])}</small>
              </span>
            </li>)}
          </ul>}
      </aside>
    </div>
  </div>
}

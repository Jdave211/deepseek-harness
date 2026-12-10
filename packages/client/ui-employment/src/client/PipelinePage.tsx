/** Full interactive application pipeline page. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Range and zoom controls use current page state. */
import { useMemo, useState } from 'react'
import { Button } from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import { RANGES, seedApplications, withinRange, type PipelineRange, type PipelineStage } from './pipeline-data.ts'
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

/** Locale key per timeline range. */
const RANGE_LABELS: Readonly<Record<PipelineRange, PipelineLocaleKey>> = {
  all: 'rangeAll', '5w': 'range5w', '30d': 'range30d', '7d': 'range7d',
}

/** Page actions supplied by the registration. */
export interface PipelinePageInjected {
  /** Return to the previous main panel. */
  readonly close: () => void
}

type Props = PropsRuntime<'main'>
  & PropsLocale<'employment.pipeline'>
  & InjectFace<PipelinePageInjected>

/**
 * Render the timeline, chart, and the applications behind the selected stage.
 * @param props - panel owner, locale seat and close action.
 */
export function PipelinePage({ close, t }: Props) {
  const applications = useMemo(() => seedApplications(), [])
  const [range, setRange] = useState<PipelineRange>('all')
  const [selected, setSelected] = useState<PipelineStage>('applied')
  const [zoom, setZoom] = useState<PipelineStage | undefined>(undefined)
  const filtered = useMemo(() => withinRange(applications, range), [applications, range])
  const selectedApplications = filtered.filter(application => application.path.includes(selected))
  return <div className={css.page}>
    <header className={css.pageHeader}>
      <div>
        <h1>{t('title')}</h1>
        <p>{t('total', { count: filtered.length })}</p>
      </div>
      <div className={css.pageActions}>
        <div className={css.ranges} role="tablist" aria-label={t('title')}>
          {RANGES.map(candidate => <button key={candidate.id} type="button" role="tab"
            aria-selected={range === candidate.id} className={css.range} onClick={() => { setRange(candidate.id) }}>
            {t(RANGE_LABELS[candidate.id])}
          </button>)}
        </div>
        <Button onClick={close}>{t('close')}</Button>
      </div>
    </header>
    <div className={css.pageBody}>
      <div className={css.chartPane}>
        <p className={css.hint}>{t('zoomHint')}</p>
        <div className={css.chartFrame} data-zoomed={zoom !== undefined || undefined}>
          <PipelineChart applications={filtered} width={960} height={420} selected={selected} t={t}
            onSelect={setSelected} onZoom={(stage) => { setSelected(stage); setZoom(stage) }} />
        </div>
        {zoom === undefined ? null : <Button onClick={() => { setZoom(undefined) }}>{t('resetZoom')}</Button>}
      </div>
      <aside className={css.selection} aria-label={t('selectionTitle')}>
        <h2>{t('selectionTitle')}</h2>
        <p className={css.hint}>{t(STAGE_LABELS[selected])} · {selectedApplications.length}</p>
        {selectedApplications.length === 0 ? <p className={css.hint}>{t('emptySelection')}</p>
          : <ul className={css.applicationList}>
            {selectedApplications.map(application => <li key={application.id} className={css.application} data-application>
              <strong>{application.company}</strong>
              <span>{application.role}</span>
              <small>{t('appliedOn')} {new Date(application.appliedAt).toLocaleDateString()} · {t(STAGE_LABELS[application.path.at(-1) ?? 'applied'])}</small>
            </li>)}
          </ul>}
      </aside>
    </div>
  </div>
}

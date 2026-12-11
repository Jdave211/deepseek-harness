/** Sidebar arm chart that opens the full interactive pipeline. */
import { useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { seedApplications, type PipelineApplication } from './pipeline-data.ts'
import { PipelineChart } from './PipelineChart.tsx'
import css from './Pipeline.module.css'

/** Actions injected into the sidebar chart. */
export interface PipelineMiniInjected {
  /** Open the full pipeline page. */
  readonly open: () => void
  /** Read the stored applications; omitted in previews, which show the seed. */
  readonly load?: () => Promise<readonly PipelineApplication[]>
}

type Props = PropsRuntime<'sidebar.workspaces.pipeline'>
  & PropsLocale<'employment.pipeline'>
  & InjectFace<PipelineMiniInjected>

/**
 * Render the compact pipeline card above the Session list.
 * @param props - sidebar owner, locale seat and page opener.
 */
export function PipelineMini({ open, load, t }: Props) {
  const [applications, setApplications] = useState<readonly PipelineApplication[] | null>(
    load === undefined ? seedApplications() : null,
  )
  useEffect(() => {
    if (load === undefined) return undefined
    let live = true
    void load().then((rows) => { if (live) setApplications(rows) }, () => { if (live) setApplications([]) })
    return () => { live = false }
  }, [load])
  const rows = applications ?? []
  return <button type="button" className={css.mini} onClick={open} aria-label={t('open')}>
    <span className={css.miniCount}>{t('total', { count: rows.length })}</span>
    <PipelineChart applications={rows} width={252} height={112} compact t={t} />
  </button>
}

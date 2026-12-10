/** Sidebar arm chart that opens the full interactive pipeline. */
import { useMemo } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import { seedApplications } from './pipeline-data.ts'
import { PipelineChart } from './PipelineChart.tsx'
import css from './Pipeline.module.css'

/** Actions injected into the sidebar chart. */
export interface PipelineMiniInjected {
  /** Open the full pipeline page. */
  readonly open: () => void
}

type Props = PropsRuntime<'sidebar.workspaces.pipeline'>
  & PropsLocale<'employment.pipeline'>
  & InjectFace<PipelineMiniInjected>

/**
 * Render the compact pipeline card above the Session list.
 * @param props - sidebar owner, locale seat and page opener.
 */
export function PipelineMini({ open, t }: Props) {
  const applications = useMemo(() => seedApplications(), [])
  return <button type="button" className={css.mini} onClick={open} aria-label={t('open')}>
    <span className={css.miniHeader}>
      <span>{t('miniTitle')}</span>
      <small>{t('total', { count: applications.length })}</small>
    </span>
    <PipelineChart applications={applications} width={252} height={112} compact t={t} />
    <span className={css.miniHint}>{t('miniHint')}</span>
  </button>
}

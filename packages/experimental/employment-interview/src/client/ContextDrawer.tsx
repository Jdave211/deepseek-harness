/** Imported preparation context displayed beside an Interviewing Session. */
import type { ReactNode } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { InterviewContextImport, InterviewContextView } from '../types.ts'
import css from './Interview.module.css'

/** Props for the imported context drawer. */
export interface ContextDrawerProps {
  /** Active preparation and imported snapshots, absent before the first read. */
  readonly context?: InterviewContextView | undefined
  /** Whether the last context read failed. */
  readonly failed?: boolean | undefined
  /** Locale helper for the Interviewing namespace. */
  readonly t: PropsLocale<'employment.interview'>['t']
}

/** Locale key for one imported source kind. */
function kindKey(kind: InterviewContextImport['kind']): 'contextKindFact' | 'contextKindRole' | 'contextKindCompany'
  | 'contextKindResume' | 'contextKindCorrespondence' {
  switch (kind) {
    case 'fact': return 'contextKindFact'
    case 'role': return 'contextKindRole'
    case 'company': return 'contextKindCompany'
    case 'resume': return 'contextKindResume'
    case 'correspondence': return 'contextKindCorrespondence'
  }
}

/**
 * Render the imported snapshots and their staleness/scope status.
 * @param props - drawer data and locale seat.
 */
export function ContextDrawer({ context, failed, t }: ContextDrawerProps) {
  const imports = context?.imports ?? []
  let content: ReactNode
  if (context === undefined) content = <p>{t('contextLoading')}</p>
  else if (imports.length === 0) content = <p>{t('contextEmpty')}</p>
  else content = imports.map(item => <div key={item.id} className={css.row}>
    <span>
      <strong>{item.title}</strong>
      <small>{t(kindKey(item.kind))} · {item.summary}</small>
      <small>
        {item.stale ? t('contextStale') : t('contextCurrent')}
        {item.inScope ? '' : ` · ${t('contextOutOfScope')}`}
      </small>
    </span>
  </div>)
  return <details className={css.library} open>
    <summary><strong>{t('contextTitle')}</strong></summary>
    {failed === true ? <p role="alert">{t('contextFailed')}</p> : null}
    {content}
  </details>
}

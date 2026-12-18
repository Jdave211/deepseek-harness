/** Pre-join modal for choosing the practice interviewer and linked application. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Picker handlers use the current draft selection. */
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  Button, IconCheckOutlineRegular, IconChevronLeftOutlineRegular, IconChevronRightOutlineRegular, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  APPLIED_JOBS, DEFAULT_INTERVIEWER, INTERVIEWERS, ROLE_LABEL_KEYS, STAGE_LABEL_KEYS,
  type AppliedJob, type Interviewer,
} from './interviewers.ts'
import css from './Interview.module.css'

/** Interviewer and optional application chosen for the practice call. */
export interface InterviewerChoice {
  readonly interviewer: Interviewer
  readonly job: AppliedJob | undefined
}

type Translate = PropsLocale<'employment.interview'>['t']

/** One selectable application row. */
function JobRow({ job, selected, onSelect, t }: {
  readonly job: AppliedJob
  readonly selected: boolean
  readonly onSelect: () => void
  readonly t: Translate
}) {
  return <label className={css.jobRow} data-selected={selected || undefined}>
    <input className={css.choiceInput} type="radio" name="interview-application" value={job.id}
      checked={selected} onChange={onSelect} />
    <span className={css.jobLogo} aria-hidden="true">{job.company.charAt(0)}</span>
    <span className={css.jobMeta}>
      <strong>{job.role}</strong>
      <span>{job.company} · {t(STAGE_LABEL_KEYS[job.stage])}</span>
    </span>
    {selected ? <IconCheckOutlineRegular size={16} /> : null}
  </label>
}

/** Props for the pre-join interviewer picker. */
interface InterviewerPickerProps {
  readonly open: boolean
  readonly selected: InterviewerChoice | undefined
  readonly onClose: () => void
  readonly onConfirm: (choice: InterviewerChoice) => void
  readonly t: Translate
}

/**
 * Show the interviewer list and the application that supplies the interview context.
 * @param props - open state, the current choice, locale seat and the confirm action.
 */
export function InterviewerPicker({ open, selected, onClose, onConfirm, t }: InterviewerPickerProps) {
  const [interviewer, setInterviewer] = useState<Interviewer>(DEFAULT_INTERVIEWER)
  const [job, setJob] = useState<AppliedJob | undefined>(undefined)
  const [canLeft, setCanLeft] = useState(false)
  const [canRight, setCanRight] = useState(true)
  const stripRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    setInterviewer(selected?.interviewer ?? DEFAULT_INTERVIEWER)
    setJob(selected?.job)
  }, [open, selected])

  // The strip remounts at its previous offset; center the current persona and measure the real edges.
  useLayoutEffect(() => {
    if (!open) return
    const element = stripRef.current
    if (element === null) return
    const card = element.querySelector<HTMLElement>('[data-selected="true"]')
    element.scrollLeft = card === null
      ? 0
      : Math.max(0, card.offsetLeft - (element.clientWidth - card.offsetWidth) / 2)
    setCanLeft(element.scrollLeft > 0)
    setCanRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
  }, [open])

  /** Update the edge arrows from the strip's current scroll position. */
  const updateEdges = (element: HTMLDivElement): void => {
    setCanLeft(element.scrollLeft > 0)
    setCanRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 1)
  }

  /** Move the strip by one screenful of personas. */
  const scrollStrip = (direction: -1 | 1): void => {
    stripRef.current?.scrollBy({ left: direction * 320, behavior: 'smooth' })
  }

  return <Modal
    open={open}
    onClose={onClose}
    title={t('addInterviewerTitle')}
    closeLabel={t('cancel')}
    description={t('addInterviewerDescription')}
    className={String(css.pickerDialog)}
    contentClassName={String(css.pickerContent)}
    footer={<>
      <Button onClick={onClose}>{t('cancel')}</Button>
      <Button variant="primary" onClick={() => { onConfirm({ interviewer, job }) }}>
        {t(selected === undefined ? 'addInterviewerConfirm' : 'saveInterviewerConfirm')}
      </Button>
    </>}
  >
    <section className={css.pickerSection}>
      <div className={css.pickerHeading}>
        <h3>{t('interviewerSection')}</h3>
        <p>{t('interviewerSectionHint')}</p>
      </div>
      <div className={css.agentStrip}>
        <button type="button" className={css.agentArrow} data-side="left"
          aria-label={t('previousInterviewers')} disabled={!canLeft} onClick={() => { scrollStrip(-1) }}>
          <IconChevronLeftOutlineRegular size={16} />
        </button>
        <div ref={stripRef} className={css.agentGrid} role="radiogroup" aria-label={t('interviewerSection')} tabIndex={0}
          onScroll={(event) => { updateEdges(event.currentTarget) }}
          onWheel={(event) => { if (event.deltaY !== 0) event.currentTarget.scrollLeft += event.deltaY }}>
          {INTERVIEWERS.map(agent => <label key={agent.id} className={css.agentCard}
            data-selected={agent.id === interviewer.id || undefined}>
            <input className={css.choiceInput} type="radio" name="interview-agent" value={agent.id}
              checked={agent.id === interviewer.id} onChange={() => { setInterviewer(agent) }} />
            <span className={css.agentAvatar} aria-hidden="true">
              <img src={agent.avatar} alt="" />
            </span>
            <span className={css.agentMeta}>
              <strong>{agent.name}</strong>
              <span>{t(ROLE_LABEL_KEYS[agent.role])}</span>
            </span>
            {agent.id === interviewer.id ? <IconCheckOutlineRegular size={16} className={css.agentCheck} /> : null}
          </label>)}
        </div>
        <button type="button" className={css.agentArrow} data-side="right"
          aria-label={t('nextInterviewers')} disabled={!canRight} onClick={() => { scrollStrip(1) }}>
          <IconChevronRightOutlineRegular size={16} />
        </button>
      </div>
    </section>
    <section className={css.pickerSection}>
      <div className={css.pickerHeading}>
        <h3>{t('jobSection')}</h3>
        <p>{t('jobSectionHint')}</p>
      </div>
      <div className={css.jobList} role="radiogroup" aria-label={t('jobSection')}>
        <label className={css.jobRow} data-selected={job === undefined || undefined}>
          <input className={css.choiceInput} type="radio" name="interview-application" value="none"
            checked={job === undefined} onChange={() => { setJob(undefined) }} />
          <span className={css.jobLogo} data-empty="true" aria-hidden="true">–</span>
          <span className={css.jobMeta}>
            <strong>{t('noJobOption')}</strong>
            <span>{t('noJobHint')}</span>
          </span>
          {job === undefined ? <IconCheckOutlineRegular size={16} /> : null}
        </label>
        <span className={css.jobGroup}>{t('allApplications')}</span>
        {APPLIED_JOBS.map(entry => <JobRow key={entry.id} job={entry} selected={job?.id === entry.id}
          onSelect={() => { setJob(entry) }} t={t} />)}
      </div>
    </section>
  </Modal>
}

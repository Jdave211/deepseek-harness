/** Pre-join modal for choosing the practice interviewer and linked application. */
/* oxlint-disable react-perf/jsx-no-new-function-as-prop -- Picker handlers use the current draft selection. */
import { useEffect, useState } from 'react'
import {
  Button, IconCheckOutlineRegular, IconMicrophoneOutlineRegular, IconScreenshotOutlineRegular, Modal,
} from '@deepseek-ai/dsh-client-ui-primitives/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  APPLIED_JOBS, DEFAULT_INTERVIEWER, INTERVIEWERS, suggestedJobs, STAGE_LABEL_KEYS,
  type AppliedJob, type Interviewer,
} from './interviewers.ts'
import css from './Interview.module.css'

/** Interviewer and optional application chosen for the practice call. */
export interface InterviewerChoice {
  readonly interviewer: Interviewer
  readonly job: AppliedJob | undefined
}

/** Suggested applications first, then the remaining applied jobs. */
const SUGGESTED = suggestedJobs(APPLIED_JOBS)
const OTHERS = APPLIED_JOBS.filter(job => !SUGGESTED.includes(job))

type Translate = PropsLocale<'employment.interview'>['t']

/** Two-letter initials for an interviewer's avatar. */
function initials(name: string): string {
  return name.split(' ').map(part => part.charAt(0)).join('').slice(0, 2)
}

/** One selectable application row. */
function JobRow({ job, selected, suggested, onSelect, t }: {
  readonly job: AppliedJob
  readonly selected: boolean
  readonly suggested: boolean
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
    {suggested ? <span className={css.suggestedTag}>{t('suggested')}</span> : null}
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

  useEffect(() => {
    if (!open) return
    setInterviewer(selected?.interviewer ?? DEFAULT_INTERVIEWER)
    setJob(selected?.job)
  }, [open, selected])

  return <Modal
    open={open}
    onClose={onClose}
    title={t('addInterviewerTitle')}
    closeLabel={t('cancel')}
    description={t('addInterviewerDescription')}
    className={String(css.pickerDialog)}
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
      <div className={css.agentGrid} role="radiogroup" aria-label={t('interviewerSection')}>
        {INTERVIEWERS.map(agent => <label key={agent.id} className={css.agentCard}
          data-selected={agent.id === interviewer.id || undefined}>
          <input className={css.choiceInput} type="radio" name="interview-agent" value={agent.id}
            checked={agent.id === interviewer.id} onChange={() => { setInterviewer(agent) }} />
          <span className={css.agentAvatar} aria-hidden="true">{initials(agent.name)}</span>
          <span className={css.agentMeta}>
            <strong>{agent.name}</strong>
            <span>{t(agent.role === 'hiringManager' ? 'interviewerHiringManager'
              : agent.role === 'technicalLead' ? 'interviewerTechnicalLead' : 'interviewerRecruiter')}</span>
          </span>
          <span className={css.agentMedium} data-medium={agent.medium}>
            {agent.medium === 'video'
              ? <IconScreenshotOutlineRegular size={12} />
              : <IconMicrophoneOutlineRegular size={12} />}
            {t(agent.medium === 'video' ? 'agentVideo' : 'agentVoice')}
          </span>
          {agent.id === interviewer.id ? <IconCheckOutlineRegular size={16} className={css.agentCheck} /> : null}
        </label>)}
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
        <span className={css.jobGroup}>{t('suggested')}</span>
        {SUGGESTED.map(entry => <JobRow key={entry.id} job={entry} suggested selected={job?.id === entry.id}
          onSelect={() => { setJob(entry) }} t={t} />)}
        <span className={css.jobGroup}>{t('allApplications')}</span>
        {OTHERS.map(entry => <JobRow key={entry.id} job={entry} suggested={false} selected={job?.id === entry.id}
          onSelect={() => { setJob(entry) }} t={t} />)}
      </div>
    </section>
  </Modal>
}

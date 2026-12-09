/** Interviewing blank home: one opening question and the local capture control. */
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { RecordingControl } from './RecordingControl.tsx'
import { speechLabel } from './readiness.ts'
import css from './Interview.module.css'

/** Dependencies injected by the client registration. */
export interface PracticeRoomInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'conversation.hero.home'>
  & { matched: { readonly preset: string } }
  & PropsLocale<'employment.interview'>
  & InjectFace<PracticeRoomInjected>

/**
 * Replace the blank home for Interviewing Sessions with the rehearsal card.
 * @param props - chain result, shared controller and locale seat.
 */
export function PracticeRoom({ controller, useInterview, t }: Props) {
  const state = useInterview(value => value)
  return <section className={css.practice} aria-label={t('practiceTitle')}>
    <header className={css.practiceHeader}>
      <h2>{t('practiceTitle')}</h2>
      <span className={css.practiceCount}>{t('savedCount', { count: state.recordings.length })}</span>
    </header>
    <p className={css.practiceIntro}>{t('practiceIntro')}</p>
    <blockquote className={css.question}>{t('openingQuestion')}</blockquote>
    <RecordingControl controller={controller} state={state} t={t} />
    <p className={css.practiceHint}>{t('oneAtATime')}</p>
    <p className={css.practiceHint}>{speechLabel(state.speech, t)}</p>
  </section>
}

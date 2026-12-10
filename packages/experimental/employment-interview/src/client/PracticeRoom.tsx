/** Interviewing blank home: the pre-join room for voice or video practice. */
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { InterviewRoom } from './InterviewRoom.tsx'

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
 * Replace the blank home for Interviewing Sessions with the pre-join room.
 * @param props - chain result, shared controller and locale seat.
 */
export function PracticeRoom({ controller, useInterview, t }: Props) {
  const state = useInterview(value => value)
  return <InterviewRoom controller={controller} state={state} variant="home" t={t} />
}

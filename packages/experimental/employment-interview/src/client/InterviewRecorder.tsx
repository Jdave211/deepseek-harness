/** Composer control that records an interview locally; Interviewing uses its practice surfaces instead. */
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { useNoPartition } from './partition-fallback.ts'
import { RecordingControl } from './RecordingControl.tsx'

/** Dependencies injected by the client registration. */
export interface RecorderInjected {
  readonly controller: InterviewController
  readonly hooks: { readonly interview: HostObservable<InterviewState> }
}

type Props = PropsRuntime<'conversation.composer.dock'> & PropsLocale<'employment.interview'> & InjectFace<RecorderInjected>

/**
 * Show one ambient dock entry for the partitions whose recorder is not part of a practice room.
 * @param props - slot props with the shared controller and the Session's partition.
 */
export function InterviewRecorder({ controller, useInterview, useSessionPartition, t }: Props) {
  const partition = (useSessionPartition ?? useNoPartition)(value => value)
  const state = useInterview(value => value)
  if (partition?.preset === 'interviewing') return null
  return <RecordingControl controller={controller} state={state} t={t} />
}

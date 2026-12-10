/** Interviewing Session surface: the camera-off room with the conversation as a sidebar. */
import { useMemo } from 'react'
import type { HostObservable, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import type { ChatNode } from '@deepseek-ai/dsh-client-ui-chat/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { InterviewController, InterviewState } from './controller.ts'
import { InterviewRoom, type RoomMessage } from './InterviewRoom.tsx'

/** Dependencies injected by the client registration. */
export interface InterviewStudioInjected {
  readonly controller: InterviewController
  readonly chooseModel: (provider: string, model: string) => void
  readonly hooks: {
    readonly interview: HostObservable<InterviewState>
    readonly models: HostObservable<ModelDirectoryState>
  }
}

type Props = PropsRuntime<'conversation.view'> & PropsLocale<'employment.interview'> & InjectFace<InterviewStudioInjected>

/** Extract the last visible user and Assistant lines from the Chat snapshot. */
function transcript(chat: { readonly order: readonly string[]; readonly nodes: { get(key: string): unknown } }): readonly RoomMessage[] {
  const result: RoomMessage[] = []
  for (const key of chat.order) {
    const node = chat.nodes.get(key) as ChatNode | undefined
    if (node === undefined) continue
    if (node.kind === 'user') {
      const text = node.data.content.flatMap(block => block.type === 'text' ? [block.text] : []).join(' ').trim()
      if (text !== '') result.push({ role: 'user', text })
    } else if (node.kind === 'assistant-step') {
      const text = node.data.blocks.flatMap(block => block.kind === 'text' ? [block.text] : []).join(' ').trim()
      if (text !== '') result.push({ role: 'assistant', text })
    }
  }
  return result.slice(-8)
}

/**
 * Render the Interviewing studio: the camera-off pre-join room, model choices and conversation rail.
 * @param props - Session view props plus the capture and model faces.
 */
export function InterviewStudio({ controller, chooseModel, useInterview, useModels, useChat, t }: Props) {
  const state = useInterview(value => value)
  const models = useModels(value => value)
  const chat = useChat(value => value)
  const messages = useMemo(() => transcript(chat), [chat])
  return <InterviewRoom
    controller={controller}
    state={state}
    models={models}
    chooseModel={chooseModel}
    messages={messages}
    variant="session"
    t={t}
  />
}

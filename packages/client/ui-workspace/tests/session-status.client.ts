/** Test double for `ctx.uiSession.sessionStatus` that scripts the status table and reading readiness. */
import type { Context } from '@deepseek-ai/cordis'
import type { SessionStatusSnapshot } from '@deepseek-ai/dsh-client-ui-session-status/client'
import type { HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { SessionPartition } from '../src/types.ts'
import { vi } from 'vitest'

/** One captured Session source descriptor, typed to the members `ui-workspace` contributes. */
export interface CapturedSessionSource {
  readonly hooks?: readonly string[]
  resolve(binding: { readonly sessionId: SessionId }): {
    readonly hooks?: Readonly<Record<string, HostObservable<SessionPartition | undefined>>>
  }
}

/**
 * Provide `uiSession` and its `sessionStatus` child with an empty table and synchronized reading.
 * @param ctx - bench root Context.
 * @returns the scripted table, readiness, mark command, and captured Session sources.
 */
export function provideSessionStatus(ctx: Context) {
  const table = createSnapshotStore<SessionStatusSnapshot>(new Map())
  const readingReady = createSnapshotStore(true)
  const mark = vi.fn<(sessionId: SessionId, unread: boolean) => Promise<void>>(
    () => Promise.reject(new Error('reading mark not stubbed')),
  )
  const sessionStatus = {
    getSnapshot: () => table.getSnapshot(),
    subscribe: (listener: () => void) => table.subscribe(listener),
    readingReady,
    mark,
  }
  const provide = vi.fn((_descriptor: CapturedSessionSource) => () => {})
  ctx.provide('uiSession', { sessionStatus, provide } as never)
  ctx.provide('uiSession.sessionStatus', sessionStatus as never)
  const setUnread = (sessionId: SessionId, unread: boolean): void => {
    table.set(new Map([[sessionId, {
      running: false, pendingInteraction: undefined, completionUnread: unread, completionFailed: false,
    }]]))
  }
  return { table, readingReady, mark, setUnread, provide }
}

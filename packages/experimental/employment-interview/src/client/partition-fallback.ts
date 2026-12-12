/** Partition-hook fallback for compositions without the Workspace UI. */
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'

/**
 * Answer "no partition" when the composition provides no `useSessionPartition`
 * hook. Components call the chosen hook unconditionally, so registration
 * presence never changes the number of hooks between renders.
 * @param selector - partition-aware selector supplied by the calling component.
 * @returns the selected value for an absent partition.
 */
export const useNoPartition: NonNullable<PropsRuntime<'conversation.composer.dock'>['useSessionPartition']> =
  selector => selector(undefined)

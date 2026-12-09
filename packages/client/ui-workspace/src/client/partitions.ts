/** Pure Session partition selection over deployment config and durable preset projections. */
import type { SessionSummary } from '@deepseek-ai/dsh-api-session-controller/client'
import type {} from '@deepseek-ai/dsh-agent-preset-registry/types'
import type { SessionPartition } from '../types.ts'

/**
 * Resolve a saved partition against current deployment choices.
 * @param partitions - Ordered deployment choices; empty disables partitioning.
 * @param saved - Saved preset identity, when the user selected one.
 * @returns The saved choice while present, otherwise the first choice, or undefined when disabled.
 */
export function selectedPartition(partitions: readonly SessionPartition[], saved: string | undefined): string | undefined {
  if (partitions.some(partition => partition.preset === saved)) return saved
  return partitions[0]?.preset
}

/**
 * Resolve the partition that owns one preset identity.
 * @param partitions - Ordered deployment choices; empty disables partitioning.
 * @param preset - Recorded preset identity, when the Session carries one.
 * @returns The matching choice, otherwise the first choice a legacy or unlisted preset belongs to.
 */
export function partitionFor(partitions: readonly SessionPartition[], preset: string | undefined): SessionPartition | undefined {
  return partitions.find(partition => partition.preset === preset) ?? partitions[0]
}

/**
 * Check a Session's durable preset against one selected partition.
 * @param session - Catalog row including its cached preset projection.
 * @param preset - Selected preset; undefined admits every row.
 * @param partitions - Configured choices; rows with an unlisted or legacy preset belong to the first choice.
 * @returns Whether this partition contains the row.
 */
export function matchesPartition(
  session: SessionSummary | undefined,
  preset: string | undefined,
  partitions: readonly SessionPartition[],
): boolean {
  if (session === undefined) return false
  if (preset === undefined) return true
  const recorded = session.projectionValues?.agentPreset
  if (partitions.some(partition => partition.preset === recorded)) return recorded === preset
  return partitions[0]?.preset === preset
}

/**
 * Reorder displayed members without moving the hidden members of a shared order account.
 * @param full - Complete account order, including other partitions.
 * @param displayed - New order of the displayed members.
 * @returns Complete order with only the displayed positions replaced.
 */
export function mergePartitionOrder(full: readonly string[], displayed: readonly string[]): string[] {
  const members = new Set(displayed)
  let index = 0
  const merged = full.map((id) => {
    if (!members.has(id)) return id
    const next = displayed[index++]
    return next ?? id
  })
  for (const id of displayed) if (!full.includes(id)) merged.push(id)
  return merged
}

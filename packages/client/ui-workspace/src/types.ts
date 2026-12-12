/** Workspace navigation configuration shared by the Host and Client faces; types only. */
import type { Volatile } from '@deepseek-ai/cordis'

/** One deployment-defined Session partition, backed by a durable Agent preset selection. */
/** Glyphs a deployment may attach to a Session partition tab. */
export type PartitionIcon = 'document' | 'paper-plane' | 'microphone'

export interface SessionPartition {
  /** Agent preset identity recorded by Sessions in this partition. */
  preset: string
  /** Deployment-owned display label. */
  label: string
  /** Optional glyph; unselected partitions show only it so the selected label stands alone. */
  icon?: PartitionIcon
}

/** Live Workspace navigation preferences; the browser receives every field through its synced Config. */
export interface WorkspaceNavigationConfig {
  /** Recently viewed Sessions needing no attention kept loaded besides the main-view Session. */
  recentViewLimit: Volatile<number>
  /** Ordered preset partitions; an empty list keeps the ordinary unpartitioned browser. */
  sessionPartitions: Volatile<SessionPartition[]>
  /** Whether the browsing list shows its current blank Session row. */
  showBlankSession: Volatile<boolean>
}

/** Seeded application pipeline for the Employment overview; replaceable by the future tracker. @module */

/** One application and the ordered stages it reached. */
export interface PipelineApplication {
  readonly id: string
  readonly company: string
  readonly role: string
  /** Epoch milliseconds when the application was submitted. */
  readonly appliedAt: number
  /** Ordered stage ids from `applied` to the current outcome. */
  readonly path: readonly PipelineStage[]
}

/** Every stage rendered by the pipeline chart. */
export type PipelineStage =
  | 'applied' | 'replied' | 'no-reply' | 'rejected-early'
  | 'initial' | 'too-late'
  | 'task' | 'no-task' | 'rejected-by-me' | 'rejected-interview'
  | 'final' | 'offer' | 'rejected-before-offer'
  | 'accepted' | 'rejected-offer'

/** Stage metadata: chart column, display key, and bar color. */
export const STAGES: Readonly<Record<PipelineStage, {
  readonly column: number
  readonly color: string
}>> = {
  applied: { column: 0, color: 'var(--dsw-alias-chart-messages)' },
  replied: { column: 1, color: 'var(--dsw-alias-brand-primary)' },
  'no-reply': { column: 1, color: 'var(--dsw-alias-label-caption)' },
  'rejected-early': { column: 1, color: 'var(--dsw-alias-state-error-primary)' },
  initial: { column: 2, color: 'var(--dsw-alias-chart-tools)' },
  'too-late': { column: 2, color: 'var(--dsw-alias-state-warn-primary)' },
  task: { column: 3, color: 'var(--dsw-alias-chart-tools)' },
  'no-task': { column: 3, color: 'var(--dsw-alias-label-secondary)' },
  'rejected-by-me': { column: 3, color: 'var(--dsw-alias-state-success-primary)' },
  'rejected-interview': { column: 3, color: 'var(--dsw-alias-state-error-primary)' },
  final: { column: 4, color: 'var(--dsw-alias-chart-system)' },
  offer: { column: 5, color: 'var(--dsw-alias-state-success-primary)' },
  'rejected-before-offer': { column: 5, color: 'var(--dsw-alias-state-error-primary)' },
  accepted: { column: 6, color: 'var(--dsw-alias-state-success-primary)' },
  'rejected-offer': { column: 6, color: 'var(--dsw-alias-state-error-primary)' },
}

/** Ordered stage ids per chart column. */
export const COLUMNS: readonly (readonly PipelineStage[])[] = [
  ['applied'], ['replied', 'no-reply', 'rejected-early'], ['initial', 'too-late'],
  ['task', 'no-task', 'rejected-by-me', 'rejected-interview'], ['final'],
  ['offer', 'rejected-before-offer'], ['accepted', 'rejected-offer'],
]

const COMPANIES = [
  'Stripe', 'Figma', 'Linear', 'Notion', 'Ramp', 'Vercel', 'Anthropic', 'OpenAI',
  'Datadog', 'Sentry', 'Render', 'Fly.io', 'Supabase', 'Replicate', 'Modal', 'Cursor',
] as const
const ROLES = [
  'Product Engineer', 'Frontend Engineer', 'Full-stack Engineer', 'Design Engineer',
  'Platform Engineer', 'Staff Engineer', 'Founding Engineer', 'Product Designer',
] as const

/** Build one deterministic seed row. */
function application(index: number, path: readonly PipelineStage[]): PipelineApplication {
  return {
    id: `application-${index}`,
    company: COMPANIES[index % COMPANIES.length] ?? 'Company',
    role: ROLES[index % ROLES.length] ?? 'Role',
    // Spread across the five-week window so every range shows a different slice.
    appliedAt: Date.now() - Math.round((index / 32) * 35) * 24 * 60 * 60 * 1000,
    path,
  }
}

/**
 * Seed the distribution shown in the Employment pipeline review: 32 applications,
 * 15 replies, 9 initial interviews, 5 finals, 2 offers, and one acceptance.
 */
export function seedApplications(): readonly PipelineApplication[] {
  const paths: readonly (readonly PipelineStage[])[] = [
    ['applied', 'replied', 'initial', 'task', 'final', 'offer', 'accepted'],
    ['applied', 'replied', 'initial', 'task', 'final', 'offer', 'rejected-offer'],
    ['applied', 'replied', 'initial', 'task', 'final', 'rejected-before-offer'],
    ['applied', 'replied', 'initial', 'task', 'final', 'rejected-before-offer'],
    ['applied', 'replied', 'initial', 'no-task', 'final', 'rejected-before-offer'],
    ['applied', 'replied', 'initial', 'rejected-by-me'],
    ['applied', 'replied', 'initial', 'rejected-by-me'],
    ['applied', 'replied', 'initial', 'rejected-interview'],
    ['applied', 'replied', 'initial', 'rejected-interview'],
    ['applied', 'replied', 'too-late'], ['applied', 'replied', 'too-late'],
    ['applied', 'replied', 'too-late'], ['applied', 'replied', 'too-late'],
    ['applied', 'replied', 'too-late'], ['applied', 'replied', 'too-late'],
    ...Array.from({ length: 5 }, (): readonly PipelineStage[] => ['applied', 'rejected-early']),
    ...Array.from({ length: 12 }, (): readonly PipelineStage[] => ['applied', 'no-reply']),
  ]
  return paths.map((path, index) => application(index, path))
}

/** Time windows offered by the interactive page. */
export const RANGES = [
  { id: 'all', days: undefined },
  { id: '5w', days: 35 },
  { id: '30d', days: 30 },
  { id: '7d', days: 7 },
] as const
/** Accepted timeline range id. */
export type PipelineRange = typeof RANGES[number]['id']

/**
 * Keep applications inside one rolling window.
 * @param applications - complete local pipeline.
 * @param range - selected timeline range.
 * @returns applications applied inside the window.
 */
export function withinRange(applications: readonly PipelineApplication[], range: PipelineRange): readonly PipelineApplication[] {
  const days = RANGES.find(candidate => candidate.id === range)?.days
  if (days === undefined) return applications
  const cutoff = Date.now() - days * 24 * 60 * 60 * 1000
  return applications.filter(application => application.appliedAt >= cutoff)
}

/**
 * Count applications that reached a stage.
 * @param applications - filtered pipeline.
 * @param stage - stage to count.
 * @returns applications whose path includes the stage.
 */
export function countStage(applications: readonly PipelineApplication[], stage: PipelineStage): number {
  return applications.filter(application => application.path.includes(stage)).length
}

/**
 * Count applications that traversed one stage pair.
 * @param applications - filtered pipeline.
 * @param source - earlier stage.
 * @param target - following stage.
 * @returns applications with that consecutive pair in their path.
 */
export function countLink(applications: readonly PipelineApplication[], source: PipelineStage, target: PipelineStage): number {
  return applications.filter(application => application.path.some((stage, index) => stage === source
    && application.path[index + 1] === target)).length
}

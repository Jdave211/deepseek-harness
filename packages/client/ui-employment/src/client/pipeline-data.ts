/** Application pipeline data: stored records mapped to chart stages, with a seed for previews. @module */

import type { ApplyApplication, ApplyStage } from '@deepseek-ai/dsh-employment-apply/types'

/** One application and the ordered stages it reached. */
export interface PipelineApplication {
  readonly id: string
  readonly company: string
  /** Public registrable domain used for the company logo. */
  readonly domain: string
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

/** Stage metadata: chart column and bar color. */
export const STAGES: Readonly<Record<PipelineStage, {
  readonly column: number
  readonly color: string
}>> = {
  applied: { column: 0, color: 'var(--dsw-alias-chart-messages)' },
  replied: { column: 1, color: 'var(--dsw-alias-state-business-primary)' },
  'no-reply': { column: 1, color: 'var(--dsw-alias-label-caption)' },
  'rejected-early': { column: 1, color: 'var(--dsw-alias-state-error-primary)' },
  initial: { column: 2, color: 'var(--dsw-alias-state-warn-primary)' },
  'too-late': { column: 2, color: 'var(--dsw-alias-state-warn-secondary)' },
  task: { column: 3, color: 'var(--dsw-alias-state-warn-primary)' },
  'no-task': { column: 3, color: 'var(--dsw-alias-state-idle-primary)' },
  'rejected-by-me': { column: 3, color: 'var(--dsw-alias-label-caption)' },
  'rejected-interview': { column: 3, color: 'var(--dsw-alias-state-error-primary)' },
  final: { column: 4, color: 'var(--dsw-alias-state-success-secondary)' },
  offer: { column: 5, color: 'var(--dsw-alias-state-success-primary)' },
  'rejected-before-offer': { column: 5, color: 'var(--dsw-alias-state-error-secondary)' },
  accepted: { column: 6, color: 'var(--dsw-alias-state-success-primary)' },
  'rejected-offer': { column: 6, color: 'var(--dsw-alias-state-error-primary)' },
}

/** Ordered stage ids per chart column. */
export const COLUMNS: readonly (readonly PipelineStage[])[] = [
  ['applied'], ['replied', 'no-reply', 'rejected-early'], ['initial', 'too-late'],
  ['task', 'no-task', 'rejected-by-me', 'rejected-interview'], ['final'],
  ['offer', 'rejected-before-offer'], ['accepted', 'rejected-offer'],
]

/**
 * Map the furthest recorded outcome to the chart path that reaches it. The
 * chart's stages are a shared vocabulary: a path adds the nodes between the
 * columns it crosses, so a single recorded stage draws a continuous ribbon.
 * @param stage - recorded stage, or undefined when nothing is known past applying.
 * @returns ordered stages from applied to the recorded outcome.
 */
export function pathOfStage(stage: ApplyStage | undefined): readonly PipelineStage[] {
  switch (stage) {
    case undefined: case 'applied': return ['applied']
    case 'replied': return ['applied', 'replied']
    case 'interviewing': return ['applied', 'replied', 'initial']
    case 'final': return ['applied', 'replied', 'initial', 'final']
    case 'offer': return ['applied', 'replied', 'initial', 'final', 'offer']
    case 'accepted': return ['applied', 'replied', 'initial', 'final', 'offer', 'accepted']
    case 'rejected-early': return ['applied', 'rejected-early']
    case 'rejected': return ['applied', 'replied', 'initial', 'rejected-interview']
    case 'withdrawn': return ['applied', 'rejected-by-me']
  }
}

/** @param url - application URL. @returns its registrable-looking host without `www`. */
function domainOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./u, '')
  } catch {
    return 'example.com'
  }
}

/**
 * Project stored application records into the pipeline.
 *
 * Only submitted applications enter the funnel; a draft or paused record has
 * not been applied to yet, and a failed record never reached the employer.
 * @param records - application records read from the Host.
 * @returns chart rows, submission time as the month key.
 */
export function fromRecords(records: readonly ApplyApplication[]): readonly PipelineApplication[] {
  return records
    .filter(record => record.status === 'submitted')
    .map(record => ({
      id: record.id,
      company: record.company,
      domain: domainOf(record.url),
      role: record.role,
      appliedAt: record.submittedAt ?? record.createdAt,
      path: pathOfStage(record.stage),
    }))
}

const COMPANIES: readonly { readonly name: string; readonly domain: string }[] = [
  { name: 'Stripe', domain: 'stripe.com' },
  { name: 'Figma', domain: 'figma.com' },
  { name: 'Linear', domain: 'linear.app' },
  { name: 'Notion', domain: 'notion.so' },
  { name: 'Ramp', domain: 'ramp.com' },
  { name: 'Vercel', domain: 'vercel.com' },
  { name: 'Anthropic', domain: 'anthropic.com' },
  { name: 'OpenAI', domain: 'openai.com' },
  { name: 'Datadog', domain: 'datadoghq.com' },
  { name: 'Sentry', domain: 'sentry.io' },
  { name: 'Render', domain: 'render.com' },
  { name: 'Fly.io', domain: 'fly.io' },
  { name: 'Supabase', domain: 'supabase.com' },
  { name: 'Replicate', domain: 'replicate.com' },
  { name: 'Modal', domain: 'modal.com' },
  { name: 'Cursor', domain: 'cursor.com' },
]
const ROLES = [
  'Product Engineer', 'Frontend Engineer', 'Full-stack Engineer', 'Design Engineer',
  'Platform Engineer', 'Staff Engineer', 'Founding Engineer', 'Product Designer',
] as const

/** Build one deterministic seed row. */
function application(index: number, path: readonly PipelineStage[]): PipelineApplication {
  const company = COMPANIES[index % COMPANIES.length] ?? { name: 'Company', domain: 'example.com' }
  return {
    id: `application-${index}`,
    company: company.name,
    domain: company.domain,
    role: ROLES[index % ROLES.length] ?? 'Role',
    // Spread across a quarter so the month selector has several buckets.
    appliedAt: Date.now() - Math.round((index / 32) * 90) * 24 * 60 * 60 * 1000,
    path,
  }
}

/**
 * Seed the reviewed pipeline distribution: 32 applications, 15 replies,
 * 9 initial interviews, 5 finals, 2 offers, and one acceptance.
 * @returns the synthetic pipeline records used by the preview fixture.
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

/** One selectable calendar month. */
export interface PipelineMonth {
  /** `YYYY-MM` identity. */
  readonly id: string
  readonly year: number
  /** Zero-based month. */
  readonly month: number
  readonly label: string
}

/**
 * List the calendar months present in the pipeline, newest first.
 * @param applications - complete local pipeline.
 * @returns unique month buckets with localized labels.
 */
export function monthsOf(applications: readonly PipelineApplication[]): readonly PipelineMonth[] {
  const seen = new Map<string, PipelineMonth>()
  for (const application of applications) {
    const date = new Date(application.appliedAt)
    const year = date.getFullYear()
    const month = date.getMonth()
    const id = `${String(year)}-${String(month + 1).padStart(2, '0')}`
    if (seen.has(id)) continue
    seen.set(id, { id, year, month, label: new Date(year, month, 1).toLocaleDateString(undefined, { month: 'long', year: 'numeric' }) })
  }
  return [...seen.values()].sort((left, right) => right.id.localeCompare(left.id))
}

/**
 * Keep applications submitted in one exact calendar month.
 * @param applications - complete local pipeline.
 * @param id - `all` or a `YYYY-MM` month identity.
 * @returns applications in that month.
 */
export function withinMonth(applications: readonly PipelineApplication[], id: string): readonly PipelineApplication[] {
  if (id === 'all') return applications
  return applications.filter((application) => {
    const date = new Date(application.appliedAt)
    return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}` === id
  })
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

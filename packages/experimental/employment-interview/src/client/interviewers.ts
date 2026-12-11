/** Pre-join interviewer personas and the applied jobs a practice call can link to. @module */
import danielAvatar from './assets/agents/daniel-okafor.svg'
import mayaAvatar from './assets/agents/maya-chen.svg'
import priyaAvatar from './assets/agents/priya-raman.svg'

/** How an interviewer appears in the practice call. */
export type InterviewerMedium = 'video' | 'voice'

/** One interviewer the pre-join room can add to the call. */
export interface Interviewer {
  readonly id: string
  readonly name: string
  /** Avatar asset shown in the picker and the meeting participant row. */
  readonly avatar: string
  /** Locale key for the part this interviewer plays in the hiring loop. */
  readonly role: 'hiringManager' | 'technicalLead' | 'recruiter'
  readonly medium: InterviewerMedium
}

/** How far one application has moved through the hiring loop. */
export type AppliedJobStage = 'applied' | 'initial' | 'task' | 'final' | 'offer'

/** One application available as interview context. */
export interface AppliedJob {
  readonly id: string
  readonly company: string
  readonly role: string
  readonly stage: AppliedJobStage
}

/** The video hiring-manager interviewer selected before the user chooses another. */
export const DEFAULT_INTERVIEWER: Interviewer = {
  id: 'maya-chen', name: 'Maya Chen', avatar: mayaAvatar, role: 'hiringManager', medium: 'video',
}

/** Interviewers offered by the pre-join room, video-capable first. */
export const INTERVIEWERS: readonly Interviewer[] = [
  DEFAULT_INTERVIEWER,
  { id: 'daniel-okafor', name: 'Daniel Okafor', avatar: danielAvatar, role: 'technicalLead', medium: 'video' },
  { id: 'priya-raman', name: 'Priya Raman', avatar: priyaAvatar, role: 'recruiter', medium: 'voice' },
]

/** Applications seeded by the Employment overview, newest first. */
export const APPLIED_JOBS: readonly AppliedJob[] = [
  { id: 'stripe-product-engineer', company: 'Stripe', role: 'Product Engineer', stage: 'final' },
  { id: 'figma-design-engineer', company: 'Figma', role: 'Design Engineer', stage: 'initial' },
  { id: 'linear-platform-engineer', company: 'Linear', role: 'Platform Engineer', stage: 'task' },
  { id: 'notion-product-engineer', company: 'Notion', role: 'Product Engineer', stage: 'initial' },
  { id: 'ramp-frontend-engineer', company: 'Ramp', role: 'Frontend Engineer', stage: 'final' },
  { id: 'vercel-founding-engineer', company: 'Vercel', role: 'Founding Engineer', stage: 'initial' },
  { id: 'anthropic-staff-engineer', company: 'Anthropic', role: 'Staff Engineer', stage: 'task' },
  { id: 'supabase-fullstack-engineer', company: 'Supabase', role: 'Full-stack Engineer', stage: 'applied' },
  { id: 'sentry-platform-engineer', company: 'Sentry', role: 'Platform Engineer', stage: 'applied' },
  { id: 'datadog-frontend-engineer', company: 'Datadog', role: 'Frontend Engineer', stage: 'applied' },
]

/** Locale key for each application stage. */
export const STAGE_LABEL_KEYS = {
  applied: 'appliedStage', initial: 'initialStage', task: 'taskStage', final: 'finalStage', offer: 'offerStage',
} as const

/** Stages that mean the application already reached a conversation with the hiring team. */
const INTERVIEW_STAGES: ReadonlySet<AppliedJobStage> = new Set(['initial', 'task', 'final', 'offer'])

/**
 * List the applications that already moved to an interview stage.
 * @param jobs - complete local application list.
 * @returns applications the room suggests first.
 */
export function suggestedJobs(jobs: readonly AppliedJob[]): readonly AppliedJob[] {
  return jobs.filter(job => INTERVIEW_STAGES.has(job.stage))
}

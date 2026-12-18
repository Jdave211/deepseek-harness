/** Shared fact category and trust status vocabulary for the Employment memory and Interview stores. */
import type { FactCategory, FactStatus } from './types.ts'

/** Candidate fact categories, excluding values that must never be stored. */
export const factCategories = [
  'identity', 'experience', 'education', 'skill', 'preference', 'compensation', 'availability', 'project', 'other',
] as const satisfies readonly FactCategory[]

/** Trust statuses in increasing strength. */
export const factStatuses = ['confirmed', 'unconfirmed', 'derived'] as const satisfies readonly FactStatus[]

/** Answer bank, backlog and application records over the durable `employment_apply` domain. @module */

import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyReceipt,
} from './domain.ts'
import { applyDomain } from './domain.ts'

export type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyAnswerScope, ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyReceipt,
} from './domain.ts'

/** Normalize a question for matching across punctuation and spacing. */
export function normalizeQuestion(question: string): string {
  return question.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Scope precedence: more specific answers rank first. */
const SCOPE_RANK: Readonly<Record<ApplyAnswer['scope'], number>> = {
  company: 4, role: 3, site: 2, global: 1,
}

/** Minimum normalized length that may match as a substring rather than exactly. */
const MIN_PARTIAL_LENGTH = 6

/** Whether two normalized questions name the same requirement. */
function sameQuestion(left: string, right: string): boolean {
  if (left === right) return true
  if (left.length < MIN_PARTIAL_LENGTH || right.length < MIN_PARTIAL_LENGTH) return false
  return left.includes(right) || right.includes(left)
}

/** Whether a saved answer is visible in the supplied application context. */
function inScope(answer: ApplyAnswer, query: ApplyAnswerQuery): boolean {
  switch (answer.scope) {
    case 'global': return true
    case 'company': return answer.company !== undefined && answer.company === query.company
    case 'role': return answer.role !== undefined && answer.role === query.role
    case 'site': return answer.origin !== undefined && answer.origin === query.origin
  }
}

/** Reject a scoped answer that carries no scope value. */
function validateScope(input: ApplyAnswerInput): void {
  if (input.scope === 'company' && (input.company === undefined || input.company.trim() === '')) {
    throw new Error('company scope requires company')
  }
  if (input.scope === 'role' && (input.role === undefined || input.role.trim() === '')) {
    throw new Error('role scope requires role')
  }
  if (input.scope === 'site' && (input.origin === undefined || input.origin.trim() === '')) {
    throw new Error('site scope requires origin')
  }
}

/** Keep only the scope value the selected scope reads. */
function scopeFields(scope: ApplyAnswer['scope'], input: {
  readonly company?: string
  readonly role?: string
  readonly origin?: string
}): Pick<ApplyAnswer, 'company' | 'role' | 'origin'> {
  return {
    ...scope === 'company' && input.company !== undefined ? { company: input.company } : {},
    ...scope === 'role' && input.role !== undefined ? { role: input.role } : {},
    ...scope === 'site' && input.origin !== undefined ? { origin: input.origin } : {},
  }
}

/** Copy defined receipt fields only, so a partial receipt never becomes `undefined`-valued. */
function receiptOf(patch: ApplyReceipt): ApplyReceipt {
  return {
    kind: patch.kind,
    at: patch.at,
    ...patch.reference === undefined ? {} : { reference: patch.reference },
    ...patch.evidence === undefined ? {} : { evidence: patch.evidence },
  }
}

/**
 * Own the answer bank, backlog and application records over one open domain.
 * Reads are synchronous from the domain's committed memory; writes resolve only
 * after the record is durable.
 */
export class ApplyCore {
  private sequence = 0

  /** @param domain - the open `employment_apply` domain. */
  constructor(private readonly domain: Domain<typeof applyDomain>) {}

  /**
   * Save or replace one reusable answer.
   * @param input - question, answer, scope and optional context.
   * @returns the durable answer.
   */
  async putAnswer(input: ApplyAnswerInput): Promise<ApplyAnswer> {
    validateScope(input)
    const id = input.id ?? `answer-${String(Date.now())}-${String(++this.sequence)}`
    const answer: ApplyAnswer = {
      id,
      question: input.question,
      answer: input.answer,
      scope: input.scope,
      ...scopeFields(input.scope, input),
      updatedAt: Date.now(),
      ...input.expiresAt === undefined ? {} : { expiresAt: input.expiresAt },
    }
    await this.domain.table('answers').put(id, answer)
    return answer
  }

  /**
   * Find saved answers that match a question in the current application context.
   * @param query - question and optional company, role and origin.
   * @returns matching answers ranked by scope specificity, then recency.
   */
  findAnswers(query: ApplyAnswerQuery): ApplyAnswer[] {
    const target = normalizeQuestion(query.question)
    if (target === '') return []
    const now = Date.now()
    return [...this.domain.table('answers').entries()]
      .map(([, answer]) => answer)
      .filter(answer => (answer.expiresAt === undefined || answer.expiresAt > now) && inScope(answer, query))
      .filter(answer => sameQuestion(normalizeQuestion(answer.question), target))
      .sort((left, right) => SCOPE_RANK[right.scope] - SCOPE_RANK[left.scope] || right.updatedAt - left.updatedAt)
      .slice(0, query.limit ?? 5)
  }

  /** @returns every unexpired saved answer, newest first. */
  listAnswers(): ApplyAnswer[] {
    const now = Date.now()
    return [...this.domain.table('answers').entries()]
      .map(([, answer]) => answer)
      .filter(answer => answer.expiresAt === undefined || answer.expiresAt > now)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Delete one saved answer.
   * @param id - answer identity.
   * @returns whether a durable answer was removed.
   */
  async removeAnswer(id: string): Promise<boolean> {
    return this.domain.table('answers').delete(id)
  }

  /**
   * Create a draft application record owned by the Apply runner.
   * @param input - employer, role, URL and origin.
   * @returns the durable record.
   */
  async createApplication(input: ApplyApplicationInput): Promise<ApplyApplication> {
    const now = Date.now()
    const record: ApplyApplication = {
      id: `application-${String(now)}-${String(++this.sequence)}`,
      company: input.company,
      role: input.role,
      url: input.url,
      origin: input.origin,
      status: 'draft',
      createdAt: now,
      updatedAt: now,
      answerIds: [],
      unanswered: [],
      ...input.requisition === undefined ? {} : { requisition: input.requisition },
      ...input.resumeArtifactId === undefined ? {} : { resumeArtifactId: input.resumeArtifactId },
      ...input.resumeSha256 === undefined ? {} : { resumeSha256: input.resumeSha256 },
    }
    await this.domain.table('applications').put(record.id, record)
    return record
  }

  /**
   * Apply a patch to one application record.
   * @param id - application identity.
   * @param patch - mutable fields; submitting requires a receipt.
   * @returns the durable record, or undefined when absent.
   * @throws when a submit has no receipt to prove the outcome.
   */
  async updateApplication(id: string, patch: ApplyApplicationPatch): Promise<ApplyApplication | undefined> {
    const previous = this.getApplication(id)
    if (previous === undefined) return undefined
    if (patch.status === 'submitted' && patch.receipt === undefined && previous.receipt === undefined) {
      throw new Error('submitted status requires a portal or email receipt')
    }
    const submitted = patch.status === 'submitted' && previous.submittedAt === undefined && patch.submittedAt === undefined
    const updated: ApplyApplication = {
      ...previous,
      ...patch.url === undefined ? {} : { url: patch.url },
      ...patch.requisition === undefined ? {} : { requisition: patch.requisition },
      ...patch.resumeArtifactId === undefined ? {} : { resumeArtifactId: patch.resumeArtifactId },
      ...patch.resumeSha256 === undefined ? {} : { resumeSha256: patch.resumeSha256 },
      ...patch.answerIds === undefined ? {} : { answerIds: patch.answerIds },
      ...patch.unanswered === undefined ? {} : { unanswered: patch.unanswered },
      ...patch.receipt === undefined ? {} : { receipt: receiptOf(patch.receipt) },
      ...patch.notes === undefined ? {} : { notes: patch.notes },
      ...patch.status === undefined ? {} : { status: patch.status },
      ...patch.submittedAt === undefined ? {} : { submittedAt: patch.submittedAt },
      ...submitted ? { submittedAt: Date.now() } : {},
      updatedAt: Date.now(),
    }
    await this.domain.table('applications').put(id, updated)
    return updated
  }

  /**
   * @param id - application identity.
   * @returns the record, or undefined when absent.
   */
  getApplication(id: string): ApplyApplication | undefined {
    return this.domain.table('applications').get(id)
  }

  /**
   * List application records, newest first.
   * @param status - optional exact status filter.
   * @returns matching records.
   */
  listApplications(status?: ApplyApplicationStatus): ApplyApplication[] {
    return [...this.domain.table('applications').entries()]
      .map(([, record]) => record)
      .filter(record => status === undefined || record.status === status)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Questions still waiting on an answer, grouped across paused applications.
   * @returns one entry per distinct question, newest application first.
   */
  backlog(): ApplyBacklogEntry[] {
    const byQuestion = new Map<string, { question: string; applicationIds: string[] }>()
    for (const record of this.listApplications('paused')) {
      for (const question of record.unanswered) {
        const key = normalizeQuestion(question)
        const entry = byQuestion.get(key)
        if (entry === undefined) byQuestion.set(key, { question, applicationIds: [record.id] })
        else entry.applicationIds.push(record.id)
      }
    }
    return [...byQuestion.values()]
  }
}

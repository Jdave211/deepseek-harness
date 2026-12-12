/** Answer bank, backlog and application records over the durable `employment_apply` domain. @module */

import { HarnessError } from '@deepseek-ai/dsh-error'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyPosting, ApplyPostingInput,
  ApplyPostingPatch, ApplyPostingStatus, ApplyReceipt,
} from './domain.ts'
import { applyDomain } from './domain.ts'

export type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyAnswerScope, ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyPosting,
  ApplyPostingInput, ApplyPostingPatch, ApplyPostingStatus, ApplyReceipt, ApplyStage,
} from './domain.ts'

/** Running limits the automation policy supplies; absent limits leave the store uncapped. */
export interface ApplyLimits {
  readonly perRun: number
  readonly weeklyCap: number
}

/** A refused write because the configured run or weekly cap is already reached. */
export class ApplyLimitError extends HarnessError {
  /** @param message - which cap is reached and what has to change before retrying. */
  constructor(message: string) {
    super(message, 'APPLY_LIMIT_REACHED')
    this.name = 'ApplyLimitError'
  }
}

/** Rolling window the weekly cap counts over. */
const WEEK_MS = 7 * 24 * 60 * 60 * 1000

/**
 * Normalize a question for matching across punctuation and spacing.
 * @param question - question text as written by a portal or the user.
 * @returns lowercase words separated by single spaces.
 */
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

  /**
   * @param domain - the open `employment_apply` domain.
   * @param limits - current automation limits, read on every write so a saved
   * change applies without reopening the domain.
   */
  constructor(
    private readonly domain: Domain<typeof applyDomain>,
    private readonly limits?: () => ApplyLimits | undefined,
  ) {}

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

  /**
   * List every unexpired saved answer.
   * @returns the answers, newest first.
   */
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
   *
   * One URL holds one live record, so a repeated scheduled run updates the
   * existing application instead of applying twice. The configured weekly and
   * per-run caps are checked here, at the write that would exceed them.
   * @param input - employer, role, URL and origin.
   * @param sessionId - Session whose run creates the record.
   * @returns the durable record.
   * @throws {ApplyLimitError} when a cap is already reached.
   */
  async createApplication(input: ApplyApplicationInput, sessionId?: string): Promise<ApplyApplication> {
    const duplicate = this.listApplications().find(record => record.url === input.url
      && record.status !== 'failed' && record.status !== 'withdrawn')
    if (duplicate !== undefined) {
      throw new ApplyLimitError(`An application record for ${input.url} already exists (${duplicate.id}). Update that record instead of creating another.`)
    }
    this.enforceLimits(sessionId)
    const now = Date.now()
    const posting = this.findPostingFor(input.origin, input.requisition, input.url)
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
      ...sessionId === undefined ? {} : { createdBy: sessionId },
      ...posting === undefined ? {} : { postingId: posting.id },
    }
    await this.domain.table('applications').put(record.id, record)
    if (posting !== undefined && posting.status !== 'applied') {
      await this.domain.table('postings').put(posting.id, { ...posting, status: 'applied', updatedAt: now })
    }
    return record
  }

  /**
   * Refuse a new record once the weekly cap or this run's cap is reached.
   * @param sessionId - Session whose run creates the record, if known.
   * @throws {ApplyLimitError} naming the reached cap.
   */
  private enforceLimits(sessionId: string | undefined): void {
    const limits = this.limits?.()
    if (limits === undefined) return
    const now = Date.now()
    const recent = this.listApplications().filter(record => now - record.createdAt < WEEK_MS)
    if (recent.length >= limits.weeklyCap) {
      throw new ApplyLimitError(`Weekly application cap reached: ${String(recent.length)} applications were created in the last seven days. Reconcile existing records before creating another.`)
    }
    if (sessionId === undefined) return
    const inRun = recent.filter(record => record.createdBy === sessionId)
    if (inRun.length >= limits.perRun) {
      throw new ApplyLimitError(`Run application cap reached: this session created ${String(inRun.length)} applications. Start a new run or raise Applications per run in Settings → Apply automation.`)
    }
  }

  /**
   * Apply a patch to one application record.
   * @param id - application identity.
   * @param patch - mutable fields; submitting requires a receipt and a tailored resume.
   * @returns the durable record, or undefined when absent.
   * @throws when a submit has no receipt to prove the outcome or no resume to submit.
   */
  async updateApplication(id: string, patch: ApplyApplicationPatch): Promise<ApplyApplication | undefined> {
    const previous = this.getApplication(id)
    if (previous === undefined) return undefined
    if (patch.status === 'submitted' && patch.receipt === undefined && previous.receipt === undefined) {
      throw new Error('submitted status requires a portal or email receipt')
    }
    if (patch.status === 'submitted') {
      const artifact = patch.resumeArtifactId ?? previous.resumeArtifactId
      const sha256 = patch.resumeSha256 ?? previous.resumeSha256
      if (artifact === undefined || sha256 === undefined) {
        throw new Error('submitted status requires the tailored resume artifact id and sha256 returned by resume_tailor')
      }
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
      ...patch.stage === undefined ? {} : { stage: patch.stage },
      ...patch.submittedAt === undefined ? {} : { submittedAt: patch.submittedAt },
      ...submitted ? { submittedAt: Date.now() } : {},
      ...patch.status === 'submitted' && patch.stage === undefined && previous.stage === undefined ? { stage: 'applied' as const } : {},
      updatedAt: Date.now(),
    }
    await this.domain.table('applications').put(id, updated)
    return updated
  }

  /**
   * Read one application record.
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
   * Save one sourced posting, matching an earlier save of the same role.
   *
   * A posting describes a role before it becomes an application: the run saves
   * what it found, then creates the application record from it. Re-saving keeps
   * one record per role instead of a new row per search.
   * @param input - employer, role, URL, origin and optional details.
   * @returns the durable posting and whether this call created it.
   */
  async savePosting(input: ApplyPostingInput): Promise<{ posting: ApplyPosting; created: boolean }> {
    const now = Date.now()
    const existing = this.findPostingFor(input.origin, input.requisition, input.url)
    if (existing !== undefined) {
      const posting: ApplyPosting = {
        ...existing,
        status: existing.status === 'dismissed' ? 'sourced' : existing.status,
        ...input.location === undefined ? {} : { location: input.location },
        ...input.salary === undefined ? {} : { salary: input.salary },
        ...input.source === undefined ? {} : { source: input.source },
        ...input.notes === undefined ? {} : { notes: input.notes },
        updatedAt: now,
      }
      await this.domain.table('postings').put(posting.id, posting)
      return { posting, created: false }
    }
    const posting: ApplyPosting = {
      id: `posting-${String(now)}-${String(++this.sequence)}`,
      company: input.company,
      role: input.role,
      url: input.url,
      origin: input.origin,
      status: 'sourced',
      discoveredAt: now,
      updatedAt: now,
      ...input.requisition === undefined ? {} : { requisition: input.requisition },
      ...input.location === undefined ? {} : { location: input.location },
      ...input.salary === undefined ? {} : { salary: input.salary },
      ...input.source === undefined ? {} : { source: input.source },
      ...input.notes === undefined ? {} : { notes: input.notes },
    }
    await this.domain.table('postings').put(posting.id, posting)
    return { posting, created: true }
  }

  /**
   * Find the sourced posting behind one role.
   * @param origin - exact site origin.
   * @param requisition - employer requisition, when known.
   * @param url - application URL.
   * @returns the matching posting, preferring the requisition identity.
   */
  private findPostingFor(origin: string, requisition: string | undefined, url: string): ApplyPosting | undefined {
    const postings = [...this.domain.table('postings').entries()].map(([, posting]) => posting)
    return postings.find(posting => requisition !== undefined && posting.origin === origin && posting.requisition === requisition)
      ?? postings.find(posting => posting.url === url)
  }

  /**
   * List sourced postings, newest first.
   * @param status - optional exact status filter.
   * @returns matching postings.
   */
  listPostings(status?: ApplyPostingStatus): ApplyPosting[] {
    return [...this.domain.table('postings').entries()]
      .map(([, posting]) => posting)
      .filter(posting => status === undefined || posting.status === status)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Change one sourced posting's status or details.
   * @param id - posting identity.
   * @param patch - mutable fields.
   * @returns the updated posting, or undefined when absent.
   */
  async updatePosting(id: string, patch: ApplyPostingPatch): Promise<ApplyPosting | undefined> {
    const previous = this.domain.table('postings').get(id)
    if (previous === undefined) return undefined
    const updated: ApplyPosting = {
      ...previous,
      ...patch.status === undefined ? {} : { status: patch.status },
      ...patch.notes === undefined ? {} : { notes: patch.notes },
      ...patch.location === undefined ? {} : { location: patch.location },
      ...patch.salary === undefined ? {} : { salary: patch.salary },
      updatedAt: Date.now(),
    }
    await this.domain.table('postings').put(id, updated)
    return updated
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

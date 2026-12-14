/** Answer bank, backlog and application records over the durable `employment_apply` domain. @module */

import { createHash } from 'node:crypto'
import { HarnessError } from '@deepseek-ai/dsh-error'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyCoverage, ApplyDiscovery,
  ApplyDiscoveryInput, ApplyFit, ApplyFitInput, ApplyFitStaleness, ApplyPosting, ApplyPostingInput,
  ApplyPostingPatch, ApplyPostingSave, ApplyPostingStatus, ApplyReceipt, ApplyUpload, ApplyUploadInput,
  ApplyAccount, ApplyAccountInput, ApplyDraft, ApplyDraftInput, ApplyDraftResumeRequest,
  ApplySubmission, ApplySubmissionInput, ApplySubmissionOutcome,
} from './domain.ts'
import { applyDomain } from './domain.ts'

export type {
  ApplyAnswer, ApplyAnswerInput, ApplyAnswerQuery, ApplyApplication, ApplyApplicationInput,
  ApplyAnswerScope, ApplyApplicationPatch, ApplyApplicationStatus, ApplyBacklogEntry, ApplyCoverage,
  ApplyCoverageOutcome, ApplyDiscovery, ApplyDiscoveryInput, ApplyFactRevision, ApplyFit, ApplyFitCriterion,
  ApplyFitInput, ApplyFitStaleness, ApplyFitVerdict, ApplyJdInput, ApplyJdSnapshot, ApplyPosting,
  ApplyPostingInput, ApplyPostingPatch, ApplyPostingSave, ApplyPostingStatus, ApplyReceipt, ApplyStage,
  ApplyUpload, ApplyUploadInput, ApplyAccount, ApplyAccountInput, ApplyAccountState, ApplyDraft,
  ApplyDraftField, ApplyDraftInput, ApplyDraftResumeRequest, ApplyDraftStatus,
  ApplySubmission, ApplySubmissionEvidence, ApplySubmissionInput, ApplySubmissionOutcome, ApplySubmissionState,
} from './domain.ts'

/** Running limits the automation policy supplies; absent limits leave the store uncapped. */
export interface ApplyLimits {
  readonly perRun: number
  readonly weeklyCap: number
}

/** Current main-memory facts a draft may bind, resolved by the Host service. */
export interface ApplyEvidence {
  /** @param factId - logical fact identity. @returns the current version, or undefined when absent. */
  factVersion(factId: string): number | undefined
  /** @param roleId - exact role identity. @returns whether the role exists. */
  hasRole(roleId: string): boolean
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

/** Query parameters that identify a campaign or referrer, not a distinct role. */
const TRACKING_PARAMETERS = new Set([
  'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content', 'utm_id',
  'gclid', 'fbclid', 'msclkid', 'mc_cid', 'mc_eid', '_ga', 'ref', 'referrer',
  'source', 'lever-source', 'gh_src',
])

/**
 * Canonical form of a posting URL for alias matching.
 *
 * The tenant stays the exact `origin`; this function removes only differences
 * that cannot name a different role: scheme case, default ports, fragments,
 * trailing slashes and campaign parameters.
 * @param raw - URL supplied by a run or stored on a posting.
 * @returns a stable absolute URL.
 * @throws when the value is not an HTTP(S) URL.
 */
export function canonicalPostingUrl(raw: string): string {
  const url = new URL(raw)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`posting URL must use http or https: ${raw}`)
  }
  url.hash = ''
  url.hostname = url.hostname.toLowerCase()
  if ((url.protocol === 'https:' && url.port === '443') || (url.protocol === 'http:' && url.port === '80')) url.port = ''
  for (const key of [...url.searchParams.keys()]) {
    if (TRACKING_PARAMETERS.has(key.toLowerCase())) url.searchParams.delete(key)
  }
  url.searchParams.sort()
  if (url.pathname.length > 1) url.pathname = url.pathname.replace(/\/+$/u, '')
  return url.toString()
}

/**
 * Canonicalize a stored URL without letting one malformed legacy record break a listing.
 * @param raw - stored URL.
 * @returns the canonical URL, or the stored value when it cannot be parsed.
 */
function canonicalOrSelf(raw: string): string {
  try {
    return canonicalPostingUrl(raw)
  } catch (_invalidUrl) {
    return raw
  }
}

/**
 * Read the exact site origin of a URL or origin string.
 * @param value - URL or origin.
 * @returns its HTTP(S) origin.
 */
function originOf(value: string): string {
  const origin = new URL(canonicalOrSelf(value)).origin
  if (origin === 'null') throw new Error(`expected an absolute posting URL: ${value}`)
  return origin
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

/** Copy a requisition only when one is known. */
function postingRequisition(current: string | undefined, incoming: string | undefined): Pick<ApplyPosting, 'requisition'> {
  const value = current ?? incoming
  return value === undefined ? {} : { requisition: value }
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
    private readonly evidence?: ApplyEvidence,
  ) {}

  /** Serialize read-then-write operations in this Host core. */
  private writes: Promise<unknown> = Promise.resolve()

  /**
   * Run one operation after earlier operations settle, preserving its rejection.
   *
   * Never await a public serialized method from work already on this chain; it
   * would wait on itself and deadlock.
   * @param work - operation to serialize.
   * @returns the operation result.
   */
  private serialize<T>(work: () => Promise<T>): Promise<T> {
    const task = this.writes.then(work, work)
    this.writes = task.then(() => undefined, () => undefined)
    return task
  }

  /**
   * Enforce current facts, role and account for one draft.
   * @param factRevisions - exact fact versions the draft binds.
   * @param roleId - optional memory role identity.
   * @param accountId - optional account record identity.
   * @param origin - exact tenant origin.
   * @throws when a bound fact, role or account is missing or belongs to another tenant.
   */
  private validateDraftEvidence(factRevisions: readonly { factId: string; version: number }[],
    roleId: string | undefined, accountId: string | undefined, origin: string): void {
    if (factRevisions.length > 0 && this.evidence === undefined) throw new Error('draft fact checks require main memory')
    for (const revision of factRevisions) {
      if (this.evidence?.factVersion(revision.factId) !== revision.version) {
        throw new Error(`unknown fact version ${revision.factId}@${String(revision.version)}`)
      }
    }
    if (roleId !== undefined && this.evidence?.hasRole(roleId) !== true) throw new Error(`unknown role ${roleId}`)
    if (accountId !== undefined) {
      const account = [...this.domain.table('accounts').entries()].map(([, value]) => value)
        .find(candidate => candidate.id === accountId)
      if (account === undefined) throw new Error(`unknown account ${accountId}`)
      if (account.origin !== origin) throw new Error(`account ${accountId} belongs to ${account.origin}, not ${origin}`)
    }
  }

  /**
   * Save or replace one reusable answer.
   * @param input - question, answer, scope and optional context.
   * @returns the durable answer.
   */
  async putAnswer(input: ApplyAnswerInput): Promise<ApplyAnswer> {
    validateScope(input)
    const id = input.id ?? `answer-${String(Date.now())}-${String(++this.sequence)}`
    const previous = input.id === undefined ? undefined : this.domain.table('answers').get(input.id)
    const answer: ApplyAnswer = {
      id,
      question: input.question,
      answer: input.answer,
      scope: input.scope,
      revision: (previous?.revision ?? 0) + 1,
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
  createApplication(input: ApplyApplicationInput, sessionId?: string): Promise<ApplyApplication> {
    return this.serialize(() => this.createApplicationNow(input, sessionId))
  }

  /** Create one application while the write chain holds. */
  private async createApplicationNow(input: ApplyApplicationInput, sessionId?: string): Promise<ApplyApplication> {
    const canonical = canonicalPostingUrl(input.url)
    const tenant = originOf(input.origin)
    if (originOf(canonical) !== tenant) {
      throw new Error(`application URL ${input.url} is not on the supplied origin ${input.origin}`)
    }
    const posting = this.findPostingFor(tenant, input.requisition, [canonical])
    const duplicate = this.listApplications().find((record) => {
      if (record.status === 'failed' || record.status === 'withdrawn') return false
      if (posting !== undefined && record.postingId === posting.id) return true
      if (canonicalOrSelf(record.url) !== canonical) return false
      return input.requisition === undefined || record.requisition === undefined || input.requisition === record.requisition
    })
    if (duplicate !== undefined) {
      throw new ApplyLimitError(`An application record for this role already exists (${duplicate.id}). Update that record instead of creating another.`)
    }
    this.enforceLimits(sessionId)
    const now = Date.now()
    const postingJdSha256 = posting?.jdSnapshots.at(-1)?.sha256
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
      ...postingJdSha256 === undefined ? {} : { postingJdSha256 },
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
   * Save one sourced posting, merging every URL alias of the same tenant and requisition.
   *
   * A posting describes a role before it becomes an application: the run saves
   * what it found, then creates the application record from it. Re-saving keeps
   * one record per role instead of a new row per search. A supplied JD whose
   * hash differs from the latest capture appends an immutable snapshot and marks
   * draft or paused applications created from this posting stale.
   * @param input - employer, role, URL, origin, optional aliases and JD capture.
   * @returns the durable posting, whether it was created, and JD invalidation.
   */
  savePosting(input: ApplyPostingInput): Promise<ApplyPostingSave> {
    return this.serialize(() => this.savePostingNow(input))
  }

  /** Save one posting while the write chain holds. */
  private async savePostingNow(input: ApplyPostingInput): Promise<ApplyPostingSave> {
    const now = Date.now()
    const canonical = canonicalPostingUrl(input.url)
    const tenant = originOf(input.origin)
    if (originOf(canonical) !== tenant) {
      throw new Error(`posting URL ${input.url} is not on the supplied origin ${input.origin}`)
    }
    const aliases = [...new Set([canonical, ...(input.aliases ?? []).map((alias) => {
      const value = canonicalPostingUrl(alias)
      if (originOf(value) !== tenant) throw new Error(`alias ${alias} is not on the supplied origin ${input.origin}`)
      return value
    })])]
    const existing = this.findPostingFor(tenant, input.requisition, aliases)
    if (existing !== undefined) {
      let jdSnapshots = [...existing.jdSnapshots]
      let jdChanged = false
      if (input.jd !== undefined) {
        const jdUrl = this.jdSnapshotUrl(input.jd.url, tenant)
        const prior = jdSnapshots.at(-1)
        if (prior?.sha256 !== input.jd.sha256) {
          jdSnapshots = [...jdSnapshots, {
            url: jdUrl,
            sha256: input.jd.sha256,
            capturedAt: now,
            ...input.jd.title === undefined ? {} : { title: input.jd.title },
            ...input.jd.source === undefined ? {} : { source: input.jd.source },
            ...input.jd.text === undefined ? {} : { text: input.jd.text },
          }]
          jdChanged = prior !== undefined
        }
      }
      const posting: ApplyPosting = {
        ...existing,
        aliases: [...new Set([...existing.aliases, ...aliases])],
        jdSnapshots,
        ...postingRequisition(existing.requisition, input.requisition),
        status: existing.status === 'dismissed' ? 'sourced' : existing.status,
        ...input.location === undefined ? {} : { location: input.location },
        ...input.salary === undefined ? {} : { salary: input.salary },
        ...input.source === undefined ? {} : { source: input.source },
        ...input.notes === undefined ? {} : { notes: input.notes },
        ...jdChanged ? { jdChangedAt: now } : {},
        updatedAt: now,
      }
      await this.domain.table('postings').put(posting.id, posting)
      return { posting, created: false, jdChanged, staleApplicationIds: await this.markJdStale(posting.id, now) }
    }
    const jdSnapshots = input.jd === undefined ? [] : [{
      url: this.jdSnapshotUrl(input.jd.url, tenant),
      sha256: input.jd.sha256,
      capturedAt: now,
      ...input.jd.title === undefined ? {} : { title: input.jd.title },
      ...input.jd.source === undefined ? {} : { source: input.jd.source },
      ...input.jd.text === undefined ? {} : { text: input.jd.text },
    }]
    const posting: ApplyPosting = {
      id: `posting-${String(now)}-${String(++this.sequence)}`,
      company: input.company,
      role: input.role,
      url: input.url,
      origin: tenant,
      status: 'sourced',
      aliases,
      jdSnapshots,
      discoveredAt: now,
      updatedAt: now,
      ...input.requisition === undefined ? {} : { requisition: input.requisition },
      ...input.location === undefined ? {} : { location: input.location },
      ...input.salary === undefined ? {} : { salary: input.salary },
      ...input.source === undefined ? {} : { source: input.source },
      ...input.notes === undefined ? {} : { notes: input.notes },
    }
    await this.domain.table('postings').put(posting.id, posting)
    return { posting, created: true, jdChanged: false, staleApplicationIds: [] }
  }

  /**
   * Validate one JD capture URL and hash against the posting tenant.
   * @param url - primary-source JD URL.
   * @param tenant - exact posting origin.
   * @returns the canonical JD URL.
   */
  private jdSnapshotUrl(url: string, tenant: string): string {
    const canonical = canonicalPostingUrl(url)
    if (originOf(canonical) !== tenant) throw new Error(`JD URL ${url} is not on the posting origin ${tenant}`)
    return canonical
  }

  /**
   * Reconcile dependent records with the posting's current JD capture.
   *
   * Each record is updated only while it differs, so a retry after a partial
   * write finishes the remaining marks and a JD restored to an earlier hash
   * clears a stale flag.
   * @param postingId - posting whose JD gained a snapshot.
   * @param at - observation time.
   * @returns the records whose current JD hash differs.
   */
  private async markJdStale(postingId: string, at: number): Promise<string[]> {
    const stale: string[] = []
    for (const record of this.listApplications()) {
      if (record.postingId !== postingId) continue
      if (record.status !== 'draft' && record.status !== 'paused') continue
      if (this.jdDiffers(record)) {
        stale.push(record.id)
        if (record.staleReason !== 'jd-changed') {
          await this.domain.table('applications').put(record.id, { ...record, staleReason: 'jd-changed', staleAt: at })
        }
      } else if (record.staleReason === 'jd-changed') {
        const { staleReason: _reason, staleAt: _at, ...current } = record
        await this.domain.table('applications').put(record.id, current)
      }
    }
    return stale
  }

  /**
   * Whether an application's saved JD evidence differs from its posting's latest capture.
   * @param application - application record.
   * @returns true when both hashes are known and differ, or the record is marked stale.
   */
  isApplicationStale(application: ApplyApplication): boolean {
    return application.staleReason === 'jd-changed' || this.jdDiffers(application)
  }

  /** Compare the record's bound JD hash with the posting's current snapshot. */
  private jdDiffers(application: ApplyApplication): boolean {
    if (application.postingId === undefined || application.postingJdSha256 === undefined) return false
    const posting = this.domain.table('postings').get(application.postingId)
    const latest = posting?.jdSnapshots.at(-1)?.sha256
    return latest !== undefined && latest !== application.postingJdSha256
  }

  /**
   * Find the sourced posting behind one role.
   *
   * A requisition match wins. A URL or alias match is accepted only when it does
   * not contradict a recorded requisition, so two requisitions on one tenant
   * never collapse into one posting.
   * @param origin - exact site origin.
   * @param requisition - employer requisition, when known.
   * @param urls - canonical URLs naming the role.
   * @returns the matching posting, oldest first.
   */
  private findPostingFor(origin: string, requisition: string | undefined, urls: readonly string[]): ApplyPosting | undefined {
    const postings = [...this.domain.table('postings').entries()]
      .map(([, posting]) => posting)
      .filter((posting) => {
        try {
          return originOf(posting.origin) === origin
        } catch (_invalidOrigin) {
          return posting.origin === origin
        }
      })
    if (requisition !== undefined) {
      const exact = postings.find(posting => posting.requisition === requisition)
      if (exact !== undefined) return exact
    }
    return postings
      .filter(posting => requisition === undefined || posting.requisition === undefined || posting.requisition === requisition)
      .filter((posting) => {
        const known = new Set([canonicalOrSelf(posting.url), ...posting.aliases.map(canonicalOrSelf)])
        return urls.some(url => known.has(url))
      })
      .sort((left, right) => left.discoveredAt - right.discoveredAt)[0]
  }

  /**
   * Save one role-fit evaluation bound to the posting's current JD capture.
   *
   * Every criterion must cite at least one bound fact or JD excerpt, and every
   * cited fact identity must appear in the fit's revision list, so model prose
   * alone cannot become evidence.
   * @param input - posting, optional role, JD hash, fact revisions and criteria.
   * @returns the durable fit.
   * @throws when the posting, JD hash, revisions or evidence are missing or inconsistent.
   */
  async saveFit(input: ApplyFitInput): Promise<ApplyFit> {
    const posting = this.domain.table('postings').get(input.postingId)
    if (posting === undefined) throw new Error(`unknown posting ${input.postingId}`)
    const latest = posting.jdSnapshots.at(-1)?.sha256
    if (latest === undefined) throw new Error('fit requires a captured JD for this posting')
    if (latest !== input.jdSha256) throw new Error('fit JD hash does not match the posting\'s current JD snapshot')
    if (input.factRevisions.length === 0) throw new Error('fit requires at least one fact revision')
    const bound = new Set<string>()
    for (const revision of input.factRevisions) {
      if (revision.factId.trim() === '' || !Number.isInteger(revision.version) || revision.version < 1) {
        throw new Error('fit fact revisions require a fact ID and positive version')
      }
      if (bound.has(revision.factId)) throw new Error(`fit repeats fact ${revision.factId}`)
      bound.add(revision.factId)
    }
    if (input.criteria.length === 0) throw new Error('fit requires at least one rubric criterion')
    for (const criterion of input.criteria) {
      if (criterion.criterion.trim() === '') throw new Error('fit criterion requires text')
      if (criterion.factIds.length + criterion.jdQuotes.length === 0) {
        throw new Error(`fit criterion "${criterion.criterion}" requires fact or JD evidence`)
      }
      for (const factId of criterion.factIds) {
        if (!bound.has(factId)) throw new Error(`fit criterion cites unbound fact ${factId}`)
      }
      if (criterion.jdQuotes.some(quote => quote.trim() === '')) throw new Error('fit JD quotes require text')
      if (criterion.jdQuotes.length > 0) {
        const evidence = posting.jdSnapshots.at(-1)?.text
        if (evidence === undefined) throw new Error('fit JD quotes require retained JD text on the posting')
        const retained = evidence.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
        for (const quote of criterion.jdQuotes) {
          const normalized = quote.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLowerCase()
          if (!retained.includes(normalized)) throw new Error(`fit JD quote is not in the retained JD: ${quote}`)
        }
      }
    }
    const fit: ApplyFit = {
      id: `fit-${String(Date.now())}-${String(++this.sequence)}`,
      postingId: input.postingId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      jdSha256: input.jdSha256,
      factRevisions: input.factRevisions.map(revision => ({ ...revision })),
      rubricVersion: input.rubricVersion,
      criteria: input.criteria.map(criterion => ({
        criterion: criterion.criterion,
        verdict: criterion.verdict,
        factIds: [...criterion.factIds],
        jdQuotes: [...criterion.jdQuotes],
      })),
      createdAt: Date.now(),
    }
    await this.domain.table('fits').put(fit.id, fit)
    return fit
  }

  /**
   * Read one fit record.
   * @param id - fit identity.
   * @returns the fit, or undefined when absent.
   */
  getFit(id: string): ApplyFit | undefined {
    return this.domain.table('fits').get(id)
  }

  /**
   * List fit records, newest first.
   * @param postingId - optional exact posting filter.
   * @returns matching fits.
   */
  listFits(postingId?: string): ApplyFit[] {
    return [...this.domain.table('fits').entries()]
      .map(([, fit]) => fit)
      .filter(fit => postingId === undefined || fit.postingId === postingId)
      .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id))
  }

  /**
   * Compare a fit's JD binding with the posting's current capture.
   * @param fit - fit record.
   * @returns whether the JD changed, with the affected posting named.
   */
  fitStaleness(fit: ApplyFit): ApplyFitStaleness {
    const posting = this.domain.table('postings').get(fit.postingId)
    if (posting === undefined) return { stale: true, reasons: [`posting ${fit.postingId} is missing`] }
    const latest = posting.jdSnapshots.at(-1)?.sha256
    if (latest === undefined) return { stale: true, reasons: [`posting ${fit.postingId} has no JD capture`] }
    if (latest !== fit.jdSha256) {
      return { stale: true, reasons: [`posting ${fit.postingId} JD moved from ${fit.jdSha256} to ${latest}`] }
    }
    return { stale: false, reasons: [] }
  }

  /**
   * Persist the portal-parsed fields observed after one resume upload.
   *
   * The posting must still carry the JD snapshot the upload was bound to, and
   * the normalized hash is computed here rather than trusted from a caller.
   * @param input - posting, binding, artifact hash and normalized portal text.
   * @returns the durable upload record.
   * @throws when the posting or its current JD, the binding or the parsed text is invalid.
   */
  async recordUpload(input: ApplyUploadInput): Promise<ApplyUpload> {
    const posting = this.domain.table('postings').get(input.postingId)
    if (posting === undefined) throw new Error(`unknown posting ${input.postingId}`)
    const currentJd = posting.jdSnapshots.at(-1)?.sha256
    if (currentJd === undefined) throw new Error('upload evidence requires a captured JD for this posting')
    if (currentJd !== input.jdSha256) throw new Error('upload JD hash does not match the posting\'s current JD snapshot')
    if (input.parsedFields.trim() === '') throw new Error('upload requires non-empty portal-parsed fields')
    if (input.factRevisions.length === 0) throw new Error('upload requires at least one fact revision')
    const parsedFields = input.parsedFields.normalize('NFKC').replace(/\s+/gu, ' ').trim()
    const upload: ApplyUpload = {
      id: `upload-${String(Date.now())}-${String(++this.sequence)}`,
      postingId: input.postingId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      jdSha256: input.jdSha256,
      artifactSha256: input.artifactSha256,
      parsedFields,
      parsedFieldsSha256: createHash('sha256').update(parsedFields).digest('hex'),
      factRevisions: input.factRevisions.map(revision => ({ ...revision })),
      at: Date.now(),
    }
    await this.domain.table('uploads').put(upload.id, upload)
    return upload
  }

  /**
   * Read one upload record.
   * @param id - upload identity.
   * @returns the upload, or undefined when absent.
   */
  getUpload(id: string): ApplyUpload | undefined {
    return this.domain.table('uploads').get(id)
  }

  /**
   * List upload records, newest first.
   * @param postingId - optional exact posting filter.
   * @returns matching uploads.
   */
  listUploads(postingId?: string): ApplyUpload[] {
    return [...this.domain.table('uploads').entries()]
      .map(([, upload]) => upload)
      .filter(upload => postingId === undefined || upload.postingId === postingId)
      .sort((left, right) => right.at - left.at || right.id.localeCompare(left.id))
  }

  /**
   * Save the known account state for one exact portal tenant.
   *
   * One record exists per origin; a later observation updates it instead of
   * producing a second tenant row. A `needs_user` state requires a reason, and
   * credential values never enter this record.
   * @param input - tenant origin, state and optional references.
   * @returns the durable account record.
   * @throws when the origin is not HTTP(S) or a user-action state has no reason.
   */
  saveAccount(input: ApplyAccountInput): Promise<ApplyAccount> {
    return this.serialize(() => this.saveAccountNow(input))
  }

  /** Apply one account observation while the write chain holds. */
  private async saveAccountNow(input: ApplyAccountInput): Promise<ApplyAccount> {
    const origin = originOf(input.origin)
    if (input.state === 'needs_user' && (input.reason === undefined || input.reason.trim() === '')) {
      throw new Error('needs_user account state requires a reason')
    }
    const now = Date.now()
    const entry = [...this.domain.table('accounts').entries()].find(([, value]) => value.origin === origin)
    const existing = entry?.[1]
    if (input.state === 'created' && (existing?.state === 'existing' || existing?.state === 'created')) {
      throw new Error(`cannot change a ${existing.state} account to created`)
    }
    if (input.state === 'existing' && input.credentialRef === undefined && input.authKind !== 'sso') {
      throw new Error('existing account requires a credential reference or an SSO note')
    }
    if (input.state === 'created' && input.credentialRef === undefined) {
      throw new Error('created account requires the generated credential reference')
    }
    const account: ApplyAccount = {
      id: existing?.id ?? `account-${String(now)}-${String(++this.sequence)}`,
      origin,
      state: input.state,
      ...input.credentialRef === undefined ? {} : { credentialRef: input.credentialRef },
      ...input.verificationRef === undefined ? {} : { verificationRef: input.verificationRef },
      ...input.authKind === undefined ? {} : { authKind: input.authKind },
      ...input.reason === undefined ? {} : { reason: input.reason },
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.domain.table('accounts').put(entry?.[0] ?? origin, account)
    return account
  }

  /**
   * Collapse legacy duplicate account and draft rows left before deterministic keys.
   *
   * Accounts keep the most recently updated row per tenant and repoint drafts.
   * Drafts keep the highest form revision per posting and repoint submissions.
   * @returns the number of duplicate rows removed.
   */
  async reconcileDuplicates(): Promise<number> {
    return this.serialize(async () => {
      let removed = 0
      const accountGroups = new Map<string, [string, ApplyAccount][]>()
      for (const entry of this.domain.table('accounts').entries()) {
        const group = accountGroups.get(entry[1].origin) ?? []
        group.push(entry)
        accountGroups.set(entry[1].origin, group)
      }
      for (const group of accountGroups.values()) {
        if (group.length < 2) continue
        group.sort((left, right) => right[1].updatedAt - left[1].updatedAt)
        const first = group[0]
        if (first === undefined) continue
        const kept = first[1]
        for (const [key, account] of group.slice(1)) {
          for (const [draftKey, draft] of this.domain.table('drafts').entries()) {
            if (draft.accountId === account.id) {
              await this.domain.table('drafts').put(draftKey, { ...draft, accountId: kept.id })
            }
          }
          await this.domain.table('accounts').delete(key)
          removed += 1
        }
      }
      const draftGroups = new Map<string, [string, ApplyDraft][]>()
      for (const entry of this.domain.table('drafts').entries()) {
        const group = draftGroups.get(entry[1].postingId) ?? []
        group.push(entry)
        draftGroups.set(entry[1].postingId, group)
      }
      for (const group of draftGroups.values()) {
        if (group.length < 2) continue
        group.sort((left, right) => right[1].formRevision - left[1].formRevision || right[1].updatedAt - left[1].updatedAt)
        const first = group[0]
        if (first === undefined) continue
        const kept = first[1]
        for (const [key, draft] of group.slice(1)) {
          for (const [submissionKey, submission] of this.domain.table('submissions').entries()) {
            if (submission.draftId === draft.id) {
              await this.domain.table('submissions').put(submissionKey, { ...submission, draftId: kept.id })
            }
          }
          await this.domain.table('drafts').delete(key)
          removed += 1
        }
      }
      return removed
    })
  }

  /**
   * Read the account record for one tenant.
   * @param origin - exact portal origin.
   * @returns the account, or undefined when never recorded.
   */
  accountFor(origin: string): ApplyAccount | undefined {
    const tenant = originOf(origin)
    return [...this.domain.table('accounts').entries()]
      .map(([, account]) => account)
      .find(account => account.origin === tenant)
  }

  /**
   * List account records.
   * @returns accounts newest first.
   */
  listAccounts(): ApplyAccount[] {
    return [...this.domain.table('accounts').entries()]
      .map(([, account]) => account)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Save or replace the current form draft for one posting.
   *
   * The draft binds the posting's current JD capture, the resume artifact and
   * fact revisions, the answer IDs used and a hash of the normalized fields.
   * Saving again increments the form revision, so an older resume request is
   * refused rather than silently refilling a different form.
   * @param input - posting, JD, fields, answers and optional blockers.
   * @returns the durable draft.
   * @throws when the posting, JD binding, fields, resume or blockers are invalid.
   */
  saveDraft(input: ApplyDraftInput): Promise<ApplyDraft> {
    return this.serialize(() => this.saveDraftNow(input))
  }

  /** Apply one draft write while the write chain holds. */
  private async saveDraftNow(input: ApplyDraftInput): Promise<ApplyDraft> {
    const posting = this.domain.table('postings').get(input.postingId)
    if (posting === undefined) throw new Error(`unknown posting ${input.postingId}`)
    const currentJd = posting.jdSnapshots.at(-1)?.sha256
    if (currentJd === undefined) throw new Error('draft requires a captured JD for this posting')
    if (currentJd !== input.jdSha256) throw new Error('draft JD hash does not match the posting\'s current JD snapshot')
    if (originOf(input.origin) !== originOf(posting.origin)) throw new Error('draft origin does not match the posting tenant')
    if ((input.resumeArtifactId === undefined) !== (input.resumeSha256 === undefined)) {
      throw new Error('draft resume binding requires both the artifact id and sha256')
    }
    const factRevisions = [...input.factRevisions ?? []]
    const boundFacts = new Set<string>()
    for (const revision of factRevisions) {
      if (revision.factId.trim() === '' || !Number.isInteger(revision.version) || revision.version < 1) {
        throw new Error('draft fact revisions require a fact ID and positive version')
      }
      if (boundFacts.has(revision.factId)) throw new Error(`draft repeats fact ${revision.factId}`)
      boundFacts.add(revision.factId)
    }
    this.validateDraftEvidence(factRevisions, input.roleId, input.accountId, originOf(posting.origin))
    const fields = (input.fields ?? []).map(field => ({
      selector: field.selector.trim(),
      ...field.name === undefined ? {} : { name: field.name.trim() },
      type: field.type.trim(),
      ...field.valueSha256 === undefined ? {} : { valueSha256: field.valueSha256 },
    }))
    if (fields.some(field => field.selector === '' || field.type === '')) throw new Error('draft fields require a selector and type')
    if (new Set(fields.map(field => field.selector)).size !== fields.length) throw new Error('draft fields repeat a selector')
    const answerIds = [...new Set(input.answerIds ?? [])]
    const answerRevisions = answerIds.map((answerId) => {
      const answer = this.domain.table('answers').get(answerId)
      if (answer === undefined) throw new Error(`unknown answer ${answerId}`)
      return { answerId, revision: answer.revision }
    })
    const unanswered = [...new Set((input.unanswered ?? []).map(question => question.trim()).filter(question => question !== ''))]
    if (unanswered.length === 0 && input.blocker !== undefined) throw new Error('a blocker requires at least one unanswered question')
    const now = Date.now()
    const entry = [...this.domain.table('drafts').entries()].find(([, value]) => value.postingId === input.postingId)
    const existing = entry?.[1]
    if (existing?.taskId !== undefined && input.taskId !== undefined && existing.taskId !== input.taskId) {
      throw new Error('draft cannot move to another task')
    }
    const fieldsSha256 = createHash('sha256').update(JSON.stringify([...fields]
      .sort((left, right) => left.selector.localeCompare(right.selector)))).digest('hex')
    const draft: ApplyDraft = {
      id: existing?.id ?? input.postingId,
      postingId: input.postingId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      ...input.accountId === undefined ? {} : { accountId: input.accountId },
      ...input.taskId === undefined ? {} : { taskId: input.taskId },
      origin: posting.origin,
      url: input.url,
      jdSha256: input.jdSha256,
      ...input.resumeArtifactId === undefined ? {} : { resumeArtifactId: input.resumeArtifactId },
      ...input.resumeSha256 === undefined ? {} : { resumeSha256: input.resumeSha256 },
      factRevisions,
      answerIds,
      answerRevisions,
      fields,
      fieldsSha256,
      formRevision: (existing?.formRevision ?? 0) + 1,
      status: unanswered.length === 0 ? 'draft' : 'blocked',
      unanswered,
      ...input.blocker === undefined ? {} : { blocker: input.blocker },
      ...input.unblockCondition === undefined ? {} : { unblockCondition: input.unblockCondition },
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.domain.table('drafts').put(entry?.[0] ?? input.postingId, draft)
    return draft
  }

  /**
   * Read one draft.
   * @param id - draft identity.
   * @returns the draft, or undefined when absent.
   */
  getDraft(id: string): ApplyDraft | undefined {
    return [...this.domain.table('drafts').entries()]
      .map(([, value]) => value)
      .find(value => value.id === id)
  }

  /**
   * List drafts for one posting, newest first.
   * @param postingId - optional exact posting filter.
   * @returns matching drafts.
   */
  draftsFor(postingId?: string): ApplyDraft[] {
    return [...this.domain.table('drafts').entries()]
      .map(([, draft]) => draft)
      .filter(draft => postingId === undefined || draft.postingId === postingId)
      .sort((left, right) => right.updatedAt - left.updatedAt || right.id.localeCompare(left.id))
  }

  /**
   * Return a saved draft only when the caller presents the current revisions.
   * @param id - draft identity.
   * @param request - form revision, JD hash and optional resume hash.
   * @returns the draft to refill.
   * @throws when the draft is missing, blocked, stale or the revisions differ.
   */
  resumeDraft(id: string, request: ApplyDraftResumeRequest): ApplyDraft {
    const draft = this.getDraft(id)
    if (draft === undefined) throw new Error(`unknown draft ${id}`)
    if (draft.factRevisions.length > 0 && this.evidence === undefined) throw new Error('draft fact checks require main memory')
    for (const revision of draft.factRevisions) {
      const current = this.evidence?.factVersion(revision.factId)
      if (current === undefined) throw new Error(`draft is stale: fact ${revision.factId} is missing`)
      if (current !== revision.version) {
        throw new Error(`draft is stale: fact ${revision.factId} moved from version ${String(revision.version)} to ${String(current)}`)
      }
    }
    if (draft.roleId !== undefined && this.evidence?.hasRole(draft.roleId) !== true) {
      throw new Error(`draft is stale: role ${draft.roleId} is missing`)
    }
    for (const binding of draft.answerRevisions) {
      const answer = this.domain.table('answers').get(binding.answerId)
      if (answer === undefined) throw new Error(`draft is stale: answer ${binding.answerId} is missing`)
      if (answer.revision !== binding.revision) {
        throw new Error(`draft is stale: answer ${binding.answerId} moved from revision ${String(binding.revision)} to ${String(answer.revision)}`)
      }
    }
    if (draft.status === 'blocked') throw new Error(draft.blocker ?? `draft is blocked by ${String(draft.unanswered.length)} unanswered question(s)`)
    const posting = this.domain.table('postings').get(draft.postingId)
    const currentJd = posting?.jdSnapshots.at(-1)?.sha256
    if (currentJd === undefined || currentJd !== draft.jdSha256 || request.jdSha256 !== draft.jdSha256) {
      throw new Error('the posting JD changed since this draft was saved; rebuild the draft')
    }
    if (request.formRevision !== draft.formRevision) throw new Error('the form revision changed since this draft was saved')
    if (request.resumeSha256 !== undefined && request.resumeSha256 !== draft.resumeSha256) {
      throw new Error('the resume artifact changed since this draft was saved')
    }
    return draft
  }

  /**
   * Compare a draft's JD binding with the posting's current capture.
   * @param draft - draft record.
   * @returns whether the JD changed, with the posting named.
   */
  draftStaleness(draft: ApplyDraft): ApplyFitStaleness {
    const posting = this.domain.table('postings').get(draft.postingId)
    if (posting === undefined) return { stale: true, reasons: [`posting ${draft.postingId} is missing`] }
    const current = posting.jdSnapshots.at(-1)?.sha256
    if (current === undefined) return { stale: true, reasons: [`posting ${draft.postingId} has no JD capture`] }
    if (current !== draft.jdSha256) return { stale: true, reasons: [`posting ${draft.postingId} JD moved from ${draft.jdSha256} to ${current}`] }
    return { stale: false, reasons: [] }
  }

  /**
   * Prepare one immutable submission manifest after every binding checks out.
   *
   * The draft is revalidated through {@link resumeDraft}, then the application,
   * account and fit must agree with the posting's current JD. A repeated
   * idempotency key returns the existing submission without a second manifest.
   * @param input - exact application, draft, fit, resume, answers and form binding.
   * @returns the existing or newly prepared submission.
   * @throws when any binding is missing, stale or belongs to another role or tenant.
   */
  prepareSubmission(input: ApplySubmissionInput): Promise<ApplySubmission> {
    return this.serialize(() => this.prepareSubmissionNow(input))
  }

  /** Prepare one manifest while the write chain holds. */
  private async prepareSubmissionNow(input: ApplySubmissionInput): Promise<ApplySubmission> {
    const existing = this.submissions().find(submission => submission.idempotencyKey === input.idempotencyKey)
    if (existing !== undefined) return existing
    const posting = this.domain.table('postings').get(input.postingId)
    if (posting === undefined) throw new Error(`unknown posting ${input.postingId}`)
    if (posting.jdSnapshots.at(-1)?.sha256 !== input.jdSha256) throw new Error('submission JD hash does not match the posting\'s current JD snapshot')
    const application = this.getApplication(input.applicationId)
    if (application === undefined) throw new Error(`unknown application ${input.applicationId}`)
    if (application.postingId !== input.postingId) throw new Error('submission application belongs to another posting')
    if (application.status !== 'draft' && application.status !== 'paused') throw new Error('submission requires a draft or paused application')
    const draft = this.getDraft(input.draftId)
    if (draft === undefined) throw new Error(`unknown draft ${input.draftId}`)
    for (const binding of draft.answerRevisions) {
      const answer = this.domain.table('answers').get(binding.answerId)
      if (answer === undefined) throw new Error(`draft is stale: answer ${binding.answerId} is missing`)
      if (answer.revision !== binding.revision) {
        throw new Error(`draft is stale: answer ${binding.answerId} moved from revision ${String(binding.revision)} to ${String(answer.revision)}`)
      }
    }
    if (draft.status === 'blocked') throw new Error(draft.blocker ?? `draft is blocked by ${String(draft.unanswered.length)} unanswered question(s)`)
    if (draft.formRevision !== input.formRevision) throw new Error('submission form revision does not match the draft')
    if (draft.fieldsSha256 !== input.fieldsSha256) throw new Error('submission field inventory does not match the draft')
    if (draft.jdSha256 !== input.jdSha256) throw new Error('submission JD does not match the draft')
    if (draft.resumeArtifactId !== input.resumeArtifactId || draft.resumeSha256 !== input.resumeSha256) {
      throw new Error('submission resume binding does not match the draft')
    }
    const upload = this.listUploads(input.postingId).find(candidate => candidate.jdSha256 === input.jdSha256
      && candidate.artifactSha256 === input.resumeSha256 && candidate.roleId === input.roleId)
    if (upload === undefined) throw new Error('submission resume artifact has no verified portal upload for this posting and JD')
    if (JSON.stringify([...draft.answerIds].sort()) !== JSON.stringify([...input.answerIds].sort())) {
      throw new Error('submission answers do not match the draft')
    }
    if (JSON.stringify([...draft.factRevisions].sort((a, b) => a.factId.localeCompare(b.factId)))
      !== JSON.stringify([...input.factRevisions].sort((a, b) => a.factId.localeCompare(b.factId)))) {
      throw new Error('submission facts do not match the draft')
    }
    this.resumeDraft(draft.id, { formRevision: input.formRevision, jdSha256: input.jdSha256, resumeSha256: input.resumeSha256 })
    const fit = this.getFit(input.fitId)
    if (fit === undefined) throw new Error(`unknown fit ${input.fitId}`)
    if (fit.postingId !== input.postingId || fit.jdSha256 !== input.jdSha256) throw new Error('submission fit belongs to another posting or JD')
    if (this.fitStaleness(fit).stale) throw new Error('submission fit is stale for the posting JD')
    this.validateDraftEvidence(fit.factRevisions, fit.roleId, undefined, originOf(posting.origin))
    const account = [...this.domain.table('accounts').entries()].map(([, value]) => value)
      .find(candidate => candidate.id === input.accountId)
    if (account === undefined) throw new Error(`unknown account ${input.accountId}`)
    if (account.origin !== originOf(posting.origin)) throw new Error(`account ${account.id} belongs to ${account.origin}, not ${posting.origin}`)
    if (account.state !== 'existing' && account.state !== 'created') throw new Error(`account ${account.id} is ${account.state}; complete account access before submitting`)
    const now = Date.now()
    const submission: ApplySubmission = {
      id: `submission-${String(now)}-${String(++this.sequence)}`,
      applicationId: input.applicationId,
      draftId: input.draftId,
      fitId: input.fitId,
      postingId: input.postingId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      accountId: input.accountId,
      ...input.taskId === undefined ? {} : { taskId: input.taskId },
      jdSha256: input.jdSha256,
      resumeArtifactId: input.resumeArtifactId,
      resumeSha256: input.resumeSha256,
      factRevisions: input.factRevisions.map(revision => ({ ...revision })),
      answerIds: [...input.answerIds],
      formRevision: input.formRevision,
      fieldsSha256: input.fieldsSha256,
      idempotencyKey: input.idempotencyKey,
      state: 'prepared',
      createdAt: now,
      updatedAt: now,
    }
    await this.domain.table('submissions').put(submission.id, submission)
    return submission
  }

  /**
   * Mark a prepared submission dispatched with its Main action and journal IDs.
   * @param id - submission identity.
   * @param actionId - Employment action identity carried to Main.
   * @param journalId - Main journal identity.
   * @returns the updated submission.
   */
  async markSubmissionDispatched(id: string, actionId: string, journalId?: string): Promise<ApplySubmission> {
    return this.serialize(async () => {
      const submission = this.getSubmission(id)
      if (submission === undefined) throw new Error(`unknown submission ${id}`)
      const updated: ApplySubmission = {
        ...submission, state: 'dispatched', actionId,
        ...journalId === undefined ? {} : { journalId },
        updatedAt: Date.now(),
      }
      await this.domain.table('submissions').put(id, updated)
      return updated
    })
  }

  /**
   * Settle one submission and, only when confirmed, mark its application submitted.
   * @param id - submission identity.
   * @param outcome - observed state, receipt and post-click evidence.
   * @returns the updated submission.
   * @throws when a confirmed outcome lacks receipt or page evidence.
   */
  async settleSubmission(id: string, outcome: ApplySubmissionOutcome): Promise<ApplySubmission> {
    return this.serialize(async () => {
      const submission = this.getSubmission(id)
      if (submission === undefined) throw new Error(`unknown submission ${id}`)
      if (outcome.state === 'confirmed') {
        if (outcome.receipt === undefined || outcome.evidence === undefined) {
          throw new Error('confirmed submission requires a receipt and page evidence')
        }
        const textSha256 = createHash('sha256').update(outcome.evidence.text).digest('hex')
        if (textSha256 !== outcome.evidence.textSha256) throw new Error('submission evidence text does not match its hash')
        if (outcome.evidence.receiptText === undefined || outcome.evidence.receiptText.trim() === '') {
          throw new Error('confirmed submission requires portal receipt text')
        }
        await this.updateApplication(submission.applicationId, {
          status: 'submitted',
          receipt: outcome.receipt,
          resumeArtifactId: submission.resumeArtifactId,
          resumeSha256: submission.resumeSha256,
          answerIds: [...submission.answerIds],
        })
      }
      const updated: ApplySubmission = {
        ...submission,
        state: outcome.state,
        ...outcome.actionId === undefined ? {} : { actionId: outcome.actionId },
        ...outcome.journalId === undefined ? {} : { journalId: outcome.journalId },
        ...outcome.receipt === undefined ? {} : { receipt: receiptOf(outcome.receipt) },
        ...outcome.evidence === undefined ? {} : { evidence: outcome.evidence },
        ...outcome.error === undefined ? {} : { error: outcome.error },
        updatedAt: Date.now(),
      }
      await this.domain.table('submissions').put(id, updated)
      return updated
    })
  }

  /**
   * Read one submission.
   * @param id - submission identity.
   * @returns the submission, or undefined when absent.
   */
  getSubmission(id: string): ApplySubmission | undefined {
    return this.domain.table('submissions').get(id)
  }

  /**
   * List submissions, newest first.
   * @returns all submission records.
   */
  submissions(): ApplySubmission[] {
    return [...this.domain.table('submissions').entries()]
      .map(([, submission]) => submission)
      .sort((left, right) => right.createdAt - left.createdAt || right.id.localeCompare(left.id))
  }

  /**
   * Record one sourcing pass, including a failed one, as coverage evidence.
   * @param input - source, outcome, optional query, reason and captured postings.
   * @returns the durable discovery.
   * @throws when an incomplete pass carries no reason or names an unknown posting.
   */
  async recordDiscovery(input: ApplyDiscoveryInput): Promise<ApplyDiscovery> {
    if (input.source.trim() === '') throw new Error('discovery requires a source')
    if (input.outcome === 'incomplete' && (input.reason === undefined || input.reason.trim() === '')) {
      throw new Error('incomplete coverage requires a reason')
    }
    const postingIds = [...new Set(input.postingIds ?? [])]
    for (const id of postingIds) {
      if (this.domain.table('postings').get(id) === undefined) throw new Error(`unknown posting ${id}`)
    }
    const discovery: ApplyDiscovery = {
      id: `discovery-${String(Date.now())}-${String(++this.sequence)}`,
      source: input.source,
      outcome: input.outcome,
      postingIds,
      at: Date.now(),
      ...input.query === undefined ? {} : { query: input.query },
      ...input.reason === undefined ? {} : { reason: input.reason },
    }
    await this.domain.table('discoveries').put(discovery.id, discovery)
    return discovery
  }

  /**
   * Read the latest recorded pass for each source.
   * @returns the newest discoveries, newest first.
   */
  listDiscoveries(): ApplyDiscovery[] {
    return [...this.domain.table('discoveries').entries()]
      .map(([, discovery]) => discovery)
      .sort((left, right) => right.at - left.at || right.id.localeCompare(left.id))
  }

  /**
   * Summarize whether sourcing evidence covers every source.
   *
   * An empty discovery history and any incomplete latest pass both report
   * `complete: false`, so an empty posting list is never presented as proof that
   * no roles exist.
   * @returns per-source latest passes plus the overall verdict and reason.
   */
  coverage(): ApplyCoverage {
    const latestBySource = new Map<string, ApplyDiscovery>()
    for (const discovery of this.listDiscoveries()) {
      if (!latestBySource.has(discovery.source)) latestBySource.set(discovery.source, discovery)
    }
    const latest = [...latestBySource.values()]
    if (latest.length === 0) return { complete: false, latest, reason: 'no sourcing pass recorded' }
    const incomplete = latest.filter(discovery => discovery.outcome === 'incomplete')
    if (incomplete.length === 0) return { complete: true, latest }
    return {
      complete: false,
      latest,
      reason: incomplete.map(discovery => `${discovery.source}: ${discovery.reason ?? 'incomplete'}`).join('; '),
    }
  }

  /**
   * Read one sourced posting.
   * @param id - posting identity.
   * @returns the posting, or undefined when absent.
   */
  getPosting(id: string): ApplyPosting | undefined {
    return this.domain.table('postings').get(id)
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

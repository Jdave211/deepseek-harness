/**
 * Interview preparation and import operations over one open domain.
 *
 * Imports are append-only snapshots. A later main-memory correction never
 * rewrites a snapshot; the view reports it stale and a refresh appends a new
 * import. Removing a record from the active scope stops future retrieval while
 * already imported history stays readable.
 * @module @deepseek-ai/dsh-employment-interview/store-core
 */

import { randomUUID } from 'node:crypto'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { EpisodeSummary, MemorySelector, SelectionResult, SelectorQuery } from '@deepseek-ai/dsh-employment-memory'
import type { CandidateId, ImportedContent, InterviewScope, SelectedFact, CompanyId, RoleId, FactCategory } from '@deepseek-ai/dsh-employment-memory/types'
import { factCategories } from '@deepseek-ai/dsh-employment-memory/values'
import type { ImportId, InterviewImport, InterviewImportView, InterviewPractice, InterviewPracticeAnswer,
  InterviewPreparation, InterviewProgress, InterviewRubricResult, PracticeAnswerId, PracticeId, PreparationId,
  RubricResultId, InterviewRubricVerdict } from '../practice.ts'
import type { InterviewRealtimeSegment, InterviewRealtimeSegmentInput, InterviewRealtimeSession,
  RealtimeSegmentId, RealtimeSessionId } from '../realtime.ts'
import { interviewDomain } from './domain.ts'

/** Scope input for a new or revised preparation. */
export interface PreparationInput {
  /** Existing preparation to revise; omitted to start a new active preparation. */
  readonly id?: PreparationId
  /** Exact role admitted. */
  readonly roleId?: RoleId
  /** Employer admitted. */
  readonly companyId?: CompanyId
  /** Admitted fact categories; defaults to every standard category. */
  readonly categories?: readonly string[]
  /** Earliest observation time admitted. */
  readonly from?: number
  /** Latest observation time admitted. */
  readonly to?: number
}

/** Interview preparation and import operations. */
export class InterviewCore {
  /**
   * @param domain - open Interview-owned domain.
   * @param selector - read-only selector over main memory.
   */
  constructor(
    private readonly domain: Domain<typeof interviewDomain>,
    private readonly selector: MemorySelector,
  ) {}

  /**
   * Start a preparation or revise its scope, closing the previous active one.
   * @param candidateId - candidate whose records the preparation may read.
   * @param input - scope fields.
   * @returns the durable preparation.
   */
  async startPreparation(candidateId: CandidateId, input: PreparationInput): Promise<InterviewPreparation> {
    const now = Date.now()
    if (input.id !== undefined) {
      const existing = this.getPreparation(input.id)
      if (existing === undefined) throw new Error(`unknown preparation ${input.id}`)
      const revised: InterviewPreparation = {
        ...existing,
        ...input.roleId === undefined ? {} : { roleId: input.roleId },
        ...input.companyId === undefined ? {} : { companyId: input.companyId },
        ...input.categories === undefined ? {} : { categories: this.categories(input.categories) },
        ...input.from === undefined ? {} : { from: input.from },
        ...input.to === undefined ? {} : { to: input.to },
        revision: existing.revision + 1,
        updatedAt: now,
      }
      await this.domain.table('preparations').put(revised.id, revised)
      return revised
    }
    for (const preparation of this.listPreparations()) {
      if (preparation.status !== 'active' || preparation.candidateId !== candidateId) continue
      await this.domain.table('preparations').put(preparation.id, {
        ...preparation,
        status: 'closed',
        updatedAt: now,
      })
    }
    const preparation: InterviewPreparation = {
      id: brandString<PreparationId>(randomUUID()),
      candidateId,
      ...input.roleId === undefined ? {} : { roleId: input.roleId },
      ...input.companyId === undefined ? {} : { companyId: input.companyId },
      categories: this.categories(input.categories),
      ...input.from === undefined ? {} : { from: input.from },
      ...input.to === undefined ? {} : { to: input.to },
      status: 'active',
      revision: 1,
      createdAt: now,
      updatedAt: now,
    }
    await this.domain.table('preparations').put(preparation.id, preparation)
    return preparation
  }

  /** Validate and deduplicate selected categories. */
  private categories(values: readonly string[] | undefined): readonly FactCategory[] {
    if (values === undefined) return [...factCategories]
    const allowed = new Set<string>(factCategories)
    const selected = [...new Set(values)]
    const unknown = selected.filter(value => !allowed.has(value))
    if (unknown.length > 0) throw new Error(`unknown fact categories: ${unknown.join(', ')}`)
    return selected.filter((value): value is FactCategory => allowed.has(value))
  }

  /**
   * Read one preparation.
   * @param id - preparation identity.
   * @returns the record or undefined.
   */
  getPreparation(id: PreparationId): InterviewPreparation | undefined {
    return this.domain.table('preparations').get(id)
  }

  /**
   * List preparations, newest first.
   * @returns every preparation record.
   */
  listPreparations(): InterviewPreparation[] {
    return [...this.domain.table('preparations').entries()]
      .map(([, preparation]) => preparation)
      .sort((left, right) => right.updatedAt - left.updatedAt)
  }

  /**
   * Latest active preparation.
   * @returns the active record or undefined.
   */
  activePreparation(): InterviewPreparation | undefined {
    return this.listPreparations().find(preparation => preparation.status === 'active')
  }

  /**
   * Close one preparation.
   * @param id - preparation identity.
   * @returns the closed record, or undefined when absent.
   */
  async closePreparation(id: PreparationId): Promise<InterviewPreparation | undefined> {
    const existing = this.getPreparation(id)
    if (existing === undefined) return undefined
    const closed: InterviewPreparation = { ...existing, status: 'closed', updatedAt: Date.now() }
    await this.domain.table('preparations').put(closed.id, closed)
    return closed
  }

  /**
   * Convert a preparation into the selector scope.
   * @param preparation - preparation record.
   * @returns the scope used for retrieval and import.
   */
  scopeOf(preparation: InterviewPreparation): InterviewScope {
    return {
      candidateId: preparation.candidateId,
      ...preparation.roleId === undefined ? {} : { roleId: preparation.roleId },
      ...preparation.companyId === undefined ? {} : { companyId: preparation.companyId },
      categories: preparation.categories,
      ...preparation.from === undefined ? {} : { from: preparation.from },
      ...preparation.to === undefined ? {} : { to: preparation.to },
    }
  }

  /**
   * Search main memory inside one preparation scope.
   * @param preparation - preparation record.
   * @param query - terms and bounds.
   * @returns visible facts.
   */
  search(preparation: InterviewPreparation, query: SelectorQuery): SelectedFact[] {
    return this.selector.search(this.scopeOf(preparation), query)
  }

  /**
   * Select one source for import.
   * @param preparation - preparation record.
   * @param kind - source kind.
   * @param id - source identity.
   * @param version - exact current version, or omitted.
   * @returns the snapshot or refusal.
   */
  select(preparation: InterviewPreparation, kind: ImportedContent['kind'], id: string, version?: number): SelectionResult {
    return this.selector.select(this.scopeOf(preparation), kind, id, version)
  }

  /**
   * Append an immutable import snapshot; repeat imports of the same source
   * version return the existing snapshot.
   * @param preparation - preparation that owns the snapshot.
   * @param content - selected source content.
   * @returns the stored import.
   */
  async recordImport(preparation: InterviewPreparation, content: ImportedContent): Promise<InterviewImport> {
    const sourceVersion = this.sourceVersionOf(content)
    const sourceId = this.sourceIdOf(content)
    const existing = this.listImports(preparation.id).find(item =>
      item.content.kind === content.kind && this.sourceIdOf(item.content) === sourceId
      && this.sourceVersionOf(item.content) === sourceVersion)
    if (existing !== undefined) return existing
    const imported: InterviewImport = {
      id: brandString<ImportId>(randomUUID()),
      preparationId: preparation.id,
      content,
      importedAt: Date.now(),
    }
    await this.domain.table('imports').put(imported.id, imported)
    return imported
  }

  /** Identity of one imported source. */
  private sourceIdOf(content: ImportedContent): string {
    switch (content.kind) {
      case 'fact': return content.factId
      case 'role': return content.roleId
      case 'company': return content.companyId
      case 'resume': return content.artifactId
      case 'correspondence': return content.messageId
    }
  }

  /** Version of one imported source snapshot. */
  private sourceVersionOf(content: ImportedContent): number {
    return content.kind === 'fact' ? content.version : content.revision
  }

  /**
   * Search permitted episodic records inside the preparation scope.
   * @param preparation - preparation whose scope bounds the search.
   * @param query - terms and result limit.
   * @returns bounded summaries of submitted resumes and sent correspondence.
   */
  searchEpisodes(preparation: InterviewPreparation, query: SelectorQuery): EpisodeSummary[] {
    return this.selector.searchEpisodes(this.scopeOf(preparation), query)
  }

  /**
   * Read imports for one preparation.
   * @param preparationId - owning preparation.
   * @returns stored imports, newest first.
   */
  listImports(preparationId: PreparationId): InterviewImport[] {
    return [...this.domain.table('imports').entries()]
      .map(([, imported]) => imported)
      .filter(imported => imported.preparationId === preparationId)
      .sort((left, right) => right.importedAt - left.importedAt)
  }

  /**
   * Start a practice session linked to a preparation and optional Session/role context.
   * @param preparation - owning preparation.
   * @param sessionId - DSH Session identity when available.
   * @param rubricVersion - rubric version applied to this session; defaults to 1.
   * @returns the durable practice.
   */
  async startPractice(preparation: InterviewPreparation, sessionId?: string, rubricVersion: number = 1): Promise<InterviewPractice> {
    if (!Number.isInteger(rubricVersion) || rubricVersion < 1) throw new Error('practice rubricVersion must be a positive integer')
    const now = Date.now()
    for (const practice of this.listPractices(preparation.id)) {
      if (practice.status !== 'active') continue
      await this.domain.table('practices').put(practice.id, { ...practice, status: 'completed', updatedAt: now })
    }
    const practice: InterviewPractice = {
      id: brandString<PracticeId>(randomUUID()),
      preparationId: preparation.id,
      ...sessionId === undefined ? {} : { sessionId },
      ...preparation.roleId === undefined ? {} : { roleId: preparation.roleId },
      ...preparation.companyId === undefined ? {} : { companyId: preparation.companyId },
      rubricVersion,
      status: 'active',
      startedAt: now,
      updatedAt: now,
    }
    await this.domain.table('practices').put(practice.id, practice)
    return practice
  }

  /**
   * Read one practice session.
   * @param id - practice identity.
   * @returns the practice or undefined.
   */
  getPractice(id: PracticeId): InterviewPractice | undefined {
    return this.domain.table('practices').get(id)
  }

  /**
   * List practice sessions, newest first.
   * @param preparationId - optional exact preparation filter.
   * @returns matching practices.
   */
  listPractices(preparationId?: PreparationId): InterviewPractice[] {
    return [...this.domain.table('practices').entries()]
      .map(([, practice]) => practice)
      .filter(practice => preparationId === undefined || practice.preparationId === preparationId)
      .sort((left, right) => right.startedAt - left.startedAt || right.id.localeCompare(left.id))
  }

  /**
   * Record or revise one practice answer.
   * @param practiceId - owning practice.
   * @param input - question, answer and optional evidence references.
   * @returns the durable answer.
   */
  async recordAnswer(practiceId: PracticeId, input: {
    readonly id?: PracticeAnswerId
    readonly question: string
    readonly answer: string
    readonly transcriptRef?: string
    readonly recordingId?: string
  }): Promise<InterviewPracticeAnswer> {
    const practice = this.getPractice(practiceId)
    if (practice === undefined) throw new Error(`unknown practice ${practiceId}`)
    if (practice.status !== 'active') throw new Error(`practice ${practiceId} is ${practice.status}`)
    if (input.question.trim() === '' || input.answer.trim() === '') throw new Error('practice answer requires a question and answer')
    const now = Date.now()
    const existing = input.id === undefined ? undefined : [...this.domain.table('practice_answers').entries()]
      .map(([, value]) => value).find(answer => answer.id === input.id)
    if (input.id !== undefined && existing === undefined) throw new Error(`unknown practice answer ${input.id}`)
    if (existing !== undefined && existing.practiceId !== practiceId) throw new Error('practice answer belongs to another practice')
    const answer: InterviewPracticeAnswer = {
      id: existing?.id ?? brandString<PracticeAnswerId>(randomUUID()),
      practiceId,
      question: input.question.trim(),
      answer: input.answer.trim(),
      ...input.transcriptRef === undefined ? {} : { transcriptRef: input.transcriptRef },
      ...input.recordingId === undefined ? {} : { recordingId: input.recordingId },
      revision: (existing?.revision ?? 0) + 1,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    }
    await this.domain.table('practice_answers').put(answer.id, answer)
    await this.domain.table('practices').put(practiceId, { ...practice, updatedAt: now })
    return answer
  }

  /**
   * List answers for one practice session, oldest first.
   * @param practiceId - owning practice.
   * @returns answers in order.
   */
  listAnswers(practiceId: PracticeId): InterviewPracticeAnswer[] {
    return [...this.domain.table('practice_answers').entries()]
      .map(([, answer]) => answer)
      .filter(answer => answer.practiceId === practiceId)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
  }

  /**
   * Save one evidence-linked rubric result.
   * @param practiceId - owning practice.
   * @param input - criterion, verdict, feedback and answer/quote evidence.
   * @returns the durable rubric result.
   */
  async saveRubricResult(practiceId: PracticeId, input: {
    readonly criterion: string
    readonly dimension?: string
    readonly verdict: InterviewRubricVerdict
    readonly feedback: string
    readonly answerId?: PracticeAnswerId
    readonly evidenceQuote?: string
    readonly segmentId?: RealtimeSegmentId
    readonly rubricVersion?: number
  }): Promise<InterviewRubricResult> {
    const practice = this.getPractice(practiceId)
    if (practice === undefined) throw new Error(`unknown practice ${practiceId}`)
    if (input.criterion.trim() === '' || input.feedback.trim() === '') throw new Error('rubric result requires a criterion and feedback')
    if (input.answerId === undefined && input.segmentId === undefined
      && (input.evidenceQuote === undefined || input.evidenceQuote.trim() === '')) {
      throw new Error('rubric result requires an answer, segment or evidence quote')
    }
    if (input.answerId !== undefined) {
      const answer = [...this.domain.table('practice_answers').entries()]
        .map(([, value]) => value).find(candidate => candidate.id === input.answerId)
      if (answer === undefined || answer.practiceId !== practiceId) throw new Error('rubric answer belongs to another practice')
    }
    const dimension = input.dimension === undefined ? undefined : input.dimension.trim()
    if (dimension !== undefined && (dimension === '' || dimension.length > 200)) {
      throw new Error('rubric dimension must be a non-empty string up to 200 characters')
    }
    if (input.segmentId !== undefined) {
      const segment = this.domain.table('realtime_segments').get(input.segmentId)
      if (segment === undefined || segment.practiceId !== practiceId) {
        throw new Error('rubric answer segment belongs to another practice')
      }
    }
    const rubricVersion = input.rubricVersion ?? practice.rubricVersion
    if (!Number.isInteger(rubricVersion) || rubricVersion < 1) throw new Error('rubricVersion must be a positive integer')
    const result: InterviewRubricResult = {
      id: brandString<RubricResultId>(randomUUID()),
      practiceId,
      ...input.answerId === undefined ? {} : { answerId: input.answerId },
      rubricVersion,
      criterion: input.criterion.trim(),
      ...dimension === undefined ? {} : { dimension },
      verdict: input.verdict,
      ...input.evidenceQuote === undefined ? {} : { evidenceQuote: input.evidenceQuote },
      ...input.segmentId === undefined ? {} : { segmentId: input.segmentId },
      feedback: input.feedback.trim(),
      createdAt: Date.now(),
    }
    await this.domain.table('rubric_results').put(result.id, result)
    return result
  }

  /**
   * Persist a realtime session linked to an existing practice session.
   * @param session - complete initial session metadata without credential secrets.
   * @returns the stored session.
   */
  async createRealtimeSession(session: InterviewRealtimeSession): Promise<InterviewRealtimeSession> {
    if (this.getPractice(session.practiceId) === undefined) throw new Error(`unknown practice ${session.practiceId}`)
    if (this.getRealtimeSession(session.id) !== undefined) throw new Error(`realtime session ${session.id} already exists`)
    await this.domain.table('realtime_sessions').put(session.id, session)
    return session
  }

  /**
   * Read one stored realtime session.
   * @param id - session identity.
   * @returns the session or undefined.
   */
  getRealtimeSession(id: RealtimeSessionId): InterviewRealtimeSession | undefined {
    return this.domain.table('realtime_sessions').get(id)
  }

  /**
   * List realtime sessions, newest first.
   * @param practiceId - optional exact practice filter.
   * @returns matching sessions.
   */
  listRealtimeSessions(practiceId?: PracticeId): InterviewRealtimeSession[] {
    return [...this.domain.table('realtime_sessions').entries()]
      .map(([, session]) => session)
      .filter(session => practiceId === undefined || session.practiceId === practiceId)
      .sort((left, right) => right.startedAt - left.startedAt || right.id.localeCompare(left.id))
  }

  /**
   * Update mutable realtime session metadata.
   * @param id - session identity.
   * @param patch - changed fields.
   * @returns the updated session.
   */
  async updateRealtimeSession(
    id: RealtimeSessionId,
    patch: Partial<InterviewRealtimeSession>,
  ): Promise<InterviewRealtimeSession> {
    const existing = this.getRealtimeSession(id)
    if (existing === undefined) throw new Error(`unknown realtime session ${id}`)
    const updated: InterviewRealtimeSession = { ...existing, ...patch, id: existing.id }
    await this.domain.table('realtime_sessions').put(id, updated)
    return updated
  }

  /**
   * Persist or finalize one transcript segment. Repeated final events are idempotent.
   * @param sessionId - owning realtime session.
   * @param input - segment content and event sequence.
   * @returns the stored segment, whether it was a duplicate, and the updated session.
   */
  async recordRealtimeSegment(
    sessionId: RealtimeSessionId,
    input: InterviewRealtimeSegmentInput,
  ): Promise<{ readonly segment: InterviewRealtimeSegment; readonly duplicate: boolean; readonly session: InterviewRealtimeSession }> {
    const session = this.getRealtimeSession(sessionId)
    if (session === undefined) throw new Error(`unknown realtime session ${sessionId}`)
    if (!Number.isInteger(input.seq) || input.seq < 1) throw new Error('realtime segment seq must be a positive integer')
    if (input.id.trim() === '') throw new Error('realtime segment requires an identity')
    if (!Number.isInteger(input.startMs) || !Number.isInteger(input.endMs) || input.startMs < 0 || input.endMs < input.startMs) {
      throw new Error('realtime segment timing is invalid')
    }
    if (input.text.length > 20_000) throw new Error('realtime segment text exceeds the limit')
    const existing = [...this.domain.table('realtime_segments').entries()]
      .map(([, segment]) => segment)
      .find(segment => segment.sessionId === sessionId && segment.seq === input.seq)
    if (existing !== undefined) {
      if (existing.final || !input.final) return { segment: existing, duplicate: true, session }
      const finalized: InterviewRealtimeSegment = {
        ...existing,
        text: input.text,
        startMs: input.startMs,
        endMs: input.endMs,
        final: true,
        updatedAt: input.at,
      }
      await this.domain.table('realtime_segments').put(finalized.id, finalized)
      const updated = await this.updateSessionCursor(session, input.seq, input.final, input.at)
      return { segment: finalized, duplicate: false, session: updated }
    }
    const id = brandString<RealtimeSegmentId>(input.id)
    if (this.domain.table('realtime_segments').get(id) !== undefined) {
      throw new Error('realtime segment identity belongs to another session or sequence')
    }
    const segment: InterviewRealtimeSegment = {
      id,
      sessionId,
      practiceId: session.practiceId,
      seq: input.seq,
      role: input.role,
      text: input.text,
      startMs: input.startMs,
      endMs: input.endMs,
      final: input.final,
      createdAt: input.at,
      updatedAt: input.at,
    }
    await this.domain.table('realtime_segments').put(segment.id, segment)
    const updated = await this.updateSessionCursor(session, input.seq, input.final, input.at)
    return { segment, duplicate: false, session: updated }
  }

  private async updateSessionCursor(
    session: InterviewRealtimeSession,
    seq: number,
    final: boolean,
    at: number,
  ): Promise<InterviewRealtimeSession> {
    const updated: InterviewRealtimeSession = {
      ...session,
      updatedAt: at,
      lastFinalSeq: final ? Math.max(session.lastFinalSeq, seq) : session.lastFinalSeq,
    }
    await this.domain.table('realtime_sessions').put(updated.id, updated)
    return updated
  }

  /**
   * List transcript segments for one realtime session in event order.
   * @param sessionId - owning session.
   * @returns segments sorted by sequence.
   */
  listRealtimeSegments(sessionId: RealtimeSessionId): InterviewRealtimeSegment[] {
    return [...this.domain.table('realtime_segments').entries()]
      .map(([, segment]) => segment)
      .filter(segment => segment.sessionId === sessionId)
      .sort((left, right) => left.seq - right.seq || left.id.localeCompare(right.id))
  }

  /**
   * List rubric results for one practice session, oldest first.
   * @param practiceId - owning practice.
   * @returns rubric results.
   */
  listRubricResults(practiceId: PracticeId): InterviewRubricResult[] {
    return [...this.domain.table('rubric_results').entries()]
      .map(([, result]) => result)
      .filter(result => result.practiceId === practiceId)
      .sort((left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id))
  }

  /**
   * Complete one practice session.
   * @param practiceId - practice identity.
   * @returns the completed practice, or undefined when absent.
   */
  async completePractice(practiceId: PracticeId): Promise<InterviewPractice | undefined> {
    const practice = this.getPractice(practiceId)
    if (practice === undefined) return undefined
    const completed: InterviewPractice = { ...practice, status: 'completed', updatedAt: Date.now() }
    await this.domain.table('practices').put(practiceId, completed)
    return completed
  }

  /**
   * Summarize practice progress by rubric verdict.
   * @param practiceId - practice identity.
   * @returns progress counts and status.
   */
  practiceProgress(practiceId: PracticeId): InterviewProgress {
    const practice = this.getPractice(practiceId)
    if (practice === undefined) throw new Error(`unknown practice ${practiceId}`)
    const byVerdict: Record<InterviewRubricVerdict, number> = { strong: 0, adequate: 0, missing: 0, unknown: 0 }
    const results = this.listRubricResults(practiceId)
    for (const result of results) byVerdict[result.verdict] += 1
    return {
      practiceId,
      rubricVersion: practice.rubricVersion,
      answers: this.listAnswers(practiceId).length,
      results: results.length,
      byVerdict,
      status: practice.status,
    }
  }

  /**
   * Project imports with staleness and current-scope status.
   * @param preparation - preparation that owns the imports.
   * @returns import views for the context drawer.
   */
  importViews(preparation: InterviewPreparation): InterviewImportView[] {
    return this.listImports(preparation.id).map((imported) => {
      const current = this.selector.currentVersion(imported.content.kind, this.sourceIdOf(imported.content))
      const inScope = this.selector.select(
        this.scopeOf(preparation),
        imported.content.kind,
        this.sourceIdOf(imported.content),
      ).ok
      return {
        ...imported,
        stale: current !== this.sourceVersionOf(imported.content),
        inScope,
      }
    })
  }
}

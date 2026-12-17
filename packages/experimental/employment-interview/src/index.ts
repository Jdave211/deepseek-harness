/**
 * Interview practice tools: preparation scope, bounded main-memory search,
 * immutable imports and the context view.
 *
 * These tools write only the Interview domain. No tool can confirm a candidate
 * fact, create an application record or call a connected account; the preset
 * capability policy denies every other dispatch, including dynamically loaded
 * tools.
 * @module @deepseek-ai/dsh-employment-interview
 */

import type { Context } from '@deepseek-ai/cordis'
import { brandString } from '@deepseek-ai/dsh-brand'
import { defineTool, ToolArgsError } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { isJsonValue } from '@deepseek-ai/dsh-util-values'
import type { CompanyId, RoleId } from '@deepseek-ai/dsh-employment-memory/types'
import { factCategories } from '@deepseek-ai/dsh-employment-memory/values'
import z from 'zod'
import Schema from '@deepseek-ai/schemastery'
import type { PracticeAnswerId, PracticeId, PreparationId } from './practice.ts'
import type {} from '@deepseek-ai/dsh-employment-memory/store'
import type {} from './store/index.ts'
import { analyzeTranscript } from './analysis.ts'
import { INTERVIEW_TOOL_NAMES } from './tool-names.ts'
import type { RealtimeSegmentId } from './realtime.ts'

export const name = 'employment-interview'

/** Interview tools, the Interview store and main memory used only by the selector. */
export const inject = ['tools', 'interviewStore', 'memoryStore']

/** Choose tool registration independently of the application's Interview UI lifetime. */
export interface Config {
  /** Preset contexts register tools; the application-level UI row leaves them disabled. */
  toolsEnabled: boolean
}
export const Config: Schema<Partial<Config>, Config> = Schema.object({ toolsEnabled: Schema.boolean().default(true) })


/** Narrow the shared JSON test to a type guard for tool results. */
function isJson(value: unknown): value is JsonValue {
  return isJsonValue(value)
}

/** Project a value as JSON so absent optional fields stay absent. */
function json(value: unknown): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJson(parsed)) throw new Error('interview tool result is not JSON')
  return parsed
}

/** Preparation operations. */
const prepareOperation = z.object({
  op: z.enum(['start', 'get', 'list']),
  preparationId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  categories: z.array(z.enum(factCategories)).min(1).max(factCategories.length).optional(),
  from: z.number().int().nonnegative().optional(),
  to: z.number().int().nonnegative().optional(),
}).strict()

/** Fact search inside the active preparation. */
const searchOperation = z.object({
  preparationId: z.string().min(1).optional(),
  text: z.string().min(1).max(500).optional(),
  category: z.enum(factCategories).optional(),
  limit: z.number().int().min(1).max(50).optional(),
}).strict()

/** One immutable import request. */
const importOperation = z.object({
  preparationId: z.string().min(1).optional(),
  sourceKind: z.enum(['fact', 'role', 'company', 'resume', 'correspondence']),
  sourceId: z.string().min(1),
  version: z.number().int().positive().optional(),
}).strict()

/** Context view request. */
const contextOperation = z.object({
  preparationId: z.string().min(1).optional(),
}).strict()

/** Practice session operations. */
const practiceOperation = z.object({
  op: z.enum(['start', 'get', 'list', 'answer', 'complete', 'progress']),
  practiceId: z.string().min(1).optional(),
  preparationId: z.string().min(1).optional(),
  rubricVersion: z.number().int().positive().optional(),
  answerId: z.string().min(1).optional(),
  question: z.string().min(1).max(4_000).optional(),
  answer: z.string().min(1).max(40_000).optional(),
  transcriptRef: z.string().min(1).optional(),
  recordingId: z.string().min(1).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'answer' && (value.practiceId === undefined || value.question === undefined || value.answer === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'answer requires practiceId, question and answer' })
  }
  if ((value.op === 'get' || value.op === 'complete' || value.op === 'progress') && value.practiceId === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires practiceId` })
  }
})

/** Rubric result operations. */
const rubricOperation = z.object({
  op: z.enum(['save', 'list', 'progress']),
  practiceId: z.string().min(1).optional(),
  answerId: z.string().min(1).optional(),
  rubricVersion: z.number().int().positive().optional(),
  criterion: z.string().min(1).max(1_000).optional(),
  dimension: z.string().min(1).max(200).optional(),
  verdict: z.enum(['strong', 'adequate', 'missing', 'unknown']).optional(),
  evidenceQuote: z.string().min(1).max(4_000).optional(),
  segmentId: z.string().min(1).optional(),
  feedback: z.string().min(1).max(4_000).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'save' && (value.practiceId === undefined || value.criterion === undefined
    || value.verdict === undefined || value.feedback === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'save requires practiceId, criterion, verdict and feedback' })
  }
  if ((value.op === 'list' || value.op === 'progress') && value.practiceId === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires practiceId` })
  }
})

/**
 * Register the Interview practice tools.
 * @param config - tool registration choice for this context.
 * @param ctx - preset scope with the tool registry and Interview store.
 */
export function apply(ctx: Context, config: Config): void {
  if (!config.toolsEnabled) return
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'interview_analyze', environment: 'independent',
    description: 'Measure a supplied practice transcript: words per minute, estimated speech and pause time, filler phrases and timestamped intervals. Uses only the supplied recording context. Segmented transcription can omit fillers or approximate timing; these metrics do not assess personality, emotions or factual truth.',
    parameters: {
      durationMs: { type: 'integer', required: true, description: 'Recording duration in milliseconds.' },
      segments: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
        text: { type: 'string', required: true }, startMs: { type: 'integer', required: true }, endMs: { type: 'integer', required: true },
      } } },
    },
    output: { schema: { type: 'object', additionalProperties: true }, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute(args) {
      const parsed = z.object({ durationMs: z.number().int().min(0).max(21600000), segments: z.array(z.object({
        text: z.string().max(100000), startMs: z.number().int().min(0), endMs: z.number().int().min(0),
      }).strict().refine(segment => segment.endMs >= segment.startMs)).max(10000) }).strict().parse(args)
      if (parsed.segments.reduce((count, segment) => count + segment.text.length, 0) > 1000000) throw new ToolArgsError(['Practice transcript exceeds the analysis limit.'])
      return Promise.resolve({ analysis: json(analyzeTranscript(parsed.segments, parsed.durationMs)) })
    },
    presentCall: () => ({ card: 'generic', title: 'Analyze practice transcript', kind: 'read' }),
  })), 'employment-interview: analysis')
  const store = ctx.interviewStore
  const preparation = (id: string | undefined) => {
    if (id !== undefined) {
      const found = store.core.getPreparation(brandString<PreparationId>(id))
      if (found === undefined) throw new Error(`unknown preparation ${id}`)
      return found
    }
    const active = store.core.activePreparation()
    if (active === undefined) throw new Error('no active interview preparation; call interview_prepare with op=start first')
    return active
  }

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.prepare,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Start or inspect the preparation scope for interview practice. A preparation names at most one exact role and employer and the fact categories practice may read; a new start closes the previous active scope. Practice sees only supplied material plus records imported from this scope. Starting practice does not copy answers or hypothetical statements into main memory, and this operation cannot confirm a candidate fact.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['start', 'get', 'list'] },
          preparationId: { type: 'string', description: 'start: revise this preparation. get: read this preparation.' },
          roleId: { type: 'string', description: 'start: exact role identity admitted to practice.' },
          companyId: { type: 'string', description: 'start: employer identity admitted to practice.' },
          categories: { type: 'array', items: { type: 'string', enum: [...factCategories] }, description: 'start: fact categories admitted; omit for every standard category.' },
          from: { type: 'number', description: 'start: earliest fact observation time, epoch milliseconds.' },
          to: { type: 'number', description: 'start: latest fact observation time, epoch milliseconds.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: prepareOperation }).parse(args)
      if (request.op === 'list') return { result: json({ preparations: store.core.listPreparations() }) }
      if (request.op === 'get') return { result: json({ preparation: preparation(request.preparationId) }) }
      const candidateId = await ctx.memoryStore.core.ensureCandidate()
      const started = await store.core.startPreparation(candidateId, {
        ...request.preparationId === undefined ? {} : { id: brandString<PreparationId>(request.preparationId) },
        ...request.roleId === undefined ? {} : { roleId: brandString<RoleId>(request.roleId) },
        ...request.companyId === undefined ? {} : { companyId: brandString<CompanyId>(request.companyId) },
        ...request.categories === undefined ? {} : { categories: request.categories },
        ...request.from === undefined ? {} : { from: request.from },
        ...request.to === undefined ? {} : { to: request.to },
      })
      return { result: json({ preparation: started }) }
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.search,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Search the active preparation scope in main memory for confirmed or unconfirmed candidate facts and role history, plus permitted episodic records: submitted resume versions and selected sent correspondence. Only records inside the configured role, employer, category and time scope are returned; private facts, model-derived statements, drafts and unrelated correspondence are not. Search does not import anything: call interview_import with the returned identity to keep a snapshot for this practice session.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          preparationId: { type: 'string', description: 'Preparation to search; omit for the active one.' },
          text: { type: 'string', description: 'Terms matched against fact key and statement.' },
          category: { type: 'string', enum: [...factCategories], description: 'Restrict to one category.' },
          limit: { type: 'number', description: 'Maximum results.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute(args) {
      const { operation: request } = z.object({ operation: searchOperation }).parse(args)
      const scope = preparation(request.preparationId)
      const facts = store.core.search(scope, {
        ...request.text === undefined ? {} : { text: request.text },
        ...request.category === undefined ? {} : { category: request.category },
        ...request.limit === undefined ? {} : { limit: request.limit },
      })
      const episodeQuery = {
        ...request.text === undefined ? {} : { text: request.text },
        ...request.limit === undefined ? {} : { limit: request.limit },
      }
      const episodes = request.category === undefined ? store.core.searchEpisodes(scope, episodeQuery) : []
      return Promise.resolve({ result: json({ facts, episodes }) })
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.import,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Keep an immutable snapshot of one main-memory fact, role or company, a submitted resume version, or one selected sent correspondence message for this preparation. The snapshot records the source identity, version and content at import time. A later main-memory correction or new correspondence reply marks it stale without rewriting it; import again to take a new snapshot. Import cannot write back: practice answers, transcripts and hypothetical experience never become candidate facts through this tool.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          preparationId: { type: 'string', description: 'Preparation that owns the snapshot; omit for the active one.' },
          sourceKind: { type: 'string', required: true, enum: ['fact', 'role', 'company', 'resume', 'correspondence'] },
          sourceId: { type: 'string', required: true, description: 'Identity returned by interview_search or a role/company record.' },
          version: { type: 'number', description: 'Exact current source version to snapshot; omit for the current one.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: importOperation }).parse(args)
      const scope = preparation(request.preparationId)
      const selected = store.core.select(scope, request.sourceKind, request.sourceId, request.version)
      if (!selected.ok) throw new Error(selected.reason)
      const imported = await store.core.recordImport(scope, selected.content)
      return { result: json({ import: imported }) }
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.context,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Read the active preparation scope and its imported snapshots. Each import reports whether the source has moved on since the snapshot and whether it still falls inside the current scope. Practice context comes from supplied materials, this practice session and these imports; use this result instead of assuming access to the rest of main memory.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          preparationId: { type: 'string', description: 'Preparation to read; omit for the active one.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    execute(args) {
      const { operation: request } = z.object({ operation: contextOperation }).parse(args)
      const scope = preparation(request.preparationId)
      return Promise.resolve({ result: json({ preparation: scope, imports: store.core.importViews(scope) }) })
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.practice, environment: 'independent', timeoutMs: 15_000,
    description: 'Start, answer, complete or inspect an interview practice session linked to the active preparation, DSH Session, role and employer. Answers persist inside the Interview domain with optional transcript and recording references; nothing is written to main memory.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['start', 'get', 'list', 'answer', 'complete', 'progress'] },
          practiceId: { type: 'string', description: 'get/answer/complete/progress: practice identity.' },
          preparationId: { type: 'string', description: 'start/list: preparation scope; omit for the active one.' },
          rubricVersion: { type: 'number', description: 'start: positive rubric version.' },
          answerId: { type: 'string', description: 'answer: revise this answer.' },
          question: { type: 'string', description: 'answer: interviewer question.' },
          answer: { type: 'string', description: 'answer: candidate response.' },
          transcriptRef: { type: 'string', description: 'answer: transcript reference.' },
          recordingId: { type: 'string', description: 'answer: local recording identity.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args, exec) {
      const { operation: request } = z.object({ operation: practiceOperation }).parse(args)
      switch (request.op) {
        case 'start': {
          const scope = preparation(request.preparationId)
          const practice = await store.core.startPractice(scope, exec.agent?.session.id, request.rubricVersion ?? 1)
          return { result: json({ practice }) }
        }
        case 'get': {
          const practice = store.core.getPractice(brandString<PracticeId>(request.practiceId ?? ''))
          if (practice === undefined) throw new Error(`unknown practice ${request.practiceId ?? ''}`)
          return { result: json({ practice, answers: store.core.listAnswers(practice.id) }) }
        }
        case 'list': {
          const scope = request.preparationId === undefined ? undefined : preparation(request.preparationId)
          return { result: json({ practices: store.core.listPractices(scope?.id) }) }
        }
        case 'answer': {
          const answer = await store.core.recordAnswer(brandString<PracticeId>(request.practiceId ?? ''), {
            question: request.question ?? '', answer: request.answer ?? '',
            ...request.answerId === undefined ? {} : { id: brandString<PracticeAnswerId>(request.answerId) },
            ...request.transcriptRef === undefined ? {} : { transcriptRef: request.transcriptRef },
            ...request.recordingId === undefined ? {} : { recordingId: request.recordingId },
          })
          return { result: json({ answer }) }
        }
        case 'complete': {
          const practice = await store.core.completePractice(brandString<PracticeId>(request.practiceId ?? ''))
          if (practice === undefined) throw new Error(`unknown practice ${request.practiceId ?? ''}`)
          return { result: json({ practice }) }
        }
        case 'progress': {
          const progress = store.core.practiceProgress(brandString<PracticeId>(request.practiceId ?? ''))
          return { result: json({ progress }) }
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.rubric, environment: 'independent', timeoutMs: 15_000,
    description: 'Save evidence-linked rubric results for one practice session or read progress by verdict. A result names a criterion, optional dimension, verdict and feedback, and must cite an answer, an answer segment or a literal evidence quote. Results are append-only in the Interview domain and never alter main-memory facts.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['save', 'list', 'progress'] },
          practiceId: { type: 'string', description: 'Practice session identity.' },
          answerId: { type: 'string', description: 'save: answer supporting the result.' },
          rubricVersion: { type: 'number', description: 'save: override the practice rubric version.' },
          criterion: { type: 'string', description: 'save: rubric criterion.' },
          dimension: { type: 'string', description: 'save: optional rubric dimension name.' },
          verdict: { type: 'string', enum: ['strong', 'adequate', 'missing', 'unknown'], description: 'save: criterion verdict.' },
          evidenceQuote: { type: 'string', description: 'save: literal answer or transcript evidence.' },
          segmentId: { type: 'string', description: 'save: persisted answer segment supporting the result.' },
          feedback: { type: 'string', description: 'save: actionable feedback.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: rubricOperation }).parse(args)
      if (request.op === 'save') {
        const result = await store.core.saveRubricResult(brandString<PracticeId>(request.practiceId ?? ''), {
          criterion: request.criterion ?? '', verdict: request.verdict ?? 'unknown', feedback: request.feedback ?? '',
          ...request.dimension === undefined ? {} : { dimension: request.dimension },
          ...request.answerId === undefined ? {} : { answerId: brandString<PracticeAnswerId>(request.answerId) },
          ...request.evidenceQuote === undefined ? {} : { evidenceQuote: request.evidenceQuote },
          ...request.segmentId === undefined ? {} : { segmentId: brandString<RealtimeSegmentId>(request.segmentId) },
          ...request.rubricVersion === undefined ? {} : { rubricVersion: request.rubricVersion },
        })
        return { result: json({ result }) }
      }
      const practiceId = brandString<PracticeId>(request.practiceId ?? '')
      if (request.op === 'list') return { result: json({ results: store.core.listRubricResults(practiceId) }) }
      return { result: json({ progress: store.core.practiceProgress(practiceId) }) }
    },
  }))

}

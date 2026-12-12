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
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { isJsonValue } from '@deepseek-ai/dsh-util-values'
import type { CompanyId, RoleId } from '@deepseek-ai/dsh-employment-memory/types'
import { factCategories } from '@deepseek-ai/dsh-employment-memory'
import z from 'zod'
import type { PreparationId } from './practice.ts'
import type {} from '@deepseek-ai/dsh-employment-memory/store'
import type {} from './store/index.ts'

export const name = 'employment-interview'

/** Interview tools, the Interview store and main memory used only by the selector. */
export const inject = ['tools', 'interviewStore', 'memoryStore']

/** Tool names this plugin registers. */
export const INTERVIEW_TOOL_NAMES = {
  prepare: 'interview_prepare',
  search: 'interview_search',
  import: 'interview_import',
  context: 'interview_context',
} as const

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
  sourceKind: z.enum(['fact', 'role', 'company']),
  sourceId: z.string().min(1),
  version: z.number().int().positive().optional(),
}).strict()

/** Context view request. */
const contextOperation = z.object({
  preparationId: z.string().min(1).optional(),
}).strict()

/**
 * Register the Interview practice tools.
 * @param ctx - preset scope with the tool registry and Interview store.
 */
export function apply(ctx: Context): void {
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
    description: 'Search the active preparation scope in main memory for confirmed or unconfirmed candidate facts and role history. Only records inside the configured role, employer, category and time scope are returned; private facts and model-derived statements are not. Search does not import anything: call interview_import with the returned identity to keep a snapshot for this practice session.',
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
      return Promise.resolve({ result: json({ facts }) })
    },
  }))

  ctx.tools.register(defineTool({
    name: INTERVIEW_TOOL_NAMES.import,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Keep an immutable snapshot of one main-memory fact, role or company for this preparation. The snapshot records the source identity, version and content at import time. A later main-memory correction marks it stale without rewriting it; import again to take a new snapshot. Import cannot write back: practice answers, transcripts and hypothetical experience never become candidate facts through this tool.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          preparationId: { type: 'string', description: 'Preparation that owns the snapshot; omit for the active one.' },
          sourceKind: { type: 'string', required: true, enum: ['fact', 'role', 'company'] },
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
}

/**
 * Model-facing main-memory tools for the Apply and Outbound presets.
 *
 * The tools expose bounded context assembly, lexical fact lookup and proposals,
 * and exact role/company records. Fact proposals enter as unconfirmed
 * model-derived versions; promotion stays on the trusted confirmation path in
 * {@link MemoryCore.confirmFact}. No tool writes Interview-owned records.
 * @module @deepseek-ai/dsh-employment-memory
 */

import type { Context } from '@deepseek-ai/cordis'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { isJsonValue } from '@deepseek-ai/dsh-util-values'
import Schema from '@deepseek-ai/schemastery'
import { brandString } from '@deepseek-ai/dsh-brand'
import z from 'zod'
import { MODEL_SOURCE, type MemoryCore } from './core.ts'
import { factCategories, factStatuses } from './domain.ts'
import type { CompanyId, FactId, RoleId } from './types.ts'
import type {} from './store/index.ts'

export const name = 'employment-memory'

/** Main-memory tools and the Host-wide store. */
export const inject = ['tools', 'memoryStore']

/** Tool bounds supplied by the composition. */
export interface Config {
  /** Maximum facts admitted to one context manifest. */
  maxContextFacts: number
  /** Maximum job-description characters in one manifest or import. */
  maxJdChars: number
  /** Maximum search results. */
  maxSearchResults: number
}

/** Loader validation and defaults for the tool bounds. */
export const Config: Schema<Config> = Schema.object({
  maxContextFacts: Schema.number().step(1).min(1).max(200).default(32),
  maxJdChars: Schema.number().step(1).min(0).max(100_000).default(4_000),
  maxSearchResults: Schema.number().step(1).min(1).max(100).default(20),
})

/** Narrow the shared JSON test to a type guard for tool results. */
function isJson(value: unknown): value is JsonValue {
  return isJsonValue(value)
}

/** Project a value as JSON so absent optional fields stay absent. */
function json(value: unknown): JsonValue {
  const parsed: unknown = JSON.parse(JSON.stringify(value))
  if (!isJson(parsed)) throw new Error('memory tool result is not JSON')
  return parsed
}

/** Operations on candidate facts. */
const factOperation = z.object({
  op: z.enum(['search', 'get', 'history', 'propose']),
  id: z.string().min(1).optional(),
  version: z.number().int().positive().optional(),
  text: z.string().min(1).optional(),
  category: z.enum(factCategories).optional(),
  status: z.enum(factStatuses).optional(),
  companyId: z.string().min(1).optional(),
  roleId: z.string().min(1).optional(),
  key: z.string().min(1).optional(),
  statement: z.string().min(1).max(4_000).optional(),
  confidentiality: z.enum(['standard', 'private']).optional(),
  evidence: z.array(z.object({
    sourceId: z.string().min(1),
    quote: z.string().min(1).max(4_000).optional(),
    sha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
    observedAt: z.number().int().nonnegative().optional(),
  }).strict()).max(20).optional(),
  limit: z.number().int().min(1).max(100).optional(),
}).strict().superRefine((value, ctx) => {
  if ((value.op === 'get' || value.op === 'history') && value.id === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires id` })
  }
  if (value.op === 'propose' && (value.key === undefined || value.statement === undefined || value.category === undefined)) {
    ctx.addIssue({ code: 'custom', message: 'propose requires category, key and statement' })
  }
})

/** Operations on exact roles. */
const roleOperation = z.object({
  op: z.enum(['save', 'get', 'list', 'history']),
  id: z.string().min(1).optional(),
  company: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  requisition: z.string().min(1).optional(),
  url: z.string().min(1).optional(),
  origin: z.string().min(1).optional(),
  location: z.string().min(1).optional(),
  jdText: z.string().min(1).max(200_000).optional(),
  source: z.string().min(1).max(500).optional(),
}).strict().superRefine((value, ctx) => {
  if (value.op === 'save' && (value.title === undefined || value.url === undefined
    || value.origin === undefined || (value.company === undefined && value.companyId === undefined))) {
    ctx.addIssue({ code: 'custom', message: 'save requires company or companyId, title, url and origin' })
  }
  if ((value.op === 'get' || value.op === 'history') && value.id === undefined) {
    ctx.addIssue({ code: 'custom', message: `${value.op} requires id` })
  }
})

/** Context request shape shared by both main-harness tasks. */
const contextOperation = z.object({
  task: z.enum(['apply', 'outbound']),
  roleId: z.string().min(1).optional(),
  companyId: z.string().min(1).optional(),
  includeDerived: z.boolean().optional(),
}).strict()

export { MemoryCore, MODEL_SOURCE, USER_SOURCE, answerBankSource, sha256Text } from './core.ts'
export { factCategories, factStatuses } from './domain.ts'
export type { MemorySelector, SelectionResult, SelectorQuery } from './selector.ts'
export type { ArtifactStaleness, ContextLimits, ContextRequest, FactWrite, RecordFactInput } from './core.ts'
export type * from './types.ts'

/** Model-facing names registered by this plugin. */
export const MEMORY_TOOL_NAMES = {
  context: 'memory_context',
  fact: 'memory_fact',
  role: 'memory_role',
} as const

/**
 * Register the main-memory tools.
 * @param ctx - preset scope with the tool registry and shared store.
 * @param config - bounds resolved by the Loader.
 */
export function apply(ctx: Context, config: Config): void {
  const core: MemoryCore = ctx.memoryStore.core

  ctx.tools.register(defineTool({
    name: MEMORY_TOOL_NAMES.context,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Assemble the bounded candidate context for this task before drafting, tailoring or sending. Returns the selected fact versions, the exact role and job-description revision when named, and a content hash. The result is the record of what entered this request; call it again after a fact correction or role change instead of trusting earlier context. Call it with task=apply before application work and task=outbound before outreach.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          task: { type: 'string', required: true, enum: ['apply', 'outbound'] },
          roleId: { type: 'string', description: 'Exact role identity to include.' },
          companyId: { type: 'string', description: 'Employer identity to include.' },
          includeDerived: { type: 'boolean', description: 'Admit model-derived statements; omit unless the user asked for hypotheses.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: contextOperation }).parse(args)
      const manifest = await core.buildContext({
        task: request.task,
        ...request.roleId === undefined ? {} : { roleId: brandString<RoleId>(request.roleId) },
        ...request.companyId === undefined ? {} : { companyId: brandString<CompanyId>(request.companyId) },
        ...request.includeDerived === undefined ? {} : { includeDerived: request.includeDerived },
      }, { maxFacts: config.maxContextFacts, maxJdChars: config.maxJdChars })
      return { result: json({ manifest }) }
    },
  }))

  ctx.tools.register(defineTool({
    name: MEMORY_TOOL_NAMES.fact,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Search, read or propose candidate facts. `search` matches key and statement text, optionally within an employer or role. `get` returns one current fact; `history` returns every version, including superseded ones. `propose` records a new unconfirmed, model-derived fact, or appends a version to an existing unconfirmed fact; a confirmed fact can only change through the user or an evidence review. Corrections append a version and mark the earlier one superseded, so a submission that used an earlier version stays reproducible. Do not store passwords, payment data or government identifiers.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['search', 'get', 'history', 'propose'] },
          id: { type: 'string', description: 'get/history/propose: fact identity. Omit on propose to derive it from key and scope.' },
          version: { type: 'number', description: 'get: exact version; omit for the current one.' },
          text: { type: 'string', description: 'search: terms matched against key and statement.' },
          category: { type: 'string', enum: [...factCategories], description: 'search/propose: fact category.' },
          status: { type: 'string', enum: [...factStatuses], description: 'search: trust status filter.' },
          companyId: { type: 'string', description: 'search/propose: employer scope.' },
          roleId: { type: 'string', description: 'search/propose: exact role scope.' },
          key: { type: 'string', description: 'propose: stable machine key.' },
          statement: { type: 'string', description: 'propose: self-contained statement.' },
          confidentiality: { type: 'string', enum: ['standard', 'private'], description: 'propose: private facts stay out of Interview imports.' },
          evidence: { type: 'array', description: 'propose: supporting source identities and optional quotes.', items: { type: 'object', additionalProperties: false, properties: {
            sourceId: { type: 'string' }, quote: { type: 'string' }, sha256: { type: 'string' }, observedAt: { type: 'number' },
          } } },
          limit: { type: 'number', description: 'search: maximum results.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: factOperation }).parse(args)
      const candidateId = await core.ensureCandidate()
      switch (request.op) {
        case 'search': {
          const facts = core.searchFacts({
            candidateId,
            ...request.text === undefined ? {} : { text: request.text },
            ...request.category === undefined ? {} : { category: request.category },
            ...request.status === undefined ? {} : { status: request.status },
            ...request.companyId === undefined ? {} : { companyId: brandString<CompanyId>(request.companyId) },
            ...request.roleId === undefined ? {} : { roleId: brandString<RoleId>(request.roleId) },
            limit: Math.min(request.limit ?? config.maxSearchResults, config.maxSearchResults),
          })
          return { result: json({ facts }) }
        }
        case 'get': {
          const fact = core.getFact(brandString<FactId>(request.id ?? ''), request.version)
          if (fact === undefined) throw new Error(`unknown current fact ${request.id ?? ''}`)
          return { result: json({ fact }) }
        }
        case 'history': {
          const versions = core.factHistory(brandString<FactId>(request.id ?? ''))
          return { result: json({ versions }) }
        }
        case 'propose': {
          const existing = request.id === undefined ? undefined : core.getFact(brandString<FactId>(request.id))
          if (existing?.status === 'confirmed') {
            throw new Error('a confirmed fact changes only through the trusted evidence-review path, not a model proposal')
          }
          const { fact } = await core.recordFact({
            ...request.id === undefined ? {} : { id: brandString<FactId>(request.id) },
            category: request.category ?? 'other',
            key: request.key ?? '',
            statement: request.statement ?? '',
            status: 'unconfirmed',
            source: MODEL_SOURCE,
            ...request.companyId === undefined ? {} : { companyId: brandString<CompanyId>(request.companyId) },
            ...request.roleId === undefined ? {} : { roleId: brandString<RoleId>(request.roleId) },
            ...request.confidentiality === undefined ? {} : { confidentiality: request.confidentiality },
            evidence: (request.evidence ?? []).map(item => ({
              sourceId: item.sourceId,
              ...item.quote === undefined ? {} : { quote: item.quote },
              ...item.sha256 === undefined ? {} : { sha256: item.sha256 },
              observedAt: item.observedAt ?? Date.now(),
            })),
          })
          return { result: json({ fact, note: 'Proposed as unconfirmed; confirmation requires the user or evidence review.' }) }
        }
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: MEMORY_TOOL_NAMES.role,
    environment: 'independent',
    timeoutMs: 15_000,
    description: 'Save, read, list or review exact roles and their captured job descriptions. A role is matched only by exact employer requisition or exact canonical URL; a title fragment never identifies a posting. Saving a changed description appends a role revision and keeps the earlier one, so a later application can name the exact description it used. Use the employer name for a new employer and pass companyId once it exists.',
    parameters: {
      operation: { type: 'object', required: true, additionalProperties: false,
        properties: {
          op: { type: 'string', required: true, enum: ['save', 'get', 'list', 'history'] },
          id: { type: 'string', description: 'get/history: role identity. save: existing role identity to revise.' },
          company: { type: 'string', description: 'save: exact employer display name.' },
          companyId: { type: 'string', description: 'save: existing employer identity.' },
          title: { type: 'string', description: 'save: posted title.' },
          requisition: { type: 'string', description: 'save: employer requisition when the portal shows one.' },
          url: { type: 'string', description: 'save: canonical posting or application URL.' },
          origin: { type: 'string', description: 'save: exact site origin.' },
          location: { type: 'string', description: 'save: posted location.' },
          jdText: { type: 'string', description: 'save: captured job description.' },
          source: { type: 'string', description: 'save: where the description was captured.' },
        } },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
    async execute(args) {
      const { operation: request } = z.object({ operation: roleOperation }).parse(args)
      switch (request.op) {
        case 'save': {
          const role = await core.saveRole({
            ...request.id === undefined ? {} : { id: brandString<RoleId>(request.id) },
            company: request.company ?? '',
            ...request.companyId === undefined ? {} : { companyId: brandString<CompanyId>(request.companyId) },
            title: request.title ?? '',
            ...request.requisition === undefined ? {} : { requisition: request.requisition },
            url: request.url ?? '',
            origin: request.origin ?? '',
            ...request.location === undefined ? {} : { location: request.location },
            ...request.jdText === undefined ? {} : { jdText: request.jdText },
            source: request.source ?? 'agent_observation',
          })
          return { result: json({ role }) }
        }
        case 'get': {
          const role = core.getRole(brandString<RoleId>(request.id ?? ''))
          if (role === undefined) throw new Error(`unknown role ${request.id ?? ''}`)
          return { result: json({ role }) }
        }
        case 'list': return { result: json({ roles: core.listRoles() }) }
        case 'history': return { result: json({ versions: core.roleHistory(brandString<RoleId>(request.id ?? '')) }) }
      }
    },
  }))
}

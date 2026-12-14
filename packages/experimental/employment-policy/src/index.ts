/**
 * Capability manifests for the three Career Harness presets.
 *
 * The manifests are product policy, not deployment configuration: each names
 * the exact tool catalog a preset may dispatch and whether read-only connected
 * services are admitted. A preset-scoped guard checks every dispatch, so tools
 * registered after composition, including dynamically loaded MCP tools, pass
 * through the same decision.
 * @module @deepseek-ai/dsh-employment-policy
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import type { ToolGuardDenial } from '@deepseek-ai/dsh-tools'

/** Preset identity a manifest describes. */
export type PresetCapability = 'apply' | 'outbound' | 'interviewing'

/** One preset's admitted tool catalog and denial identity. */
export interface CapabilityManifest {
  /** Product label used in denial text. */
  readonly label: string
  /** Exact tool names this preset may dispatch. */
  readonly allowedTools: readonly string[]
  /** Whether read-only `mcp__<service>__...` calls are admitted. */
  readonly readOnlyConnectors: boolean
  /** Structured identity persisted beside a denial. */
  readonly denial: {
    /** Error name persisted in tool results. */
    readonly name: string
    /** Error code persisted in tool results. */
    readonly code: string
    /** Model-facing explanation of the admitted catalog. */
    readonly reason: string
  }
}

/**
 * Apply keeps the visible browser broker, the resume tools, research, the
 * durable Apply ledger and main memory. Arbitrary code, filesystem access,
 * unguarded page evaluation and untrusted MCP mutations stay out.
 */
const applyCapabilities: CapabilityManifest = {
  label: 'Apply',
  allowedTools: [
    'apply_browser', 'apply_answers', 'apply_record', 'apply_jobs', 'apply_fit', 'apply_account', 'apply_draft', 'apply_submit',
    'resume_inspect', 'resume_tailor', 'resume_verify', 'resume_preview',
    'memory_context', 'memory_fact', 'memory_role',
    'web_fetch', 'web_search', 'ask_user_question', 'todo_write', 'get_goal', 'create_goal', 'update_goal',
  ],
  readOnlyConnectors: true,
  denial: {
    name: 'ApplyCapabilityDenied',
    code: 'APPLY_CAPABILITY_DENIED',
    reason: 'Protected Apply mode permits only the browser broker, Apply ledger, main-memory tools, resume tools, research, and read-only connected-service tools.',
  },
}

/**
 * Outbound reads the same main memory and researches through the web. It has
 * no shell, filesystem, or connector mutation; outbound domain tools arrive
 * with the Outbound package and are named here explicitly.
 */
const outboundCapabilities: CapabilityManifest = {
  label: 'Outbound',
  allowedTools: [
    'memory_context', 'memory_fact', 'memory_role',
    'outbound_contact', 'outbound_message', 'outbound_thread', 'outbound_send',
    'web_fetch', 'web_search', 'ask_user_question', 'todo_write', 'get_goal', 'create_goal', 'update_goal', 'present',
    'document_render', 'document_convert', 'document_recalculate',
  ],
  readOnlyConnectors: true,
  denial: {
    name: 'OutboundCapabilityDenied',
    code: 'OUTBOUND_CAPABILITY_DENIED',
    reason: 'Outbound mode permits main-memory, outreach, research, document, and read-only connected-service tools. Use the outreach tools for external messages instead of shell, filesystem, or connector mutation calls.',
  },
}

/**
 * Interviewing is a practice room. It reads the main-memory selector and owns
 * only its own practice records; no main-memory writer, Apply tool, filesystem,
 * shell, subagent, or connector call is reachable.
 */
const interviewingCapabilities: CapabilityManifest = {
  label: 'Interviewing',
  allowedTools: [
    'interview_analyze', 'interview_prepare', 'interview_search', 'interview_import', 'interview_context',
    'interview_practice', 'interview_rubric', 'ask_user_question',
  ],
  readOnlyConnectors: false,
  denial: {
    name: 'InterviewCapabilityDenied',
    code: 'INTERVIEW_CAPABILITY_DENIED',
    reason: 'Interview practice permits only the interview preparation, import, context and question tools. Main-memory writes, Apply actions, connected accounts, filesystem, shell and delegated agents are unavailable.',
  },
}

/** Every preset manifest, keyed by durable preset identity. */
export const CAPABILITY_MANIFESTS: Readonly<Record<PresetCapability, CapabilityManifest>> = {
  apply: applyCapabilities,
  outbound: outboundCapabilities,
  interviewing: interviewingCapabilities,
}

/** Connector operation names whose leading tokens mark a read. */
const readTokens = new Set(['load', 'list', 'get', 'search', 'retrieve', 'fetch', 'read'])

/** Connector operation names whose leading tokens mark a mutation. */
const mutationTokens = new Set([
  'create', 'send', 'delete', 'update', 'remove', 'invite', 'set', 'put', 'post', 'patch', 'upsert', 'execute', 'register',
])

/**
 * Whether a connected-service tool names only read operations.
 *
 * The check is conservative: a name carrying any mutation verb is refused even
 * when it also names a read, so provider naming changes can only tighten the
 * result.
 * @param name - registered tool name.
 * @returns true for an admitted read-only connected-service operation.
 */
export function isReadOnlyConnectorTool(name: string): boolean {
  const match = /^mcp__(?:agentmail|gmail|google[-_]calendar|notion)__(.+)$/u.exec(name)
  if (match?.[1] === undefined) return false
  const tokens = match[1].replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase().split(/[^a-z0-9]+/u)
  if (tokens.some(token => mutationTokens.has(token))) return false
  return tokens.some(token => readTokens.has(token))
}

/**
 * Decide one dispatch against a preset manifest.
 * @param manifest - preset capability manifest.
 * @param toolName - tool name the model asked to run.
 * @returns a denial for a tool outside the catalog, or undefined when admitted.
 */
export function denialFor(manifest: CapabilityManifest, toolName: string): ToolGuardDenial | undefined {
  if (manifest.allowedTools.includes(toolName)) return undefined
  if (manifest.readOnlyConnectors && isReadOnlyConnectorTool(toolName)) return undefined
  return {
    reason: manifest.denial.reason,
    info: { name: manifest.denial.name, code: manifest.denial.code },
  }
}

/** Loader configuration naming the preset whose catalog this row enforces. */
export interface Config {
  /** Durable preset identity. */
  preset: PresetCapability
}

/** Loader validation for the preset identity. */
export const Config: Schema<Config> = Schema.object({
  preset: Schema.union(['apply', 'outbound', 'interviewing']).required(),
})

/** Cordis plugin identity. */
export const name = 'employment-policy'

/** Tool dispatch is the only service this policy reads. */
export const inject = ['tools']

/**
 * Guard every dispatch in the calling preset scope, including tools introduced
 * after composition.
 * @param ctx - the preset's scope context.
 * @param config - preset identity whose manifest applies.
 */
export function apply(ctx: Context, config: Config): void {
  const manifest = CAPABILITY_MANIFESTS[config.preset]
  ctx.tools.guard(exec => denialFor(manifest, exec.name))
}

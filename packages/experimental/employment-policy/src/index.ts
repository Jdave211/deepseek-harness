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
 * durable Apply ledger and main memory. Arbitrary code, unrestricted filesystem access,
 * unguarded page evaluation and untrusted MCP mutations stay out.
 */
const applyCapabilities: CapabilityManifest = {
  label: 'Apply',
  allowedTools: [
    'apply_browser', 'apply_answers', 'apply_record', 'apply_jobs', 'apply_fit', 'apply_account', 'apply_draft', 'apply_submit',
    'pdf_read', 'document_read', 'document_edit', 'document_render', 'document_convert', 'document_recalculate', 'resume_import',
    'resume_inspect', 'resume_tailor', 'resume_verify', 'resume_preview',
    'spreadsheet_read', 'spreadsheet_edit', 'presentation_read', 'presentation_create', 'report_write', 'document_ocr',
    'memory_context', 'memory_fact', 'memory_role',
    'web_fetch', 'web_search', 'ask_user_question', 'todo_write', 'get_goal', 'create_goal', 'update_goal',
  ],
  readOnlyConnectors: true,
  denial: {
    name: 'ApplyCapabilityDenied',
    code: 'APPLY_CAPABILITY_DENIED',
    reason: 'Protected Apply mode permits only the browser broker, Apply ledger, main-memory tools, document and productivity tools, resume tools, research, connected-service reads, explicit cloud-file edits and scheduling links.',
  },
}

/**
 * Outbound reads the same main memory and researches through the web. It has
 * no shell or unrestricted filesystem access; document connectors have explicit file-edit permissions; outbound domain tools arrive
 * with the Outbound package and are named here explicitly.
 */
const outboundCapabilities: CapabilityManifest = {
  label: 'Outbound',
  allowedTools: [
    'memory_context', 'memory_fact', 'memory_role',
    'outbound_contact', 'outbound_message', 'outbound_thread', 'outbound_send',
    'web_fetch', 'web_search', 'ask_user_question', 'todo_write', 'get_goal', 'create_goal', 'update_goal', 'present',
    'pdf_read', 'document_read', 'document_edit', 'document_render', 'document_convert', 'document_recalculate',
    'spreadsheet_read', 'spreadsheet_edit', 'presentation_read', 'presentation_create', 'report_write', 'document_ocr',
  ],
  readOnlyConnectors: true,
  denial: {
    name: 'OutboundCapabilityDenied',
    code: 'OUTBOUND_CAPABILITY_DENIED',
    reason: 'Outbound mode permits main-memory, outreach, research, productivity tools, connected-service reads, explicit cloud-file edits and scheduling links. Use the outreach tools for external messages instead of shell, unrestricted filesystem or mail-connector calls.',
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
    'interview_prepare', 'interview_search', 'interview_import', 'interview_context', 'interview_analyze',
    'interview_practice', 'interview_rubric',
    'ask_user_question',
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

/** Firecrawl operations admitted for research without browser interaction or monitoring writes. */
const firecrawlReadTools = new Set([
  'firecrawl_search', 'firecrawl_scrape', 'firecrawl_map', 'firecrawl_parse', 'firecrawl_find_tools',
  'firecrawl_developer_search', 'firecrawl_gov_search', 'firecrawl_research_search_papers',
  'firecrawl_research_inspect_paper', 'firecrawl_research_related_papers', 'firecrawl_research_read_paper',
  'people_company_search', 'people_company_enrich', 'jobs_search',
])

/** Connector operation names whose leading tokens mark a read. */
const readTokens = new Set(['load', 'list', 'get', 'search', 'retrieve', 'fetch', 'read'])

/** Connector operation names whose leading tokens mark a mutation. */
const mutationTokens = new Set([
  'create', 'send', 'delete', 'update', 'remove', 'invite', 'set', 'put', 'post', 'patch', 'upsert', 'execute', 'register',
  'write', 'append', 'add', 'book', 'cancel', 'share', 'move', 'copy', 'upload', 'modify', 'manage', 'insert', 'format', 'sort', 'resize',
  // Mail mutations that are not named by their effect on the message store.
  'draft', 'reply', 'forward', 'mark', 'unmark', 'archive', 'unarchive', 'trash', 'untrash', 'star', 'unstar',
  'snooze', 'pin', 'unpin', 'label', 'flag', 'unflag', 'mute', 'unmute', 'block', 'unblock', 'report',
])

/** Cloud-document operations edit files; they confer no mail, invitation, publishing or sharing authority. */
const documentConnectorTools = new Set([
  'mcp__google-workspace__create_spreadsheet', 'mcp__google-workspace__create_sheet',
  'mcp__google-workspace__modify_sheet_values', 'mcp__google-workspace__append_table_rows',
  'mcp__google-workspace__format_sheet_range', 'mcp__google-workspace__manage_conditional_formatting',
  'mcp__google-workspace__resize_sheet_dimensions', 'mcp__google-workspace__move_sheet_rows',
  'mcp__google-workspace__create_doc', 'mcp__google-workspace__modify_doc_text', 'mcp__google-workspace__find_and_replace_doc',
  'mcp__google-workspace__insert_doc_elements', 'mcp__google-workspace__insert_doc_image',
  'mcp__google-workspace__update_doc_headers_footers', 'mcp__google-workspace__batch_update_doc',
  'mcp__google-workspace__create_table_with_data', 'mcp__google-workspace__update_paragraph_style',
  'mcp__google-workspace__create_drive_folder', 'mcp__google-workspace__create_drive_file',
  'mcp__google-workspace__update_drive_file', 'mcp__google-workspace__import_to_google_doc', 'mcp__google-workspace__import_to_google_sheets',
  'mcp__microsoft-365__create-onedrive-folder', 'mcp__microsoft-365__upload-file-content',
  'mcp__microsoft-365__update-excel-range', 'mcp__microsoft-365__format-excel-range',
  'mcp__microsoft-365__format-excel-range-font', 'mcp__microsoft-365__format-excel-range-fill',
  'mcp__microsoft-365__format-excel-range-border', 'mcp__microsoft-365__sort-excel-range',
  'mcp__microsoft-365__create-excel-table', 'mcp__microsoft-365__add-excel-table-rows',
  'mcp__microsoft-365__update-excel-table-row', 'mcp__microsoft-365__create-excel-chart',
  // MCP's 64-character name limit hashes scheduling_links-create_single_use_scheduling_link.
  'mcp__calendly__scheduling_links-create_single_use_s_3924132e5a26',
])

/** Account consent tools start a user-owned sign-in; they do not reveal saved tokens. */
const connectorSignInTools = new Set([
  'mcp__microsoft-365__login', 'mcp__microsoft-365__verify-login', 'mcp__microsoft-365__list-accounts',
  'mcp__microsoft-365__select-account', 'mcp__google-workspace__start_google_auth',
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
  if (['mcp__perplexity__perplexity_search', 'mcp__perplexity__perplexity_context', 'mcp__perplexity__perplexity_ask', 'mcp__perplexity__perplexity_research', 'mcp__perplexity__perplexity_reason'].includes(name)) return true
  if (name.startsWith('mcp__firecrawl__') && firecrawlReadTools.has(name.slice('mcp__firecrawl__'.length))) return true
  const names = /^mcp__(?:agentmail|gmail|google[-_]calendar|notion|apollo|google-workspace|microsoft-365|github|hunter|calendly)__(.+)$/u
  const match = names.exec(name)
  if (match?.[1] === undefined) return false
  const tokens = match[1].replace(/([a-z0-9])([A-Z])/gu, '$1_$2').toLowerCase().split(/[^a-z0-9]+/u)
  if (tokens.some(token => mutationTokens.has(token))) return false
  const hunterRead = tokens.some(token => ['find', 'verify', 'verifier', 'verification', 'finder'].includes(token))
  if (name.startsWith('mcp__hunter__') && hunterRead) return true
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
  if (manifest.readOnlyConnectors && (documentConnectorTools.has(toolName) || connectorSignInTools.has(toolName))) return undefined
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

/** Each Career Harness preset dispatches only its capability manifest, including tools registered later. */
import { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import { createScope, scopeOf } from '@deepseek-ai/dsh-scope'
import PersistedSessionData from '@deepseek-ai/dsh-session-data-persisted'
import SessionProjection from '@deepseek-ai/dsh-session-projection'
import SystemPrompt from '@deepseek-ai/dsh-system-prompt'
import Tools, { defineTool } from '@deepseek-ai/dsh-tools'
import * as NativeRoot from '@deepseek-ai/dsh-tool-registry-native'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { expect, it, onTestFinished } from 'vitest'
import * as Policy from '../src/index.ts'
import { isReadOnlyConnectorTool } from '../src/capabilities.ts'

/** Boot one preset scope guarded by the real policy plugin. */
async function boot(preset: Policy.PresetCapability): Promise<{ ctx: Context; agent: Agent; scoped: Context }> {
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose() })
  await ctx.plugin(PersistedSessionData)
  await ctx.plugin(SessionProjection)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(Tools)
  await ctx.plugin(NativeRoot)
  const agent = {} as Agent
  const holder: { scoped?: Context } = {}
  await ctx.plugin({ inject: ['tools', 'systemPrompt'], async apply(inner: Context) {
    const scoped = createScope(inner, agent).ctx
    holder.scoped = scoped
    await scoped.plugin(Policy, { preset })
  } })
  if (holder.scoped === undefined) throw new Error('preset scope did not mount')
  return { ctx, agent, scoped: holder.scoped }
}

/** Register dispatch fixtures and return their executed names. */
function fixtures(ctx: Context, names: readonly string[]): string[] {
  const ran: string[] = []
  for (const name of names) {
    ctx.tools.register(defineTool({
      name,
      description: 'Fixture dispatch.',
      parameters: {},
      output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
      execute: async () => { ran.push(name); return 'dispatched' },
    }))
  }
  return ran
}

/** Dispatch one fixture and report whether it ran. */
async function dispatch(ctx: Context, agent: Agent, name: string, id: string) {
  return await executeToolFixture(ctx, {
    callId: ToolCallId(id),
    name,
    arguments: {},
    signal: new AbortController().signal,
    agent,
  })
}

it('admits every Apply domain tool the scheduled runner names and denies the rest', async () => {
  const { ctx, agent } = await boot('apply')
  const allowed = [
    'spreadsheet_read', 'spreadsheet_edit', 'document_ocr', 'presentation_read', 'presentation_create', 'report_write',
    'pdf_read', 'document_read', 'document_edit', 'document_render', 'document_convert', 'resume_import', 'mcp__firecrawl__jobs_search',
    'apply_browser', 'apply_answers', 'apply_record', 'apply_jobs', 'apply_fit', 'apply_account', 'apply_draft', 'apply_submit',
    'browser_list', 'browser_navigate', 'browser_snapshot', 'browser_screenshot', 'browser_click_at',
    'resume_inspect', 'resume_tailor',
    'memory_context', 'memory_fact', 'memory_role', 'mcp__gmail__get_message', 'mcp__gmail__search_emails',
    'mcp__agentmail__list_inboxes', 'mcp__agentmail__get_thread',
  ]
  const denied = ['bash', 'read_file', 'write_file', 'browser_eval', 'browser_click', 'browser_fill', 'cordis', 'subagent', 'mcp__gmail__send_message',
    'mcp__gmail__draft_email', 'mcp__gmail__mark_email_read', 'mcp__agentmail__send_message', 'mcp__agentmail__create_inbox']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `apply-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `apply-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'APPLY_CAPABILITY_DENIED' } },
    })
  }
  // A tool registered after the guard still passes through it.
  ctx.tools.register(defineTool({
    name: 'late_tool', description: 'Registered after composition.', parameters: {},
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: value }] },
    execute: async () => 'dispatched',
  }))
  expect(await dispatch(ctx, agent, 'late_tool', 'apply-late')).toMatchObject({
    isError: true,
    error: { info: { code: 'APPLY_CAPABILITY_DENIED' } },
  })
  expect(ran).toEqual(allowed)
})

it('keeps Interview to practice and selector tools, including in a child scope', async () => {
  const { ctx, agent, scoped } = await boot('interviewing')
  const allowed = ['interview_analyze', 'interview_prepare', 'interview_search', 'interview_import', 'interview_context', 'interview_practice', 'interview_rubric', 'ask_user_question']
  const denied = ['spreadsheet_read', 'spreadsheet_edit', 'document_ocr', 'presentation_create', 'report_write', 'mcp__google-workspace__read_sheet_values', 'mcp__microsoft-365__login', 'pdf_read', 'document_read', 'document_edit', 'resume_import', 'mcp__firecrawl__jobs_search', 'memory_fact', 'memory_context', 'apply_record', 'apply_browser', 'apply_fit', 'apply_account', 'apply_draft', 'apply_submit', 'read_file', 'bash', 'subagent',
    'mcp__gmail__get_message', 'mcp__apollo__apollo_mixed_people_api_search', 'mcp__perplexity__perplexity_research', 'todo_write']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `interview-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `interview-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'INTERVIEW_CAPABILITY_DENIED' } },
    })
  }
  // A delegated agent keeps its parent preset's restrictions.
  const child = {} as Agent
  const parent = scopeOf(scoped)
  if (parent === undefined) throw new Error('preset scope has no identity')
  createScope(scoped, child, { parent })
  expect(await dispatch(ctx, child, 'memory_fact', 'child-memory')).toMatchObject({
    isError: true,
    error: { info: { code: 'INTERVIEW_CAPABILITY_DENIED' } },
  })
  expect(await dispatch(ctx, child, 'interview_search', 'child-search')).toMatchObject({ isError: false })
  expect(ran).toEqual([...allowed, 'interview_search'])
})

it('denies connector mutations and shell in Outbound while admitting outreach and research', async () => {
  const { ctx, agent } = await boot('outbound')
  const allowed = [
    'spreadsheet_read', 'spreadsheet_edit', 'document_ocr', 'presentation_read', 'presentation_create', 'report_write',
    'pdf_read', 'document_read', 'document_edit', 'document_render', 'document_convert',
    'mcp__firecrawl__jobs_search', 'mcp__firecrawl__people_company_search', 'mcp__firecrawl__firecrawl_scrape',
    'memory_context', 'memory_fact', 'memory_role', 'outbound_contact', 'outbound_message', 'outbound_thread', 'outbound_send', 'web_fetch', 'web_search',
    'present', 'mcp__gmail__get_message', 'mcp__gmail__list_drafts', 'mcp__agentmail__list_messages', 'mcp__apollo__apollo_mixed_people_api_search',
    'mcp__perplexity__perplexity_search', 'mcp__perplexity__perplexity_research',
  ]
  const denied = ['bash', 'write_file', 'read_file', 'subagent', 'apply_record', 'mcp__gmail__send_message',
    'mcp__gmail__draft_email', 'mcp__gmail__trash_email', 'mcp__gmail__archive_email', 'mcp__gmail__mark_email_read',
    'mcp__agentmail__send_message', 'mcp__agentmail__delete_message', 'mcp__agentmail__update_message',
    'mcp__apollo__apollo_emailer_messages_send_now', 'mcp__apollo__search_and_create',
    'mcp__perplexity__send_message', 'mcp__firecrawl__firecrawl_interact', 'mcp__firecrawl__firecrawl_monitor_create', 'unknown_tool']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) {
    expect(await dispatch(ctx, agent, name, `outbound-ok-${String(index)}`)).toMatchObject({ isError: false })
  }
  for (const [index, name] of denied.entries()) {
    expect(await dispatch(ctx, agent, name, `outbound-denied-${String(index)}`)).toMatchObject({
      isError: true,
      error: { info: { code: 'OUTBOUND_CAPABILITY_DENIED' } },
    })
  }
  expect(ran).toEqual(allowed)
})

it('admits only read-shaped connector operations and refuses mail mutations', () => {
  for (const name of [
    'mcp__gmail__get_message', 'mcp__gmail__search_emails', 'mcp__gmail__list_labels', 'mcp__gmail__list_drafts',
    'mcp__gmail__get_attachment', 'mcp__agentmail__list_inboxes', 'mcp__agentmail__get_message',
    'mcp__agentmail__get_thread', 'mcp__agentmail__search_messages', 'mcp__agentmail__retrieve_attachment',
  ]) expect(isReadOnlyConnectorTool(name), name).toBe(true)
  for (const name of [
    'mcp__gmail__send_message', 'mcp__gmail__send_email', 'mcp__gmail__draft_email', 'mcp__gmail__create_draft',
    'mcp__gmail__delete_email', 'mcp__gmail__trash_email', 'mcp__gmail__archive_email', 'mcp__gmail__mark_email_read',
    'mcp__gmail__modify_labels', 'mcp__gmail__update_label', 'mcp__gmail__reply_email', 'mcp__gmail__forward_email',
    'mcp__agentmail__send_message', 'mcp__agentmail__create_inbox', 'mcp__agentmail__delete_message',
    'mcp__agentmail__update_draft', 'mcp__agentmail__reply_to_message', 'mcp__agentmail__create_draft',
    'mcp__agentmail__add_label',
  ]) expect(isReadOnlyConnectorTool(name), name).toBe(false)
})

it('does not restrict dispatch outside the guarded preset scope', async () => {
  const { ctx } = await boot('interviewing')
  fixtures(ctx, ['bash'])
  expect(await dispatch(ctx, {} as Agent, 'bash', 'outside')).toMatchObject({ isError: false })
})


it.each(['apply', 'outbound'] as const)('admits connected document editing and sign-in in %s without admitting mail or sharing writes', async (preset) => {
  const { ctx, agent } = await boot(preset)
  const allowed = ['mcp__google-workspace__read_sheet_values', 'mcp__google-workspace__modify_sheet_values',
    'mcp__google-workspace__append_table_rows', 'mcp__google-workspace__modify_doc_text', 'mcp__google-workspace__create_drive_file',
    'mcp__google-workspace__search_contacts', 'mcp__google-workspace__start_google_auth',
    'mcp__microsoft-365__login', 'mcp__microsoft-365__verify-login', 'mcp__microsoft-365__list-calendar-events',
    'mcp__microsoft-365__upload-file-content', 'mcp__microsoft-365__create-onedrive-folder', 'mcp__microsoft-365__list-folder-files', 'mcp__microsoft-365__update-excel-range', 'mcp__microsoft-365__create-excel-chart',
    'mcp__github__get_file_contents', 'mcp__hunter__email_verifier', 'mcp__calendly__availability-list_user_busy_times',
    'mcp__calendly__scheduling_links-create_single_use_s_3924132e5a26']
  const denied = ['mcp__microsoft-365__graph-batch', 'mcp__microsoft-365__send-mail',
    'mcp__microsoft-365__create-calendar-event', 'mcp__google-workspace__set_drive_file_permissions',
    'mcp__google-workspace__delete_sheet', 'mcp__github__create_pull_request', 'mcp__hunter__send_email',
    'mcp__calendly__meetings-create_invitee']
  const ran = fixtures(ctx, [...allowed, ...denied])
  for (const [index, name] of allowed.entries()) expect(await dispatch(ctx, agent, name, `connected-ok-${index}`)).toMatchObject({ isError: false })
  for (const [index, name] of denied.entries()) expect(await dispatch(ctx, agent, name, `connected-denied-${index}`)).toMatchObject({ isError: true })
  expect(ran).toEqual(allowed)
})

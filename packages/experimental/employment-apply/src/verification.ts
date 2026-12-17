/** Read-only mail connector correlation for account verification messages. @module */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import type { ToolRunContext } from '@deepseek-ai/dsh-tools'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'

/** Bounded read-only verification-message correlation request. */
export interface VerificationCorrelationInput {
  /** Exact portal origin whose signup triggered the message. */
  readonly origin: string
  /** Optional sender address or domain to narrow the read-only search. */
  readonly sender?: string | undefined
  /** Optional subject fragment to narrow the read-only search. */
  readonly subjectContains?: string | undefined
  /** Maximum matches returned. */
  readonly limit?: number | undefined
}

/** One correlated verification message reference; never includes message body or secrets. */
export interface VerificationMessageMatch {
  readonly connector: 'gmail' | 'agentmail'
  readonly messageId: string
  readonly verificationRef: string
  readonly subject?: string | undefined
  readonly from?: string | undefined
  readonly receivedAt?: string | undefined
}

interface ReadOnlySearch {
  readonly connector: 'gmail' | 'agentmail'
  readonly name: string
  readonly args: Readonly<Record<string, unknown>>
}

/** Fixed read-only connector searches; no mutation tool is ever invoked. */
function candidateSearches(query: string): readonly ReadOnlySearch[] {
  return [
    { connector: 'gmail', name: 'mcp__gmail__search_emails', args: { query } },
    { connector: 'gmail', name: 'mcp__gmail__search_threads', args: { query } },
    { connector: 'agentmail', name: 'mcp__agentmail__search_messages', args: { query } },
  ]
}

/** Extract bounded message metadata from a read-only connector text response. */
function parseMessages(connector: 'gmail' | 'agentmail', text: string): VerificationMessageMatch[] {
  let parsed: unknown
  try { parsed = JSON.parse(text) } catch (_notJson) { return [] /* Connector prose is not structured evidence. */ }
  let payload: readonly unknown[] = []
  if (typeof parsed === 'object' && parsed !== null) {
    if (Array.isArray(parsed)) payload = parsed as readonly unknown[]
    else {
      payload = ['messages', 'items', 'results', 'threads'].flatMap((key): readonly unknown[] => {
        const value = (parsed as Record<string, unknown>)[key]
        return Array.isArray(value) ? value as readonly unknown[] : []
      })
    }
  }
  const matches: VerificationMessageMatch[] = []
  for (const item of payload) {
    if (typeof item !== 'object' || item === null) continue
    const row = item as Record<string, unknown>
    const rawId = [row.messageId, row.id, row.threadId].find(value => typeof value === 'string' && value.length > 0 && value.length <= 500)
    if (typeof rawId !== 'string') continue
    const messageId = rawId
    const subject = typeof row.subject === 'string' && row.subject.length > 0 ? row.subject.slice(0, 300) : undefined
    const from = typeof row.from === 'string' && row.from.length > 0 ? row.from.slice(0, 300) : undefined
    const receivedAt = typeof row.receivedAt === 'string' && row.receivedAt.length > 0 ? row.receivedAt.slice(0, 80) : undefined
    matches.push({
      connector, messageId, verificationRef: `${connector}:${messageId}`,
      ...subject === undefined ? {} : { subject },
      ...from === undefined ? {} : { from },
      ...receivedAt === undefined ? {} : { receivedAt },
    })
  }
  return matches
}

/**
 * Search connected read-only mail tools for one verification message.
 * Only fixed read-only searches are called; message bodies and secrets stay out of results.
 * @param ctx - Host context with the standard tool registry and execution pipeline.
 * @param agent - Calling Agent scope that owns connected mail tools.
 * @param input - Exact portal origin and optional sender/subject filters.
 * @param signal - Caller cancellation.
 * @returns bounded message references; empty when no read-only connector matched.
 */
export async function correlateVerificationMessage(
  ctx: Context, agent: ToolRunContext['agent'], input: VerificationCorrelationInput, signal: AbortSignal,
): Promise<readonly VerificationMessageMatch[]> {
  const hostname = new URL(input.origin).hostname
  const sender = input.sender ?? hostname
  const query = [sender === '' ? '' : `from:${sender}`, input.subjectContains === undefined ? '' : `subject:${input.subjectContains}`, 'verification']
    .filter(part => part !== '').join(' ')
  const limit = Math.max(1, Math.min(input.limit ?? 5, 20))
  for (const candidate of candidateSearches(query)) {
    if (ctx.tools.get(candidate.name, agent) === undefined) {
      if (agent === undefined) continue
      const loader = `mcp__${candidate.connector}__load_tools`
      if (ctx.tools.get(loader, agent) === undefined) continue
      const rawName = candidate.name.slice(`mcp__${candidate.connector}__`.length)
      const loaded = await ctx.tools.execute({
        calls: [{ type: 'tool-call', id: brandString<ToolCallId>(randomUUID()), name: loader, arguments: JSON.stringify({ tools: [rawName] }) }],
        signal, agent,
      })
      if (loaded.results[0]?.result.isError === true || ctx.tools.get(candidate.name, agent) === undefined) continue
    }
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', id: brandString<ToolCallId>(randomUUID()), name: candidate.name, arguments: JSON.stringify(candidate.args) }],
      signal, ...agent === undefined ? {} : { agent },
    })
    const result = batch.results[0]?.result
    if (result === undefined || result.isError) continue
    const text = result.content.flatMap(block => block.type === 'text' ? [block.text] : []).join('\n')
    const matches = parseMessages(candidate.connector, text).slice(0, limit)
    if (matches.length > 0) return matches
  }
  return []
}

/**
 * DSH session-log and snapshot-fixture trace loading for evals.
 * Reads canonical JSONL session fixtures and extracts tool calls/results
 * without assuming the run came from a live provider.
 * @module @deepseek-ai/dsh-employment-evals/trace
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/** One recorded model tool call. */
export interface SessionTraceToolCall {
  readonly callId: string
  readonly name: string
  readonly arguments: string
}

/** One recorded tool result. */
export interface SessionTraceToolResult {
  readonly callId: string
  readonly text: string
  readonly isError: boolean
}

/** Parsed DSH session log summary used by evaluation fixtures. */
export interface SessionTrace {
  readonly sessionId: string
  readonly version: number
  readonly toolCalls: readonly SessionTraceToolCall[]
  readonly toolResults: readonly SessionTraceToolResult[]
}

/** Snapshot fixture trace and the selected session log path. */
export interface SnapshotTrace {
  readonly trace: SessionTrace
  readonly sessionFile: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function objectField(value: Record<string, unknown>, key: string, label: string): Record<string, unknown> {
  const field = value[key]
  if (!isRecord(field)) throw new Error(`${label} requires an object field ${key}`)
  return field
}

function stringField(value: Record<string, unknown>, key: string, label: string): string {
  const field = value[key]
  if (typeof field !== 'string') throw new Error(`${label} requires a string field ${key}`)
  return field
}

function resultText(data: Record<string, unknown>, label: string): { callId: string; text: string; isError: boolean } {
  const message = objectField(data, 'message', label)
  const callId = stringField(message, 'toolCallId', label)
  const content = message.content
  if (!Array.isArray(content)) throw new Error(`${label} requires message.content`)
  const text = content.map((block) => {
    if (!isRecord(block) || typeof block.text !== 'string') throw new Error(`${label} requires text content blocks`)
    return block.text
  }).join('\n')
  const isError = message.isError === true
  return { callId, text, isError }
}

/**
 * Parse one DSH session JSONL log into its session identity and tool trace.
 * @param source - raw JSONL session log text.
 * @param label - diagnostic label for malformed input.
 * @returns parsed trace.
 */
export function parseSessionLog(source: string, label = 'session log'): SessionTrace {
  const lines = source.split('\n').filter(line => line.trim() !== '')
  if (lines.length === 0) throw new Error(`${label} is empty`)
  let header: Record<string, unknown> | undefined
  const toolCalls: SessionTraceToolCall[] = []
  const toolResults: SessionTraceToolResult[] = []
  for (const [index, line] of lines.entries()) {
    const parsed: unknown = JSON.parse(line)
    if (!isRecord(parsed) || typeof parsed.type !== 'string') throw new Error(`${label} line ${index + 1} is not an event object`)
    if (parsed.type === 'session') {
      if (header !== undefined) throw new Error(`${label} has more than one session header`)
      header = parsed
      continue
    }
    if (parsed.type === 'tool/call') {
      const data = objectField(parsed, 'data', `${label} line ${index + 1}`)
      toolCalls.push({
        callId: stringField(data, 'callId', `${label} tool/call`),
        name: stringField(data, 'name', `${label} tool/call`),
        arguments: stringField(data, 'arguments', `${label} tool/call`),
      })
      continue
    }
    if (parsed.type === 'tool/result') {
      const data = objectField(parsed, 'data', `${label} line ${index + 1}`)
      const result = resultText(data, `${label} tool/result`)
      toolResults.push(result)
    }
  }
  if (header === undefined) throw new Error(`${label} has no session header`)
  const version = header.version
  if (typeof version !== 'number') throw new Error(`${label} session header requires a numeric version`)
  return {
    sessionId: stringField(header, 'id', `${label} session header`),
    version,
    toolCalls,
    toolResults,
  }
}

/**
 * Read one session JSONL file from disk.
 * @param filePath - path to a `.jsonl` session log.
 * @returns parsed trace.
 */
export function readSessionLog(filePath: string): SessionTrace {
  return parseSessionLog(readFileSync(filePath, 'utf8'), filePath)
}

/**
 * Select the highest-version canonical `session[.vN].jsonl` fixture in one
 * snapshot scenario directory.
 * @param snapshotDir - scenario directory containing snapshot.yml and session logs.
 * @returns absolute path to the selected session log.
 */
export function selectSnapshotSessionLog(snapshotDir: string): string {
  if (!existsSync(join(snapshotDir, 'snapshot.yml'))) throw new Error(`snapshot scenario is missing snapshot.yml: ${snapshotDir}`)
  const candidates: { readonly name: string; readonly version: number }[] = []
  for (const entry of readdirSync(snapshotDir, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (entry.name === 'session.jsonl') { candidates.push({ name: entry.name, version: 0 }); continue }
    const match = /^session\.v(\d+)\.jsonl$/u.exec(entry.name)
    if (match === null) continue
    candidates.push({ name: entry.name, version: Number(match[1]) })
  }
  candidates.sort((left, right) => left.version - right.version || left.name.localeCompare(right.name))
  const selected = candidates[candidates.length - 1]
  if (selected === undefined) throw new Error(`snapshot scenario has no session log: ${snapshotDir}`)
  return join(snapshotDir, selected.name)
}

/**
 * Load a committed snapshot scenario's selected session log as an eval trace.
 * @param snapshotDir - scenario directory under snapshots/session.
 * @returns trace and selected file path.
 */
export function loadSnapshotTrace(snapshotDir: string): SnapshotTrace {
  const sessionFile = selectSnapshotSessionLog(snapshotDir)
  return { trace: readSessionLog(sessionFile), sessionFile }
}

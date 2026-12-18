/** Session-log and snapshot fixture trace loading. */
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadSnapshotTrace, parseSessionLog, readSessionLog, selectSnapshotSessionLog } from '../src/trace.ts'

const applySnapshot = fileURLToPath(new URL('../../../../snapshots/session/employment-apply', import.meta.url))

function eventLine(type: string, extra: Record<string, unknown> = {}): string {
  return JSON.stringify({ type, ...extra })
}

describe('session logs', () => {
  it('parses committed snapshot session fixtures and extracts tool traces', () => {
    const loaded = loadSnapshotTrace(applySnapshot)
    expect(loaded.sessionFile).toContain('session.v4.jsonl')
    expect(loaded.trace).toMatchObject({ sessionId: '{{session:1}}', version: 4 })
    expect(loaded.trace.toolCalls.map(call => call.name)).toContain('apply_jobs')
    expect(loaded.trace.toolResults.some(result => result.isError)).toBe(true)
    expect(loaded.trace.toolResults.find(result => result.isError)?.text).toContain('Protected Apply')
    expect(readSessionLog(loaded.sessionFile).sessionId).toBe('{{session:1}}')
  })

  it('parses synthetic tool calls and results and rejects malformed logs', () => {
    const source = [
      eventLine('session', { id: 's1', version: 4 }),
      eventLine('tool/call', { data: { callId: 'c1', name: 'apply_jobs', arguments: '{"operation":{"op":"list"}}' } }),
      eventLine('tool/result', { data: { message: { toolCallId: 'c1', content: [{ type: 'text', text: 'ok' }] } } }),
    ].join('\n')
    expect(parseSessionLog(source)).toEqual({
      sessionId: 's1', version: 4,
      toolCalls: [{ callId: 'c1', name: 'apply_jobs', arguments: '{"operation":{"op":"list"}}' }],
      toolResults: [{ callId: 'c1', text: 'ok', isError: false }],
    })
    expect(() => parseSessionLog('  \n')).toThrow('is empty')
    expect(() => parseSessionLog('{broken')).toThrow()
    expect(() => parseSessionLog('[]')).toThrow('not an event object')
    expect(() => parseSessionLog('{"type":1}')).toThrow('not an event object')
    expect(() => parseSessionLog(eventLine('turn/start'))).toThrow('no session header')
    expect(() => parseSessionLog([
      eventLine('session', { id: 's1', version: 4 }), eventLine('session', { id: 's2', version: 4 }),
    ].join('\n'))).toThrow('more than one session header')
    expect(() => parseSessionLog(eventLine('session', { id: 's1' }))).toThrow('numeric version')
    expect(() => parseSessionLog(eventLine('session', { version: 4 }))).toThrow('string field id')
    expect(() => parseSessionLog(eventLine('tool/call', { data: [] }))).toThrow('object field data')
    expect(() => parseSessionLog(eventLine('tool/call', { data: { callId: 'c1', name: 'x' } }))).toThrow('string field arguments')
    expect(() => parseSessionLog(eventLine('tool/call', { data: { callId: 'c1', arguments: '{}' } }))).toThrow('string field name')
    expect(() => parseSessionLog(eventLine('tool/result', { data: {} }))).toThrow('object field message')
    expect(() => parseSessionLog(eventLine('tool/result', { data: { message: {} } }))).toThrow('string field toolCallId')
    expect(() => parseSessionLog(eventLine('tool/result', { data: { message: { toolCallId: 'c1', content: 'x' } } }))).toThrow('requires message.content')
    expect(() => parseSessionLog(eventLine('tool/result', { data: { message: { toolCallId: 'c1', content: [{ type: 'text' }] } } }))).toThrow('text content blocks')
  })
})

describe('snapshot fixture selection', () => {
  it('selects the highest-version canonical session generation and rejects missing fixtures', () => {
    const root = mkdtempSync(join(tmpdir(), 'evals-trace-'))
    try {
      mkdirSync(join(root, 'scenario'))
      const scenario = join(root, 'scenario')
      writeFileSync(join(scenario, 'session.jsonl'), eventLine('session', { id: 'base', version: 4 }))
      writeFileSync(join(scenario, 'session.v2.jsonl'), eventLine('session', { id: 'v2', version: 4 }))
      writeFileSync(join(scenario, 'session.v10.jsonl'), eventLine('session', { id: 'v10', version: 4 }))
      expect(() => selectSnapshotSessionLog(scenario)).toThrow('missing snapshot.yml')
      writeFileSync(join(scenario, 'snapshot.yml'), 'version: 1\n')
      mkdirSync(join(scenario, 'nested'))
      expect(selectSnapshotSessionLog(scenario)).toBe(join(scenario, 'session.v10.jsonl'))
      writeFileSync(join(scenario, 'session.v0.jsonl'), eventLine('session', { id: 'v0', version: 4 }))
      writeFileSync(join(scenario, 'session.v10.jsonl.bak'), 'ignored')
      expect(selectSnapshotSessionLog(scenario)).toBe(join(scenario, 'session.v10.jsonl'))
      rmSync(join(scenario, 'session.jsonl'))
      rmSync(join(scenario, 'session.v2.jsonl'))
      rmSync(join(scenario, 'session.v10.jsonl'))
      rmSync(join(scenario, 'session.v0.jsonl'))
      expect(() => selectSnapshotSessionLog(scenario)).toThrow('no session log')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})

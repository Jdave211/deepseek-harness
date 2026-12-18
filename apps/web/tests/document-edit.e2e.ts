/** Document editing executes inside the shipped Apply and Outbound compositions without shell access. */
import { writeFile, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { ToolCallId, createUserMessage } from '@deepseek-ai/dsh-llm'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { z } from 'zod'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, seedSession } from './scaffold.ts'

it('reads, edits and reopens PDF and Word outputs in protected Apply and Outbound', async () => {
  const scaffold = await launchWebScaffold({ profile: { packages: [
    { dir: fileURLToPath(new URL('../../../packages/bundle/employment', import.meta.url)), enabled: true },
  ] }, extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)) })
  onTestFinished(() => scaffold.close())
  const input = join(scaffold.workspaceCwd, 'Candidate.txt')
  await writeFile(input, 'Jordan Example\nSQL and Python analytics.\n')
  let call = 0
  for (const preset of ['apply', 'outbound']) {
    const fixture = [
      { type: 'session', version: SESSION_FORMAT_VERSION, id: '{{session:1}}', createdAt: 0,
        cwd: '{{cwd}}', isSeeded: false, delegationDepth: 0, agentPreset: preset },
      { type: 'agent-preset/selected', data: { agentPreset: preset } },
      { type: 'turn/start', data: { turn: 1 } },
      { type: 'user/message', data: createUserMessage({ content: [{ type: 'text', text: 'Edit my supplied document.' }], source: { kind: 'user' } }), surfaceOp: 'append' },
      { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
    ].map(event => JSON.stringify(event)).join('\n') + '\n'
    const id = await seedSession(scaffold, fixture, `document-edit-${preset}`, preset)
    const resolved = await scaffold.ctx.sessionController.resolveAgent(id)
    if ('error' in resolved) throw new Error(JSON.stringify(resolved.error))
    const execute = (name: string, args: Record<string, unknown>) => executeToolFixture(scaffold.ctx, {
      name, arguments: args, callId: ToolCallId(`documents-${++call}`), agent: resolved.agent, signal: new AbortController().signal,
    })
    const report = join(scaffold.workspaceCwd, `${preset}-company-brief.md`)
    expect(await execute('report_write', { output: report, title: 'Company brief',
      sections: [{ heading: 'Source', body: 'Supplied job listing.' }] })).toMatchObject({ isError: false })
    expect(await readFile(report, 'utf8')).toContain('Supplied job listing.')
    const read = await execute('document_read', { input })
    expect(read.isError).toBe(false)
    const source = z.object({ sha256: z.string() }).parse(JSON.parse(read.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')))
    for (const extension of ['pdf', 'docx']) {
      const output = join(scaffold.workspaceCwd, `${preset}-revised.${extension}`)
      const edited = await execute('document_edit', { input, sourceSha256: source.sha256, output, mode: 'clean', blocks: [
        { kind: 'title', text: 'Jordan Example' }, { kind: 'paragraph', text: 'SQL and Python analytics.' },
      ] })
      expect(edited).toMatchObject({ isError: false })
      expect((await readFile(output)).byteLength).toBeGreaterThan(100)
      const reopened = await execute('document_read', { input: output })
      expect(reopened.isError).toBe(false)
      expect(JSON.stringify(reopened.content)).toContain('SQL and Python analytics.')
    }
  }
})

/** Real path reads, extraction, bounded continuation and first-turn model access without a native PDF import. */
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { FsError } from '@deepseek-ai/dsh-fs'
import { createUserMessage, LlmAdapter, type GenerateOptions, type StreamChunk, type ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import { z } from 'zod'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Documents from '../src/documents.ts'

class ReaderAdapter extends LlmAdapter {
  readonly requests: GenerateOptions[] = []
  edit: { output: string; sourceSha256: string } | undefined
  constructor(private readonly input: string) { super() }
  override async * stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    this.requests.push(options)
    if (this.requests.length === 1 || (this.requests.length === 2 && this.edit !== undefined)) {
      let name = 'pdf_read', args: object = { input: this.input }
      if (this.requests.length === 2 && this.edit !== undefined) {
        name = 'document_edit'
        args = { input: this.input, ...this.edit, mode: 'clean', blocks: [{ kind: 'title', text: 'Jordan Example' },
          { kind: 'paragraph', text: 'SQL and Python analytics' }] }
      }
      const block = { type: 'tool-call' as const, id: brandString<ToolCallId>(`document-${this.requests.length}`), name, arguments: JSON.stringify(args) }
      yield { type: 'block-start', index: 0, blockType: 'tool-call' }
      yield { type: 'tool-call-delta', index: 0, id: block.id, name: block.name, argumentsDelta: block.arguments }
      yield { type: 'block-end', index: 0, block }
      yield { type: 'finish', reason: { kind: 'tool-calls' } }
    } else {
      yield { type: 'block-start', index: 0, blockType: 'text' }
      yield { type: 'text-delta', index: 0, text: 'Resume read.' }
      yield { type: 'block-end', index: 0, block: { type: 'text', text: 'Resume read.' } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    }
  }
}

async function setup() {
  const cwd = await mkdtemp(join(tmpdir(), 'employment-documents-'))
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(cwd, { recursive: true, force: true }) })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(LocalAttachmentStore, { dshHome: cwd })
  await ctx.plugin(Documents)
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  pdf.addPage([612, 792]).drawText('Jordan Example - SQL and Python analytics', { font, size: 12, x: 40, y: 720 })
  const input = join(cwd, 'Resume with spaces.pdf')
  await writeFile(input, await pdf.save())
  const adapter = new ReaderAdapter(input)
  ctx.llm.registerAdapter(['fixture'], adapter)
  const loop = await mountAgentLoopTestHarness(ctx)
  const agent = await loop.create(brandString<SessionId>('document-reader'), { provider: 'fixture', model: 'fixture' }, { cwd })
  let call = 0
  const read = (name: string, argumentsValue: Record<string, unknown>) => executeToolFixture(ctx, {
    signal: new AbortController().signal, callId: brandString<ToolCallId>(`document-${++call}`), name, arguments: argumentsValue,
    agent, toolStep: ToolStep.capture(ctx.tools, agent),
  })
  return { ctx, agent, adapter, input, cwd, read }
}

it('reads a provided PDF on the first model turn without native resume state or settings', async () => {
  const { agent, adapter } = await setup()
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Read the supplied PDF resume.' }], source: { kind: 'user' } }))
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(2)
  const schemas = adapter.requests[0]?.tools ?? []
  const baseline = schemas.filter(tool => !['pdf_read', 'document_read', 'document_edit'].includes(tool.name))
  const metrics = new URL('../../../../.artifacts/document-tools/', import.meta.url)
  await mkdir(metrics, { recursive: true })
  await writeFile(new URL('reader-budget.json', metrics), JSON.stringify({ estimator: 'schema JSON characters / 4, rounded up',
    beforeEstimatedTokens: Math.ceil(JSON.stringify(baseline).length / 4),
    afterEstimatedTokens: Math.ceil(JSON.stringify(schemas).length / 4),
  }, null, 2) + '\n')

  expect(adapter.requests[0]?.tools?.map(tool => tool.name)).toEqual(expect.arrayContaining(['pdf_read', 'document_read']))
  expect(JSON.stringify(adapter.requests[1])).toContain('Jordan Example - SQL and Python analytics')
  expect(JSON.stringify(adapter.requests[1])).not.toContain('Apply capabilities')
  const resultEvent = (await agent.session.readEvents()).find(event => event.type === 'tool/result')
  if (resultEvent?.type !== 'tool/result') throw new Error('Document result was not logged')
  const text = resultEvent.data.message.content
    .flatMap(part => part.type === 'text' ? [part.text] : []).join('')
  const result = z.object({ format: z.string(), pages: z.number(), text: z.string(), truncated: z.boolean() })
    .parse(JSON.parse(text))
  expect(result).toEqual({
    format: 'pdf',
    pages: 1,
    text: '[Page 1]\nJordan Example - SQL and Python analytics \n',
    truncated: false,
  })

})

it('reads DOCX and continues a bounded PDF window', async () => {
  const { input, cwd, read } = await setup()
  const docx = join(cwd, 'role.docx')
  await writeFile(docx, await readFile(new URL('../../../bundle/web-app/tests/fixtures/document-conversion.docx', import.meta.url)))
  const word = await read('document_read', { input: docx })
  expect(word.isError).toBe(false)
  expect(JSON.stringify(word.content)).toContain('Office preview ready')
  const first = await read('pdf_read', { input, limit: 8 })
  expect(first.isError).toBe(false)
  expect(JSON.stringify(first.content)).toContain('nextOffset')
  const rest = await read('pdf_read', { input, offset: 8 })
  expect(JSON.stringify(rest.content)).toContain('Jordan Example')
})

it('logs a read-edit-result round trip and makes the saved document available to the next model request', async () => {
  const { input, cwd, agent, adapter } = await setup()
  adapter.edit = { output: join(cwd, 'Revised.pdf'), sourceSha256: createHash('sha256').update(await readFile(input)).digest('hex') }
  agent.followup(createUserMessage({ content: [{ type: 'text', text: 'Create a clean version of my supplied resume.' }],
    source: { kind: 'user' } }))
  await agent.whenIdle()
  expect(adapter.requests).toHaveLength(3)
  expect(JSON.stringify(adapter.requests[2])).toContain('Revised.pdf')
  const results = (await agent.session.readEvents()).filter(event => event.type === 'tool/result')
  const result = results.at(-1)
  if (result?.type !== 'tool/result') throw new Error('Edit result was not logged')
  const value = z.object({ format: z.string(), mode: z.string(), replacements: z.number(),
    reviewRequired: z.boolean(), warnings: z.array(z.string()) })
    .parse(JSON.parse(result.data.message.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')))
  expect(value).toMatchInlineSnapshot(`
    {
      "format": "pdf",
      "mode": "clean",
      "replacements": 0,
      "reviewRequired": true,
      "warnings": [
        "New single-column layout with an embedded Unicode font; the original design is not retained.",
      ],
    }
  `)
  expect((await readFile(adapter.edit.output)).subarray(0, 5).toString()).toBe('%PDF-')
})

it('honours filesystem read denial and never returns the document content', async () => {
  const { ctx, input, read } = await setup()
  vi.spyOn(ctx.fs, 'readBytes').mockRejectedValue(new FsError('Read denied by filesystem policy.', 'FS_PERMISSION_DENIED'))
  const result = await read('pdf_read', { input })
  expect(result.isError).toBe(true)
  expect(JSON.stringify(result)).toContain('FS_PERMISSION_DENIED')
  expect(JSON.stringify(result)).not.toContain('Jordan Example')
})


it('reads an uploaded resume from its current chat reference and refuses an unrelated reference', async () => {
  const { ctx, agent, input, read } = await setup()
  const file = await ctx.attachments.saveFile({ data: await readFile(input), name: 'Uploaded resume.pdf' })
  agent.session.append('user/message', createUserMessage({ content: [{ type: 'file', attachment: file }], source: { kind: 'user' } }), { surfaceOp: 'append' })
  const result = await read('pdf_read', { input: `attachment:${file.attachmentId}` })
  expect(result.isError).toBe(false)
  expect(JSON.stringify(result.content)).toContain('Jordan Example')
  const other = await ctx.attachments.saveFile({ data: await readFile(input), name: 'Other.pdf' })
  // A different content hash is not present in the chat even if it exists in storage.
  const unrelated = await ctx.attachments.saveFile({ data: Buffer.from('unrelated document'), name: 'Other.txt' })
  expect(other.attachmentId).toBe(file.attachmentId)
  const refused = await read('document_read', { input: `attachment:${unrelated.attachmentId}` })
  expect(refused.isError).toBe(true)
  expect(JSON.stringify(refused.content)).not.toContain('unrelated document')
})

/** The registered resume tool and the fixed worker agree on the binding request and manifest. */
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import LocalAttachmentStore from '@deepseek-ai/dsh-attachment-local'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'
import * as Resume from '../src/index.ts'

/** Reply to the native resume-context request with the artifact root. */
function fakeMain(root: string, sourceId: string): NonNullable<typeof process.send> {
  return ((message: unknown, callback?: (error: Error | null) => void) => {
    const parsed = message as { type?: string; requestId?: string; request?: { op?: string } }
    if (parsed.type !== 'employment-apply' || parsed.requestId === undefined || parsed.request?.op !== 'resume-context') {
      callback?.(new Error('unexpected native request'))
      return false
    }
    callback?.(null)
    queueMicrotask(() => { Reflect.apply(process.emit.bind(process), process, ['message', { type: 'employment-apply', requestId: parsed.requestId,
      value: { root, sources: [{ id: sourceId }] } }]) })
    return true
  }) as NonNullable<typeof process.send>
}

it('tailors through the registered tool and writes the requested binding into the worker manifest', async () => {
  const root = await mkdtemp(join(tmpdir(), 'employment-resume-tool-'))
  const originalSend = process.send === undefined ? undefined : process.send.bind(process)
  const ctx = new Context()
  onTestFinished(async () => {
    if (originalSend === undefined) delete process.send
    else process.send = originalSend
    await ctx.fiber.dispose()
    await rm(root, { recursive: true, force: true })
  })

  await mkdir(join(root, 'imports'))
  const pdf = await PDFDocument.create()
  const font = await pdf.embedFont(StandardFonts.Helvetica)
  const lines = ['Jordan Example', 'Experience', 'Built Python pipelines processing 10,000 records each day.',
    'Created SQL models and reconciled daily reports.']
  for (const [index, text] of lines.entries()) {
    pdf.addPage([612, 792]).drawText(text, { font, size: 11, x: 42, y: 750 - index * 30 })
  }
  const bytes = await pdf.save()
  const sourceId = createHash('sha256').update(bytes).digest('hex')
  await writeFile(join(root, 'imports', `${sourceId}.pdf`), bytes)

  process.send = fakeMain(root, sourceId)
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(LocalAttachmentStore, { dshHome: root })
  await ctx.plugin(Resume, { maxSourceBytes: 8_388_608, maxPages: 2, fontSize: 10.5, timeoutMs: 30_000 })
  const loop = await mountAgentLoopTestHarness(ctx)
  const agent = await loop.create(brandString<SessionId>('resume-tool'), { provider: 'fixture', model: 'fixture' }, { cwd: root })

  const inspected = await executeToolFixture(ctx, {
    callId: brandString<ToolCallId>('resume-tool-inspect'), name: 'resume_inspect', agent,
    arguments: { sourceId, jobDescription: 'Python SQL data pipelines' }, signal: new AbortController().signal,
  })
  const paragraphs = (inspected.value as { paragraphs: { id: string }[] }).paragraphs
  const result = await executeToolFixture(ctx, {
    callId: brandString<ToolCallId>('resume-tool-tailor'), name: 'resume_tailor', agent,
    arguments: {
      sourceId, jobDescription: 'Python SQL data pipelines',
      postingId: 'posting-fixture', roleId: 'role-fixture', jdSha256: 'a'.repeat(64),
      factRevisions: [{ factId: 'fact-fixture', version: 1 }],
      paragraphIds: paragraphs.map(paragraph => paragraph.id),
    },
    signal: new AbortController().signal,
  })
  const value = result.value as { binding: object }
  expect(value).toMatchObject({ binding: {
    postingId: 'posting-fixture', roleId: 'role-fixture', jdSha256: 'a'.repeat(64),
    factRevisions: [{ factId: 'fact-fixture', version: 1 }],
  } })
}, 30_000)

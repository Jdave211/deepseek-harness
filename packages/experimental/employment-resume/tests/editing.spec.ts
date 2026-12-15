/** Saved-byte, layout, Word package and authority checks for real document-edit workers. */
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { FsError } from '@deepseek-ai/dsh-fs'
import SandboxedFileSystem from '@deepseek-ai/dsh-fs-sandbox'
import SandboxPolicy from '@deepseek-ai/dsh-sandbox-policy'
import WorkingDirectory from '@deepseek-ai/dsh-working-directory'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { Document, Packer, Paragraph, TextRun, Table, TableCell, TableRow, Header, Footer, ImageRun } from 'docx'
import JSZip from 'jszip'
import { createCanvas } from '@napi-rs/canvas'
import * as mupdf from 'mupdf'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import * as Documents from '../src/documents.ts'

async function setup(sandboxed = false) {
  const cwd = await mkdtemp(join(tmpdir(), 'employment-edit-'))
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(cwd, { recursive: true, force: true }) })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: !sandboxed })
  if (sandboxed) {
    await ctx.plugin(SandboxPolicy, { mode: 'danger-full-access', workspaceRoot: cwd })
    await ctx.plugin(SandboxedFileSystem)
    await ctx.plugin(WorkingDirectory)
  }
  await ctx.plugin(LocalSubprocessRuntime)
  const fiber = ctx.plugin(Documents)
  await fiber
  const loop = await mountAgentLoopTestHarness(ctx)
  const agent = await loop.create(brandString<SessionId>('document-editor'), {}, { cwd })
  let call = 0
  const run = (args: Record<string, unknown>) => executeToolFixture(ctx, {
    signal: new AbortController().signal, callId: ToolCallId(`edit-${++call}`), name: 'document_edit', arguments: args,
    agent, toolStep: ToolStep.capture(ctx.tools, agent),
  })
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica)
  const page = pdf.addPage([612, 792])
  page.drawText('Jordan Example', { x: 42, y: 740, font, size: 18 })
  page.drawText('Python analyst', { x: 42, y: 700, font, size: 12 })
  page.drawText('Existing facts stay intact.', { x: 42, y: 675, font, size: 12 })
  page.drawRectangle({ x: 400, y: 700, width: 60, height: 40, color: rgb(0.2, 0.4, 0.8) })
  const bytes = Buffer.from(await pdf.save()), input = join(cwd, 'Original resume.pdf')
  await writeFile(input, bytes)
  const sourceSha256 = createHash('sha256').update(bytes).digest('hex')
  return { ctx, fiber, agent, cwd, run, input, sourceSha256, bytes }
}

function view(bytes: Uint8Array) {
  const document = new mupdf.PDFDocument(bytes), page = document.loadPage(0)
  try {
    const text = page.toStructuredText('')
    const pixels = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true)
    try { return { text: text.asText(), png: Buffer.from(pixels.asPNG()), samples: new Uint8Array(pixels.getPixels()) } }
    finally { text.destroy(); pixels.destroy() }
  } finally { page.destroy(); document.destroy() }
}

it('removes old PDF text, retains surrounding text and pixels, and creates a separate file', async () => {
  const { run, cwd, input, sourceSha256, bytes } = await setup()
  const output = join(cwd, 'Revised resume.pdf')
  const result = await run({ input, sourceSha256, output, mode: 'preserve', replacements: [{ find: 'Python', replace: 'SQL' }] })
  expect(result).toMatchObject({ isError: false })
  const revised = await readFile(output), before = view(bytes), after = view(revised)
  expect(after.text).toContain('SQL')
  expect(after.text).not.toContain('Python')
  expect(after.text).toContain('Existing facts stay intact.')
  expect(await readFile(input)).toEqual(bytes)
  // Full-page RGB raster outside the replacement's rectangle remains identical, including the blue graphic.
  let changed = 0
  for (let index = 0; index < before.samples.length; index++) {
    if (before.samples[index] === after.samples[index]) continue
    const pixel = Math.floor(index / 3), x = pixel % 612, y = Math.floor(pixel / 612)
    expect(x >= 40 && x <= 82 && y >= 78 && y <= 96).toBe(true)
    changed++
  }
  expect(changed).toBeGreaterThan(0)
  const artifacts = new URL('../../../../.artifacts/document-edit/', import.meta.url)
  await mkdir(artifacts, { recursive: true })
  await writeFile(new URL('before.png', artifacts), before.png)
  await writeFile(new URL('preserved.png', artifacts), after.png)
  await writeFile(new URL('preserved.pdf', artifacts), revised)
})

it('preserves Word styles, tables, headers and footers when replacing text split across runs', async () => {
  const { run, cwd } = await setup()
  const image = createCanvas(12, 12)
  const paint = image.getContext('2d')
  paint.fillStyle = '#3366cc'
  paint.fillRect(0, 0, 12, 12)
  const bytes = await Packer.toBuffer(new Document({ sections: [{
    headers: { default: new Header({ children: [new Paragraph('Original header')] }) },
    footers: { default: new Footer({ children: [new Paragraph('Original footer')] }) },
    children: [new Paragraph({ children: [new TextRun({ text: 'Python ', bold: true }), new TextRun({ text: 'analyst', italics: true })] }),
      new Paragraph({ children: [new ImageRun({ type: 'png', data: image.toBuffer('image/png'),
        transformation: { width: 12, height: 12 } })] }),
      new Table({ rows: [new TableRow({ children: [new TableCell({ children: [new Paragraph('Table content')] })] })] })],
  }] }))
  const input = join(cwd, 'Original.docx'), output = join(cwd, 'Revised.docx')
  await writeFile(input, bytes)
  const result = await run({ input, sourceSha256: createHash('sha256').update(bytes).digest('hex'), output, mode: 'preserve',
    replacements: [{ find: 'Python analyst', replace: 'SQL analyst & researcher' }] })
  expect(result).toMatchObject({ isError: false })
  const before = await JSZip.loadAsync(bytes), after = await JSZip.loadAsync(await readFile(output))
  expect(Object.keys(after.files)).toEqual(Object.keys(before.files))
  for (const name of Object.keys(before.files).filter(name => !before.files[name]!.dir && name !== 'word/document.xml')) {
    expect(await after.file(name)!.async('nodebuffer')).toEqual(await before.file(name)!.async('nodebuffer'))
  }
  const xml = await after.file('word/document.xml')!.async('string')
  expect(xml).toContain('SQL analyst &amp; researcher')
  expect(xml).toContain('<w:b/>')
  expect(xml).toContain('<w:tbl>')
  expect(xml).toContain('Table content')
  expect(await readFile(input)).toEqual(bytes)
  const artifacts = new URL('../../../../.artifacts/document-edit/', import.meta.url)
  await mkdir(artifacts, { recursive: true })
  await writeFile(new URL('preserved.docx', artifacts), await readFile(output))
})

it('honours the Session write mode instead of using a wider deployment default', async () => {
  const { agent, run, cwd, input, sourceSha256 } = await setup(true)
  const output = join(cwd, 'Session-policy.pdf')
  const args = { input, sourceSha256, output, mode: 'preserve', replacements: [{ find: 'Python', replace: 'SQL' }] }
  agent.session.append('sandbox/mode', { mode: 'read-only' })
  expect(await run(args)).toMatchObject({ isError: true, error: { info: { code: 'FS_SANDBOX_DENIED' } } })
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
  agent.session.append('sandbox/mode', { mode: 'workspace-write' })
  expect(await run(args)).toMatchObject({ isError: false })
})

it('refuses XML-invalid document text without publishing a corrupt Word file', async () => {
  const { run, cwd, input, sourceSha256 } = await setup()
  const output = join(cwd, 'Invalid.docx')
  const result = await run({ input, sourceSha256, output, mode: 'clean', blocks: [{ kind: 'paragraph', text: 'Invalid\u0000text' }] })
  expect(result).toMatchObject({ isError: true, error: { info: { code: 'DOCUMENT_EDIT_FAILED' } } })
  expect(JSON.stringify(result)).toContain('control characters')
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('creates readable clean PDF and editable Word versions without copying the old layout', async () => {
  const { run, cwd, input, sourceSha256 } = await setup()
  const blocks = [
    { kind: 'title', text: 'Jordan Example' }, { kind: 'paragraph', text: 'Analytics · SQL · Python' },
    { kind: 'heading', text: 'Experience' }, { kind: 'bullet', text: 'Built reporting workflows using SQL and Python.' },
    { kind: 'bullet', text: 'Prepared clear research summaries for project teams.' },
  ]
  for (const format of ['pdf', 'docx']) {
    const output = join(cwd, `Clean.${format}`)
    const result = await run({ input, sourceSha256, output, mode: 'clean', blocks })
    expect(result).toMatchObject({ isError: false })
    const bytes = await readFile(output)
    const artifacts = new URL('../../../../.artifacts/document-edit/', import.meta.url)
    await mkdir(artifacts, { recursive: true })
    await writeFile(new URL(`clean.${format}`, artifacts), bytes)
    if (format === 'pdf') {
      const rendered = view(bytes)
      expect(rendered.text).toContain('Built reporting workflows')
      await writeFile(new URL('clean.png', artifacts), rendered.png)
    } else {
      const zip = await JSZip.loadAsync(bytes)
      expect(await zip.file('word/document.xml')!.async('string')).toContain('Built reporting workflows')
    }
  }
})

it.each([
  { find: 'Python', replace: 'A much longer replacement that cannot fit', message: 'will not fit' },
  { find: 'Missing phrase', replace: 'SQL', message: 'found 0' },
  { find: 'a', replace: '', message: 'match(es)' },
])('refuses unsafe PDF edits without creating files: $message', async ({ find, replace, message }) => {
  const { run, cwd, input, sourceSha256 } = await setup()
  const output = join(cwd, 'Invalid.pdf')
  const result = await run({ input, sourceSha256, output, mode: 'preserve', replacements: [{ find, replace }] })
  expect(result).toMatchObject({ isError: true, error: { info: { code: 'DOCUMENT_EDIT_FAILED' } } })
  expect(JSON.stringify(result)).toContain(message)
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
})

it('refuses changed sources, existing destinations and denied writes, and removes its tool on disposal', async () => {
  const { ctx, fiber, agent, run, cwd, input, sourceSha256, bytes } = await setup()
  const output = join(cwd, 'Denied.pdf'), replacements = [{ find: 'Python', replace: 'SQL' }]
  const args = { input, sourceSha256, output, mode: 'preserve', replacements }
  expect(await run({ ...args, sourceSha256: '0'.repeat(64) })).toMatchObject({ isError: true })
  expect(await run({ ...args, output: input })).toMatchObject({ isError: true })
  vi.spyOn(ctx.fs, 'writeBytes').mockRejectedValue(new FsError('Write denied.', 'FS_PERMISSION_DENIED'))
  expect(await run(args)).toMatchObject({ isError: true, error: { info: { code: 'FS_PERMISSION_DENIED' } } })
  await expect(stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(await readFile(input)).toEqual(bytes)
  await fiber.dispose()
  expect(ToolStep.capture(ctx.tools, agent).declarations.some(tool => tool.name === 'document_edit')).toBe(false)
})

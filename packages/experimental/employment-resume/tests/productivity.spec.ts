/** Real Excel, CSV, PowerPoint, local OCR and report processing through permission-aware tools. */
import { Context } from '@deepseek-ai/cordis'
import { mountAgentLoopTestDependencies, mountAgentLoopTestHarness } from '@deepseek-ai/dsh-agent-loop-testkit'
import { brandString } from '@deepseek-ai/dsh-brand'
import { ToolCallId } from '@deepseek-ai/dsh-llm'
import type { SessionId } from '@deepseek-ai/dsh-session'
import LocalSubprocessRuntime from '@deepseek-ai/dsh-subprocess-local'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { projectToolSchema } from '@deepseek-ai/dsh-tools'
import { ToolStep } from '@deepseek-ai/dsh-tools/pipeline'
import { createCanvas } from '@napi-rs/canvas'
import { PDFDocument } from 'pdf-lib'
import JSZip from 'jszip'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it, onTestFinished } from 'vitest'
import { z } from 'zod'
import * as Documents from '../src/documents.ts'

const runtime = process.env.DSH_PRIMARY_RUNTIME ?? fileURLToPath(new URL(`../../../../apps/desktop/.desktop-build/targets/${process.platform === 'darwin' ? 'mac' : process.platform}-${process.arch}/runtime/primary-runtime`, import.meta.url))

async function setup() {
  const cwd = await mkdtemp(join(tmpdir(), 'harness-productivity-'))
  const ctx = new Context()
  onTestFinished(async () => { await ctx.fiber.dispose(); await rm(cwd, { recursive: true, force: true }) })
  await mountAgentLoopTestDependencies(ctx, { workingDirectory: true })
  await ctx.plugin(LocalSubprocessRuntime)
  await ctx.plugin(Documents, { primaryRuntime: runtime, timeoutMs: 60000 })
  const loop = await mountAgentLoopTestHarness(ctx)
  const agent = await loop.create(brandString<SessionId>('productivity'), {}, { cwd })
  let call = 0
  const run = async (name: string, args: Record<string, unknown>) => {
    const result = await executeToolFixture(ctx, { name, arguments: args, callId: ToolCallId(`productivity-${++call}`),
      agent, toolStep: ToolStep.capture(ctx.tools, agent), signal: new AbortController().signal })
    return result
  }
  const value = (result: Awaited<ReturnType<typeof run>>) => {
    expect(result).toMatchObject({ isError: false })
    return z.record(z.string(), z.json()).parse(JSON.parse(result.content.flatMap(part => part.type === 'text' ? [part.text] : []).join('')))
  }
  const budget = new URL('../../../../.artifacts/productivity/', import.meta.url)
  await mkdir(budget, { recursive: true })
  const definitions = ToolStep.capture(ctx.tools, agent).declarations
  const added = new Set(['spreadsheet_read', 'spreadsheet_edit', 'presentation_read', 'presentation_create', 'document_ocr', 'report_write'])
  const schemas = definitions.map(tool => projectToolSchema(tool, true))
  await writeFile(new URL('schema-budget.json', budget), JSON.stringify({ estimator: 'schema JSON characters / 4',
    beforeEstimatedTokens: Math.ceil(JSON.stringify(schemas.filter(tool => !added.has(tool.name))).length / 4),
    afterEstimatedTokens: Math.ceil(JSON.stringify(schemas).length / 4), declaredTools: definitions.map(tool => tool.name),
  }, null, 2) + '\n')
  return { ctx, agent, cwd, run, value, budget }
}

it.skipIf(!existsSync(runtime))('creates and edits Excel records while retaining formulas, styles, charts and the original bytes', async () => {
  const { cwd, run, value, budget } = await setup()
  const input = join(cwd, 'Applications.xlsx')
  value(await run('spreadsheet_edit', { output: input, operations: [
    { op: 'set_cells', sheet: 'Applications', range: 'A1', values: [['Company', 'Salary', 'Stage', 'Twice salary'],
      ['Zeta', 95000, 'applied', { formula: '=B2*2' }], ['Acme', 120000, 'interview', { formula: '=B3*2' }],
      ['Acme', 120000, 'interview', { formula: '=B4*2' }]] },
    { op: 'set_cells', sheet: 'Applications', range: 'A1:D1', values: [['Company', 'Salary', 'Stage', 'Twice salary']], bold: true, fill: 'DCE8F5' },
    { op: 'chart', sheet: 'Applications', range: 'A1:B4', chartType: 'bar', title: 'Target salary', anchor: 'F2' },
  ] }))
  const before = await readFile(input)
  const read = value(await run('spreadsheet_read', { input, sheet: 'Applications', range: 'A1:D4' }))
  expect(read.rows).toEqual([['Company', 'Salary', 'Stage', 'Twice salary'],
    ['Zeta', 95000, 'applied', { formula: '=B2*2' }], ['Acme', 120000, 'interview', { formula: '=B3*2' }],
    ['Acme', 120000, 'interview', { formula: '=B4*2' }]])
  const output = join(cwd, 'Reviewed.xlsx')
  value(await run('spreadsheet_edit', { input, sourceSha256: read.sha256, output, operations: [
    { op: 'deduplicate', sheet: 'Applications', range: 'A1:D4', columns: [1] },
    { op: 'sort', sheet: 'Applications', range: 'A1:D3', columns: [1] },
    { op: 'filter', sheet: 'Applications', range: 'A1:D3', column: 3, filterValues: ['interview'] },
  ] }))
  const after = value(await run('spreadsheet_read', { input: output, sheet: 'Applications', range: 'A1:D3' }))
  expect(after.rows).toEqual([['Company', 'Salary', 'Stage', 'Twice salary'], ['Acme', 120000, 'interview', { formula: '=B2*2' }],
    ['Zeta', 95000, 'applied', { formula: '=B3*2' }]])
  expect(after.charts).toBe(1)
  const zip = await JSZip.loadAsync(await readFile(output))
  expect(await zip.file('xl/styles.xml')!.async('string')).toContain('DCE8F5')
  expect(await zip.file('xl/worksheets/sheet1.xml')!.async('string')).toContain('hidden="1"')
  expect(await readFile(input)).toEqual(before)
  await writeFile(new URL('applications.xlsx', budget), await readFile(output))
})

it.skipIf(!existsSync(runtime))('appends rows, treats text literally and exports CSV without executable formula-like text', async () => {
  const { cwd, run, value } = await setup()
  const input = join(cwd, 'Contacts.xlsx')
  value(await run('spreadsheet_edit', { output: input, operations: [{ op: 'set_cells', range: 'A1',
    values: [['Name', 'Note'], ['Jordan', '=not-a-formula']] }] }))
  const read = value(await run('spreadsheet_read', { input }))
  expect(read.rows).toEqual([['Name', 'Note'], ['Jordan', '=not-a-formula']])
  const output = join(cwd, 'Contacts.csv')
  value(await run('spreadsheet_edit', { input, sourceSha256: read.sha256, output, operations: [
    { op: 'append_rows', values: [['Alex', 'Follow up Friday']] },
  ] }))
  expect(await readFile(output, 'utf8')).toContain("'=not-a-formula")
  expect(await readFile(output, 'utf8')).toContain('Alex,Follow up Friday')
  const stale = await run('spreadsheet_edit', { input, sourceSha256: '0'.repeat(64), output: join(cwd, 'Stale.xlsx'), operations: [{ op: 'append_rows', values: [['Invalid']] }] })
  expect(stale).toMatchObject({ isError: true })
  await expect(stat(join(cwd, 'Stale.xlsx'))).rejects.toMatchObject({ code: 'ENOENT' })
})

it.skipIf(!existsSync(runtime))('creates editable presentation slides with notes and reads the saved content back', async () => {
  const { cwd, run, value, budget } = await setup()
  const output = join(cwd, 'Interview case.pptx')
  value(await run('presentation_create', { output, slides: [
    { title: 'Customer research case', bullets: ['Question: why does onboarding drop off?', 'Compare cohorts and interview recent users.'], notes: 'State assumptions and distinguish observation from inference.' },
    { title: 'Recommended next step', bullets: ['Run a small usability study.', 'Measure activation and retention.'] },
  ] }))
  const read = value(await run('presentation_read', { input: output }))
  expect(read.totalSlides).toBe(2)
  expect(JSON.stringify(read.slides)).toContain('State assumptions')
  expect(JSON.stringify(read.slides)).toContain('Measure activation')
  await writeFile(new URL('interview-case.pptx', budget), await readFile(output))
})

it('recognizes an image and scanned PDF locally without a network model download', async () => {
  const { cwd, run, value, budget } = await setup()
  const canvas = createCanvas(1000, 240), context = canvas.getContext('2d')
  context.fillStyle = 'white'; context.fillRect(0, 0, 1000, 240)
  context.fillStyle = 'black'; context.font = '48px sans-serif'
  context.fillText('JORDAN EXAMPLE', 30, 85); context.fillText('Python and SQL', 30, 160)
  const bytes = canvas.toBuffer('image/png'), input = join(cwd, 'Scanned resume.png')
  await writeFile(input, bytes)
  const image = value(await run('document_ocr', { input }))
  expect(image.text).toContain('JORDAN EXAMPLE')
  expect(image.text).toContain('Python and SQL')
  const pdf = await PDFDocument.create(), embedded = await pdf.embedPng(bytes)
  pdf.addPage([750, 180]).drawImage(embedded, { x: 0, y: 0, width: 750, height: 180 })
  const path = join(cwd, 'Scanned.pdf')
  await writeFile(path, await pdf.save())
  const scanned = value(await run('document_ocr', { input: path }))
  expect(scanned.text).toContain('JORDAN EXAMPLE')
  expect(scanned.processedPages).toEqual([1])
  await writeFile(new URL('ocr-result.json', budget), JSON.stringify(scanned, null, 2) + '\n')
}, 90000)

it('writes portable HTML and Markdown while escaping active HTML content', async () => {
  const { cwd, run, value, budget } = await setup()
  for (const extension of ['html', 'md']) {
    const output = join(cwd, `Company brief.${extension}`)
    value(await run('report_write', { output, title: 'Example company brief', sections: [
      { heading: 'Role context', body: 'Research analyst\nEvidence: supplied job listing.' },
      { heading: 'Source text', body: '<script>alert("source text")</script>' },
    ] }))
    const text = await readFile(output, 'utf8')
    if (extension === 'html') { expect(text).not.toContain('<script>'); expect(text).toContain('&lt;script&gt;') }
    expect(text).toContain('Research analyst')
    await writeFile(new URL(`company-brief.${extension}`, budget), text)
  }
})

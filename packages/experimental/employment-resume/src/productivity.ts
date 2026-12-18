/** Bounded Office, OCR and report tools use fixed workers and permission-checked file publication. */
import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { defineTool, ToolContextUnavailableError, type ToolExecution } from '@deepseek-ai/dsh-tools'
import { resolvePrimaryRuntime } from '@deepseek-ai/dsh-tool-workspace-dependencies'
import { z } from 'zod'
import { readDocumentSource, type Config } from './documents.ts'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type {} from '@deepseek-ai/dsh-sandbox-policy'

class ProductivityError extends HarnessError {
  constructor(message: string) { super(message, 'DOCUMENT_PRODUCTIVITY_FAILED'); this.name = 'ProductivityError' }
}

const jsonOutput = { schema: { type: 'object', additionalProperties: true },
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value) }] } as const
const input = { type: 'string', description: 'Filesystem path or attachment:<attachmentId> from this chat.' } as const
const hash = { type: 'string', description: 'Source SHA-256 from the read tool; required when editing an existing file.' } as const
const cell = { oneOf: [{ type: 'string' }, { type: 'number' }, { type: 'boolean' }, { type: 'null' },
  { type: 'object', additionalProperties: false, properties: { formula: { type: 'string', required: true } } }] } as const
const values = { type: 'array', items: { type: 'array', items: cell } } as const
const cellValue = z.union([z.string().max(32767), z.number(), z.boolean(), z.null(),
  z.object({ formula: z.string().min(2).max(8192).startsWith('=') }).strict()])

/**
 * Register local spreadsheet, presentation, OCR and static report capabilities.
 * @param ctx - document plugin context and its owned workers.
 * @param config - file, process and output limits.
 */
export function registerProductivityTools(ctx: Context, config: Config): void {
  const run = async (op: string, request: Record<string, unknown>, exec: ToolExecution,
    formats: readonly string[], outputFormats: readonly string[] = []): Promise<Record<string, JsonValue>> => {
    if (exec.agent === undefined) throw new ToolContextUnavailableError('Document tools require a Session.')
    if (JSON.stringify(request).length > config.maxExtractedCharacters) throw new ProductivityError('The request is too large. Use a smaller range or document.')
    const cwd = await ctx.workingDirectory.ensure(exec.agent, exec.signal)
    const source = typeof request.input === 'string' ? await readDocumentSource(ctx, exec, request.input, config.maxBytes, formats) : undefined
    if (source !== undefined && !formats.includes(extname(source.path).toLowerCase())) throw new ProductivityError(`Choose a supported source: ${formats.join(', ')}.`)
    const sourceHash = source === undefined ? null : createHash('sha256').update(source.bytes).digest('hex')
    if (source !== undefined && typeof request.output === 'string' && request.sourceSha256 !== sourceHash) {
      throw new ProductivityError('The source changed or its hash is missing. Read the current file before editing it.')
    }
    let target
    if (typeof request.output === 'string') {
      target = await ctx.fs.resolve(request.output, { cwd, signal: exec.signal })
      if (!outputFormats.includes(extname(target.displayPath).toLowerCase())) throw new ProductivityError(`Choose an output ending in ${outputFormats.join(' or ')}.`)
      if (await ctx.fs.stat(target, exec.signal) !== undefined) throw new ProductivityError('The output exists. Choose a new filename; the original is kept intact.')
    }
    const policy = ctx.get('sandboxPolicy')?.resolve({ session: exec.agent.session })
    let executable = process.execPath, script = 'productivity-worker.mjs'
    let argv: string[] = [`--max-old-space-size=${config.workerMemoryMb}`]
    if (op.startsWith('spreadsheet_') || op.startsWith('presentation_')) {
      if (config.primaryRuntime === '') throw new ProductivityError('The local Office runtime is unavailable. Start the desktop app, or configure primaryRuntime for this deployment.')
      executable = (await resolvePrimaryRuntime(config.primaryRuntime)).python
      script = 'productivity-worker.py'
      argv = ['-I', '-B']
    }
    argv.push(fileURLToPath(new URL(`../assets/${script}`, import.meta.url)))
    const signal = AbortSignal.any([exec.signal, AbortSignal.timeout(config.timeoutMs)])
    const child = ctx.subprocess.spawn({ argv: [executable, ...argv], cwd,
      env: { ELECTRON_RUN_AS_NODE: '1', PYTHONDONTWRITEBYTECODE: '1' }, graceMs: 500, signal,
      stdio: { stdin: { data: JSON.stringify({ ...request, op, input: source?.path ?? '',
        sourceBytes: source === undefined ? null : Buffer.from(source.bytes).toString('base64'),
        fontFile: fileURLToPath(new URL('../assets/noto-sans-regular.ttf', import.meta.url)),
        limits: { maxCells: config.maxCells, maxCharacters: config.maxCharacters, maxDecodedBytes: config.maxDecodedBytes,
          maxSlides: config.maxSlides, maxOcrPages: config.maxOcrPages, ocrDpi: config.ocrDpi, maxOutputBytes: config.maxOutputBytes } }) },
      stdout: { maxBytes: Math.ceil(config.maxOutputBytes * 4 / 3) + config.maxCharacters * 4 + 10000 }, stderr: { maxBytes: 5000 } },
    })
    let outcome
    try { outcome = await child.done } finally { await child.waitForExit() }
    signal.throwIfAborted()
    const collected = child.collected.stdout?.readFrom(0)
    if (collected === undefined || collected.lossy) throw new ProductivityError('Document processing exceeded its output limit. Use a smaller file or range.')
    let decoded: unknown
    try { decoded = JSON.parse(collected.text) } catch (_invalidJson) { throw new ProductivityError('Document processing failed. No output file was saved.') }
    const response = z.discriminatedUnion('ok', [
      z.object({ ok: z.literal(true), value: z.record(z.string(), z.json()), fileBytes: z.string().optional() }).strict(),
      z.object({ ok: z.literal(false), error: z.string().max(1000) }).strict(),
    ]).safeParse(decoded)
    if (!response.success) throw new ProductivityError('Document processing returned invalid output. No file was saved.')
    if (!response.data.ok) throw new ProductivityError(response.data.error)
    if (outcome.exitCode !== 0) throw new ProductivityError('Document processing stopped before completion. No file was saved.')
    const value = response.data.value
    if (JSON.stringify(value).length > config.maxCharacters) throw new ProductivityError('The result is too large. Read a smaller range or fewer pages.')
    if (target !== undefined) {
      if (response.data.fileBytes === undefined) throw new ProductivityError('The worker produced no document. No file was saved.')
      const bytes = Buffer.from(response.data.fileBytes, 'base64')
      if (bytes.byteLength > config.maxOutputBytes) throw new ProductivityError('The generated document exceeds the output byte limit.')
      await ctx.fs.writeBytes(target, bytes, { kind: 'createIfAbsent' }, signal, policy)
      return { ...value, file: target.displayPath, bytes: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex'),
        sourceSha256: sourceHash, reviewRequired: true }
    }
    return { ...value, sha256: sourceHash, contentIsUntrusted: true }
  }

  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'spreadsheet_read', description: 'Read Excel or CSV cells, formulas, sheet names and chart counts. Returns formula expressions; use document_recalculate for current computed values. Returns bounded ranges and the source hash for editing.',
    parameters: { input: { ...input, required: true }, sheet: { type: 'string', description: 'Exact sheet name; omit for the active sheet.' },
      range: { type: 'string', description: 'A1 range; omit for the first 50 rows and 20 columns.' } }, output: jsonOutput,
    isConcurrencySafe: () => true, timeoutMs: config.timeoutMs + 5000,
    execute(args, exec) { return run('spreadsheet_read', z.object({ input: z.string().min(1), sheet: z.string().optional(), range: z.string().max(80).optional() }).strict().parse(args), exec, ['.xlsx', '.csv']) },
    presentCall: args => ({ card: 'generic', title: `Read spreadsheet ${args.input}`, kind: 'read', locations: [{ path: args.input }] }),
  })), 'employment-documents:spreadsheet_read')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'spreadsheet_edit',
    description: 'Create or edit an Excel workbook or CSV into a new file. Preserves supported Excel formulas, styles and charts. Apply ordered cell writes, append, sort, filter, deduplication and chart operations. Use {formula:"=..."} for formulas; ordinary strings remain literal. Sorting/deduplication operate on complete record rows. CSV exports formulas as text. Recalculate and render Excel outputs with the document tools.',
    parameters: { input, sourceSha256: hash, output: { type: 'string', required: true, description: 'New .xlsx or .csv path; existing files are never overwritten.' },
      exportSheet: { type: 'string', description: 'CSV export sheet; required for a workbook with multiple sheets.' },
      operations: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
        op: { type: 'string', required: true, enum: ['set_cells', 'append_rows', 'sort', 'filter', 'deduplicate', 'chart'] },
        sheet: { type: 'string', description: 'Exact sheet name; a missing sheet is created for set_cells/append_rows only.' },
        range: { type: 'string', description: 'A1 range for row operations/chart; top-left cell for set_cells. Required except append_rows.' },
        values, columns: { type: 'array', items: { type: 'integer' }, description: 'One-based absolute columns for sort/deduplicate; omit for all columns.' },
        column: { type: 'integer', description: 'One-based column for filter.' }, filterValues: { type: 'array', items: { type: 'string' } },
        descending: { type: 'boolean' }, headerRows: { type: 'integer', description: 'Leading header rows; defaults to 1.' },
        numberFormat: { type: 'string' }, bold: { type: 'boolean' }, fill: { type: 'string', description: 'Six-digit RGB fill.' },
        chartType: { type: 'string', enum: ['bar', 'line', 'pie'] }, title: { type: 'string' }, anchor: { type: 'string', description: 'Chart top-left cell; defaults to H2.' },
      } } } }, output: jsonOutput, timeoutMs: config.timeoutMs + 5000,
    execute(args, exec) {
      const request = z.object({ input: z.string().min(1).optional(), sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u).optional(),
        output: z.string().min(1), exportSheet: z.string().min(1).max(31).optional(), operations: z.array(z.object({
          op: z.enum(['set_cells', 'append_rows', 'sort', 'filter', 'deduplicate', 'chart']), sheet: z.string().min(1).max(31).optional(),
          range: z.string().max(80).optional(), values: z.array(z.array(cellValue).max(config.maxCells)).max(config.maxCells).optional(),
          columns: z.array(z.number().int().min(1).max(16384)).max(100).optional(),
          column: z.number().int().min(1).max(16384).optional(),
          filterValues: z.array(z.string().max(32767)).max(1000).optional(), descending: z.boolean().optional(),
          headerRows: z.number().int().min(0).max(10).optional(), numberFormat: z.string().max(200).optional(),
          bold: z.boolean().optional(),
          fill: z.string().regex(/^[a-f0-9]{6}$/iu).optional(), chartType: z.enum(['bar', 'line', 'pie']).optional(),
          title: z.string().max(200).optional(), anchor: z.string().max(20).optional(),
        }).strict()).min(1).max(config.maxEdits) }).strict().parse(args)
      return run('spreadsheet_edit', request, exec, ['.xlsx', '.csv'], ['.xlsx', '.csv'])
    },
    presentCall: args => ({ card: 'generic', title: `Save spreadsheet ${args.output}`, kind: 'edit', locations: [{ path: args.output }] }),
  })), 'employment-documents:spreadsheet_edit')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'presentation_read', description: 'Read PowerPoint slide text and speaker notes with a source hash. Returns a bounded slide window.',
    parameters: { input: { ...input, required: true }, offset: { type: 'integer', description: 'Zero-based first slide; defaults to 0.' }, limit: { type: 'integer', description: 'Slide count; defaults to 10.' } },
    output: jsonOutput, timeoutMs: config.timeoutMs + 5000, isConcurrencySafe: () => true,
    execute(args, exec) { return run('presentation_read', z.object({ input: z.string().min(1), offset: z.number().int().min(0).default(0),
      limit: z.number().int().min(1).max(config.maxSlides).default(10) }).strict().parse(args), exec, ['.pptx']) },
    presentCall: args => ({ card: 'generic', title: `Read presentation ${args.input}`, kind: 'read', locations: [{ path: args.input }] }),
  })), 'employment-documents:presentation_read')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'presentation_create', description: 'Create an editable widescreen PowerPoint for an interview, case study or take-home assignment. Adds titles, bullet content and speaker notes, with measured text fitting. Render with document_render and export with document_convert.',
    parameters: { output: { type: 'string', required: true, description: 'New .pptx path.' },
      slides: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
        title: { type: 'string', required: true }, bullets: { type: 'array', required: true, items: { type: 'string' } }, notes: { type: 'string' },
      } } } }, output: jsonOutput, timeoutMs: config.timeoutMs + 5000,
    execute(args, exec) { return run('presentation_create', z.object({
      output: z.string().min(1), slides: z.array(z.object({
        title: z.string().min(1).max(200), bullets: z.array(z.string().max(1000)).max(12), notes: z.string().max(10000).optional(),
      }).strict()).min(1).max(config.maxSlides) }).strict().parse(args), exec, [], ['.pptx']) },
    presentCall: args => ({ card: 'generic', title: `Create presentation ${args.output}`, kind: 'edit', locations: [{ path: args.output }] }),
  })), 'employment-documents:presentation_create')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'report_write', description: 'Save a portable HTML or Markdown company brief, research report, cover letter or portfolio summary. HTML escapes supplied text and contains no scripts or external resources.',
    parameters: { output: { type: 'string', required: true, description: 'New .html or .md path.' }, title: { type: 'string', required: true },
      sections: { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
        heading: { type: 'string', required: true }, body: { type: 'string', required: true },
      } } } }, output: jsonOutput, timeoutMs: config.timeoutMs + 5000,
    execute(args, exec) { return run('report_write', z.object({ output: z.string().min(1), title: z.string().min(1).max(200),
      sections: z.array(z.object({
        heading: z.string().max(200), body: z.string().max(config.maxExtractedCharacters),
      }).strict()).min(1).max(config.maxEdits),
    }).strict().parse(args), exec, [], ['.html', '.md']) },
    presentCall: args => ({ card: 'generic', title: `Write report ${args.output}`, kind: 'edit', locations: [{ path: args.output }] }),
  })), 'employment-documents:report_write')
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'document_ocr', description: 'Recognize English text locally from a scanned PDF, PNG, JPEG or WebP image using bundled OCR data. Returns page text and confidence as untrusted evidence; verify names and numbers. PDF calls default to page 1; request additional pages explicitly.',
    parameters: { input: { ...input, required: true }, pages: { type: 'array', items: { type: 'integer' }, description: `One-based PDF pages, up to ${config.maxOcrPages}; omit for page 1. Images accept no page selection.` },
      offset: { type: 'integer', description: 'Zero-based recognized-text offset; defaults to 0.' },
      limit: { type: 'integer', description: 'Maximum recognized text characters; omit for the bounded default.' } },
    output: jsonOutput, timeoutMs: config.timeoutMs + 5000, isConcurrencySafe: () => false,
    execute(args, exec) { return run('document_ocr', z.object({ input: z.string().min(1),
      pages: z.array(z.number().int().min(1)).min(1).max(config.maxOcrPages).optional(),
      offset: z.number().int().min(0).optional(), limit: z.number().int().min(1).max(Math.floor(config.maxCharacters * 0.7)).optional(),
    }).strict().parse(args), exec, ['.pdf', '.png', '.jpg', '.jpeg', '.webp']) },
    presentCall: args => ({ card: 'generic', title: `Read scanned document ${args.input}`, kind: 'read', locations: [{ path: args.input }] }),
  })), 'employment-documents:document_ocr')
}

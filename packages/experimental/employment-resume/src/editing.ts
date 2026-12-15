/** Document edits create a new permission-checked file; the source is never overwritten. */
import { createHash } from 'node:crypto'
import { extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { defineTool, ToolContextUnavailableError } from '@deepseek-ai/dsh-tools'
import type {} from '@deepseek-ai/dsh-sandbox-policy'
import { z } from 'zod'
import { readDocumentSource, type Config } from './documents.ts'

class DocumentEditError extends HarnessError {
  constructor(message: string) { super(message, 'DOCUMENT_EDIT_FAILED'); this.name = 'DocumentEditError' }
}

/**
 * Register source-bound layout-preserving edits and clean PDF/DOCX generation.
 * @param ctx - owning document plugin context.
 * @param config - process, source and output limits.
 */
export function registerDocumentEditing(ctx: Context, config: Config): void {
  if (ctx.fs.sandboxMode !== undefined && ctx.get('sandboxPolicy') === undefined) {
    throw new Error('Document editing requires sandboxPolicy when the filesystem confines writes.')
  }
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'document_edit',
    description: 'Edit a PDF or Word document into a new file. Preserve mode replaces exact text while retaining the PDF layout or Word styles, tables, headers and images. PDF replacements must fit a single horizontal text region; unsupported edits fail without changing files. Clean mode typesets supplied content as an editable DOCX or a searchable PDF. Use clean mode for substantial rewrites or a better resume layout, keeping claims grounded in supplied facts. Render the result for visual review.',
    parameters: {
      input: { type: 'string', required: true, description: 'Source filesystem path or attachment:<attachmentId> from this chat.' },
      sourceSha256: { type: 'string', required: true, description: 'SHA-256 returned by pdf_read or document_read; prevents editing a changed source.' },
      output: { type: 'string', required: true, description: 'New .pdf or .docx path. Existing files and the source are never overwritten. Preserve mode requires the source format.' },
      mode: { type: 'string', required: true, enum: ['preserve', 'clean'], description: 'preserve keeps the existing layout; clean creates a single-column layout from blocks.' },
      replacements: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
        find: { type: 'string', required: true }, replace: { type: 'string', required: true },
        expectedCount: { type: 'integer', description: 'Exact match count; defaults to 1. Ambiguous or missing matches fail.' },
      } }, description: `Preserve mode only: up to ${config.maxEdits} exact, single-line replacements, applied in order.` },
      blocks: { type: 'array', items: { type: 'object', additionalProperties: false, properties: {
        kind: { type: 'string', required: true, enum: ['title', 'heading', 'paragraph', 'bullet'] },
        text: { type: 'string', required: true },
      } }, description: 'Clean mode only: complete revised content in reading order. Text is literal, without Markdown syntax.' },
    },
    output: { schema: { type: 'object', additionalProperties: true },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    timeoutMs: config.timeoutMs + 5000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (exec.agent === undefined) throw new ToolContextUnavailableError('Document editing requires a Session.')
      const common = {
        input: z.string().min(1), sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u), output: z.string().min(1),
      }
      const parsed = z.discriminatedUnion('mode', [
        z.object({ ...common, mode: z.literal('preserve'), replacements: z.array(z.object({
          find: z.string().min(1).max(config.maxCharacters).regex(/^[^\r\n]+$/u),
          replace: z.string().max(config.maxCharacters).regex(/^[^\r\n]*$/u),
          expectedCount: z.number().int().min(1).max(config.maxEdits).default(1),
        }).strict()).min(1).max(config.maxEdits) }).strict(),
        z.object({ ...common, mode: z.literal('clean'), blocks: z.array(z.object({
          kind: z.enum(['title', 'heading', 'paragraph', 'bullet']), text: z.string().min(1).max(config.maxCharacters),
        }).strict()).min(1).max(config.maxEdits) }).strict(),
      ]).parse(args)
      if (JSON.stringify(parsed).length > config.maxExtractedCharacters) throw new DocumentEditError('The edit is too large. Use fewer replacements or shorter content.')
      const source = await readDocumentSource(ctx, exec, parsed.input, config.maxBytes)
      const policy = ctx.get('sandboxPolicy')?.resolve({ session: exec.agent.session })
      const sourceSha256 = createHash('sha256').update(source.bytes).digest('hex')
      if (sourceSha256 !== parsed.sourceSha256) throw new DocumentEditError('The source changed. Read it again before editing.')
      const target = await ctx.fs.resolve(parsed.output, { cwd: source.cwd, signal: exec.signal })
      const format = extname(target.displayPath).toLowerCase()
      const sourceFormat = extname(source.path).toLowerCase()
      if (!['.pdf', '.docx'].includes(format) || (parsed.mode === 'preserve' && sourceFormat !== format)) {
        throw new DocumentEditError('Choose a new PDF or DOCX path. Preserve mode requires a PDF-to-PDF or DOCX-to-DOCX edit.')
      }
      if (await ctx.fs.stat(target, exec.signal) !== undefined) throw new DocumentEditError('The output already exists. Choose a new filename.')
      const signal = AbortSignal.any([exec.signal, AbortSignal.timeout(config.timeoutMs)])
      const child = ctx.subprocess.spawn({
        argv: [process.execPath, `--max-old-space-size=${config.workerMemoryMb}`,
          fileURLToPath(new URL('../assets/document-edit-worker.mjs', import.meta.url))],
        cwd: source.cwd, env: { ELECTRON_RUN_AS_NODE: '1' }, graceMs: 500, signal,
        stdio: { stdin: { data: JSON.stringify({ ...parsed, sourceFormat, format, bytes: Buffer.from(source.bytes).toString('base64'),
          maxPages: config.maxPages, maxOutputPages: config.maxOutputPages, maxOutputBytes: config.maxOutputBytes,
          maxExtractedCharacters: config.maxExtractedCharacters, fontSize: config.cleanFontSize }) },
        stdout: { maxBytes: Math.ceil(config.maxOutputBytes * 4 / 3) + 100000 }, stderr: { maxBytes: 5000 } },
      })
      let outcome
      try { outcome = await child.done } finally { await child.waitForExit() }
      signal.throwIfAborted()
      const collected = child.collected.stdout?.readFrom(0)
      if (collected === undefined || collected.lossy) throw new DocumentEditError('Document editing exceeded its output limit. Try a smaller document.')
      let decoded: unknown
      try { decoded = JSON.parse(collected.text) }
      catch (_invalidJson) { throw new DocumentEditError('Document editing returned incomplete output. No file was saved.') }
      const response = z.discriminatedUnion('ok', [
        z.object({ ok: z.literal(true), bytes: z.string().max(Math.ceil(config.maxOutputBytes * 4 / 3) + 4),
          sha256: z.string().regex(/^[a-f0-9]{64}$/u), pages: z.number().int().min(1).optional(),
          replacements: z.number().int().min(0), warnings: z.array(z.string().max(500)).max(config.maxEdits + 10) }),
        z.object({ ok: z.literal(false), error: z.string().max(1000) }),
      ]).safeParse(decoded)
      if (!response.success) throw new DocumentEditError('Document editing returned an invalid result. No file was saved.')
      const value = response.data
      if (!value.ok) throw new DocumentEditError(value.error)
      if (outcome.exitCode !== 0) throw new DocumentEditError('Document editing failed. No file was saved.')
      const bytes = Buffer.from(value.bytes, 'base64')
      if (bytes.byteLength > config.maxOutputBytes || createHash('sha256').update(bytes).digest('hex') !== value.sha256) {
        throw new DocumentEditError('Document output failed verification. No file was saved.')
      }
      await ctx.fs.writeBytes(target, bytes, { kind: 'createIfAbsent' }, signal, policy)
      return { file: target.displayPath, format: format.slice(1), mode: parsed.mode, sha256: value.sha256,
        sourceSha256, bytes: bytes.byteLength, ...value.pages === undefined ? {} : { pages: value.pages },
        replacements: value.replacements, warnings: value.warnings, reviewRequired: true,
        next: 'Use document_render to inspect the saved document before sending or uploading.' }
    },
    presentCall: args => ({ card: 'generic', title: `Edit document to ${args.output}`, kind: 'edit', locations: [{ path: args.output }] }),
  })), 'employment-documents:document_edit')
}

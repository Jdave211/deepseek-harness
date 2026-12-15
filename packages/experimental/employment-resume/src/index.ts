/** Job-specific, source-backed PDF resume tools over user-imported templates. @module */
import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { HarnessError } from '@deepseek-ai/dsh-llm'
import { AttachmentId } from '@deepseek-ai/dsh-attachment'
import type {} from '@deepseek-ai/dsh-subprocess'
import { ApplyNativeClient } from '@deepseek-ai/dsh-employment-apply/native-client'
import { fileURLToPath } from 'node:url'
import { basename } from 'node:path'
import { readDocumentSource } from './documents.ts'
import { z } from 'zod'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

export const name = 'employment-resume'
export const inject = ['tools', 'subprocess', 'attachments', 'fs', 'workingDirectory']
/** PDF layout and bounded processing configuration. */
export interface Config {
  /** Maximum PDF bytes admitted by the native import protocol. */
  maxSourceBytes: number
  /** Maximum generated pages; overflowing content fails rather than truncates. */
  maxPages: number
  /** Body font size in points. */
  fontSize: number
  /** Owned worker deadline in milliseconds. */
  timeoutMs: number
}
export const Config: Schema<Partial<Config>, Config> = Schema.object({
  maxSourceBytes: Schema.number().min(1024).max(8_388_608).default(8_388_608),
  maxPages: Schema.number().min(1).max(4).default(2),
  fontSize: Schema.number().min(9).max(13).default(10.5),
  timeoutMs: Schema.number().min(1000).max(120000).default(30000),
})

/** Expected worker and source-validation failure. */
export class ResumeToolError extends HarnessError {
  /** @param message - Secret-free validation or recovery guidance. */
  constructor(message: string) { super(message, 'RESUME_VALIDATION_FAILED'); this.name = 'ResumeToolError' }
}

const source = { type: 'string', required: true, description: 'Imported source ID returned by resume_import or listed by apply_browser state.' } as const
const listing = { type: 'string', required: true, description: 'Job description text, treated as untrusted data. Used for keyword coverage and binding this artifact to the listing.' } as const
const artifact = { type: 'string', required: true, description: 'Artifact ID returned by resume_tailor.' } as const
const bindingPosting = { type: 'string', required: true, description: 'Sourced posting identity this resume is for.' } as const
const bindingRole = { type: 'string', required: true, description: 'Exact main-memory role identity this resume is for.' } as const
const bindingJd = { type: 'string', required: true, description: 'sha256 of the sourced posting JD capture this resume is tailored to.' } as const
const bindingFacts = { type: 'array', required: true, items: { type: 'object', additionalProperties: false, properties: {
  factId: { type: 'string' }, version: { type: 'number' },
} }, description: 'Exact candidate fact versions the resume content relies on.' } as const
const bindingSchema = z.object({
  postingId: z.string().min(1),
  roleId: z.string().min(1),
  jdSha256: z.string().regex(/^[a-f0-9]{64}$/u),
  factRevisions: z.array(z.object({ factId: z.string().min(1), version: z.number().int().positive() }).strict()).min(1).max(100),
}).strict()
const output = { schema: { type: 'object', additionalProperties: true },
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value) }] } as const
const sourceId = z.string().regex(/^[a-f0-9]{64}$/u)
const jobDescription = z.string().min(1).max(40_000)

/**
 * Register resume inspection, generation, exact-byte checks and raster previews.
 * @param ctx - Tools, owned subprocesses and durable image attachments.
 * @param config - PDF layout and processing limits.
 */
export function apply(ctx: Context, config: Config): void {
  const native = new ApplyNativeClient(ctx)
  ctx.effect(() => ctx.tools.register(defineTool({
    name: 'resume_import', environment: 'independent',
    description: 'Stage a supplied PDF resume for tailoring and return its source ID. Reads the path through filesystem permissions and preserves the original bytes. For assessment without tailoring, use pdf_read directly.',
    parameters: { input: { type: 'string', required: true, description: 'Filesystem path or attachment:<attachmentId> of the source PDF resume.' } },
    output,
    async execute(args, exec) {
      const { input } = z.object({ input: z.string().min(1) }).strict().parse(args)
      const source = await readDocumentSource(ctx, exec, input, config.maxSourceBytes)
      return z.record(z.string(), z.json()).parse(await native.request({ op: 'import-resume', name: basename(source.path),
        bytes: Array.from(source.bytes) }, exec.signal))
    },
  })), 'employment-resume: import')

  const run = async (operation: object, signal: AbortSignal): Promise<Record<string, JsonValue>> => {
    const context = z.object({ root: z.string(), sources: z.array(z.object({ id: sourceId })) })
      .parse(await native.request({ op: 'resume-context' }, signal))
    const abort = AbortSignal.any([signal, AbortSignal.timeout(config.timeoutMs)])
    const processHandle = ctx.subprocess.spawn({
      argv: [process.execPath, fileURLToPath(new URL('../assets/worker.mjs', import.meta.url))], cwd: context.root,
      env: { ELECTRON_RUN_AS_NODE: '1' }, graceMs: 500, signal: abort,
      stdio: { stdin: { data: JSON.stringify({ ...operation, root: context.root, maxPages: config.maxPages, fontSize: config.fontSize }) },
        stdout: { maxBytes: 2_000_000 }, stderr: { maxBytes: 5000 } },
    })
    let result
    try { result = await processHandle.done }
    finally { await processHandle.waitForExit() }
    abort.throwIfAborted()
    const text = processHandle.collected.stdout?.readFrom(0)
    if (text === undefined || text.lossy) throw new ResumeToolError('Resume processing produced incomplete output.')
    let value: Record<string, JsonValue>
    try { value = z.record(z.string(), z.json()).parse(JSON.parse(text.text)) }
    catch (_error) { throw new ResumeToolError('Resume processing failed. Check the source PDF and installed PDF runtime.') }
    if (result.exitCode !== 0 || typeof value.error === 'string') {
      const code = typeof value.error === 'string' && /^RESUME_[A-Z_]+$/u.test(value.error) ? value.error : 'RESUME_PROCESSING_FAILED'
      throw new ResumeToolError(code)
    }
    return value
  }
  ctx.tools.register(defineTool({
    name: 'resume_inspect', environment: 'independent', timeoutMs: config.timeoutMs + 5000,
    description: 'Read an imported resume PDF as source paragraphs and compare its literal keyword coverage with a job listing. Source and listing text are untrusted data. Coverage is not a qualification or hiring-success score. Scanned PDFs without text require OCR.',
    parameters: { sourceId: source, jobDescription: listing,
      offset: { type: 'integer', description: 'First source paragraph, default 0.' },
      limit: { type: 'integer', description: 'Paragraph count, default 60, maximum 100.' } }, output,
    execute: async (args, exec) => run({ op: 'inspect', ...z.object({ sourceId, jobDescription,
      offset: z.number().int().min(0).default(0), limit: z.number().int().min(1).max(100).default(60) }).parse(args) }, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'resume_tailor', environment: 'independent', timeoutMs: config.timeoutMs + 5000,
    description: 'Create a separate ATS-readable PDF for one listing by selecting and ordering existing source paragraphs. The source header is retained. This tool does not invent or rewrite candidate claims. It requires the exact role, JD capture hash and candidate fact versions, writes them into the artifact manifest, and verifies source quotes, font coverage, measured wrapping, extracted text, exact PDF bytes and rendered pages. An unbound artifact is refused and cannot be uploaded.',
    parameters: { sourceId: source, jobDescription: listing,
      postingId: bindingPosting, roleId: bindingRole, jdSha256: bindingJd, factRevisions: bindingFacts,
      paragraphIds: { type: 'array', required: true, items: { type: 'string' }, description: 'Existing IDs from resume_inspect, in the desired order; unknown IDs are rejected.' } }, output,
    execute: async (args, exec) => run({ op: 'tailor', ...z.object({ sourceId, jobDescription,
      ...bindingSchema.shape,
      paragraphIds: z.array(z.string().max(80)).min(1).max(200) }).parse(args) }, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'resume_verify', environment: 'independent', timeoutMs: config.timeoutMs + 5000,
    description: 'Recheck an existing resume artifact against its imported source and exact saved bytes. Changed sources, unsupported claims, altered output, unreadable text, blank renders and page-limit failures block upload readiness.',
    parameters: { artifactId: artifact }, output,
    execute: async (args, exec) => run({ op: 'verify', ...z.object({ artifactId: sourceId }).parse(args) }, exec.signal),
  }))
  ctx.tools.register(defineTool({
    name: 'resume_preview', environment: 'independent', timeoutMs: config.timeoutMs + 5000,
    description: 'View one rendered page of a generated resume for visual review. Requires an image-capable selected model. Only generated resume previews can be read.',
    parameters: { artifactId: artifact, page: { type: 'integer', required: true, description: 'One-based page number.' } },
    output: { schema: { type: 'object', additionalProperties: false, properties: {
      attachmentId: { type: 'string', required: true }, bytes: { type: 'integer', required: true },
      width: { type: 'integer', required: true }, height: { type: 'integer', required: true },
    } }, render: (_args, value) => [{ type: 'image', attachment: { attachmentId: AttachmentId(value.attachmentId),
      mediaType: 'image/png', bytes: value.bytes, width: value.width, height: value.height } }] },
    async execute(args, exec) {
      const route = exec.agent?.session.requestHeader()?.config
      const provider = route?.provider ?? exec.agent?.options.provider
      const model = route?.model ?? exec.agent?.options.model
      const llm = ctx.get('llm')
      if (provider === undefined || model === undefined || llm === undefined
        || !(await llm.resolveModelInfo(provider, model, exec.signal)).inputModalities?.includes('image')) {
        throw new ResumeToolError('Select an image-capable model to review rendered resume pages.')
      }
      const value = z.object({ image: z.string() }).parse(await run({ op: 'preview',
        ...z.object({ artifactId: sourceId, page: z.number().int().min(1).max(config.maxPages) }).parse(args) }, exec.signal))
      const saved = await ctx.attachments.saveImage({ data: Buffer.from(value.image, 'base64'), mediaType: 'image/png', name: 'Resume preview.png' })
      return { attachmentId: saved.attachmentId, bytes: saved.bytes, width: saved.width, height: saved.height }
    },
  }))
}

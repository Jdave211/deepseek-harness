/** Fixed, bounded document edit worker. Source/output paths are labels; only supplied bytes are processed. */
import { createHash } from 'node:crypto'
import { z } from 'zod'
import { editWord, cleanWord } from './document-edit-word.mjs'
import { editPdf, cleanPdf, verifyPdf } from './document-edit-pdf.mjs'

let raw = ''
try {
  for await (const chunk of process.stdin) {
    raw += chunk
    if (raw.length > 100000000) throw Error('The document request exceeds the input limit.')
  }
  const common = {
    input: z.string(), output: z.string(), sourceSha256: z.string().regex(/^[a-f0-9]{64}$/u),
    bytes: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/u), sourceFormat: z.enum(['.pdf', '.docx', '.txt', '.md', '.markdown']),
    format: z.enum(['.pdf', '.docx']), maxPages: z.number().int().min(1).max(1000),
    maxOutputPages: z.number().int().min(1).max(100), maxOutputBytes: z.number().int().min(1024).max(67108864),
    maxExtractedCharacters: z.number().int().min(10000).max(10000000), fontSize: z.number().min(9).max(14),
  }
  const request = z.discriminatedUnion('mode', [
    z.object({ ...common, mode: z.literal('preserve'), replacements: z.array(z.object({
      find: z.string().min(1).regex(/^[^\r\n]+$/u), replace: z.string().regex(/^[^\r\n]*$/u), expectedCount: z.number().int().min(1).max(1000),
    }).strict()).min(1).max(1000) }).strict(),
    z.object({ ...common, mode: z.literal('clean'), blocks: z.array(z.object({
      kind: z.enum(['title', 'heading', 'paragraph', 'bullet']), text: z.string().min(1),
    }).strict()).min(1).max(1000) }).strict(),
  ]).parse(JSON.parse(raw))
  const bytes = Buffer.from(request.bytes, 'base64')
  if (createHash('sha256').update(bytes).digest('hex') !== request.sourceSha256) throw Error('The supplied source bytes failed verification.')
  let text
  if (request.mode === 'preserve') text = request.replacements.flatMap(edit => [edit.find, edit.replace])
  else text = request.blocks.map(block => block.text)
  if (text.some(value => !value.isWellFormed() || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/u.test(value))) {
    throw Error('The text contains unsupported control characters. Remove them before editing.')
  }
  let result
  if (request.mode === 'preserve') {
    if (request.format !== request.sourceFormat) throw Error('Preserve mode requires the original file format.')
    if (request.format === '.pdf') result = await editPdf(bytes, request)
    else result = await editWord(bytes, request)
  } else {
    if (request.format === '.pdf') result = await cleanPdf(request)
    else result = await cleanWord(request)
  }
  if (result.bytes.byteLength > request.maxOutputBytes) throw Error('The generated document exceeds the output byte limit.')
  let pages
  if (request.format === '.pdf') pages = verifyPdf(result.bytes, request.mode === 'preserve' ? request.maxPages : request.maxOutputPages)
  process.stdout.write(JSON.stringify({ ok: true, ...result, bytes: Buffer.from(result.bytes).toString('base64'),
    sha256: createHash('sha256').update(result.bytes).digest('hex'), ...pages === undefined ? {} : { pages } }))
} catch (error) {
  // Only fixed recovery messages are returned; parser/library diagnostics may contain source text.
  const messages = [
    'This PDF', 'The PDF', 'The replacement', 'The text', 'The revised', 'A word', 'Expected ', 'Preserving ',
    'The source is not', 'The source bytes', 'The supplied source', 'The Word document', 'Word documents',
    'Signed, macro', 'Apply existing', 'PDF validation', 'PDF replacement', 'The generated', 'Preserve mode', 'The document request',
  ]
  const known = error instanceof Error && messages.some(prefix => error.message.startsWith(prefix))
  const message = known ? error.message : 'The document could not be edited. Try an unlocked PDF, a standard DOCX, or a clean layout.'
  process.stdout.write(JSON.stringify({ ok: false, error: message }))
  process.exitCode = 1
}

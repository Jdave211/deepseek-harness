/** Bounded text extraction in an owned process; no document scripts or external resources are executed. */
import { createHash } from 'node:crypto'
import mammoth from 'mammoth'
import { z } from 'zod'
import { DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'

globalThis.DOMMatrix ??= DOMMatrix
globalThis.ImageData ??= ImageData
globalThis.Path2D ??= Path2D

let raw = ''
for await (const chunk of process.stdin) raw += chunk
try {
  const request = z.object({ input: z.string().min(1), format: z.enum(['.pdf', '.docx', '.txt', '.md', '.markdown']),
    bytes: z.string().regex(/^[A-Za-z0-9+/]*={0,2}$/u), offset: z.number().int().min(0), limit: z.number().int().min(1).max(100000),
    maxPages: z.number().int().min(1).max(1000), maxExtractedCharacters: z.number().int().min(10000).max(10000000),
  }).strict().parse(JSON.parse(raw))
  const bytes = Buffer.from(request.bytes, 'base64')
  let text = '', pages
  if (request.format === '.pdf') {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
    const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, enableXfa: false, verbosity: 0 })
    try {
      const pdf = await task.promise
      pages = pdf.numPages
      if (pages > request.maxPages) throw Error('Page limit exceeded')
      for (let number = 1; number <= pages; number++) {
        const page = await pdf.getPage(number)
        const content = await page.getTextContent()
        text += `[Page ${number}]\n`
        for (const item of content.items) {
          if ('str' in item) text += item.str + (item.hasEOL ? '\n' : ' ')
        }
        text += '\n'
        page.cleanup()
        if (text.length > request.maxExtractedCharacters) throw Error('Extracted text limit exceeded')
      }
    } finally { await task.destroy() }
  } else if (request.format === '.docx') {
    text = (await mammoth.extractRawText({ buffer: bytes })).value
  } else {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  }
  if (text.length > request.maxExtractedCharacters) throw Error('Extracted text limit exceeded')
  const end = Math.min(text.length, request.offset + request.limit)
  const result = { path: request.input, sha256: createHash('sha256').update(bytes).digest('hex'),
    format: request.format.slice(1), offset: request.offset, text: text.slice(request.offset, end), totalCharacters: text.length,
    truncated: end < text.length, nextOffset: end < text.length ? end : null, contentIsUntrusted: true,
    ...(pages === undefined ? {} : { pages }) }
  if (request.format === '.pdf' && text.replace(/\[Page \d+\]/gu, '').trim() === '') {
    result.warning = 'No selectable text. Use document_render to view scanned pages.'
  }
  process.stdout.write(JSON.stringify(result))
} catch (_error) {
  process.stderr.write('Document extraction failed: unsupported, locked, corrupt or over the configured limits.\n')
  process.exitCode = 1
}

/** Local OCR and static reports over supplied bytes; no model code, remote assets or destination writes. */
import { extname } from 'node:path'
import { z } from 'zod'
import * as mupdf from 'mupdf'
import { createWorker, OEM } from 'tesseract.js'
import english from '@tesseract.js-data/eng'

const escape = value => value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;')

async function ocr(request) {
  const data = Buffer.from(request.sourceBytes, 'base64'), format = extname(request.input).toLowerCase()
  const worker = await createWorker('eng', OEM.LSTM_ONLY, { langPath: english.langPath, gzip: true, cacheMethod: 'none',
    errorHandler: () => {} })
  let document, totalPages = 1, text = ''
  const confidence = []
  try {
    if (format === '.pdf') {
      document = new mupdf.PDFDocument(data)
      if (document.needsPassword()) throw Error('Unlock this PDF before OCR.')
      totalPages = document.countPages()
    } else if (request.pages !== undefined) throw Error('Image OCR accepts no PDF page selection.')
    const pages = [...new Set(request.pages ?? [1])]
    if (pages.length > request.limits.maxOcrPages || pages.some(page => page > totalPages)) throw Error('Choose pages inside the document and configured OCR limit.')
    for (const number of pages) {
      let pixmap, page, image
      try {
        if (document !== undefined) {
          page = document.loadPage(number - 1)
          const rect = page.getBounds(), scale = request.limits.ocrDpi / 72
          if ((rect[2] - rect[0]) * (rect[3] - rect[1]) * scale * scale * 4 > request.limits.maxDecodedBytes) throw Error('The scanned page is too large to decode safely.')
          pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true)
        } else {
          image = new mupdf.Image(data)
          if (image.getWidth() * image.getHeight() * 4 > request.limits.maxDecodedBytes) throw Error('The image exceeds the decoded pixel limit.')
          pixmap = image.toPixmap()
        }
        const recognized = await worker.recognize(Buffer.from(pixmap.asPNG()), {}, { text: true })
        text += `[Page ${number}]\n${recognized.data.text}\n`
        confidence.push({ page: number, confidence: Math.round(recognized.data.confidence) })
      } finally { pixmap?.destroy(); image?.destroy(); page?.destroy() }
    }
    const offset = request.offset ?? 0, limit = request.limit ?? Math.max(1, Math.floor(request.limits.maxCharacters * 0.7))
    const end = Math.min(text.length, offset + limit)
    return { text: text.slice(offset, end), totalCharacters: text.length, offset, nextOffset: end < text.length ? end : null,
      truncated: end < text.length, confidence, totalPages, processedPages: pages, language: 'eng',
      warnings: ['OCR may misread names, numbers and punctuation. Compare critical fields with the source image.'] }
  } finally { document?.destroy(); await worker.terminate() }
}

function report(request) {
  const title = escape(request.title)
  let text
  if (request.output.toLowerCase().endsWith('.md')) {
    text = `# ${request.title.replaceAll('\n', ' ')}\n\n` + request.sections.map(section =>
      `## ${section.heading.replaceAll('\n', ' ')}\n\n${section.body}\n`).join('\n')
  } else {
    const sections = request.sections.map(section => `<section><h2>${escape(section.heading)}</h2>${section.body.split(/\n\s*\n/u)
      .map(paragraph => `<p>${escape(paragraph).replaceAll('\n', '<br>')}</p>`).join('')}</section>`).join('')
    text = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${title}</title><style>body{margin:0;background:#f6f5f2;color:#20252a;font:16px/1.65 system-ui,sans-serif}main{max-width:760px;margin:48px auto;padding:48px;background:white;border:1px solid #deded8;border-radius:12px}h1{font-size:32px;line-height:1.2;font-weight:500;margin:0 0 32px}h2{font-size:20px;font-weight:500;margin:32px 0 10px}p{overflow-wrap:anywhere}section+section{border-top:1px solid #e7e7e2;padding-top:8px}@media(max-width:700px){main{margin:0;padding:24px;border:0;border-radius:0}}@media print{body{background:white}main{margin:0;border:0;padding:0}}</style><main><header><h1>${title}</h1></header>${sections}</main></html>`
  }
  return { value: { format: extname(request.output).slice(1), sections: request.sections.length,
    warnings: ['Review names, claims and sources before sharing.'] }, fileBytes: Buffer.from(text).toString('base64') }
}

let raw = ''
try {
  for await (const chunk of process.stdin) {
    raw += chunk
    if (raw.length > 100000000) throw Error('The document request is too large.')
  }
  const request = z.object({ op: z.enum(['document_ocr', 'report_write']), input: z.string(), sourceBytes: z.string().nullable(),
    limits: z.object({ maxCharacters: z.number().int().min(1000).max(100000), maxDecodedBytes: z.number().int().positive(),
      maxOcrPages: z.number().int().min(1).max(50), ocrDpi: z.number().int().min(72).max(300),
      maxOutputBytes: z.number().int().positive() }).passthrough(),
    pages: z.array(z.number().int().min(1)).optional(), offset: z.number().int().min(0).optional(), limit: z.number().int().positive().optional(),
    output: z.string().optional(), title: z.string().max(200).optional(),
    sections: z.array(z.object({ heading: z.string().max(200), body: z.string() }).strict()).optional(),
  }).passthrough().parse(JSON.parse(raw))
  let result
  if (request.op === 'document_ocr') {
    if (request.sourceBytes === null) throw Error('Choose a source image or scanned PDF.')
    result = { value: await ocr(request) }
  } else {
    if (request.title === undefined || request.sections === undefined || request.output === undefined) throw Error('A report needs its title, sections and output format.')
    result = report(request)
  }
  if (result.fileBytes !== undefined && Buffer.from(result.fileBytes, 'base64').length > request.limits.maxOutputBytes) throw Error('The report exceeds the output limit.')
  process.stdout.write(JSON.stringify({ ok: true, ...result }))
} catch (error) {
  const safe = ['Unlock this', 'Choose ', 'Image OCR', 'The scanned', 'The image', 'The document request', 'The report', 'A report']
  let message = 'Local OCR or report generation failed. Check the source format and processing limits.'
  if (error instanceof Error && safe.some(prefix => error.message.startsWith(prefix))) message = error.message
  process.stdout.write(JSON.stringify({ ok: false, error: message }))
  process.exitCode = 1
}

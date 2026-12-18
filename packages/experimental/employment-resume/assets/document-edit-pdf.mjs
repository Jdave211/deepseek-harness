/** Real PDF text removal and measured replacement; unsupported geometry fails before publication. */
import * as mupdf from 'mupdf'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { readFile } from 'node:fs/promises'

function textLines(page) {
  const structured = page.toStructuredText(''), lines = []
  let line
  try {
    structured.walk({
      beginLine(_box, wmode, direction) { line = { chars: [], horizontal: wmode === 0 && Math.abs(direction[1]) < 0.001 && direction[0] > 0 } },
      onChar(c, origin, font, size, quad, color) {
        line.chars.push({ c, origin: [...origin], size, quad: [...quad], color: [...color],
          font: font.getName(), serif: font.isSerif(), mono: font.isMono(), bold: font.isBold(), italic: font.isItalic() })
      },
      endLine() { if (line.chars.length) lines.push(line) },
    })
    return lines
  } finally { structured.destroy() }
}

function fontName(char) {
  if (char.mono) {
    if (char.bold && char.italic) return StandardFonts.CourierBoldOblique
    if (char.bold) return StandardFonts.CourierBold
    if (char.italic) return StandardFonts.CourierOblique
    return StandardFonts.Courier
  }
  if (char.serif) {
    if (char.bold && char.italic) return StandardFonts.TimesRomanBoldItalic
    if (char.bold) return StandardFonts.TimesRomanBold
    if (char.italic) return StandardFonts.TimesRomanItalic
    return StandardFonts.TimesRoman
  }
  if (char.bold && char.italic) return StandardFonts.HelveticaBoldOblique
  if (char.bold) return StandardFonts.HelveticaBold
  if (char.italic) return StandardFonts.HelveticaOblique
  return StandardFonts.Helvetica
}

function colorOf(color) {
  if (color.length === 1) return rgb(color[0], color[0], color[0])
  if (color.length === 3) return rgb(...color)
  if (color.length === 4) return rgb(...color.slice(0, 3).map(value => (1 - value) * (1 - color[3])))
  throw Error('This PDF text color is unsupported. Use a clean layout.')
}

function charKey(char) { return JSON.stringify([char.c, ...char.origin.map(value => Math.round(value * 10))]) }

/** Replace exact same-style horizontal text, remove the old glyphs, and retain untouched glyph positions. */
export async function editPdf(original, request) {
  let bytes = original, replacements = 0
  const warnings = new Set()
  for (const edit of request.replacements) {
    const document = new mupdf.PDFDocument(bytes)
    const pdf = await PDFDocument.load(bytes)
    const matches = [], unchanged = []
    try {
      if (document.needsPassword() || !document.hasPermission('edit')) throw Error('This PDF does not permit editing. Use an unlocked copy.')
      if (document.countPages() > request.maxPages) throw Error('The PDF exceeds the configured page limit.')
      for (let number = 0; number < document.countPages(); number++) {
        const page = document.loadPage(number), target = pdf.getPage(number), remaining = []
        try {
          const crop = target.getCropBox(), media = target.getMediaBox()
          if (target.getRotation().angle !== 0 || crop.x !== 0 || crop.y !== 0 || media.x !== 0 || media.y !== 0
            || crop.width !== media.width || crop.height !== media.height) {
            throw Error('Preserving rotated or cropped PDF pages is unsupported. Use a clean layout or an unrotated source.')
          }
          if (page.getAnnotations().some(annotation => annotation.getType() === 'Redact')) throw Error('Apply existing PDF redactions before editing this document.')
          for (const line of textLines(page)) {
            const text = line.chars.map(char => char.c).join(''), removed = new Set()
            let start = 0
            while ((start = text.indexOf(edit.find, start)) !== -1) {
              const from = start, to = start + edit.find.length
              let offset = 0
              const chars = line.chars.filter(char => {
                const at = offset; offset += char.c.length
                return at < to && offset > from
              })
              const first = chars[0]
              if (!line.horizontal || chars.some(char => char.font !== first.font || Math.abs(char.size - first.size) > 0.01
                || JSON.stringify(char.color) !== JSON.stringify(first.color))) {
                throw Error('The PDF match spans mixed styles or non-horizontal text. Use a smaller phrase or a clean layout.')
              }
              const xs = chars.flatMap(char => [char.quad[0], char.quad[2], char.quad[4], char.quad[6]])
              const ys = chars.flatMap(char => [char.quad[1], char.quad[3], char.quad[5], char.quad[7]])
              const rect = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)]
              const selected = fontName(first), font = await pdf.embedFont(selected)
              let width
              try { width = font.widthOfTextAtSize(edit.replace, first.size) }
              catch (_unsupportedGlyph) { throw Error('The replacement contains characters unavailable in this PDF font. Use a clean layout with the embedded Unicode font.') }
              if (first.origin[0] + width > rect[2] + 0.1) throw Error('The replacement will not fit the original PDF text region. Shorten it or use a clean layout; the font was not shrunk.')
              if (!/Helvetica|Times|Courier/iu.test(first.font)) warnings.add('Replacement text uses a standard font matched to the original font family/style; embedded custom fonts are not reused.')
              matches.push({ page: number, first, rect, fontName: selected })
              chars.forEach(char => removed.add(char))
              start = to
            }
            remaining.push(...line.chars.filter(char => !removed.has(char)).map(charKey))
          }
          unchanged.push(remaining)
        } finally { page.destroy() }
      }
      if (matches.length !== edit.expectedCount) throw Error(`Expected ${edit.expectedCount} PDF text match(es), found ${matches.length}. Use an exact single-line phrase; scanned pages need OCR.`)
      for (const match of matches) {
        const page = document.loadPage(match.page)
        try {
          const annotation = page.createAnnotation('Redact'), [x0, y0, x1, y1] = match.rect
          const inset = (y1 - y0) * 0.2
          annotation.setRect([x0 + 0.01, y0 + inset, x1 - 0.01, y1 - inset])
          page.applyRedactions(false, mupdf.PDFPage.REDACT_IMAGE_NONE, mupdf.PDFPage.REDACT_LINE_ART_NONE, mupdf.PDFPage.REDACT_TEXT_REMOVE)
        } finally { page.destroy() }
      }
      const buffer = document.saveToBuffer('garbage=4,compress')
      let redacted
      try { redacted = await PDFDocument.load(new Uint8Array(buffer.asUint8Array())) } finally { buffer.destroy() }
      for (const match of matches) {
        if (!edit.replace) continue
        const page = redacted.getPage(match.page), font = await redacted.embedFont(match.fontName)
        page.drawText(edit.replace, { x: match.first.origin[0], y: page.getHeight() - match.first.origin[1],
          font, size: match.first.size, color: colorOf(match.first.color) })
      }
      bytes = await redacted.save()
      const check = new mupdf.PDFDocument(bytes)
      try {
        for (let number = 0; number < unchanged.length; number++) {
          const page = check.loadPage(number)
          try {
            const actual = new Map()
            for (const key of textLines(page).flatMap(line => line.chars.map(charKey))) actual.set(key, (actual.get(key) ?? 0) + 1)
            for (const key of unchanged[number]) {
              const count = actual.get(key) ?? 0
              if (count === 0) throw Error('PDF validation detected an unintended change to nearby text. No file was saved; use a clean layout.')
              actual.set(key, count - 1)
            }
            const expected = matches.filter(match => match.page === number).length * [...edit.replace].length
            if ([...actual.values()].reduce((sum, count) => sum + count, 0) !== expected) throw Error('PDF replacement verification failed. No file was saved; use a clean layout.')
          } finally { page.destroy() }
        }
      } finally { check.destroy() }
      replacements += matches.length
    } finally { document.destroy() }
  }
  return { bytes, replacements, warnings: [...warnings] }
}

/** Generate searchable, single-column PDF text with measured wrapping and explicit page overflow failure. */
export async function cleanPdf(request) {
  const document = await PDFDocument.create()
  document.registerFontkit(fontkit)
  const font = await document.embedFont(await readFile(new URL('./noto-sans-regular.ttf', import.meta.url)), { subset: true })
  const supported = new Set(font.getCharacterSet())
  let page = document.addPage([612, 792]), y = 750
  for (const block of request.blocks) {
    for (const char of block.text) if (char !== '\n' && !supported.has(char.codePointAt(0))) throw Error('The text includes a glyph missing from the bundled font. Use supported characters.')
    let size = request.fontSize
    if (block.kind === 'title') size = 18
    if (block.kind === 'heading') size = 12
    const indent = block.kind === 'bullet' ? 12 : 0
    const width = 528 - indent, lines = []
    for (const paragraph of block.text.split('\n')) {
      let line = ''
      for (const word of paragraph.split(/\s+/u)) {
        if (font.widthOfTextAtSize(word, size) > width) throw Error('A word or URL is too wide for the page. Shorten it or add spaces.')
        let next = word
        if (line) next = `${line} ${word}`
        if (font.widthOfTextAtSize(next, size) > width) { lines.push(line); line = word } else line = next
      }
      lines.push(line)
    }
    if ((block.kind === 'heading' || block.kind === 'title') && y - (lines.length + 2) * size * 1.4 < 42) y = 0
    for (let index = 0; index < lines.length; index++) {
      if (y - size * 1.4 < 42) {
        if (document.getPageCount() >= request.maxOutputPages) throw Error('The revised content exceeds the page limit. Shorten it before generating.')
        page = document.addPage([612, 792]); y = 750
      }
      if (block.kind === 'bullet' && index === 0) page.drawText('•', { x: 42, y, font, size })
      page.drawText(lines[index], { x: 42 + indent, y, font, size, color: rgb(0.09, 0.09, 0.09) })
      y -= size * 1.4
    }
    y -= 6
  }
  return { bytes: await document.save(), replacements: 0, warnings: ['New single-column layout with an embedded Unicode font; the original design is not retained.'] }
}

/** Decode and rasterize every generated PDF page before returning any file bytes. */
export function verifyPdf(bytes, maxPages) {
  const document = new mupdf.PDFDocument(bytes)
  try {
    const pages = document.countPages()
    if (pages < 1 || pages > maxPages) throw Error('The PDF exceeds the configured page limit.')
    for (let number = 0; number < pages; number++) {
      const page = document.loadPage(number)
      try {
        const bounds = page.getBounds()
        if ((bounds[2] - bounds[0]) * (bounds[3] - bounds[1]) > 16000000) throw Error('The PDF page is too large to validate.')
        const pixmap = page.toPixmap(mupdf.Matrix.identity, mupdf.ColorSpace.DeviceRGB, false, true)
        pixmap.destroy()
      } finally { page.destroy() }
    }
    return pages
  } finally { document.destroy() }
}

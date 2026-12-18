/** Exact Word text replacement across runs; unrelated package entries retain their original bytes. */
import JSZip from 'jszip'
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { Document, Packer, Paragraph, TextRun, HeadingLevel } from 'docx'

const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main'
const XML = 'http://www.w3.org/XML/1998/namespace'

function parse(xml) {
  if (/<!DOCTYPE|<!ENTITY/iu.test(xml)) throw Error('Word documents with XML entities are not supported.')
  return new DOMParser({ onError: () => { throw Error('The Word document contains invalid XML.') } })
    .parseFromString(xml, 'application/xml')
}

/** Preserve formatting, sections, drawings and relationships; replacements inherit the first matched run's style. */
export async function editWord(bytes, request) {
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true })
  const entries = Object.values(zip.files)
  if (entries.length > 2000 || entries.some(entry => /vbaProject|^_xmlsignatures\//iu.test(entry.name))) {
    throw Error('Signed, macro-enabled or unusually large Word packages cannot be edited. Use an unsigned DOCX copy.')
  }
  if (!zip.file('word/document.xml')) throw Error('The source is not a Word DOCX document.')
  const parts = []
  let length = 0
  for (const entry of entries.filter(entry => /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/u.test(entry.name))) {
    const xml = await entry.async('string')
    length += xml.length
    if (length > request.maxExtractedCharacters * 4) throw Error('The Word document exceeds the decoded text limit.')
    parts.push({ name: entry.name, document: parse(xml), changed: false })
  }
  let replacements = 0
  for (const edit of request.replacements) {
    const matches = []
    for (const part of parts) {
      for (const paragraph of Array.from(part.document.getElementsByTagNameNS(W, 'p'))) {
        // Tabs, breaks, drawings and fields split editable text; text is never joined across those objects.
        const segments = []
        let segment = []
        const visit = node => {
          if (node.namespaceURI === W && node.localName === 't') { segment.push(node); return }
          if (node.namespaceURI === W && ['tab', 'br', 'cr', 'drawing', 'fldChar', 'instrText', 'del'].includes(node.localName)) {
            if (segment.length) segments.push(segment)
            segment = []
            return
          }
          for (const child of Array.from(node.childNodes)) visit(child)
        }
        visit(paragraph)
        if (segment.length) segments.push(segment)
        for (const nodes of segments) {
          const text = nodes.map(node => node.textContent).join('')
          let start = 0
          while ((start = text.indexOf(edit.find, start)) !== -1) {
            matches.push({ part, nodes, start, end: start + edit.find.length })
            start += edit.find.length
          }
        }
      }
    }
    if (matches.length !== edit.expectedCount) throw Error(`Expected ${edit.expectedCount} Word text match(es), found ${matches.length}. Read the source and use an exact, unambiguous phrase.`)
    // Reverse offsets keep matches in the same paragraph bound to the original run positions.
    for (const match of matches.reverse()) {
      let offset = 0, inserted = false
      for (const node of match.nodes) {
        const text = node.textContent, end = offset + text.length
        if (end > match.start && offset < match.end) {
          const from = Math.max(0, match.start - offset), to = Math.min(text.length, match.end - offset)
          node.textContent = text.slice(0, from) + (inserted ? '' : edit.replace) + text.slice(to)
          node.setAttributeNS(XML, 'xml:space', 'preserve')
          inserted = true
        }
        offset = end
      }
      match.part.changed = true
      replacements++
    }
  }
  for (const part of parts.filter(part => part.changed)) zip.file(part.name, new XMLSerializer().serializeToString(part.document), { createFolders: false })
  return { bytes: await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }), replacements,
    warnings: ['Replacement text inherits the first matched run’s formatting. Word may reflow longer text; review page breaks and tables.'] }
}

/** Generate a Word document whose content and styles remain editable. */
export async function cleanWord(request) {
  const children = request.blocks.map(block => {
    const children = block.text.split('\n').map((text, index) => {
      if (index === 0) return new TextRun(text)
      return new TextRun({ text, break: 1 })
    })
    if (block.kind === 'title') return new Paragraph({ heading: HeadingLevel.TITLE, children })
    if (block.kind === 'heading') return new Paragraph({ heading: HeadingLevel.HEADING_1, children })
    if (block.kind === 'bullet') return new Paragraph({ bullet: { level: 0 }, children })
    return new Paragraph({ children })
  })
  const document = new Document({ creator: 'Employment harness', title: 'Revised document',
    styles: { default: { document: { run: { font: 'Noto Sans', size: request.fontSize * 2, color: '171717' },
      paragraph: { spacing: { after: 100, line: 280 } } } }, paragraphStyles: [
      { id: 'Title', name: 'Title', basedOn: 'Normal', run: { size: 36, bold: true, color: '171717' }, paragraph: { spacing: { after: 140 } } },
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', run: { size: 24, bold: true, color: '171717' }, paragraph: { keepNext: true, spacing: { before: 160, after: 80 } } },
    ] },
    sections: [{ properties: { page: { size: { width: 12240, height: 15840 }, margin: { top: 840, bottom: 840, left: 840, right: 840 } } }, children }],
  })
  return { bytes: await Packer.toBuffer(document), replacements: 0,
    warnings: ['New single-column layout. Word may substitute Noto Sans if it is not installed; inspect the rendered pages.'] }
}

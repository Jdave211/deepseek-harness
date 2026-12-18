/** Fixed resume worker: imported source bytes, verbatim claims, measured layout and real PDF rasterization. */
import { readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, rgb } from 'pdf-lib'
import fontkit from '@pdf-lib/fontkit'
import { createCanvas, DOMMatrix, ImageData, Path2D } from '@napi-rs/canvas'

globalThis.DOMMatrix ??= DOMMatrix
globalThis.ImageData ??= ImageData
globalThis.Path2D ??= Path2D
const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
const directory = dirname(fileURLToPath(import.meta.url))
const hash = value => createHash('sha256').update(value).digest('hex')
const normalize = value => value.normalize('NFKC').replace(/\s+/gu, ' ').trim()
const identifier = value => { if (!/^[a-f0-9]{64}$/u.test(value)) throw Error('RESUME_INVALID_ID'); return value }
const stopWords = new Set('the and for with that this from your you our are will have has was were not can all any their they them into also more work role team job about who what how when where than then each such some using use required preferred experience skills ability requirements responsibilities candidate company position based including must strong excellent other related please apply support join provide within across both through should which these those responsibilities minimum qualifications years year knowledge'.split(' '))

async function document(bytes) {
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false, useSystemFonts: false,
    standardFontDataUrl: join(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))), 'standard_fonts/'),
    wasmUrl: join(dirname(fileURLToPath(import.meta.resolve('pdfjs-dist/package.json'))), 'wasm/'), enableXfa: false, verbosity: 0 })
  return { pdf: await task.promise, dispose: () => task.destroy() }
}

async function extract(bytes) {
  const { pdf, dispose } = await document(bytes)
  try {
    if (pdf.numPages > 20) throw Error('RESUME_SOURCE_PAGE_LIMIT')
    const paragraphs = []
    for (let n = 1; n <= pdf.numPages; n++) {
      const content = await (await pdf.getPage(n)).getTextContent()
      let text = '', lastY
      const flush = () => { const value = normalize(text); if (value) paragraphs.push({ id: `p${n}-${paragraphs.length}`, text: value, sourcePage: n }); text = '' }
      for (const item of content.items) {
        if (!('str' in item)) continue
        const y = item.transform[5]
        if (lastY !== undefined && Math.abs(y - lastY) > 2) flush()
        text += (text && !text.endsWith(' ') ? ' ' : '') + item.str
        lastY = y
        if (item.hasEOL) flush()
      }
      flush()
    }
    if (paragraphs.length === 0) throw Error('RESUME_OCR_REQUIRED')
    if (paragraphs.reduce((size, p) => size + p.text.length, 0) > 120000) throw Error('RESUME_SOURCE_TEXT_LIMIT')
    return { pages: pdf.numPages, paragraphs }
  } finally { await dispose() }
}

function keywords(listing, source) {
  const counts = new Map()
  for (const word of listing.toLowerCase().match(/[a-z][a-z0-9+#.-]{2,}/gu) ?? []) {
    if (!stopWords.has(word)) counts.set(word, (counts.get(word) ?? 0) + 1)
  }
  const terms = [...counts].sort((a,b) => b[1]-a[1]).slice(0,60).map(([term]) => term)
  const text = source.toLowerCase()
  return { present: terms.filter(term => text.includes(term)), absent: terms.filter(term => !text.includes(term)),
    scope: 'Literal keyword coverage only; not an assessment of qualification or hiring likelihood.' }
}

async function render(bytes, root, artifactId) {
  const { pdf, dispose } = await document(bytes)
  const previews = []
  try {
    for (let n = 1; n <= pdf.numPages; n++) {
      const page = await pdf.getPage(n)
      const viewport = page.getViewport({ scale: 1.25 })
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height))
      const context = canvas.getContext('2d')
      await page.render({ canvasContext: context, viewport, background: 'rgb(255,255,255)' }).promise
      const pixels = context.getImageData(0,0,canvas.width,canvas.height).data
      let ink = 0
      for (let i=0; i<pixels.length; i+=4) if (pixels[i]<225 || pixels[i+1]<225 || pixels[i+2]<225) ink++
      if (ink < 100) throw Error('RESUME_EMPTY_RENDERED_PAGE')
      const path = join(root, `${artifactId}-page-${n}.png`)
      await writeFile(path, canvas.toBuffer('image/png'), { mode: 0o600 })
      previews.push(path)
      canvas.width = 0; canvas.height = 0
    }
    return previews
  } finally { await dispose() }
}

async function sourceFor(request) {
  const sourceId = identifier(request.sourceId)
  const path = join(request.root, 'imports', `${sourceId}.pdf`)
  const bytes = await readFile(path)
  if (hash(bytes) !== sourceId) throw Error('RESUME_SOURCE_BYTES_CHANGED')
  return { bytes, source: await extract(bytes), sourceId }
}

function bindingOf(request) {
  const value = request.binding ?? (request.roleId !== undefined || request.jdSha256 !== undefined || request.factRevisions !== undefined
    ? { postingId: request.postingId, roleId: request.roleId, jdSha256: request.jdSha256, factRevisions: request.factRevisions }
    : undefined)
  if (value === undefined || value === null) return undefined
  const postingId = String(value.postingId ?? '').trim()
  const roleId = String(value.roleId ?? '').trim()
  if (!postingId || !roleId) throw Error('RESUME_BINDING_REQUIRED')
  const jdSha256 = identifier(value.jdSha256)
  const factRevisions = (Array.isArray(value.factRevisions) ? value.factRevisions : []).map(item => {
    const factId = String(item?.factId ?? '').trim()
    const version = Number(item?.version)
    if (!factId || !Number.isInteger(version) || version < 1) throw Error('RESUME_BINDING_REQUIRED')
    return { factId, version }
  }).sort((left, right) => left.factId.localeCompare(right.factId) || left.version - right.version)
  if (factRevisions.length === 0) throw Error('RESUME_BINDING_REQUIRED')
  return { postingId, roleId, jdSha256, factRevisions }
}

async function verify(request) {
  const artifactId = identifier(request.artifactId)
  const path = join(request.root, 'output', `${artifactId}.pdf`)
  const auditPath = `${path}.audit.json`
  const audit = JSON.parse(await readFile(auditPath,'utf8'))
  const binding = bindingOf({ binding: audit.binding })
  if (binding === undefined) throw Error('RESUME_BINDING_REQUIRED')
  if (request.binding !== undefined) {
    const expected = bindingOf({ binding: request.binding })
    if (JSON.stringify(expected) !== JSON.stringify(binding)) throw Error('RESUME_BINDING_MISMATCH')
  }
  const bytes = await readFile(path)
  if (hash(bytes) !== audit.sha256) throw Error('RESUME_OUTPUT_BYTES_CHANGED')
  const sourceBytes = await readFile(join(request.root, 'imports', `${identifier(audit.sourceId)}.pdf`))
  if (hash(sourceBytes) !== audit.sourceId) throw Error('RESUME_SOURCE_BYTES_CHANGED')
  const original = await extract(sourceBytes)
  const available = new Map(original.paragraphs.map(p => [p.id,p.text]))
  if (!audit.claims.every(claim => available.get(claim.id) === claim.text)) throw Error('RESUME_UNSUPPORTED_CLAIM')
  const output = await extract(bytes)
  const outputText = normalize(output.paragraphs.map(p=>p.text).join(' '))
  if (!audit.claims.every(claim => outputText.includes(normalize(claim.text)))) throw Error('RESUME_EXTRACTED_TEXT_MISMATCH')
  if (output.pages > request.maxPages) throw Error('RESUME_PAGE_LIMIT')
  const previews = await render(bytes, join(request.root,'output'), artifactId)
  const result = { ...audit, uploadReady: true, pages: output.pages, previews,
    qualityScope: 'Verbatim imported-source claims; exact bytes, glyph coverage, measured wrapping, extraction and rasterization checked. Review rendered pages before submission.' }
  await writeFile(auditPath,JSON.stringify(result,null,2),{mode:0o600})
  return { ...result, artifactId, artifactPath: path }
}

/** Run one fixed operation. No script text or arbitrary filesystem destination is accepted. */
export async function runResumeWorker(request) {
  if (request.op === 'verify') return await verify(request)
  if (request.op === 'preview') {
    const artifactId=identifier(request.artifactId)
    const audit=JSON.parse(await readFile(join(request.root,'output',`${artifactId}.pdf.audit.json`),'utf8'))
    const path=audit.previews[request.page-1]
    if (!path || path !== join(request.root,'output',`${artifactId}-page-${request.page}.png`)) throw Error('RESUME_PREVIEW_UNAVAILABLE')
    return { image: (await readFile(path)).toString('base64'), artifactId, page: request.page }
  }
  const { source, sourceId } = await sourceFor(request)
  const coverage=keywords(request.jobDescription,source.paragraphs.map(p=>p.text).join(' '))
  if (request.op === 'inspect') return { sourceId, pages: source.pages, totalParagraphs: source.paragraphs.length,
    paragraphs: source.paragraphs.slice(request.offset,request.offset+request.limit),
    truncated: source.paragraphs.length > request.offset+request.limit, keywordCoverage: coverage }
  if (request.op !== 'tailor') throw Error('RESUME_UNKNOWN_OPERATION')
  const binding = bindingOf(request)
  if (binding === undefined) throw Error('RESUME_BINDING_REQUIRED')
  const byId=new Map(source.paragraphs.map(p=>[p.id,p]))
  const ids=[...new Set([...source.paragraphs.slice(0,2).map(p=>p.id),...request.paragraphIds])]
  const claims=ids.map(id=>{const p=byId.get(id);if(!p)throw Error('RESUME_UNKNOWN_SOURCE_PARAGRAPH');return p})
  if (claims.length<3) throw Error('RESUME_INSUFFICIENT_CONTENT')
  const pdf=await PDFDocument.create();pdf.registerFontkit(fontkit)
  const font=await pdf.embedFont(await readFile(join(directory,'noto-sans-regular.ttf')),{subset:true})
  const supported=new Set(font.getCharacterSet())
  for(const claim of claims) for(const char of claim.text) if(!supported.has(char.codePointAt(0))) throw Error('RESUME_UNSUPPORTED_GLYPHS')
  let page=pdf.addPage([612,792]),y=750
  const margin=42,width=612-margin*2,fontSize=request.fontSize,lineHeight=fontSize*1.4
  function line(text,size=fontSize){
    if(y-lineHeight<margin){if(pdf.getPageCount()>=request.maxPages)throw Error('RESUME_PAGE_LIMIT_SELECT_LESS_CONTENT');page=pdf.addPage([612,792]);y=750}
    page.drawText(text,{x:margin,y,size,font,color:rgb(0,0,0)});y-=lineHeight
  }
  for(let c=0;c<claims.length;c++){
    let text='';const size=c===0?14:fontSize
    for(const word of claims[c].text.split(' ')){
      if(font.widthOfTextAtSize(word,size)>width)throw Error('RESUME_UNBREAKABLE_TEXT')
      const next=text?`${text} ${word}`:word
      if(font.widthOfTextAtSize(next,size)>width){line(text,size);text=word}else text=next
    }
    if(text)line(text,size);y-=c<2?4:6
  }
  pdf.setTitle('Resume');pdf.setSubject(`Job listing SHA-256: ${hash(request.jobDescription)}`)
  const artifactId=hash(JSON.stringify({sourceId,listing:hash(request.jobDescription),ids,fontSize,maxPages:request.maxPages,binding,version:2}))
  const root=join(request.root,'output');await mkdir(root,{recursive:true,mode:0o700})
  const path=join(root,`${artifactId}.pdf`);const bytes=await pdf.save()
  let existing=false;try{await access(path);existing=true}catch(error){if(error.code!=='ENOENT')throw error}
  if(existing)return await verify({...request,artifactId})
  await writeFile(path,bytes,{mode:0o600,flag:'wx'})
  const audit={version:2,sourceId,listingSha256:hash(request.jobDescription),binding,claims,sha256:hash(bytes),uploadReady:false,keywordCoverage:coverage,
    format:'New single-column PDF. Original imported source remains intact. No new candidate claims were authored.'}
  await writeFile(`${path}.audit.json`,JSON.stringify(audit,null,2),{mode:0o600})
  return await verify({...request,artifactId})
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let input=''
  for await(const chunk of process.stdin){input+=chunk;if(input.length>200000)throw Error('RESUME_REQUEST_LIMIT')}
  try {const value=await runResumeWorker(JSON.parse(input));process.stdout.write(JSON.stringify(value))}
  catch(error){process.stdout.write(JSON.stringify({error:typeof error?.message==='string'&&/^RESUME_[A-Z_]+$/u.test(error.message)?error.message:'RESUME_PROCESSING_FAILED'}));process.exitCode=1}
}

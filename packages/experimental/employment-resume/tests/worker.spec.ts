/** Real PDF extraction, measured generation, rasterization and immutable-byte failure checks. */
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { PDFDocument, StandardFonts } from 'pdf-lib'
import { expect, it, onTestFinished } from 'vitest'
import { z } from 'zod'

const resultSchema = z.object({ artifactId: z.string(), artifactPath: z.string(), sha256: z.string(), uploadReady: z.literal(true),
  pages: z.number(), previews: z.array(z.string()), claims: z.array(z.object({ id: z.string(), text: z.string() })),
  binding: z.object({ postingId: z.string(), roleId: z.string(), jdSha256: z.string(),
    factRevisions: z.array(z.object({ factId: z.string(), version: z.number() })) }) })
const description = 'Data engineer: SQL, Python, PostgreSQL and reliable reporting pipelines.'
const lines = ['Jordan Example', 'jordan@example.test | Regina, Saskatchewan', 'Experience',
  'Built Python pipelines processing 10,000 records each day.', 'Created SQL models and reconciled daily reports.',
  'Improved automated data checks and documented operational handoffs.', 'Skills: Python, SQL, PostgreSQL, Git.', 'Education: BSc Computer Science.']

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'employment-resume-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  mkdirSync(join(root, 'imports'))
  const pdf = await PDFDocument.create(), font = await pdf.embedFont(StandardFonts.Helvetica), page = pdf.addPage([612, 792])
  for (const [index, text] of lines.entries()) page.drawText(text, { x: 42, y: 750 - index * 30, font, size: 11 })
  const bytes = await pdf.save(), sourceId = createHash('sha256').update(bytes).digest('hex')
  writeFileSync(join(root, 'imports', `${sourceId}.pdf`), bytes)
  const binding = { postingId: 'posting-fixture', roleId: 'role-fixture',
    jdSha256: createHash('sha256').update(description).digest('hex'),
    factRevisions: [{ factId: 'fact-fixture', version: 1 }] }
  const run = (request: object) => {
    const child = spawnSync(process.execPath, [fileURLToPath(new URL('../assets/worker.mjs', import.meta.url))], {
      cwd: root, input: JSON.stringify({ root, sourceId, jobDescription: description, fontSize: 10.5, maxPages: 2, binding, ...request }),
      encoding: 'utf8', maxBuffer: 2_000_000, timeout: 30_000,
    })
    if (child.error !== undefined) throw child.error
    if (child.stdout === '') throw new Error(child.stderr || `Resume worker exited ${child.status}`)
    return { status: child.status, value: z.record(z.string(), z.json()).parse(JSON.parse(child.stdout)) }
  }
  const inspected = z.object({ paragraphs: z.array(z.object({ id: z.string(), text: z.string() })) }).parse(run({ op: 'inspect', offset: 0, limit: 60 }).value)
  return { root, sourceId, run, inspected, binding }
}

it('creates a separate listing-bound PDF using only source claims, renders every page and reuses its immutable bytes', async () => {
  const f = await fixture()
  expect(f.inspected.paragraphs.map(p => p.text)).toEqual(lines)
  const ids = f.inspected.paragraphs.map(p => p.id)
  const generated = f.run({ op: 'tailor', paragraphIds: [ids[2]!, ids[4]!, ids[3]!, ids[5]!, ids[6]!, ids[7]!] })
  expect(generated.status, JSON.stringify(generated.value)).toBe(0)
  const result = resultSchema.parse(generated.value)
  expect(result.binding).toEqual(f.binding)
  expect(result.pages).toBe(1)
  expect(result.previews).toHaveLength(1)
  expect(readFileSync(result.previews[0]!).subarray(1, 4).toString()).toBe('PNG')
  expect(result.claims.every(claim => lines.includes(claim.text))).toBe(true)
  const bytes = readFileSync(result.artifactPath)
  expect(createHash('sha256').update(bytes).digest('hex')).toBe(result.sha256)
  const repeated = resultSchema.parse(f.run({ op: 'tailor', paragraphIds: [ids[2]!, ids[4]!, ids[3]!, ids[5]!, ids[6]!, ids[7]!] }).value)
  expect(repeated.sha256).toBe(result.sha256)
  const proof = join(fileURLToPath(new URL('../../../../.ui-review/employment/verification', import.meta.url)), 'resume')
  mkdirSync(proof, { recursive: true })
  writeFileSync(join(proof, 'synthetic-resume.pdf'), bytes)
  writeFileSync(join(proof, 'synthetic-resume.png'), readFileSync(result.previews[0]!))
  writeFileSync(join(proof, 'audit.json'), JSON.stringify({ ...result, fixture: 'Synthetic candidate; no real candidate data or application.' }, null, 2))
}, 30_000)

it('requires a binding manifest and refuses to verify an artifact against a different role or JD', async () => {
  const f = await fixture()
  const ids = f.inspected.paragraphs.map(p => p.id)
  expect(f.run({ op: 'tailor', paragraphIds: ids, binding: undefined }).value.error).toBe('RESUME_BINDING_REQUIRED')
  const result = resultSchema.parse(f.run({ op: 'tailor', paragraphIds: ids }).value)
  expect(f.run({ op: 'verify', artifactId: result.artifactId,
    binding: { ...f.binding, jdSha256: 'c'.repeat(64) } }).value.error).toBe('RESUME_BINDING_MISMATCH')
  expect(f.run({ op: 'verify', artifactId: result.artifactId }).value.uploadReady).toBe(true)
}, 30_000)

it('rejects invented paragraph IDs and altered generated bytes instead of marking them upload-ready', async () => {
  const f = await fixture()
  expect(f.run({ op: 'tailor', paragraphIds: ['invented-achievement'] }).value.error).toBe('RESUME_UNKNOWN_SOURCE_PARAGRAPH')
  const result = resultSchema.parse(f.run({ op: 'tailor', paragraphIds: f.inspected.paragraphs.map(p => p.id) }).value)
  writeFileSync(result.artifactPath, Buffer.concat([readFileSync(result.artifactPath), Buffer.from('changed')]))
  expect(f.run({ op: 'verify', artifactId: result.artifactId }).value.error).toBe('RESUME_OUTPUT_BYTES_CHANGED')
}, 30_000)

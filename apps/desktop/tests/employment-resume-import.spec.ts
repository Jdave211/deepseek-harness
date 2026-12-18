/** Model PDF staging stores only source bytes and never grants account or browser authority. */
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { DesktopEmploymentApply } from '../src/employment-apply.ts'

vi.mock('electron', () => ({ safeStorage: { isEncryptionAvailable: () => true,
  encryptString: (value: string) => Buffer.from(value), decryptString: (bytes: Buffer) => bytes.toString('utf8'),
} }))

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'resume-import-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const broker = new DesktopEmploymentApply({ guests: () => [], open: () => {}, storagePath: join(root, 'vault.json'),
    artifactRoot: join(root, 'resumes'), profilePatch: join(root, 'profile.patch.yml') })
  return { broker, root }
}

it('stages the exact PDF supplied by the read-authorized tool and returns its source identifier', async () => {
  const { broker, root } = fixture()
  const bytes = Buffer.from('%PDF-1.7\nSynthetic import fixture\n%%EOF')
  const hash = createHash('sha256').update(bytes).digest('hex')
  const result = await broker.agent({ op: 'import-resume', name: 'Resume.pdf', bytes: Array.from(bytes) }, new AbortController().signal)
  expect(result).toEqual({ id: hash, name: 'Resume.pdf', sha256: hash })
  expect(JSON.stringify(result)).not.toContain('Synthetic import fixture')
  expect(readFileSync(join(root, 'resumes', 'imports', `${hash}.pdf`))).toEqual(bytes)
  expect(broker.user({ op: 'state' })).toMatchObject({ secrets: [], actions: [] })
})

it('refuses non-PDF bytes and keeps credential writes outside the agent protocol', async () => {
  const { broker } = fixture()
  await expect(broker.agent({ op: 'import-resume', name: 'Resume.pdf', bytes: Array.from(Buffer.from('plain text')) },
    new AbortController().signal)).rejects.toThrow('APPLY_PDF_REQUIRED')
  await expect(broker.agent({ op: 'put-secret', label: 'x', origin: 'https://example.test', kind: 'password', value: 'secret' },
    new AbortController().signal)).rejects.toThrow()
})

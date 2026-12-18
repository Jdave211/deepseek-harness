/** Phase 2 fault gate: Main queue, persisted journal, cancellation and revocation races. */
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomBytes, createCipheriv, createDecipheriv, createHash } from 'node:crypto'
import { Context } from '@deepseek-ai/cordis'
import { ApplyCore } from '@deepseek-ai/dsh-employment-apply/src/apply-core.ts'
import { applyDomain } from '@deepseek-ai/dsh-employment-apply/src/domain.ts'
import { DomainFacility } from '@deepseek-ai/dsh-storage-domain'
import { expect, it, onTestFinished, vi } from 'vitest'
import { MemoryMediaPool, MemoryStorageBackend } from '../../../packages/storage/storage-domain/tests/helpers/memory-backend.ts'
import { DesktopEmploymentApply } from '../src/employment-apply.ts'
import { EmploymentVault } from '../src/employment-vault.ts'

vi.mock('electron', () => {
  const key = randomBytes(32)
  return { safeStorage: {
    isEncryptionAvailable: () => true,
    encryptString(value: string) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
      return Buffer.concat([iv, cipher.getAuthTag(), cipher.update(value, 'utf8'), cipher.final()])
    },
    decryptString(bytes: Buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
      decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    },
  } }
})

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'employment-phase2-gate-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const origin = 'https://jobs.example.test'
  const effects = { clicks: 0, setFiles: 0, mouseClicks: 0, parsedReads: 0, parsedDelay: 0, parsedText: '', pageText: '', receiptText: '', parsed: { name: 'resume.pdf', size: 0, type: 'application/pdf' } }
  let gate: Promise<void> | undefined
  const guest = {
    getURL: () => `${origin}/apply`,
    getTitle: () => 'Phase 2 fixture',
    loadURL: async () => {},
    isDestroyed: () => false,
    close: () => {},
    executeJavaScript: async (source: string) => {
      if (gate !== undefined && source.includes('.click()')) await gate
      if (source.includes('submission-receipt')) return effects.receiptText === '' ? null : { text: effects.receiptText }
      if (source.includes('document.body.innerText.slice(0,20000)')) {
        return { url: `${origin}/thanks`, title: 'Submitted', text: effects.pageText }
      }
      if (source.includes('parsed-fields')) {
        effects.parsedReads += 1
        return effects.parsedReads <= effects.parsedDelay ? null : { text: effects.parsedText }
      }
      if (source.includes('f.size')) return effects.parsed
      if (source.includes('.click()')) effects.clicks += 1
      return true
    },
    debugger: {
      isAttached: () => false, attach: () => {}, detach: () => {},
      sendCommand: async (method: string, params?: unknown) => {
        if (method === 'DOM.getDocument') return { root: { nodeId: 1 } }
        if (method === 'DOM.querySelector') return { nodeId: 1 }
        if (method === 'DOM.setFileInputFiles') effects.setFiles += 1
        if (method === 'Input.dispatchMouseEvent' && params !== undefined) effects.mouseClicks += 1
        return {}
      },
    },
  }
  const host = {
    guests: () => [{ lease: 'tab-1', guest }],
    open: () => {},
    storagePath: join(root, 'vault.json'),
    artifactRoot: join(root, 'resumes'),
    profilePatch: join(root, 'profile.patch.yml'),
  }
  const broker = new DesktopEmploymentApply(host)
  const call = async (request: object) => await broker.agent(request, new AbortController().signal)
  const click = (operationId: string, actionId: string) => call({
    op: 'click', lease: 'tab-1', selector: 'button[type=submit]', purpose: 'apply', operationId, actionId,
  })
  const hold = (): { release: () => void } => {
    const pending: PromiseWithResolvers<void> = Promise.withResolvers()
    gate = pending.promise
    return { release: () => { gate = undefined; pending.resolve() } }
  }
  return { root, origin, effects, broker, call, click, hold, guest, host }
}

it('refuses a delayed request after recovery cancels the undispatched action ID', async () => {
  const f = await fixture()
  expect(await f.call({ op: 'reconcile', actionId: 'delayed-action' })).toEqual({ actionId: 'delayed-action', state: 'cancelled' })
  await expect(f.click('late-operation', 'delayed-action')).rejects.toThrow('APPLY_ACTION_CANCELLED')
  expect(f.effects.clicks).toBe(0)
  expect(await f.call({ op: 'reconcile', actionId: 'delayed-action' })).toEqual({ actionId: 'delayed-action', state: 'cancelled' })
})

it('keeps an admitted dispatch uncertain when cancellation arrives during execution', async () => {
  const f = await fixture()
  const held = f.hold()
  const running = f.click('inflight', 'inflight-action')
  // Let the queued operation reserve and mark dispatch admitted before recovery runs.
  await new Promise(resolve => setTimeout(resolve, 20))
  expect(await f.call({ op: 'reconcile', actionId: 'inflight-action' }))
    .toEqual({ actionId: 'inflight-action', state: 'dispatched' })
  held.release()
  await expect(running).resolves.toMatchObject({ actionId: 'inflight-action', state: 'dispatched' })
  expect(f.effects.clicks).toBe(1)
  expect(await f.call({ op: 'reconcile', actionId: 'inflight-action' })).toEqual({ actionId: 'inflight-action', state: 'dispatched' })
  await expect(f.click('inflight-retry', 'inflight-action')).rejects.toThrow('RECONCILE_REQUIRED')
  expect(f.effects.clicks).toBe(1)
})

it('persists uncertainty across a vault restart and never submits twice', async () => {
  const f = await fixture()
  await f.click('accepted', 'accepted-action')
  expect(f.effects.clicks).toBe(1)
  const reopened = new DesktopEmploymentApply(f.host)
  expect(await reopened.agent({ op: 'reconcile', actionId: 'accepted-action' }, new AbortController().signal))
    .toEqual({ actionId: 'accepted-action', state: 'dispatched' })
  await expect(reopened.agent({
    op: 'click', lease: 'tab-1', selector: 'button[type=submit]', purpose: 'apply', operationId: 'accepted-retry', actionId: 'accepted-action',
  }, new AbortController().signal)).rejects.toThrow('RECONCILE_REQUIRED')
  expect(f.effects.clicks).toBe(1)
})

it('admits only one of two workers racing the same action ID', async () => {
  const f = await fixture()
  const results = await Promise.allSettled([
    f.click('worker-a', 'shared-action'),
    f.click('worker-b', 'shared-action'),
  ])
  expect(results.filter(result => result.status === 'fulfilled')).toHaveLength(1)
  expect(results.filter(result => result.status === 'rejected')).toHaveLength(1)
  expect(f.effects.clicks).toBe(1)
})

it('dispatches viewport coordinate clicks for visual challenge interaction', async () => {
  const f = await fixture()
  expect(await f.call({ op: 'browser-click-at', targetId: 'tab-1', x: 120, y: 80 }))
    .toEqual({ clicked: true, x: 120, y: 80, targetId: 'tab-1', mode: 'pointer' })
  expect(f.effects.mouseClicks).toBe(3)
})

it('serializes queued actions on the same tab', async () => {
  const f = await fixture()
  const held = f.hold()
  const first = f.click('queued-a', 'queued-action-a')
  const second = f.click('queued-b', 'queued-action-b')
  await new Promise(resolve => setTimeout(resolve, 10))
  held.release()
  await expect(first).resolves.toMatchObject({ state: 'dispatched' })
  await expect(second).resolves.toMatchObject({ state: 'dispatched' })
  expect(f.effects.clicks).toBe(2)
})


it('allows form fills without prior grants and keeps the saved draft', async () => {
  const f = await fixture()
  const ctx = new Context()
  ctx.provide('storage', { backend: { get: () => new MemoryStorageBackend(new MemoryMediaPool()) } })
  const facility = new DomainFacility(ctx, { backend: 'memory' })
  const domain = await facility.open(applyDomain)
  onTestFinished(async () => {
    await domain.close()
    await facility.closeAll()
    await ctx.fiber.dispose()
  })
  const core = new ApplyCore(domain)
  const jdSha256 = 'a'.repeat(64)
  const posting = await core.savePosting({
    company: 'Acme', role: 'Engineer', origin: f.origin, url: `${f.origin}/1`, requisition: 'R-1',
    jd: { url: `${f.origin}/jd/1`, sha256: jdSha256 },
  })
  const draft = await core.saveDraft({
    postingId: posting.posting.id, origin: f.origin, url: `${f.origin}/apply`, jdSha256,
    fields: [{ selector: 'input[name=email]', name: 'email', type: 'email', valueSha256: 'c'.repeat(64) }],
  })
  await f.call({ op: 'fill', lease: 'tab-1', selector: 'input[name=email]', value: 'candidate@example.test', purpose: 'apply' })
  await f.call({ op: 'fill', lease: 'tab-1', selector: 'input[name=email]', value: 'other@example.test', purpose: 'apply' })
  expect(core.getDraft(draft.id)).toMatchObject({ formRevision: 1, status: 'draft', fieldsSha256: draft.fieldsSha256 })
  expect(core.resumeDraft(draft.id, { formRevision: 1, jdSha256 }).fieldsSha256).toBe(draft.fieldsSha256)
})

it('rolls back the journal when a journal write fails', () => {
  const root = mkdtempSync(join(tmpdir(), 'employment-phase2-journal-fail-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const dir = join(root, 'vault')
  const path = join(dir, 'journal.json')
  const vault = new EmploymentVault(path, { seal: value => value, open: value => value })
  mkdirSync(dir, { recursive: true })
  const saved = `${dir}-saved`
  renameSync(dir, saved)
  writeFileSync(dir, 'not a directory')
  expect(() => vault.reserve('https://jobs.example.test', 'apply', 'operation', 'host-action')).toThrow('PERSISTENCE_FAILED')
  expect(vault.state().actions).toEqual([])
  rmSync(dir, { force: true })
  renameSync(saved, dir)
})


it('requires the resume binding and reports the portal-parsed upload fields', async () => {
  const f = await fixture()
  mkdirSync(f.host.artifactRoot, { recursive: true, mode: 0o700 })
  const bytes = Buffer.from('%PDF-1.4 fixture')
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const artifactPath = join(f.host.artifactRoot, 'resume.pdf')
  writeFileSync(artifactPath, bytes)
  const jdSha256 = 'a'.repeat(64)
  writeFileSync(`${artifactPath}.audit.json`, JSON.stringify({ sha256, uploadReady: true,
    binding: { postingId: 'posting-1', roleId: 'role-1', jdSha256, factRevisions: [{ factId: 'fact-1', version: 1 }] } }))
  f.effects.parsed = { name: 'resume.pdf', size: bytes.length, type: 'application/pdf' }
  f.effects.parsedDelay = 2
  f.effects.parsedText = 'Jordan Example  jordan@example.test'
  const factRevisions = [{ factId: 'fact-1', version: 1 }]
  const uploaded = await f.call({
    op: 'upload', lease: 'tab-1', selector: 'input[type=file]', artifactPath, sha256,
    purpose: 'apply', postingId: 'posting-1', roleId: 'role-1', jdSha256, parsedSelector: '#parsed', factRevisions,
  }) as { parsed: object; parsedFields: string; parsedFieldsSha256: string; binding: object }
  expect(uploaded).toMatchObject({
    uploaded: true, parsed: f.effects.parsed, parsedFields: 'Jordan Example jordan@example.test',
    binding: { postingId: 'posting-1', roleId: 'role-1', jdSha256 },
  })
  const expectedHash = createHash('sha256').update('Jordan Example jordan@example.test').digest('hex')
  expect(uploaded.parsedFieldsSha256).toBe(expectedHash)
  expect(f.effects.parsedReads).toBeGreaterThanOrEqual(3)

  f.effects.parsedText = 'Wrong Candidate  wrong@example.test'
  const incorrect = await f.call({
    op: 'upload', lease: 'tab-1', selector: 'input[type=file]', artifactPath, sha256,
    purpose: 'apply', postingId: 'posting-1', roleId: 'role-1', jdSha256, parsedSelector: '#parsed', factRevisions,
  }) as { parsedFields: string; parsedFieldsSha256: string }
  expect(incorrect.parsedFields).toBe('Wrong Candidate wrong@example.test')
  expect(incorrect.parsedFieldsSha256).not.toBe(expectedHash)
  const noPreview = await f.call({
    op: 'upload', lease: 'tab-1', selector: 'input[type=file]', artifactPath, sha256,
    purpose: 'apply', postingId: 'posting-1', roleId: 'role-1', jdSha256, factRevisions,
  }) as { parsedFields: string }
  expect(noPreview.parsedFields).toBe('Portal did not render parsed resume fields.')
  await expect(f.call({
    op: 'upload', lease: 'tab-1', selector: 'input[type=file]', artifactPath, sha256,
    purpose: 'apply', postingId: 'posting-1', roleId: 'role-1', jdSha256: 'b'.repeat(64), parsedSelector: '#parsed', factRevisions,
  })).rejects.toThrow('APPLY_RESUME_BINDING_MISMATCH')
  await expect(f.call({
    op: 'upload', lease: 'tab-1', selector: 'input[type=file]', artifactPath, sha256,
    purpose: 'apply', postingId: 'posting-1', roleId: 'role-1', jdSha256, parsedSelector: '#parsed', factRevisions: [{ factId: 'fact-1', version: 2 }],
  })).rejects.toThrow('APPLY_RESUME_BINDING_MISMATCH')
  expect(f.effects.setFiles).toBe(3)
})


it('captures the final page and receipt text after a submission click', async () => {
  const f = await fixture()
  f.effects.pageText = 'Thank you. Your application was submitted.'
  f.effects.receiptText = 'Application submitted'
  const result = await f.call({
    op: 'click', lease: 'tab-1', selector: 'button[type=submit]', purpose: 'apply',
    operationId: 'submit-once', actionId: 'submit-action', captureEvidence: true, receiptSelector: '#receipt',
  }) as { state: string; evidence: { receiptText?: string; text: string; textSha256: string } }
  expect(result.state).toBe('dispatched')
  expect(result.evidence).toMatchObject({ receiptText: 'Application submitted', text: 'Thank you. Your application was submitted.' })
  expect(result.evidence.textSha256).toBe(createHash('sha256').update(result.evidence.text).digest('hex'))
  const observed = await f.call({ op: 'evidence', lease: 'tab-1', receiptSelector: '#receipt' }) as { receiptText?: string }
  expect(observed.receiptText).toBe('Application submitted')

  const automatic = await f.call({
    op: 'click', lease: 'tab-1', selector: 'button[type=submit]', purpose: 'apply',
    operationId: 'submit-auto', actionId: 'submit-action-auto', captureEvidence: true,
  }) as { evidence: { receiptText?: string } }
  expect(automatic.evidence.receiptText).toBe('Application submitted')

  f.effects.receiptText = ''
  const pending = await f.call({
    op: 'click', lease: 'tab-1', selector: 'button[type=submit]', purpose: 'apply',
    operationId: 'submit-two', actionId: 'submit-action-two', captureEvidence: true, receiptSelector: '#receipt',
  }) as { evidence: { receiptText?: string } }
  expect(pending.evidence.receiptText).toBeUndefined()
}, 15_000)

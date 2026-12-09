/** A real browser and loopback ATS: hidden credentials, autonomous challenge flow, signup and application receipt. */
import { createServer } from 'node:http'
import { createHash, createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { mkdtempSync, rmSync, readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { expect, it, onTestFinished, vi } from 'vitest'
import { chromium } from 'playwright'
import { z } from 'zod'
import { DesktopEmploymentApply } from '../src/employment-apply.ts'
import type { ApplyBrowserGuest } from '../src/employment-apply.ts'

const solver = vi.hoisted(() => ({ solve: vi.fn(async () => ({ token: 'fixture-approved-challenge' })) }))
vi.mock('../src/employment-captcha.ts', () => ({ solveEmploymentCaptcha: solver.solve }))
vi.mock('electron', () => {
  const key = randomBytes(32)
  return { safeStorage: { isEncryptionAvailable: () => true,
    encryptString(value: string) {
      const iv = randomBytes(12), cipher = createCipheriv('aes-256-gcm', key, iv)
      const bytes = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
      return Buffer.concat([iv, cipher.getAuthTag(), bytes])
    },
    decryptString(bytes: Buffer) {
      const decipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12)); decipher.setAuthTag(bytes.subarray(12, 28))
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8')
    },
  } }
})

async function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'employment-browser-'))
  onTestFinished(() => { rmSync(root, { recursive: true, force: true }) })
  const submitted: { accounts: number; applications: number; passwordHash?: string; roleId?: string } = { accounts: 0, applications: 0 }
  const server = createServer((request, response) => {
    void (async () => {
      if (request.method === 'POST') {
        let body = ''; for await (const chunk of request) body += String(chunk)
        const data = z.object({ password: z.string().optional(), challenge: z.string().optional(), role: z.string().optional() })
          .parse(JSON.parse(body))
        if (request.url === '/account') {
          if (data.challenge !== 'fixture-approved-challenge' || !data.password) { response.writeHead(400).end('Challenge required'); return }
          submitted.accounts++; submitted.passwordHash = createHash('sha256').update(data.password).digest('hex')
          response.end('Account created')
        } else if (request.url === '/login') {
          if (createHash('sha256').update(data.password ?? '').digest('hex') !== submitted.passwordHash) { response.writeHead(403).end('Invalid login'); return }
          response.setHeader('Set-Cookie', 'fixture-session=ready; HttpOnly; SameSite=Strict'); response.end('Logged in')
        } else if (request.url === '/application') {
          if (!request.headers.cookie?.includes('fixture-session=ready') || data.role !== '48584') { response.writeHead(400).end('Wrong account or requisition'); return }
          submitted.applications++; submitted.roleId = data.role; response.end('Application received: fixture-receipt-48584')
        } else response.writeHead(404).end()
        return
      }
      const signup = request.url === '/signup', login = request.url === '/login'
      const endpoint = signup ? '/account' : login ? '/login' : '/application'
      response.setHeader('Content-Type', 'text/html')
      response.end(`<!doctype html><title>Controlled ATS fixture</title><form id="form">
        <input name="email" aria-label="Email" required type="email">
        ${signup || login ? '<input name="password" type="password" aria-label="Password" required>' : '<input name="role" value="48584" readonly>'}
        <textarea name="g-recaptcha-response" hidden></textarea>
        <button name="submit" type="submit">${signup ? 'Create account' : login ? 'Log in' : 'Apply'}</button></form><p id="receipt"></p>
        <script>document.querySelector('form').addEventListener('submit',async e=>{e.preventDefault();const f=new FormData(e.target);
        const r=await fetch(${JSON.stringify(endpoint)},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password:f.get('password')||undefined,challenge:f.get('g-recaptcha-response')||undefined,role:f.get('role')||undefined})});document.querySelector('#receipt').textContent=await r.text()})</script>`)
    })().catch(() => { response.writeHead(500).end('Fixture failed') })
  })
  await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve) })
  const address = server.address(); if (address === null || typeof address === 'string') throw new Error('Missing fixture address')
  const origin = `http://127.0.0.1:${address.port}`
  onTestFinished(async () => {
    server.closeAllConnections()
    await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
  })
  const browser = await chromium.launch({ headless: true,
    ...process.env.DSH_EMPLOYMENT_BROWSER_CHANNEL === undefined ? {} : { channel: process.env.DSH_EMPLOYMENT_BROWSER_CHANNEL },
  })
  const page = await browser.newPage()
  onTestFinished(async () => {
    await browser.close(); server.closeAllConnections(); await new Promise<void>((resolve) => { server.close(() => { resolve() }) })
    rmSync(root, { recursive: true, force: true })
  })
  const guest: ApplyBrowserGuest = { getURL: () => page.url(), getTitle: () => 'Controlled ATS fixture', isDestroyed: () => page.isClosed(),
    executeJavaScript: async source => await page.evaluate(source), close: () => { void page.close() },
    debugger: { isAttached: () => false, attach: () => {}, detach: () => {}, sendCommand: async () => { throw new Error('Upload not used in this fixture') } },
  }
  const host = { guests: () => [{ lease: 'fixture-tab', guest }], open: () => {}, storagePath: join(root, 'vault.json'),
    artifactRoot: join(root, 'resumes'), profilePatch: join(root, 'profile.patch.yml') }
  const broker = new DesktopEmploymentApply(host)
  const transcript: unknown[] = []
  const call = async (request: object) => {
    const response = await broker.agent(request, new AbortController().signal); transcript.push({ request, response }); return response
  }
  const field = async (name: string): Promise<string> => {
    const snapshot = z.object({ controls: z.array(z.object({ name: z.string().nullable(), selector: z.string() })) })
      .parse(await call({ op: 'snapshot', lease: 'fixture-tab' }))
    const result = snapshot.controls.find(control => control.name === name)
    if (result === undefined) throw new Error('Missing fixture field')
    return result.selector
  }
  return { broker, root, submitted, page, origin, transcript, call, field }
}

it('creates an account, solves a challenge, logs in and applies within one standing grant without asking per step', async () => {
  solver.solve.mockClear()
  const f = await fixture()
  f.broker.user({ op: 'grant', origin: f.origin, actions: ['create_account', 'apply', 'captcha'], hours: 1, maxActions: 10, maxCaptchaAttempts: 1 })
  const key = z.object({ secrets: z.array(z.object({ id: z.string(), kind: z.string() })) }).parse(f.broker.user({
    op: 'put-secret', label: 'Fixture solver', origin: 'https://api.2captcha.com', kind: 'captcha-key', value: 'fixture-solver-key-never-returned',
  })).secrets.find(secret => secret.kind === 'captcha-key')!
  const password = z.object({ id: z.string() }).parse(await f.call({ op: 'generate-password', origin: f.origin, label: 'Fixture account' }))
  await f.page.goto(f.origin + '/signup')
  await f.call({ op: 'fill', lease: 'fixture-tab', selector: await f.field('email'), value: 'candidate@example.test', purpose: 'create_account' })
  await f.call({ op: 'fill-password', lease: 'fixture-tab', selector: await f.field('password'), secretRef: password.id, purpose: 'create_account' })
  await f.call({ op: 'captcha', lease: 'fixture-tab', kind: 'recaptcha-v2', siteKey: 'fixture-site-key', keyRef: key.id, operationId: 'fixture-challenge-one' })
  const signup = { op: 'click', lease: 'fixture-tab', selector: await f.field('submit'), purpose: 'create_account', operationId: 'fixture-account-create' }
  await f.call(signup)
  await expect.poll(async () => await f.page.locator('#receipt').textContent()).toBe('Account created')
  await expect(f.call(signup)).rejects.toThrow('RECONCILE_REQUIRED')
  await f.page.goto(f.origin + '/login')
  await f.call({ op: 'fill', lease: 'fixture-tab', selector: await f.field('email'), value: 'candidate@example.test', purpose: 'apply' })
  await f.call({ op: 'fill-password', lease: 'fixture-tab', selector: await f.field('password'), secretRef: password.id, purpose: 'apply' })
  await f.call({ op: 'click', lease: 'fixture-tab', selector: await f.field('submit'), purpose: 'apply', operationId: 'fixture-login' })
  await expect.poll(async () => await f.page.locator('#receipt').textContent()).toBe('Logged in')
  await f.page.goto(f.origin + '/apply?requisition=48584')
  await f.call({ op: 'fill', lease: 'fixture-tab', selector: await f.field('email'), value: 'candidate@example.test', purpose: 'apply' })
  await f.call({ op: 'click', lease: 'fixture-tab', selector: await f.field('submit'), purpose: 'apply', operationId: 'fixture-role-48584-submit' })
  await expect.poll(async () => await f.page.locator('#receipt').textContent()).toBe('Application received: fixture-receipt-48584')
  expect(f.submitted).toMatchObject({ accounts: 1, applications: 1, roleId: '48584' })
  expect(solver.solve).toHaveBeenCalledTimes(1)
  expect(JSON.stringify(f.transcript)).not.toContain('fixture-solver-key-never-returned')
  const proof = join(process.cwd(), '.ui-review', 'employment', 'verification')
  mkdirSync(proof, { recursive: true })
  writeFileSync(join(proof, 'apply-flow.json'), JSON.stringify({ fixture: 'Loopback ATS; CAPTCHA provider stub; no external accounts or submissions.',
    result: f.submitted, transcript: f.transcript }, null, 2))
}, 30_000)

it('never returns an existing password, including quotes, revealed fields or visible page echoes; rejects authority escalation', async () => {
  const f = await fixture()
  const secret = 'Hidden"Password\\2026!'
  const grantState = z.object({ grants: z.array(z.object({ id: z.string() })) }).parse(f.broker.user({ op: 'grant', origin: f.origin,
    actions: ['apply'], hours: 1, maxActions: 10, maxCaptchaAttempts: 0 }))
  const state = z.object({ secrets: z.array(z.object({ id: z.string() })) }).parse(f.broker.user({ op: 'put-secret', origin: f.origin,
    label: 'Existing account', kind: 'password', value: secret }))
  await f.page.goto(f.origin + '/login')
  await f.call({ op: 'fill-password', lease: 'fixture-tab', selector: await f.field('password'), secretRef: state.secrets[0]!.id, purpose: 'apply' })
  expect(await f.page.locator('[name=password]').evaluate((element, expected) => (element as HTMLInputElement).value === expected, secret)).toBe(true)
  await f.page.evaluate(() => { const input = document.querySelector<HTMLInputElement>('[name=password]')!; input.type = 'text'
    const echo = document.createElement('p'); echo.textContent = input.value; document.body.append(echo) })
  const snapshot = await f.call({ op: 'snapshot', lease: 'fixture-tab' })
  expect(JSON.stringify(snapshot)).not.toContain(secret)
  expect(readFileSync(join(f.root, 'vault.json'), 'utf8')).not.toContain(secret)
  await expect(f.call({ op: 'grant', origin: f.origin, actions: ['apply'] })).rejects.toThrow()
  await expect(f.call({ op: 'put-secret', value: secret })).rejects.toThrow()
  f.broker.user({ op: 'revoke', id: grantState.grants[0]!.id })
  await expect(f.call({ op: 'snapshot', lease: 'fixture-tab' })).rejects.toThrow('GRANT_REQUIRED')
}, 30_000)

/** Interview entry and resumed sessions retain the Meet pre-join layout. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { SESSION_FORMAT_VERSION } from '@deepseek-ai/dsh-session'
import { expect, it, onTestFinished } from 'vitest'
import { launchWebScaffold, seedSession } from './scaffold.ts'

it('shows the Meet room for a resumed interview session before capture starts', async () => {
  const scaffold = await launchWebScaffold({ developerTools: false,
    profile: { packages: [
      { dir: fileURLToPath(new URL('../../../packages/bundle/employment', import.meta.url)), enabled: true },
      { dir: fileURLToPath(new URL('../../../packages/experimental/employment-interview', import.meta.url)), enabled: true },
    ] },
    extraOverlayPath: fileURLToPath(new URL('./pin-browse-picker.overlay.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const fixture = [
    { type: 'session', version: SESSION_FORMAT_VERSION, id: '{{session:1}}', createdAt: 0,
      cwd: '{{cwd}}', isSeeded: false, delegationDepth: 0, agentPreset: 'interviewing' },
    { type: 'agent-preset/selected', data: { agentPreset: 'interviewing' } },
    { type: 'turn/start', data: { turn: 1 } },
    { type: 'user/message', data: createUserMessage({ content: [{ type: 'text', text: 'Prepare for this interview.' }], source: { kind: 'user' } }), surfaceOp: 'append' },
    { type: 'turn/end', data: { turn: 1, reason: { kind: 'completed' } } },
  ].map(event => JSON.stringify(event)).join('\n') + '\n'
  const seeded = await seedSession(scaffold, fixture, 'interview-meet-restoration', 'interviewing')
  await scaffold.ctx.sessionController.resolveAgent(seeded)
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' })
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: {
      enumerateDevices: async () => [], addEventListener: () => {}, removeEventListener: () => {},
      getUserMedia: async () => { throw new DOMException('Synthetic camera denial', 'NotAllowedError') },
    } })
  })
  const errors: string[] = []
  page.on('pageerror', (error) => { errors.push(error.message) })
  page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()) })
  onTestFinished(async () => {
    const dir = new URL('../../../.artifacts/interview-meet/', import.meta.url)
    await mkdir(dir, { recursive: true })
    await writeFile(new URL('errors.txt', dir), errors.join('\n'))
    await writeFile(new URL('current.txt', dir), await page.locator('body').ariaSnapshot())
    await page.screenshot({ path: fileURLToPath(new URL('current.png', dir)) })
  })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await page.getByRole('tab', { name: 'Interviewing', exact: true }).click()
  await page.getByRole('heading', { name: 'Ready to join?', exact: true }).waitFor({ timeout: 5000 })
  const session = page.locator('[data-row-key="session:interview-meet-restoration"]')
  if (!await session.isVisible()) await page.getByRole('treeitem').first().click()
  await session.click()
  await expect.poll(() => session.getAttribute('aria-selected')).toBe('true')
  await page.getByRole('heading', { name: 'Ready to join?', exact: true }).waitFor()
  await expect.poll(() => page.getByRole('button', { name: 'Add an interviewer', exact: true }).count()).toBe(1)
  const shots = fileURLToPath(new URL('../../../.artifacts/interview-meet/', import.meta.url))
  await mkdir(shots, { recursive: true })
  for (const width of [1440, 768, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: join(shots, `session-${width}.png`) })
  }
})

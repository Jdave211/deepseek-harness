/** The employment Plugins catalogue keeps connection editors and advanced configuration reachable. */
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, webSnapshotMode } from './scaffold.ts'

it('shows a unified catalogue with official connection presets across themes and narrow windows', async () => {
  const scaffold = await launchWebScaffold({ developerTools: false,
    profile: { packages: [
      { dir: fileURLToPath(new URL('../../../packages/bundle/employment', import.meta.url)), enabled: true },
      { dir: fileURLToPath(new URL('../../../packages/experimental/client-ui-connectors', import.meta.url)), enabled: true },
    ] },
  })
  onTestFinished(() => scaffold.close())
  for (const name of ['credentials', 'pluginManager', 'configEditor', 'mcpManager'] as const) {
    expect(scaffold.ctx.get(name), name).toBeDefined()
  }
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  const shots = fileURLToPath(new URL('../../../.artifacts/plugins-catalogue/', import.meta.url))
  const errors: string[] = []
  page.on('pageerror', (error) => { errors.push(error.stack ?? error.message) })
  onTestFinished(async () => {
    await writeFile(join(shots, 'errors.txt'), errors.join('\n'))
  })
  await mkdir(shots, { recursive: true })
  await mkdir(fileURLToPath(new URL('./expected/plugins-catalogue/', import.meta.url)), { recursive: true })
  for (const theme of ['light', 'dark'] as const) {
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    const settings = page.getByRole('dialog', { name: 'Settings', exact: true })
    await settings.getByRole('button', { name: 'Appearance', exact: true }).click()
    await settings.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click()
    await settings.getByRole('button', { name: 'Back to app', exact: true }).click()
    await page.getByRole('button', { name: 'Plugins', exact: true }).click()
    const catalogue = page.locator('[data-plugin-catalogue]')
    await catalogue.getByRole('heading', { name: 'Research & portfolio' }).waitFor()
    await catalogue.getByRole('button', { name: 'Connect Perplexity' }).waitFor({ state: 'visible' })
    await expect.poll(() => catalogue.getByRole('button', { name: 'Connect Perplexity' }).isEnabled()).toBe(true)
    expect(await page.locator('[data-plugin-bar]').count()).toBe(0)
    expect(await catalogue.getByRole('tab').count()).toBe(0)
    await catalogue.locator('img').evaluateAll(images => Promise.all(images.map(async (image) => { if (image instanceof HTMLImageElement) await image.decode() })))
    await page.screenshot({ path: join(shots, `${theme}-1440.png`) })
    await catalogue.getByRole('heading', { name: 'Interviews & scheduling', exact: true }).scrollIntoViewIfNeeded()
    await page.screenshot({ path: join(shots, `${theme}-more-1440.png`) })
    await catalogue.getByRole('heading', { name: 'Plugins', exact: true }).scrollIntoViewIfNeeded()
    await catalogue.getByRole('button', { name: 'Connect LinkedIn', exact: true }).click()
    await page.getByRole('heading', { name: 'Connect Unipile', exact: true }).waitFor()
    await page.screenshot({ path: join(shots, `${theme}-linkedin-1440.png`) })
    await page.getByRole('button', { name: 'Back to plugins', exact: true }).click()
  }
  const catalogue = page.locator('[data-plugin-catalogue]')
  const aria = await captureStableAria(page, '[data-plugin-catalogue]', scaffold.workspaceCwd)
  await compareOrRefreshGolden(fileURLToPath(new URL('./expected/plugins-catalogue/catalogue.expected.md', import.meta.url)), aria, webSnapshotMode())
  const search = catalogue.getByRole('searchbox', { name: 'Search plugins' })
  await search.fill('perplexity')
  expect(await catalogue.locator('[data-connector]').count()).toBe(1)
  await search.fill('')
  await page.getByRole('button', { name: 'Collapse sidebar', exact: true }).click()
  await page.getByRole('button', { name: 'Open sidebar', exact: true }).waitFor()
  for (const width of [768, 767, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const connect = await catalogue.getByRole('button', { name: 'Connect Perplexity' }).boundingBox()
    expect(connect).not.toBeNull()
    expect(connect!.x + connect!.width).toBeLessThanOrEqual(width)
    await page.screenshot({ path: join(shots, `dark-${width}.png`) })
    if (width === 390) {
      await catalogue.getByRole('button', { name: 'Connect LinkedIn', exact: true }).scrollIntoViewIfNeeded()
      await page.screenshot({ path: join(shots, 'dark-outreach-390.png') })
    }
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  for (const name of ['Feishu', 'WeCom', 'DingTalk', 'Team communication']) expect(await catalogue.getByText(name, { exact: true }).count()).toBe(0)
  await catalogue.getByRole('button', { name: 'Connect LinkedIn', exact: true }).click()
  const linkedinDetail = page.locator('[data-connectors]')
  await linkedinDetail.getByRole('heading', { name: 'Connect Unipile', exact: true }).waitFor()
  expect(await linkedinDetail.getByRole('link', { name: 'Unipile connection guide' }).getAttribute('href')).toBe('https://developer.unipile.com/v2.0/docs/user-mcp')
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.screenshot({ path: join(shots, `linkedin-${width}.png`) })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
  await linkedinDetail.getByRole('button', { name: 'Back to plugins', exact: true }).click()
  const detail = page.locator('[data-connectors]')
  for (const title of ['Apollo', 'Firecrawl', 'Hunter', 'Calendly']) {
    await catalogue.getByRole('button', { name: `Connect ${title}` }).click()
    await detail.getByRole('heading', { name: title, exact: true }).waitFor()
    expect(await detail.getByRole('textbox').count()).toBe(0)
    expect(await detail.getByRole('button', { name: `Enable ${title}`, exact: true }).count()).toBe(1)
    expect(await detail.getByText('Add an MCP server', { exact: true }).count()).toBe(0)
    await page.screenshot({ path: join(shots, `${title.toLowerCase()}-setup.png`) })
    await detail.getByRole('button', { name: 'Back to plugins', exact: true }).click()
  }
  for (const title of ['Perplexity', 'GitHub']) {
    await catalogue.getByRole('button', { name: `Connect ${title}` }).click()
    await detail.getByRole('heading', { name: title, exact: true }).waitFor()
    expect(await detail.getByLabel('API key or access token').getAttribute('type')).toBe('password')
    expect(await detail.getByRole('textbox', { name: 'URL', exact: true }).count()).toBe(0)
    expect(await detail.getByRole('button', { name: 'Save key', exact: true }).isEnabled()).toBe(false)
    await detail.getByRole('button', { name: 'Back to plugins', exact: true }).click()
  }
  for (const [title, id] of [['Google Workspace', 'google-workspace'], ['Microsoft 365', 'microsoft-365']] as const) {
    await catalogue.getByRole('button', { name: `Connect ${title}` }).click()
    await detail.getByRole('heading', { name: title, exact: true }).waitFor()
    expect(await detail.getByRole('textbox', { name: 'URL', exact: true }).count()).toBe(0)
    expect(await detail.getByRole('textbox', { name: 'Name', exact: true }).count()).toBe(0)
    await page.screenshot({ path: join(shots, `${id}-setup.png`) })
    await detail.getByRole('button', { name: 'Back to plugins', exact: true }).click()
  }
  await catalogue.getByRole('button', { name: 'Advanced plugin settings' }).click()
  await page.locator('[data-plugin-bar]').waitFor()
  expect(await page.locator('[data-plugin-catalogue]').count()).toBe(0)
})

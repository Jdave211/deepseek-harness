/** Employment settings navigation, page access and responsive layout without model requests. */
import { mkdir } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, webSnapshotMode } from './scaffold.ts'

it('keeps employment settings readable across themes and window sizes, and returns to the app', async () => {
  const scaffold = await launchWebScaffold({
    developerTools: false,
    extraOverlayPath: fileURLToPath(new URL('../../../packages/bundle/employment/cordis.patch.yml', import.meta.url)),
  })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, locale: 'en-US' })
  await page.addInitScript(() => {
    Object.defineProperty(window, 'dshDesktop', { value: { protocolVersion: 1, bookmarks: {
      sources: async () => [{ id: 'dia:Default', browser: 'Dia', profile: 'Personal', count: 12, passwords: true,
        icon: 'data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciIHZpZXdCb3g9IjAgMCAyNCAyNCI+PHJlY3QgeD0iMiIgeT0iMiIgd2lkdGg9IjIwIiBoZWlnaHQ9IjIwIiByeD0iNSIgZmlsbD0iI2ZjYzQ0ZCIvPjwvc3ZnPg==' },
      { id: 'dia:Profile 1', browser: 'Dia', profile: 'Startup with a longer profile name', count: 3, passwords: true }],
      imported: async () => [],
      importSource: async (source: string) => ({ source, added: 12, skipped: 0, total: 12 }),
      importPasswords: async () => ({ added: 5, skipped: 1 }),
      importPasswordFile: async () => undefined,
    } } })
  })
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Settings', exact: true })
  const navigation = dialog.getByRole('navigation', { name: 'Settings pages' })
  const search = navigation.getByRole('searchbox', { name: 'Search settings pages' })
  const screenshots = fileURLToPath(new URL('../../../.artifacts/settings-workspace/', import.meta.url))
  await mkdir(screenshots, { recursive: true })

  for (const theme of ['light', 'dark'] as const) {
    await navigation.getByRole('button', { name: 'Appearance', exact: true }).click()
    await dialog.getByRole('button', { name: theme === 'light' ? 'Light' : 'Dark', exact: true }).click()
    await expect.poll(() => page.evaluate(() => document.body.hasAttribute('data-ds-dark-theme'))).toBe(theme === 'dark')
    await navigation.getByRole('button', { name: 'Providers', exact: true }).click()
    await dialog.getByRole('heading', { name: 'Connected providers', exact: true }).waitFor()
    await dialog.getByRole('heading', { name: 'Popular providers', exact: true }).waitFor()
    await page.screenshot({ path: join(screenshots, `providers-${theme}.png`) })
  }

  expect(await dialog.getByRole('region', { name: 'Popular providers' }).locator('[class*=popularName]').allTextContents()).toEqual(['Anthropic', 'Claude Agent', 'OpenAI', 'GPT Agent', 'Grok', 'GitHub Copilot', 'Google', 'OpenRouter', 'Ollama'])

  await dialog.getByRole('button', { name: 'Show more providers', exact: true }).click()
  expect(await dialog.locator('[class*=popularRows] [class*=vector]').count()).toBeGreaterThanOrEqual(10)
  await page.screenshot({ path: join(screenshots, 'provider-logos-expanded.png') })
  await dialog.getByRole('button', { name: 'Show fewer providers', exact: true }).click()

  const snapshot = await captureStableAria(page, '[data-shortcut-modal="settings"]', scaffold.workspaceCwd)
  await compareOrRefreshGolden(fileURLToPath(new URL('./expected/settings-workspace/providers.expected.md', import.meta.url)), snapshot, webSnapshotMode())

  await navigation.getByRole('button', { name: 'Browser', exact: true }).click()
  await dialog.getByText('Personal', { exact: true }).waitFor()
  await dialog.getByRole('button', { name: 'Passwords', exact: true }).first().click()
  await dialog.getByText('Imported 5 passwords · 1 existing or unsupported entries skipped', { exact: true }).waitFor()
  await page.screenshot({ path: join(screenshots, 'browser-native-fixture.png') })
  await navigation.getByRole('button', { name: 'Providers', exact: true }).click()
  await search.fill('model')
  await expect.poll(() => navigation.getByRole('button').allTextContents()).toEqual(['Models'])
  await dialog.getByRole('heading', { name: 'Providers', exact: true }).waitFor()
  for (const width of [768, 767, 390]) {
    await page.setViewportSize({ width, height: 844 })
    await expect.poll(() => search.inputValue()).toBe('model')
    await expect.poll(() => navigation.getByRole('button').allTextContents()).toEqual(['Models'])
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    const back = await dialog.getByRole('button', { name: 'Back to app' }).boundingBox()
    expect(back).not.toBeNull()
    expect(back!.x).toBeGreaterThanOrEqual(0)
    expect(back!.x + back!.width).toBeLessThanOrEqual(width)
  }
  await navigation.getByRole('button', { name: 'Models', exact: true }).click()
  await dialog.getByRole('heading', { name: 'Models', exact: true }).waitFor()
  await search.fill('no matching page')
  await dialog.getByRole('status').getByText('No matching settings pages.', { exact: true }).waitFor()
  await dialog.getByRole('heading', { name: 'Models', exact: true }).waitFor()
  await search.fill('')
  await navigation.getByRole('button', { name: 'Browser', exact: true }).click()
  await dialog.getByRole('button', { name: 'Advanced', exact: true }).click()
  await dialog.getByRole('button', { name: 'Remote connection settings', exact: true }).waitFor()
  await page.screenshot({ path: join(screenshots, 'browser-390.png') })
  await dialog.getByRole('button', { name: 'Back to app' }).click()
  await dialog.waitFor({ state: 'detached' })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect.poll(() => search.inputValue()).toBe('')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'detached' })
})

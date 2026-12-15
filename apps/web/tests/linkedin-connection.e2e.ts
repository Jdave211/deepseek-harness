/** LinkedIn's Plugins page authorizes a Unipile-shaped provider and exposes its tools to the harness. */
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { expect, it, onTestFinished } from 'vitest'
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ToolCallId } from '@deepseek-ai/dsh-llm'
import { executeToolFixture } from '@deepseek-ai/dsh-tool-testkit'
import { captureStableAria, compareOrRefreshGolden, launchWebScaffold, webSnapshotMode } from './scaffold.ts'
import { startUnipileOAuthFixture } from './unipile-oauth-fixture.ts'

it('signs in from LinkedIn settings, runs a connected account lookup and signs out', async () => {
  const fixture = await startUnipileOAuthFixture()
  onTestFinished(() => fixture.close())
  const dir = await mkdtemp(join(tmpdir(), 'harness-unipile-'))
  onTestFinished(() => rm(dir, { recursive: true, force: true }))
  const overlay = join(dir, 'unipile.yml')
  const entry = { serverName: 'linkedin', transport: 'streamable-http', url: fixture.origin + '/mcp', headers: {},
    oauth: { credentialKey: 'mcp-client/linkedin', scope: 'mcp:read mcp:write' } }
  await writeFile(overlay, JSON.stringify([{ insert: [{ id: 'mcp-server-linkedin', name: '@deepseek-ai/dsh-mcp-manager/server', config: entry }] }]))
  const scaffold = await launchWebScaffold({ extraOverlayPath: overlay, profile: { packages: [
    { dir: fileURLToPath(new URL('../../../packages/bundle/employment', import.meta.url)), enabled: true },
    { dir: fileURLToPath(new URL('../../../packages/experimental/client-ui-connectors', import.meta.url)), enabled: true },
  ] } })
  onTestFinished(() => scaffold.close())
  const browser = await chromium.launch()
  onTestFinished(() => browser.close())
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, locale: 'en-US' })
  const page = await context.newPage()
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(scaffold.authenticatedUrl, { waitUntil: 'load' })
  await page.getByRole('button', { name: 'Plugins', exact: true }).click()
  await page.getByRole('button', { name: 'Open LinkedIn', exact: true }).click()
  const detail = page.locator('[data-linkedin-connection]')
  const account = detail.locator('[data-connector-account]')
  await expect.poll(() => account.getAttribute('data-connector-account')).toBe('disconnected')
  expect(await detail.getByRole('button', { name: 'Enable LinkedIn' }).count()).toBe(0)
  const opened = context.waitForEvent('page')
  await account.getByRole('button', { name: 'Connect', exact: true }).click()
  const authorization = await opened
  await expect.poll(() => authorization.locator('body').textContent()).toContain('Authorization received')
  await expect.poll(() => account.getAttribute('data-connector-account')).toBe('connected')
  expect(fixture.authorizationQuery()?.get('scope')).toBe('mcp:read mcp:write')
  expect(fixture.authorizationQuery()?.get('code_challenge_method')).toBe('S256')
  const result = await executeToolFixture(scaffold.ctx, {
    callId: brandString<ToolCallId>('unipile-account-lookup'), name: 'mcp__linkedin__list_accounts', arguments: {}, signal: new AbortController().signal,
  })
  expect(result.isError).not.toBe(true)
  expect(JSON.stringify(result.content)).toContain('Fixture LinkedIn')
  expect(fixture.calls()).toBe(1)
  await detail.getByRole('button', { name: 'Test connection', exact: true }).click()
  await detail.getByRole('status').getByText('Connected, 1 tools', { exact: true }).waitFor()
  const expected = fileURLToPath(new URL('./expected/plugins-catalogue/linkedin-connected.expected.md', import.meta.url))
  await mkdir(join(expected, '..'), { recursive: true })
  await compareOrRefreshGolden(expected, await captureStableAria(page, '[data-linkedin-connection]', scaffold.workspaceCwd), webSnapshotMode())
  await account.getByRole('button', { name: 'Sign out', exact: true }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect.poll(() => account.getAttribute('data-connector-account')).toBe('disconnected')
  expect(errors).toEqual([])
})

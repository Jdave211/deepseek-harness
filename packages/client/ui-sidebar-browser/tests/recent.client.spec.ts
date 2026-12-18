// @vitest-environment jsdom
/** Start-page recents: newest first, deduplicated by URL, capped and persisted. */
import { beforeEach, expect, it, vi } from 'vitest'

beforeEach(() => {
  localStorage.clear()
  vi.resetModules()
})

it('keeps the newest five unique pages and updates a known title in place', async () => {
  const { rememberVisit, recentVisits, RECENT_LIMIT } = await import('../src/client/browser/recent.ts')
  for (let index = 1; index <= 6; index += 1) rememberVisit(`https://example.com/${String(index)}`, `Page ${String(index)}`)
  expect(RECENT_LIMIT).toBe(5)
  expect(recentVisits().map(visit => visit.url)).toEqual([
    'https://example.com/6', 'https://example.com/5', 'https://example.com/4', 'https://example.com/3', 'https://example.com/2',
  ])
  rememberVisit('https://example.com/3', 'Final title')
  expect(recentVisits()[3]).toMatchObject({ url: 'https://example.com/3', title: 'Final title', host: 'example.com' })
  expect(recentVisits().map(visit => visit.url)).toEqual([
    'https://example.com/6', 'https://example.com/5', 'https://example.com/4', 'https://example.com/3', 'https://example.com/2',
  ])
})

it('treats one Google query as one visit despite session parameters', async () => {
  const { rememberVisit, recentVisits } = await import('../src/client/browser/recent.ts')
  rememberVisit('https://www.google.com/search?q=stripe+engineer&sei=one', 'stripe engineer - Google Search')
  rememberVisit('https://www.google.com/search?q=stripe+engineer&sei=two&sourceid=chrome', 'stripe engineer - Google Search')
  expect(recentVisits()).toEqual([{ url: 'https://www.google.com/search?q=stripe+engineer',
    title: 'stripe engineer - Google Search', host: 'www.google.com' }])
})

it('persists across module reloads and ignores non-HTTP pages', async () => {
  const first = await import('../src/client/browser/recent.ts')
  first.rememberVisit('https://jobs.example/role', 'Role')
  first.rememberVisit('file:///etc/passwd', 'Blocked')
  vi.resetModules()
  const second = await import('../src/client/browser/recent.ts')
  expect(second.recentVisits()).toEqual([{ url: 'https://jobs.example/role', title: 'Role', host: 'jobs.example' }])
})

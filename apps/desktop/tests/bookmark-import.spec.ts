/**
 * Installed-browser discovery and bookmark import over a temporary home:
 * Chromium profile names and nested bookmark trees, Safari's plist, dedupe,
 * and store failures.
 */
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { DesktopBookmarkStore } from '../src/bookmark-import.ts'

const home = vi.hoisted(() => ({ path: '' }))

vi.mock('node:os', async importOriginal => ({
  ...await importOriginal<typeof import('node:os')>(),
  homedir: () => home.path,
}))

afterEach(async () => {
  if (home.path !== '') await rm(home.path, { recursive: true, force: true })
  home.path = ''
})

async function temporaryHome(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'dsh-bookmark-import-'))
  home.path = root
  return root
}

function chromiumDocument(bookmarks: readonly { name: string; url?: string; children?: readonly unknown[] }[]): string {
  return JSON.stringify({
    roots: {
      bookmark_bar: {
        children: bookmarks.map(bookmark => bookmark.url === undefined
          ? { type: 'folder', name: bookmark.name, children: bookmark.children }
          : { type: 'url', name: bookmark.name, url: bookmark.url }),
      },
      other: { children: [] },
    },
  })
}

async function diaFixture(root: string): Promise<void> {
  await mkdir(join(root, 'Applications', 'Dia.app'), { recursive: true })
  const support = join(root, 'Library', 'Application Support', 'Dia', 'User Data')
  await mkdir(join(support, 'Default'), { recursive: true })
  await mkdir(join(support, 'Profile 1'), { recursive: true })
  await writeFile(join(support, 'Local State'), JSON.stringify({
    profile: {
      info_cache: { Default: { name: 'Personal' }, 'Profile 1': { name: 'Startup' } },
      profiles_order: ['Default', 'Profile 1'],
    },
  }))
  await writeFile(join(support, 'Default', 'Bookmarks'), chromiumDocument([
    { name: 'Story', url: 'https://example.com/story' },
    { name: 'Folder', children: [{ name: 'Nested', url: 'https://example.com/nested' }] },
    { name: 'Mail', url: 'mailto:someone@example.com' },
  ]))
  await writeFile(join(support, 'Profile 1', 'Bookmarks'), chromiumDocument([
    { name: 'Startup page', url: 'https://example.com/startup' },
  ]))
}

describe('DesktopBookmarkStore', () => {
  it('names Chromium profiles and counts only HTTP(S) bookmarks', async () => {
    const root = await temporaryHome()
    await diaFixture(root)
    const sources = await new DesktopBookmarkStore(root).sources()
    expect(sources.find(source => source.id === 'dia:Default')).toEqual({
      id: 'dia:Default', browser: 'Dia', profile: 'Personal', count: 2,
    })
    expect(sources.find(source => source.id === 'dia:Profile 1')).toMatchObject({
      browser: 'Dia', profile: 'Startup', count: 1,
    })
  })

  it('imports once, then skips destinations already stored', async () => {
    const root = await temporaryHome()
    await diaFixture(root)
    const store = new DesktopBookmarkStore(root)
    expect(await store.importSource('dia:Default')).toEqual({ source: 'dia:Default', added: 2, skipped: 0, total: 2 })
    expect(await store.importSource('dia:Default')).toEqual({ source: 'dia:Default', added: 0, skipped: 2, total: 2 })
    expect(await store.importSource('dia:Profile 1')).toMatchObject({ added: 1, total: 3 })
    const imported = await store.imported()
    expect(imported.map(bookmark => bookmark.url)).toEqual([
      'https://example.com/story',
      'https://example.com/nested',
      'https://example.com/startup',
    ])
    expect(imported[2]).toMatchObject({ browser: 'Dia', profile: 'Startup', title: 'Startup page' })
  })

  it.skipIf(process.platform !== 'darwin')('reads Safari bookmark plists', async () => {
    const root = await temporaryHome()
    await mkdir(join(root, 'Library', 'Safari'), { recursive: true })
    await writeFile(join(root, 'Library', 'Safari', 'Bookmarks.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Children</key><array><dict>
<key>WebBookmarkType</key><string>WebBookmarkTypeList</string>
<key>Children</key><array><dict>
<key>WebBookmarkType</key><string>WebBookmarkTypeLeaf</string>
<key>URLString</key><string>https://example.com/safari</string>
<key>URIDictionary</key><dict><key>title</key><string>Safari page</string></dict>
</dict></array></dict></array></dict></plist>
`)
    const store = new DesktopBookmarkStore(root)
    expect(await store.importSource('safari')).toMatchObject({ added: 1, total: 1 })
    expect(await store.imported()).toEqual([
      { title: 'Safari page', url: 'https://example.com/safari', browser: 'Safari' },
    ])
  })

  it('rejects an unknown source and a damaged store', async () => {
    const root = await temporaryHome()
    const store = new DesktopBookmarkStore(root)
    await expect(store.importSource('missing')).rejects.toMatchObject({ code: 'BROWSER_IMPORT_SOURCE_UNKNOWN' })
    await mkdir(join(root, 'employment'), { recursive: true })
    await writeFile(join(root, 'employment', 'browser-bookmarks.json'), '{')
    await diaFixture(root)
    await expect(store.importSource('dia:Default')).rejects.toMatchObject({ code: 'BROWSER_IMPORT_STORE' })
  })

  it('reports an unreadable bookmark file without hiding the other sources', async () => {
    const root = await temporaryHome()
    await diaFixture(root)
    const file = join(root, 'Library', 'Application Support', 'Dia', 'User Data', 'Default', 'Bookmarks')
    await chmod(file, 0o000)
    const sources = await new DesktopBookmarkStore(root).sources()
    expect(sources.find(source => source.id === 'dia:Default')).toMatchObject({ count: 0, unavailable: 'permission' })
    expect(sources.find(source => source.id === 'dia:Profile 1')).toMatchObject({ count: 1 })
    await chmod(file, 0o600)
  })

  it('reports an empty store before any import', async () => {
    const root = await temporaryHome()
    expect(await new DesktopBookmarkStore(root).imported()).toEqual([])
  })
})

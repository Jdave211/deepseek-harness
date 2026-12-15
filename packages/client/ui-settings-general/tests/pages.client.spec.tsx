// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import { AppearanceSection, type AppearanceSectionProps } from '../src/client/AppearanceSection.tsx'
import { NotificationsSection, type NotificationsSectionProps } from '../src/client/NotificationsSection.tsx'
import { ProjectsSection, projectRows, type ProjectsSectionProps } from '../src/client/ProjectsSection.tsx'
import { BrowserSection, type BrowserSectionProps } from '../src/client/BrowserSection.tsx'
import { AboutSection, type AboutSectionProps } from '../src/client/AboutSection.tsx'
import { compareSectionOrder, groupSectionRows } from '../src/client/group-order.ts'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en): string => en[key]
const close = vi.fn()

afterEach(() => {
  cleanup()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe('Appearance and Notifications pages', () => {
  it('renders the appearance seat under its own title', () => {
    const renderSlot = vi.fn(() => 'Appearance controls')
    const props = { renderSlot, t, close } as never as AppearanceSectionProps
    render(<AppearanceSection {...props} />)
    expect(screen.getByRole('heading', { name: en['appearance.nav'] })).toBeTruthy()
    expect(screen.getByText('Appearance controls')).toBeTruthy()
    expect(renderSlot).toHaveBeenCalledWith('settings.appearance.item', {})
  })

  it('renders the notifications seat under its own title', () => {
    const renderSlot = vi.fn(() => 'Permission choices')
    const props = { renderSlot, t, close } as never as NotificationsSectionProps
    render(<NotificationsSection {...props} />)
    expect(screen.getByRole('heading', { name: en['notifications.nav'] })).toBeTruthy()
    expect(screen.getByText('Permission choices')).toBeTruthy()
    expect(renderSlot).toHaveBeenCalledWith('settings.general.group.notifications.item', {})
  })
})

describe('Projects page', () => {
  function mount(projects: readonly { id: string; title: string; path: string }[]) {
    const source = createSnapshotStore(projects)
    const props = {
      useProjects: bindSnapshotSelector(source),
      t,
      close,
    } as never as ProjectsSectionProps
    render(<ProjectsSection {...props} />)
  }

  it('lists every Workspace with its path', () => {
    mount([{ id: 'w1', title: 'Harness', path: '/work/harness' }])
    expect(screen.getByText('Harness')).toBeTruthy()
    expect(screen.getByText('/work/harness')).toBeTruthy()
    expect(screen.queryByText(en['projects.empty'])).toBeNull()
  })

  it('states that no Workspace is registered', () => {
    mount([])
    expect(screen.getByText(en['projects.empty'])).toBeTruthy()
  })

  it('projects Workspace views into title and path rows', () => {
    expect(projectRows([{ workspaceId: 'workspace-1', title: 'Harness', path: '/work/harness' }]))
      .toEqual([{ id: 'workspace-1', title: 'Harness', path: '/work/harness' }])
  })
})

describe('Browser page', () => {
  function mount(options: {
    readonly imported?: readonly { title: string; url: string; browser: string }[]
    readonly available?: boolean
    readonly bookmarks?: import('../src/types.ts').DesktopBookmarkImportBridge
  } = {}) {
    const link = createSnapshotStore<'sidebar' | 'new-tab'>('sidebar')
    const available = createSnapshotStore(options.available ?? true)
    const setOpenLinksInEmployment = vi.fn()
    const openExtensionStore = vi.fn()
    const openUrl = vi.fn()
    const openRemoteConnection = vi.fn()
    const props = {
      useLinkOpening: bindSnapshotSelector(link),
      useBrowserAvailable: bindSnapshotSelector(available),
      setOpenLinksInEmployment,
      openExtensionStore,
      openUrl,
      openRemoteConnection,
      ...options.bookmarks === undefined ? {} : { bookmarks: options.bookmarks },
      t,
      close,
    } as never as BrowserSectionProps
    render(<BrowserSection {...props} />)
    return { setOpenLinksInEmployment, openExtensionStore, openUrl, openRemoteConnection }
  }

  const dia = {
    id: 'dia:Default',
    browser: 'Dia',
    profile: 'Personal',
    count: 3,
  }

  it('lists installed browsers and imports one profile', async () => {
    const imported = [{ title: 'Story', url: 'https://example.com/story', browser: 'Dia' }]
    const importSource = vi.fn(async (source: string) => ({
      source, added: 2, skipped: 1, total: 3,
    }))
    const bookmarks = {
      sources: vi.fn(async () => [dia, { id: 'safari', browser: 'Safari', count: 0 }]),
      importSource,
      imported: vi.fn(async () => imported),
    }
    mount({ bookmarks })
    expect(await screen.findByText('Dia')).toBeTruthy()
    expect(screen.getByText('Personal')).toBeTruthy()
    expect(screen.getByText('Safari')).toBeTruthy()
    const importButtons = screen.getAllByRole('button', { name: en['browser.import.action'] })
    expect(importButtons).toHaveLength(2)
    expect((importButtons[1] as HTMLButtonElement).disabled).toBe(true)
    fireEvent.click(importButtons[0]!)
    expect(importSource).toHaveBeenCalledExactlyOnceWith('dia:Default')
    expect(await screen.findByText(/Imported from Dia Personal: 2/u)).toBeTruthy()
    expect(await screen.findByText('Imported bookmarks: 1')).toBeTruthy()
  })

  it('retains native browser logos and imports passwords from the selected profile or CSV chooser', async () => {
    const importPasswords = vi.fn(async () => ({ added: 2, skipped: 1 }))
    const importPasswordFile = vi.fn(async () => undefined)
    mount({ bookmarks: {
      sources: async () => [{ ...dia, count: 0, passwords: true, icon: 'data:image/png;base64,fixture' }],
      importSource: async source => ({ source, added: 0, skipped: 0, total: 0 }),
      imported: async () => [], importPasswords, importPasswordFile,
    } })
    await screen.findByText('Personal')
    expect(document.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,fixture')
    fireEvent.click(screen.getByRole('button', { name: en['browser.passwords.action'] }))
    await waitFor(() => { expect(importPasswords).toHaveBeenCalledWith('dia:Default') })
    expect(await screen.findByText('Imported 2 passwords · 1 existing or unsupported entries skipped')).toBeTruthy()
    const csv = screen.getByText(en['browser.passwords.csv']).closest('div')!.parentElement!
    fireEvent.click(within(csv).getByRole('button', { name: en['browser.import.action'] }))
    await waitFor(() => { expect(importPasswordFile).toHaveBeenCalledOnce() })
  })

  it('states when a browser file needs Full Disk Access', async () => {
    mount({
      bookmarks: {
        sources: async () => [{
          id: 'safari', browser: 'Safari', count: 0, unavailable: 'permission',
        }],
        importSource: vi.fn(),
        imported: async () => [],
      },
    })
    expect(await screen.findByText(en['browser.import.permission'])).toBeTruthy()
    const importButton = screen.getAllByRole('button', { name: en['browser.import.action'] })[0]!
    expect(importButton.hasAttribute('disabled')).toBe(true)
  })

  it('states that bookmark import exists only in the desktop app', async () => {
    mount()
    expect(await screen.findByText(en['browser.import.unavailable'])).toBeTruthy()
  })

  it('offers a retry when installed browsers cannot be read', async () => {
    const sources = vi.fn(async () => { throw new Error('unreadable') })
    mount({ bookmarks: { sources, importSource: vi.fn(), imported: async () => [] } })
    expect(await screen.findByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['browser.import.retry'] }))
    expect(sources).toHaveBeenCalledTimes(2)
  })

  it('writes the in-app browser link preference through its switch', async () => {
    const { setOpenLinksInEmployment } = mount({
      bookmarks: { sources: async () => [dia], importSource: vi.fn(), imported: async () => [] },
    })
    const toggle = screen.getByRole('switch', { name: en['browser.openLinks.title'] })
    expect(toggle.getAttribute('aria-checked')).toBe('true')
    fireEvent.click(toggle)
    expect(setOpenLinksInEmployment).toHaveBeenCalledExactlyOnceWith(false)
  })

  it('disables the link switch when the in-app browser is unavailable', () => {
    mount({ available: false, bookmarks: { sources: async () => [], importSource: vi.fn(), imported: async () => [] } })
    expect(screen.getByRole('switch').hasAttribute('disabled')).toBe(true)
    expect(screen.getByText(en['browser.openLinks.unavailable'])).toBeTruthy()
  })

  it('opens the extension store from the Add action', () => {
    const { openExtensionStore } = mount({ bookmarks: { sources: async () => [], importSource: vi.fn(), imported: async () => [] } })
    fireEvent.click(screen.getByRole('button', { name: en['browser.extensions.action'] }))
    expect(openExtensionStore).toHaveBeenCalledOnce()
    expect(screen.getByText(en['browser.extensions.note'])).toBeTruthy()
  })

  it('reveals the Advanced rows and opens the existing Remote connection page', async () => {
    const { openRemoteConnection } = mount({ bookmarks: { sources: async () => [], importSource: vi.fn(), imported: async () => [] } })
    const disclosure = screen.getByRole('button', { name: en['browser.advanced.title'] })
    expect(disclosure.getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(disclosure)
    expect(disclosure.getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByText(location.origin)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['browser.remoteConnection'] }))
    expect(openRemoteConnection).toHaveBeenCalledOnce()
  })

  it('lists imported bookmarks and opens one under the saved preference', async () => {
    const { openUrl } = mount({
      bookmarks: {
        sources: async () => [],
        importSource: vi.fn(),
        imported: async () => [{ title: 'Story', url: 'https://example.com/story', browser: 'Dia' }],
      },
    })
    const stored = await screen.findByRole('button', { name: 'Imported bookmarks: 1' })
    fireEvent.click(stored)
    fireEvent.click(screen.getByRole('button', { name: /Story/u }))
    expect(openUrl).toHaveBeenCalledExactlyOnceWith('https://example.com/story')
  })

  it('names the origin as unavailable when the runtime has none', () => {
    vi.stubGlobal('location', undefined)
    mount({ bookmarks: { sources: async () => [], importSource: vi.fn(), imported: async () => [] } })
    fireEvent.click(screen.getByRole('button', { name: en['browser.advanced.title'] }))
    expect(screen.getByText(en['browser.originUnavailable'])).toBeTruthy()
  })
})

describe('About page', () => {
  it('shows the build identity and the update seat', () => {
    vi.stubEnv('DSH_CLIENT_VERSION', '1.2.3')
    vi.stubEnv('DSH_CLIENT_COMMIT_HASH', 'abcdef0')
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', 'official')
    const renderSlot = vi.fn(() => 'Update controls')
    const props = { renderSlot, t, close } as never as AboutSectionProps
    render(<AboutSection {...props} />)
    expect(screen.getByText('1.2.3')).toBeTruthy()
    expect(screen.getByText('abcdef0')).toBeTruthy()
    expect(screen.getByText('official')).toBeTruthy()
    expect(screen.getByText('Update controls')).toBeTruthy()
    expect(renderSlot).toHaveBeenCalledWith('settings.general.group.updates.item', {})
  })

  it('names absent build metadata', () => {
    vi.stubEnv('DSH_CLIENT_VERSION', undefined)
    vi.stubEnv('DSH_CLIENT_COMMIT_HASH', undefined)
    vi.stubEnv('DSH_CLIENT_BUILD_PROFILE', undefined)
    const props = { renderSlot: vi.fn(() => null), t, close } as never as AboutSectionProps
    render(<AboutSection {...props} />)
    expect(screen.getAllByText(en['about.unavailable'])).toHaveLength(3)
  })
})

describe('settings navigation groups', () => {
  it('orders known groups before ungrouped rows and by declared order inside each', () => {
    const rows = [
      { id: 'later', order: 20, label: 'Later', group: 'models' },
      { id: 'unknown', order: 1, label: 'Unknown', group: 'custom' },
      { id: 'first', order: 0, label: 'First', group: 'preferences' },
      { id: 'second', order: 1, label: 'Second', group: 'preferences' },
      { id: 'loose', order: -5, label: 'Loose' },
    ]
    expect([...rows].sort(compareSectionOrder).map(row => row.id))
      .toEqual(['first', 'second', 'later', 'loose', 'unknown'])
    expect(groupSectionRows([...rows].sort(compareSectionOrder)).map(group => ({
      group: group.group,
      rows: group.rows.map(row => row.id),
    }))).toEqual([
      { group: 'preferences', rows: ['first', 'second'] },
      { group: 'models', rows: ['later'] },
      { group: undefined, rows: ['loose', 'unknown'] },
    ])
  })
})

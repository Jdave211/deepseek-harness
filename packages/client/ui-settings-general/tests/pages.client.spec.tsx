// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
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
  it('shows the page origin and opens the Remote connection page', () => {
    const openRemoteConnection = vi.fn()
    const props = { openRemoteConnection, t, close } as never as BrowserSectionProps
    render(<BrowserSection {...props} />)
    expect(screen.getByText(location.origin)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: en['browser.remoteConnection'] }))
    expect(openRemoteConnection).toHaveBeenCalledOnce()
  })

  it('reports an unavailable origin when the runtime has none', () => {
    vi.stubGlobal('location', undefined)
    const props = { openRemoteConnection: vi.fn(), t, close } as never as BrowserSectionProps
    render(<BrowserSection {...props} />)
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

// @vitest-environment jsdom
/** Context drawer: imported snapshots, staleness and scope status. */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { ContextDrawer } from '../src/client/ContextDrawer.tsx'
import { InterviewController } from '../src/client/controller.ts'
import { en } from '../src/client/locales.ts'
import type { InterviewContextView } from '../src/types.ts'

const t = (key: keyof typeof en): string => en[key]
afterEach(cleanup)

const view: InterviewContextView = {
  preparation: { id: 'prep-1', revision: 1, updatedAt: 10 },
  imports: [
    { id: 'import-1', kind: 'fact', sourceId: 'fact-1', version: 2, title: 'experience: platform',
      summary: 'Ran the platform.', importedAt: 20, stale: false, inScope: true },
    { id: 'import-2', kind: 'correspondence', sourceId: 'message-1', version: 5, title: 'Interview request',
      summary: 'To Ada <ada@example.test>: Hello', importedAt: 21, stale: true, inScope: false },
  ],
}

it('renders imported context with kind, freshness and scope status', () => {
  const rendered = render(<ContextDrawer context={view} t={t} />)
  expect(screen.getByText(en.contextTitle)).toBeTruthy()
  expect(screen.getByText('experience: platform')).toBeTruthy()
  expect(rendered.container.textContent).toContain(en.contextKindFact)
  expect(rendered.container.textContent).toContain(en.contextCurrent)
  expect(screen.getByText('Interview request')).toBeTruthy()
  expect(rendered.container.textContent).toContain(en.contextKindCorrespondence)
  expect(rendered.container.textContent).toContain(en.contextStale)
  expect(rendered.container.textContent).toContain(en.contextOutOfScope)
})

it('renders loading, empty and failure states', () => {
  const first = render(<ContextDrawer t={t} />)
  expect(screen.getByText(en.contextLoading)).toBeTruthy()
  first.unmount()
  const second = render(<ContextDrawer context={{ imports: [] }} failed t={t} />)
  expect(screen.getByText(en.contextEmpty)).toBeTruthy()
  expect(screen.getByRole('alert').textContent).toBe(en.contextFailed)
  second.unmount()
})

it('refreshes context through the injected source and reports failures without dropping prior data', async () => {
  const context = vi.fn(async () => view)
  const controller = new InterviewController(undefined, undefined, undefined, { context })
  await controller.refresh()
  expect(controller.state.getSnapshot().context).toEqual(view)
  expect(controller.state.getSnapshot().contextFailure).toBe(false)
  context.mockRejectedValueOnce(new Error('remote unavailable'))
  await controller.refreshContext()
  expect(controller.state.getSnapshot().context).toEqual(view)
  expect(controller.state.getSnapshot().contextFailure).toBe(true)
  controller.dispose()
})

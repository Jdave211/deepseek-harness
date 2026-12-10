// @vitest-environment jsdom
/** Employment pipeline data, sidebar chart and interactive page. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { countStage, seedApplications, withinRange } from '../src/client/pipeline-data.ts'
import { PipelineMini } from '../src/client/PipelineMini.tsx'
import { PipelinePage } from '../src/client/PipelinePage.tsx'
import { en } from '../src/client/pipeline-locales.ts'

const t = makeTranslate(en)

beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-09T12:00:00Z'))
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

it('seeds the reviewed five-week pipeline distribution', () => {
  const applications = seedApplications()
  expect(applications).toHaveLength(32)
  expect(countStage(applications, 'applied')).toBe(32)
  expect(countStage(applications, 'replied')).toBe(15)
  expect(countStage(applications, 'initial')).toBe(9)
  expect(countStage(applications, 'final')).toBe(5)
  expect(countStage(applications, 'offer')).toBe(2)
  expect(countStage(applications, 'accepted')).toBe(1)
  expect(countStage(applications, 'no-reply')).toBe(12)
  expect(countStage(applications, 'rejected-early')).toBe(5)
})

it('filters the same pipeline by an explicit time window', () => {
  const applications = seedApplications()
  expect(withinRange(applications, 'all')).toHaveLength(32)
  expect(withinRange(applications, '5w')).toHaveLength(32)
  expect(withinRange(applications, '7d').length).toBeLessThan(32)
  expect(withinRange(applications, '7d').every(application => application.appliedAt >= Date.now() - 7 * 86_400_000)).toBe(true)
})

it('opens the interactive page from the sidebar card', () => {
  const open = vi.fn()
  render(createElement(PipelineMini, { open, t } as never))
  fireEvent.click(screen.getByRole('button', { name: en.open }))
  expect(open).toHaveBeenCalledOnce()
})

it('zooms a stage and lists its companies and roles on the page', () => {
  const close = vi.fn()
  const { container } = render(createElement(PipelinePage, { close, t } as never))
  expect(screen.getByRole('heading', { name: en.title })).toBeTruthy()
  expect(screen.getByText('32 applied')).toBeTruthy()
  const replied = container.querySelector('[data-stage="replied"]')
  expect(replied).not.toBeNull()
  act(() => { fireEvent.click(replied!) })
  expect(screen.getByText(en.selectionTitle)).toBeTruthy()
  expect(container.querySelectorAll('[data-application]').length).toBeGreaterThan(0)
  act(() => { fireEvent.doubleClick(replied!) })
  expect(screen.getByRole('button', { name: en.resetZoom })).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: en.close }))
  expect(close).toHaveBeenCalledOnce()
})

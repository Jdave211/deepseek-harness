// @vitest-environment jsdom
/** Employment pipeline data, sidebar chart and interactive page. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { countStage, fromRecords, monthsOf, pathOfStage, seedApplications, withinMonth } from '../src/client/pipeline-data.ts'
import type { ApplyApplication } from '@deepseek-ai/dsh-employment-apply/types'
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

it('seeds the reviewed pipeline distribution', () => {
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

it('buckets every application into exactly one calendar month', () => {
  const applications = seedApplications()
  const months = monthsOf(applications)
  expect(months.length).toBeGreaterThan(1)
  expect(withinMonth(applications, 'all')).toHaveLength(32)
  const total = months.reduce((sum, month) => sum + withinMonth(applications, month.id).length, 0)
  expect(total).toBe(32)
  for (const month of months) {
    expect(withinMonth(applications, month.id).every((application) => {
      const date = new Date(application.appliedAt)
      return `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}` === month.id
    })).toBe(true)
  }
})

it('opens the interactive page from the sidebar card without extra copy', () => {
  const open = vi.fn()
  const { container } = render(createElement(PipelineMini, { open, t } as never))
  expect(screen.getByText(/32 applied/)).toBeTruthy()
  expect(container.textContent).not.toContain('Pipeline')
  expect(container.textContent).not.toContain('Interactive map')
  fireEvent.click(screen.getByRole('button', { name: en.open }))
  expect(open).toHaveBeenCalledOnce()
})

it('selects a stage, shows company logos, and switches the month', () => {
  const close = vi.fn()
  const applications = seedApplications()
  const months = monthsOf(applications)
  const { container } = render(createElement(PipelinePage, { close, t } as never))
  expect(screen.getByRole('heading', { name: en.title })).toBeTruthy()
  expect(screen.getByText(/32 applied/)).toBeTruthy()
  const replied = container.querySelector('[data-stage="replied"] rect')
  expect(replied).not.toBeNull()
  act(() => { fireEvent.click(replied!) })
  expect(screen.getByText(en.selectionTitle)).toBeTruthy()
  expect(container.querySelectorAll('[data-application]').length).toBe(15)
  expect(container.querySelectorAll('img').length).toBeGreaterThan(0)
  const month = container.querySelector('select') as HTMLSelectElement
  fireEvent.change(month, { target: { value: months[0]!.id } })
  expect(screen.queryByText(/32 applied/)).toBeNull()
  expect(container.querySelectorAll('[data-stage="applied"]').length).toBe(1)
  fireEvent.click(screen.getByRole('button', { name: en.close }))
  expect(close).toHaveBeenCalledOnce()
})

it('falls back to a monogram when the logo sources fail', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const logo = container.querySelector('img')
  expect(logo).not.toBeNull()
  fireEvent.error(logo!)
  fireEvent.error(logo!)
  expect(container.querySelectorAll('span[class*="logoFallback"]').length).toBeGreaterThan(0)
})

it('zooms with the controls and selects a double-clicked stage without zooming', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const inner = container.querySelector('div[class*="canvasInner"]') as HTMLElement
  expect(inner.style.transform).toContain('scale(1)')
  fireEvent.click(screen.getByRole('button', { name: en.zoomIn }))
  expect(inner.style.transform).toContain('scale(1.25)')
  fireEvent.click(screen.getByRole('button', { name: en.zoomOut }))
  expect(inner.style.transform).toContain('scale(1)')
  const bar = container.querySelector('[data-stage="final"] rect')
  fireEvent.doubleClick(bar!)
  expect(inner.style.transform).toContain('scale(1)')
  expect(container.querySelector('aside')?.textContent).toContain(en.final)
})

it('pans the canvas from the background and ignores node and control presses', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const canvas = container.querySelector('div[class*="canvas"]:not([class*="canvasInner"])') as HTMLElement
  const inner = container.querySelector('div[class*="canvasInner"]') as HTMLElement
  fireEvent.pointerDown(canvas, { button: 0, pointerId: 7, clientX: 100, clientY: 100 })
  fireEvent.pointerMove(canvas, { pointerId: 7, clientX: 150, clientY: 130 })
  fireEvent.pointerUp(canvas, { pointerId: 7 })
  expect(inner.style.transform).toContain('translate(50px, 30px)')

  const bar = container.querySelector('[data-stage="replied"] rect') as Element
  fireEvent.pointerDown(bar, { button: 0, pointerId: 8, clientX: 10, clientY: 10 })
  fireEvent.pointerDown(screen.getByRole('button', { name: en.zoomIn }), { button: 0, pointerId: 9 })
  fireEvent.pointerDown(canvas, { button: 2, pointerId: 10 })
  fireEvent.pointerMove(canvas, { pointerId: 10, clientX: 300, clientY: 300 })
  fireEvent.pointerMove(canvas, { pointerId: 99, clientX: 300, clientY: 300 })
  fireEvent.pointerUp(canvas, { pointerId: 99 })
  fireEvent.pointerCancel(canvas)
  expect(inner.style.transform).toContain('translate(50px, 30px)')
})

it('highlights a hovered stage and selects it on click', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const bar = container.querySelector('[data-stage="initial"] rect') as Element
  fireEvent.pointerEnter(bar)
  fireEvent.pointerLeave(bar)
  fireEvent.click(bar)
  expect(container.querySelector('aside')?.textContent).toContain(en.initial)
})

it('lets ribbon clicks pass through stage labels', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const label = container.querySelector('[data-stage="applied"] text') as SVGTextElement
  expect(label.getAttribute('pointer-events')).toBe('none')
})

it('highlights a hovered ribbon and selects the stage it reaches', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const ribbon = container.querySelector('[data-link="applied-replied"]') as Element
  const other = container.querySelector('[data-link="applied-no-reply"]') as Element
  fireEvent.pointerEnter(ribbon)
  expect(container.querySelector('[data-stage="applied"]')?.getAttribute('data-emphasized')).toBe('true')
  expect(container.querySelector('[data-stage="replied"]')?.getAttribute('data-emphasized')).toBe('true')
  expect(container.querySelector('[data-stage="no-reply"]')?.getAttribute('data-emphasized')).toBeNull()
  expect(Number(ribbon.getAttribute('opacity'))).toBeGreaterThan(Number(other.getAttribute('opacity')))
  fireEvent.pointerLeave(ribbon)
  fireEvent.click(ribbon)
  expect(container.querySelector('aside')?.textContent).toContain(en.replied)
  fireEvent.doubleClick(ribbon)
  expect(container.querySelector('aside')?.textContent).toContain(en.replied)
})

it('scrolls the application rail with the wheel', () => {
  const { container } = render(createElement(PipelinePage, { close: vi.fn(), t } as never))
  const list = container.querySelector('aside ul') as HTMLElement
  fireEvent.wheel(list, { deltaY: 240 })
  expect(list.scrollLeft).toBe(240)
})

it('maps stored application stages onto the chart paths', () => {
  expect(pathOfStage(undefined)).toEqual(['applied'])
  expect(pathOfStage('interviewing')).toEqual(['applied', 'replied', 'initial'])
  expect(pathOfStage('offer')).toEqual(['applied', 'replied', 'initial', 'final', 'offer'])
  expect(pathOfStage('rejected-early')).toEqual(['applied', 'rejected-early'])
  expect(pathOfStage('withdrawn')).toEqual(['applied', 'rejected-by-me'])
})

it('keeps only submitted records in the pipeline', () => {
  const record = (id: string, status: ApplyApplication['status'], stage?: ApplyApplication['stage']): ApplyApplication => ({
    id, company: 'Acme', role: 'Engineer', url: `https://jobs.${id}.test/1`, origin: `https://jobs.${id}.test`,
    status, createdAt: 1, updatedAt: 1, submittedAt: 2, answerIds: [], unanswered: [],
    ...stage === undefined ? {} : { stage },
  })
  const rows = fromRecords([
    record('a', 'submitted', 'interviewing'),
    record('b', 'draft'),
    record('c', 'paused'),
    record('d', 'failed'),
    record('e', 'submitted'),
  ])
  expect(rows.map(row => row.id)).toEqual(['a', 'e'])
  expect(rows[0]).toMatchObject({ domain: 'jobs.a.test', appliedAt: 2, path: ['applied', 'replied', 'initial'] })
})

it('keeps the sample flow until the first stored application exists', async () => {
  const load = vi.fn(async () => [] as const)
  const { container, rerender } = render(createElement(PipelinePage, { close: vi.fn(), t, load } as never))
  await act(async () => { await Promise.resolve() })
  expect(screen.getByText(/32 applied/)).toBeTruthy()
  expect(screen.getByText(new RegExp(en.sampleData))).toBeTruthy()
  // A stored application replaces the sample and its note.
  const rows = fromRecords([{
    id: 'a', company: 'Acme', role: 'Engineer', url: 'https://jobs.acme.test/1', origin: 'https://jobs.acme.test',
    status: 'submitted', stage: 'applied', createdAt: 1, updatedAt: 1, submittedAt: 2, answerIds: [], unanswered: [],
  }])
  const stored = vi.fn(async () => rows)
  rerender(createElement(PipelinePage, { close: vi.fn(), t, load: stored } as never))
  await act(async () => { await Promise.resolve() })
  expect(screen.getByText('1 applied')).toBeTruthy()
  expect(screen.queryByText(new RegExp(en.sampleData))).toBeNull()
  expect(container.querySelectorAll('[data-stage="applied"]').length).toBe(1)
})

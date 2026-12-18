// @vitest-environment jsdom
/** In-app notification toast actions and locale-owned copy. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { brandString } from '@deepseek-ai/dsh-brand'
import { NotificationsToast } from '../src/client/NotificationsToast.tsx'
import { en, zh } from '../src/client/locales.ts'
import type { EmploymentNotification, NotificationId } from '../src/types.ts'

afterEach(() => { cleanup(); vi.useRealTimers() })

const notification: EmploymentNotification = {
  id: brandString<NotificationId>('notification-1'),
  kind: 'apply_submission_unknown',
  severity: 'warning',
  dedupeKey: 'apply:submission-pending:submission-1:action-1',
  deepLink: { sessionId: 'session-1', recordKind: 'submission', recordId: 'submission-1' },
  channels: ['in-app'],
  createdAt: 42,
}

function mount(value: EmploymentNotification | null, dictionary: typeof en | typeof zh = en) {
  const open = vi.fn()
  const acknowledge = vi.fn()
  const skip = vi.fn()
  const props = {
    useNotifications: <T,>(select: (current: EmploymentNotification | null) => T): T => select(value),
    open,
    acknowledge,
    skip,
    t: makeTranslate(dictionary),
  }
  return { view: render(<>{NotificationsToast(props as never)}</>), open, acknowledge, skip }
}

describe('NotificationsToast', () => {
  it('renders nothing while the inbox is clear', () => {
    mount(null)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the event copy and opens or acknowledges the linked notification', () => {
    const { open, acknowledge } = mount(notification)
    expect(screen.getByRole('alert').textContent).toContain(en['apply_submission_unknown.title'])
    expect(screen.getByRole('alert').textContent).toContain(en['apply_submission_unknown.body'])
    fireEvent.click(screen.getByRole('button', { name: en.open }))
    expect(open).toHaveBeenCalledWith(notification.id)
    fireEvent.click(screen.getByRole('button', { name: en.acknowledge }))
    expect(acknowledge).toHaveBeenCalledWith(notification.id)
  })

  it('offers only acknowledgement for a record notification without a Session', () => {
    mount({ ...notification, kind: 'interview_recording_completed', severity: 'info',
      dedupeKey: 'interview:recording-completed:r1:1',
      deepLink: { recordKind: 'interview_recording', recordId: 'r1' } }, zh)
    expect(screen.getByRole('alert').textContent).toContain(zh['interview_recording_completed.title'])
    expect(screen.queryByRole('button', { name: zh.open })).toBeNull()
    expect(screen.getByRole('button', { name: zh.acknowledge })).toBeTruthy()
  })

  it('reports completion when the toast fades without an action', () => {
    vi.useFakeTimers()
    const { skip } = mount({ ...notification, deepLink: { recordKind: 'draft', recordId: 'draft-1' } })
    act(() => { vi.runAllTimers() })
    expect(skip).toHaveBeenCalledWith(notification.id)
  })
})

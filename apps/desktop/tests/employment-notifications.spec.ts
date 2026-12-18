/** Main-side Employment notification guard, dedupe and click routing. */
import { describe, expect, it, vi } from 'vitest'
import { DesktopNotificationPresenter, type DesktopNotificationHandle, type DesktopNotificationWindow } from '../src/employment-notifications.ts'

function window(overrides: Partial<Pick<DesktopNotificationWindow, 'isDestroyed' | 'isFocused'>> = {}) {
  const send = vi.fn()
  const focus = vi.fn()
  const show = vi.fn()
  const value: DesktopNotificationWindow = {
    isDestroyed: overrides.isDestroyed ?? (() => false),
    isFocused: overrides.isFocused ?? (() => false),
    show, focus, webContents: { send },
  }
  return { value, send, focus, show }
}

function setup(supported = true) {
  const handles: { readonly handle: DesktopNotificationHandle; readonly click: () => void; readonly show: ReturnType<typeof vi.fn> }[] = []
  const create = vi.fn((options: { title: string; body: string }) => {
    let click: (() => void) | undefined
    const show = vi.fn()
    const handle: DesktopNotificationHandle = {
      once: (_event, listener) => { click = listener },
      show,
    }
    handles.push({ handle, click: () => { click?.() }, show })
    return { ...handle, options }
  })
  const presenter = new DesktopNotificationPresenter({ create, supported: () => supported, openChannel: 'open' })
  return { presenter, create, handles }
}

const request = {
  id: 'notification-1', title: 'Draft blocked', body: 'Answer required.',
  deepLink: { sessionId: 'session-1', taskId: 'task-1', recordKind: 'draft', recordId: 'draft-1' },
}

describe('DesktopNotificationPresenter', () => {
  it('shows one native notification while unfocused, dedupes by id and routes click to focus', () => {
    const { presenter, create, handles } = setup()
    const target = window()
    expect(presenter.show(target.value, request)).toBe(true)
    expect(create).toHaveBeenCalledWith({ title: 'Draft blocked', body: 'Answer required.' })
    expect(presenter.show(target.value, request)).toBe(false)
    expect(create).toHaveBeenCalledTimes(1)
    handles[0]?.click()
    expect(target.show).toHaveBeenCalledTimes(1)
    expect(target.focus).toHaveBeenCalledTimes(1)
    expect(target.send).toHaveBeenCalledWith('open', { id: request.id, deepLink: request.deepLink })
    expect(presenter.show(target.value, { ...request, id: 'notification-2', deepLink: { sessionId: 's2' } })).toBe(true)
    handles[1]?.click()
    expect(target.send).toHaveBeenLastCalledWith('open', { id: 'notification-2', deepLink: { sessionId: 's2' } })
  })

  it('skips focused, destroyed, unsupported and no-longer-live click targets', () => {
    const focused = window({ isFocused: () => true })
    expect(setup().presenter.show(focused.value, request)).toBe(false)
    const destroyed = window({ isDestroyed: () => true })
    expect(setup().presenter.show(destroyed.value, request)).toBe(false)
    expect(setup(false).presenter.show(window().value, request)).toBe(false)
    const { presenter, handles } = setup()
    let destroyedAfter = false
    const target = window({ isDestroyed: () => destroyedAfter })
    expect(presenter.show(target.value, request)).toBe(true)
    destroyedAfter = true
    handles[0]?.click()
    expect(target.focus).not.toHaveBeenCalled()
  })

  it('rejects malformed requests and deep links before creating a notification', () => {
    const { presenter, create } = setup()
    const target = window()
    expect(() => presenter.show(target.value, null)).toThrow('request is invalid')
    expect(() => presenter.show(target.value, [])).toThrow('request is invalid')
    expect(() => presenter.show(target.value, { ...request, id: '' })).toThrow('id is invalid')
    expect(() => presenter.show(target.value, { ...request, title: ' ' })).toThrow('title is invalid')
    expect(() => presenter.show(target.value, { ...request, body: 'x'.repeat(2_001) })).toThrow('body is invalid')
    expect(() => presenter.show(target.value, { ...request, deepLink: null })).toThrow('deepLink is invalid')
    expect(() => presenter.show(target.value, { ...request, deepLink: { sessionId: '' } })).toThrow('deepLink sessionId is invalid')
    expect(() => presenter.show(target.value, { ...request, deepLink: { taskId: 1 } })).toThrow('deepLink taskId is invalid')
    expect(() => presenter.show(target.value, { ...request, deepLink: { recordKind: 'bad' as never } })).toThrow()
    expect(create).not.toHaveBeenCalled()
  })
})

// @vitest-environment jsdom
/** User-selected credential filling stays in the current top-level login form and never submits. */
import { afterEach, expect, it, vi } from 'vitest'
import { browserLoginScript } from '../src/browser-login-fill.ts'

afterEach(() => { document.body.innerHTML = ''; vi.restoreAllMocks() })

it('fills one visible login form, emits input events, and returns only a boolean', () => {
  document.body.innerHTML = '<form><input type="email"><input type="password"><button>Login</button></form>'
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList)
  const submit = vi.fn()
  document.querySelector('form')!.addEventListener('submit', submit)
  const input = vi.fn()
  document.querySelector('input')!.addEventListener('input', input)
  expect(window.eval(browserLoginScript(location.origin, 'fixture@example.test', 'synthetic-password'))).toBe(true)
  expect(document.querySelector<HTMLInputElement>('input[type=email]')!.value).toBe('fixture@example.test')
  expect(document.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe('synthetic-password')
  expect(input).toHaveBeenCalledOnce()
  expect(submit).not.toHaveBeenCalled()
})

it('refuses a different origin, signup form or ambiguous password fields', () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList)
  for (const html of ['<input type="password" autocomplete="new-password">', '<input type="password"><input type="password">']) {
    document.body.innerHTML = html
    expect(window.eval(browserLoginScript(location.origin, 'user', 'secret'))).toBe(false)
  }
  document.body.innerHTML = '<input type="password">'
  expect(window.eval(browserLoginScript('https://different.example', 'user', 'secret'))).toBe(false)
  expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('')
})

it('fills the username step of a multi-page login without clicking Next', () => {
  document.body.innerHTML = '<form><input type="email"><button>Next</button></form>'
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList)
  expect(window.eval(browserLoginScript(location.origin, 'fixture@example.test', 'synthetic-password'))).toBe(true)
  expect(document.querySelector<HTMLInputElement>('input')!.value).toBe('fixture@example.test')
})

it('keeps a manually saved password label out of the username field', () => {
  document.body.innerHTML = '<form><input type="email" value="existing@example.test"><input type="password"></form>'
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue({ length: 1 } as DOMRectList)
  expect(window.eval(browserLoginScript(location.origin, undefined, 'synthetic-password'))).toBe(true)
  expect(document.querySelector<HTMLInputElement>('input[type=email]')!.value).toBe('existing@example.test')
  expect(document.querySelector<HTMLInputElement>('input[type=password]')!.value).toBe('synthetic-password')
})

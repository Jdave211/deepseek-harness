/** Desktop media permissions exclude external pages, subframes and unsupported media requests. */
import type { Session, WebContents } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { installMediaPermissions } from '../src/media-permissions.ts'

/** macOS media authorization status returned by the mocked system. */
type MediaStatus = 'not-determined' | 'granted' | 'denied' | 'restricted' | 'unknown'

const access = vi.hoisted(() => ({
  getMediaAccessStatus: vi.fn<(type: 'microphone' | 'camera' | 'screen') => MediaStatus>(() => 'granted'),
  askForMediaAccess: vi.fn<(type: 'microphone' | 'camera') => Promise<boolean>>(async () => true),
}))
vi.mock('electron', () => ({ systemPreferences: access }))
afterEach(() => { vi.unstubAllGlobals(); vi.resetAllMocks() })

function fixture(platform: NodeJS.Platform = 'darwin') {
  vi.stubGlobal('process', { ...process, platform })
  const setPermissionCheckHandler = vi.fn<Session['setPermissionCheckHandler']>()
  const setPermissionRequestHandler = vi.fn<Session['setPermissionRequestHandler']>()
  const primary = {} as WebContents
  installMediaPermissions({ setPermissionCheckHandler, setPermissionRequestHandler }, () => primary)
  return { primary, check: setPermissionCheckHandler.mock.calls[0]![0]!, request: setPermissionRequestHandler.mock.calls[0]![0]! }
}

it('allows only audio and video checks from the owned primary application frame', () => {
  const f = fixture(), audio = { isMainFrame: true, mediaType: 'audio' as const }, video = { isMainFrame: true, mediaType: 'video' as const }
  expect(f.check(f.primary, 'media', 'dsh-app://app', audio)).toBe(true)
  expect(f.check(f.primary, 'media', 'dsh-app://app', video)).toBe(true)
  expect(f.check(null, 'media', 'dsh-app://app', audio)).toBe(false)
  expect(f.check({} as WebContents, 'media', 'dsh-app://app', audio)).toBe(false)
  expect(f.check(f.primary, 'media', 'https://example.com', audio)).toBe(false)
  expect(f.check(f.primary, 'media', 'invalid', audio)).toBe(false)
  expect(f.check(f.primary, 'media', 'dsh-app://app', { ...audio, isMainFrame: false })).toBe(false)
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'unknown' })).toBe(false)
  expect(f.check(f.primary, 'clipboard-sanitized-write', 'dsh-app://app', audio)).toBe(true)
})

it('reports existing macOS authorization for each media kind', () => {
  const f = fixture()
  access.getMediaAccessStatus.mockImplementation(type => type === 'microphone' ? 'granted' : 'denied')
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'audio' })).toBe(true)
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'video' })).toBe(false)
  expect(access.getMediaAccessStatus).toHaveBeenCalledWith('microphone')
  expect(access.getMediaAccessStatus).toHaveBeenCalledWith('camera')
  access.getMediaAccessStatus.mockImplementation(type => type === 'microphone' ? 'denied' : 'granted')
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'audio' })).toBe(false)
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'video' })).toBe(true)
})

it.each([
  [['audio'], ['microphone']],
  [['video'], ['camera']],
  [['audio', 'video'], ['microphone', 'camera']],
] as const)('waits for the first macOS authorization decision for %s', async (mediaTypes, calls) => {
  const f = fixture(), decision = Promise.withResolvers<boolean>(), done = vi.fn()
  access.askForMediaAccess.mockReturnValue(decision.promise)
  f.request(f.primary, 'media', done, { isMainFrame: true, requestingUrl: 'dsh-app://app/', mediaTypes: [...mediaTypes] })
  expect(access.askForMediaAccess).toHaveBeenCalledWith(calls[0])
  expect(done).not.toHaveBeenCalled()
  decision.resolve(true)
  await vi.waitFor(() => { expect(done).toHaveBeenLastCalledWith(true) })
  for (const mediaType of calls) expect(access.askForMediaAccess).toHaveBeenCalledWith(mediaType)
})

it('requests macOS camera access and reports operating-system rejection', async () => {
  const f = fixture(), done = vi.fn(), details = { isMainFrame: true, requestingUrl: 'dsh-app://app/', mediaTypes: ['video'] as ('audio' | 'video')[] }
  f.request(f.primary, 'media', done, details)
  await vi.waitFor(() => { expect(done).toHaveBeenLastCalledWith(true) })
  expect(access.askForMediaAccess).toHaveBeenCalledWith('camera')
  access.askForMediaAccess.mockResolvedValueOnce(false)
  f.request(f.primary, 'media', done, details)
  await vi.waitFor(() => { expect(done).toHaveBeenLastCalledWith(false) })
  access.askForMediaAccess.mockRejectedValueOnce(new Error('permission denied'))
  f.request(f.primary, 'media', done, details)
  await vi.waitFor(() => { expect(done).toHaveBeenLastCalledWith(false) })
  for (const denied of [{ ...details, requestingUrl: 'https://example.com/' }, { ...details, isMainFrame: false },
    { isMainFrame: true, requestingUrl: 'dsh-app://app/' }, { ...details, mediaTypes: [] }]) {
    f.request(f.primary, 'media', done, denied); expect(done).toHaveBeenLastCalledWith(false)
  }
  f.request(f.primary, 'clipboard-sanitized-write', done, details)
  expect(done).toHaveBeenLastCalledWith(true)
})

it('stops a combined request when the first macOS authorization is denied', async () => {
  const f = fixture(), done = vi.fn()
  access.askForMediaAccess.mockResolvedValueOnce(false)
  f.request(f.primary, 'media', done, { isMainFrame: true, requestingUrl: 'dsh-app://app/', mediaTypes: ['audio', 'video'] })
  await vi.waitFor(() => { expect(done).toHaveBeenLastCalledWith(false) })
  expect(access.askForMediaAccess).toHaveBeenCalledTimes(1)
  expect(access.askForMediaAccess).toHaveBeenCalledWith('microphone')
})

it.each(['win32', 'linux'] as const)('leaves system authorization to Chromium on %s', (platform) => {
  const f = fixture(platform), done = vi.fn(), details = { isMainFrame: true, requestingUrl: 'dsh-app://app/' }
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'audio' })).toBe(true)
  expect(f.check(f.primary, 'media', 'dsh-app://app', { isMainFrame: true, mediaType: 'video' })).toBe(true)
  f.request(f.primary, 'media', done, { ...details, mediaTypes: ['audio', 'video'] })
  expect(done).toHaveBeenLastCalledWith(true)
  expect(access.askForMediaAccess).not.toHaveBeenCalled()
})

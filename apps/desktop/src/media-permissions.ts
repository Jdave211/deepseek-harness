/** Microphone and camera access belong to the primary application frame and the operating system. */
import { systemPreferences, type Session, type WebContents } from 'electron'

/** Media kinds the owned application frame may request. */
type MediaKind = 'audio' | 'video'

/** Check an application frame URL without accepting lookalike schemes or hosts. */
function applicationFrame(url: string): boolean {
  try {
    const parsed = new URL(url)
    return parsed.protocol === 'dsh-app:' && parsed.hostname === 'app'
  } catch (_error) { return false /* Invalid frame URLs cannot request media access. */ }
}

/** Whether a request names at least one supported media kind and nothing else. */
function supportedMedia(types: readonly string[]): types is readonly MediaKind[] {
  return types.length > 0 && types.every(type => type === 'audio' || type === 'video')
}

/** Operating-system permission that gates one media kind on macOS. */
function systemPermission(kind: MediaKind): boolean {
  if (process.platform !== 'darwin') return true
  return systemPreferences.getMediaAccessStatus(kind === 'audio' ? 'microphone' : 'camera') === 'granted'
}

/**
 * Handle microphone and camera requests from the owned application window; other permissions retain Electron's defaults.
 * @param session - application's browser session.
 * @param primary - current primary window contents, absent while no window is open.
 */
export function installMediaPermissions(session: Pick<Session, 'setPermissionCheckHandler' | 'setPermissionRequestHandler'>, primary: () => WebContents | undefined): void {
  session.setPermissionCheckHandler((contents, permission, origin, details) => {
    if (permission !== 'media') return true
    const media = details.mediaType
    return contents != null && contents === primary() && details.isMainFrame
      && applicationFrame(origin) && (media === 'audio' || media === 'video') && systemPermission(media)
  })
  session.setPermissionRequestHandler((contents, permission, callback, details) => {
    if (permission !== 'media') { callback(true); return }
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : []
    const allowed = contents === primary() && details.isMainFrame && applicationFrame(details.requestingUrl)
      && supportedMedia(mediaTypes)
    if (!allowed) { callback(false); return }
    if (process.platform !== 'darwin') { callback(true); return }
    const request = async (): Promise<boolean> => {
      for (const kind of mediaTypes) {
        if (!(await systemPreferences.askForMediaAccess(kind === 'audio' ? 'microphone' : 'camera'))) return false
      }
      return true
    }
    void request().then(callback, () => { callback(false) })
  })
}

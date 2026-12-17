/** Main-side Electron notification guard, focus check and dedupe for Employment alerts. @module */
import type { NotificationDeepLink } from '@deepseek-ai/dsh-employment-notifications/types'

/** One validated desktop notification request from the trusted product renderer. */
export interface DesktopNotificationRequest {
  readonly id: string
  readonly title: string
  readonly body: string
  readonly deepLink: NotificationDeepLink
}

/** Notification handle used by the presenter; Electron's Notification satisfies it. */
export interface DesktopNotificationHandle {
  once(event: 'click', listener: () => void): void
  show(): void
}

/** Target window methods needed for click-to-focus routing. */
export interface DesktopNotificationWindow {
  isDestroyed(): boolean
  isFocused(): boolean
  show(): void
  focus(): void
  webContents: { send(channel: string, payload: unknown): void }
}

/** Presenter dependencies kept injectable for boundary-double tests. */
export interface DesktopNotificationOptions {
  readonly create: (options: { readonly title: string; readonly body: string }) => DesktopNotificationHandle
  readonly supported: () => boolean
  readonly openChannel: string
}

function text(value: unknown, name: string, max: number): string {
  if (typeof value !== 'string' || value.trim() === '' || value.length > max) throw new Error(`desktop notification ${name} is invalid`)
  return value
}

const RECORD_KINDS: readonly NonNullable<NotificationDeepLink['recordKind']>[] = [
  'application', 'submission', 'posting', 'draft', 'outbound_message', 'outbound_contact', 'schedule_task',
  'interview_recording', 'interview_transcription',
]

function validateLink(value: unknown): NotificationDeepLink {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('desktop notification deepLink is invalid')
  const row = value as Record<string, unknown>
  const fields = ['sessionId', 'taskId', 'recordKind', 'recordId'] as const
  const out: { sessionId?: string; taskId?: string; recordKind?: NotificationDeepLink['recordKind']; recordId?: string } = {}
  for (const field of fields) {
    const fieldValue = row[field]
    if (fieldValue === undefined) continue
    if (typeof fieldValue !== 'string' || fieldValue.trim() === '' || fieldValue.length > 300) throw new Error(`desktop notification deepLink ${field} is invalid`)
    if (field === 'sessionId') out.sessionId = fieldValue
    else if (field === 'taskId') out.taskId = fieldValue
    else if (field === 'recordId') out.recordId = fieldValue
    else {
      if (!(RECORD_KINDS as readonly string[]).includes(fieldValue)) throw new Error('desktop notification deepLink recordKind is invalid')
      out.recordKind = fieldValue as NonNullable<NotificationDeepLink['recordKind']>
    }
  }
  return out
}

/** Guard Main-owned notifications: focused windows skip, ids dedupe and clicks focus the owning window. */
export class DesktopNotificationPresenter {
  private readonly shown = new Set<string>()

  /** @param options - Electron factory, support probe and click channel. */
  constructor(private readonly options: DesktopNotificationOptions) {}

  /**
   * Validate and show one notification when the owning window is unfocused.
   * @param window - owning product window.
   * @param input - renderer-supplied localized copy and deep link.
   * @returns whether a new native notification was shown.
   */
  show(window: DesktopNotificationWindow, input: unknown): boolean {
    if (typeof input !== 'object' || input === null || Array.isArray(input)) throw new Error('desktop notification request is invalid')
    const row = input as Record<string, unknown>
    const request: DesktopNotificationRequest = {
      id: text(row.id, 'id', 200),
      title: text(row.title, 'title', 500),
      body: text(row.body, 'body', 2_000),
      deepLink: validateLink(row.deepLink),
    }
    if (window.isDestroyed() || window.isFocused() || !this.options.supported() || this.shown.has(request.id)) return false
    this.shown.add(request.id)
    const notification = this.options.create({ title: request.title, body: request.body })
    notification.once('click', () => {
      if (window.isDestroyed()) return
      window.show()
      window.focus()
      window.webContents.send(this.options.openChannel, { id: request.id, deepLink: request.deepLink })
    })
    notification.show()
    return true
  }
}

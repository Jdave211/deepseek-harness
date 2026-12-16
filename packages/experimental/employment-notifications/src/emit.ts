import type { Context } from '@deepseek-ai/cordis'
import type { NotificationEmitResult, NotificationInput } from './types.ts'

/**
 * Emit a host-produced notification when the notification service is mounted.
 * A missing service is allowed for compositions without the notification row;
 * a store failure is logged and never converts the completed operation into an error.
 * @param ctx - Host context that may provide `employmentNotifications`.
 * @param input - typed event kind, severity, dedupe key and deep link.
 * @returns the emit result, or undefined when the service is absent or the write failed.
 */
export async function emitNotification(
  ctx: Context,
  input: NotificationInput,
): Promise<NotificationEmitResult | undefined> {
  const service = ctx.get('employmentNotifications')
  if (service === undefined) return undefined
  try {
    return await service.emit(input)
  } catch (error) {
    ctx.logger.warn(`employment-notifications: could not emit ${input.kind}`, error)
    return undefined
  }
}

/** Credential-free requests from the Desktop Host to Electron Main over their private process channel. @module */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { z } from 'zod'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'

const reply = z.object({ type: z.literal('employment-apply'), requestId: z.string(), value: z.unknown().optional(), error: z.string().optional() })

/** A failure safe to persist in a tool result. */
export class ApplyBrokerError extends HarnessError {
  /** @param message - Secret-free recovery guidance. */
  constructor(message: string, code = 'APPLY_BROKER_UNAVAILABLE') { super(message, code); this.name = 'ApplyBrokerError' }
}

/** Owns pending operations and their cancellation until Main replies or the parent disconnects. */
export class ApplyNativeClient {
  private readonly pending = new Map<string, { resolve(value: JsonValue): void; reject(error: Error): void }>()

  /** @param ctx - Plugin lifetime for the private process listeners. */
  constructor(ctx: Context) {
    const receive = (message: unknown): void => {
      const parsed = reply.safeParse(message)
      if (!parsed.success) return
      const pending = this.pending.get(parsed.data.requestId)
      if (pending === undefined) return
      if (parsed.data.error === undefined) {
        const value = z.json().safeParse(parsed.data.value)
        if (value.success) pending.resolve(value.data)
        else pending.reject(new ApplyBrokerError('The desktop returned invalid Apply data.'))
      }
      else if (parsed.data.error === 'APPLY_BROWSER_VERIFICATION_REQUIRED') {
        pending.reject(new ApplyBrokerError('The site requires verification or recovery. Complete the visible step in the existing tab, then take a fresh snapshot. Reconcile pending submissions before retrying.', parsed.data.error))
      } else pending.reject(new ApplyBrokerError('Apply operation stopped: ' + parsed.data.error + '. Check the saved permission; reconcile uncertain submissions before retrying.', parsed.data.error))
    }
    const disconnected = (): void => {
      for (const pending of this.pending.values()) pending.reject(new ApplyBrokerError('The desktop Apply broker disconnected. Reconcile pending submissions before retrying.'))
    }
    ctx.effect(() => {
      process.on('message', receive); process.on('disconnect', disconnected)
      return () => { process.off('message', receive); process.off('disconnect', disconnected); disconnected() }
    }, 'employment-apply: native channel')
  }

  /**
   * Send a broker operation; Main rejects UI-only password input and grant creation.
   * @param request - Model tool operation or trusted resume-context request.
   * @param signal - Caller lifetime; abort requests cancellation and waits for Main to settle.
   * @returns Credential-free broker result.
   */
  async request(request: object, signal: AbortSignal): Promise<JsonValue> {
    signal.throwIfAborted()
    if (process.send === undefined || !process.connected) throw new ApplyBrokerError('Apply browser tools need the Employment desktop application.')
    const requestId = randomUUID()
    const cancel = (): void => { if (process.connected) process.send?.({ type: 'employment-apply', requestId, cancel: true }) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await new Promise<JsonValue>((resolve, reject) => {
        this.pending.set(requestId, { resolve, reject })
        process.send?.({ type: 'employment-apply', requestId, request }, (error) => {
          if (error) reject(new ApplyBrokerError('The desktop Apply request could not be delivered.'))
        })
      })
    } finally { signal.removeEventListener('abort', cancel); this.pending.delete(requestId) }
  }
}

/** Credential-free requests from the Desktop Host to Electron Main over their private process channel. @module */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { HarnessError } from '@deepseek-ai/dsh-error'
import { z } from 'zod'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import type { ApplyBrokerContext, ApplyBrowserInterruption } from './types.ts'

const reply = z.object({
  type: z.literal('employment-apply'), requestId: z.string(), value: z.unknown().optional(), error: z.string().optional(),
  interruption: z.object({
    kind: z.enum(['authentication', 'verification', 'rate-limit', 'restricted']),
    message: z.string().min(1),
    next: z.string().min(1),
  }).optional(),
})

const defaultContext: ApplyBrokerContext = { taskId: 'host', sessionId: 'host' }

/** A failure safe to persist in a tool result. */
export class ApplyBrokerError extends HarnessError {
  /** Safe task-local blocker details when Main observed a browser interruption. */
  readonly interruption: ApplyBrowserInterruption | undefined

  /**
   * @param message - Secret-free recovery guidance.
   * @param code - Stable machine-readable failure code.
   * @param interruption - optional browser interruption to record on the task checkpoint.
   */
  constructor(message: string, code = 'APPLY_BROKER_UNAVAILABLE', interruption?: ApplyBrowserInterruption) {
    super(message, code)
    this.name = 'ApplyBrokerError'
    this.interruption = interruption
  }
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
      else if (parsed.data.error === 'APPLY_BROWSER_VERIFICATION_REQUIRED' || parsed.data.interruption !== undefined) {
        const interruption = parsed.data.interruption
        let message = 'The site requires verification or recovery. Complete the visible step in the existing tab, then take a fresh snapshot. Reconcile pending submissions before retrying.'
        if (interruption !== undefined) {
          const lead = interruption.kind === 'authentication' ? 'The site requires sign-in' : interruption.message
          message = `${lead} Complete the visible step in the existing tab, then take a fresh snapshot. Reconcile pending submissions before retrying.`
        }
        pending.reject(new ApplyBrokerError(message, parsed.data.error ?? 'APPLY_BROWSER_VERIFICATION_REQUIRED', interruption))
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
   * @param context - Trusted task/session/account identity derived by the Host.
   * @returns Credential-free broker result.
   */
  async request(request: object, signal: AbortSignal, context: ApplyBrokerContext = defaultContext): Promise<JsonValue> {
    signal.throwIfAborted()
    if (process.send === undefined || !process.connected) throw new ApplyBrokerError('Apply browser tools need the Employment desktop application.')
    const requestId = randomUUID()
    const cancel = (): void => { if (process.connected) process.send?.({ type: 'employment-apply', requestId, cancel: true }) }
    signal.addEventListener('abort', cancel, { once: true })
    try {
      return await new Promise<JsonValue>((resolve, reject) => {
        this.pending.set(requestId, { resolve, reject })
        process.send?.({ type: 'employment-apply', requestId, context, request }, (error) => {
          if (error) reject(new ApplyBrokerError('The desktop Apply request could not be delivered.'))
        })
      })
    } finally { signal.removeEventListener('abort', cancel); this.pending.delete(requestId) }
  }
}

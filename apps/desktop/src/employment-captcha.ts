/** Cancellable ownership of one paid solver attempt; cancellation cannot refund a task already accepted upstream. @module */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

/**
 * Run one official SDK attempt in a process that can be terminated completely.
 * @param key - Main-only API key.
 * @param kind - Supported challenge family.
 * @param url - Authorized challenge page.
 * @param siteKey - Public challenge key.
 * @param signal - Cancels the owned worker; charged provider work may already exist.
 * @returns The answer inside Main; callers inject it rather than returning it to a model.
 */
export async function solveEmploymentCaptcha(key: string, kind: 'recaptcha-v2' | 'turnstile', url: string,
  siteKey: string, signal: AbortSignal): Promise<{ token: string }> {
  signal.throwIfAborted()
  const worker = spawn(process.execPath, [fileURLToPath(new URL('./employment-captcha-worker.js', import.meta.url))], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
  })
  let answer: { token: string } | undefined
  let escalation: ReturnType<typeof setTimeout> | undefined
  const stop = (): void => {
    worker.kill('SIGTERM')
    escalation ??= setTimeout(() => { worker.kill('SIGKILL') }, 500)
  }
  const timeout = setTimeout(stop, 120_000)
  signal.addEventListener('abort', stop, { once: true })
  try {
    await new Promise<void>((resolve, reject) => {
      worker.once('error', () => { reject(new Error('CAPTCHA_WORKER_UNAVAILABLE')) })
      worker.on('message', (message: unknown) => {
        const parsed = z.object({ token: z.string().min(1) }).safeParse(message)
        if (parsed.success) answer = parsed.data
      })
      worker.once('close', (code) => { if (code === 0 && answer !== undefined) resolve(); else reject(new Error('CAPTCHA_ATTEMPT_FAILED')) })
      worker.send({ key, kind, url, siteKey }, (error) => { if (error) stop() })
    })
    signal.throwIfAborted()
    if (answer === undefined) throw new Error('CAPTCHA_ANSWER_UNAVAILABLE')
    return answer
  } finally {
    clearTimeout(timeout); if (escalation !== undefined) clearTimeout(escalation)
    signal.removeEventListener('abort', stop)
  }
}

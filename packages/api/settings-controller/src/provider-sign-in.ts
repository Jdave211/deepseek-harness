/** User-owned provider sign-in attempts over the settings API; secret answers travel inbound only. @module */
import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import { AuthorizationDeclinedError } from '@deepseek-ai/dsh-authorization'
import type { AuthorizationPrompt } from '@deepseek-ai/dsh-authorization/types'
import { RemoteError } from '@deepseek-ai/dsh-typert-protocol'
import type { ProviderSignInView, ProviderSignInId, ProviderSignInPromptId } from './types.ts'

interface Attempt {
  view: ProviderSignInView
  readonly controller: AbortController
  readonly timer: ReturnType<typeof setTimeout>
  answer?: { id: ProviderSignInPromptId; resolve(value: string): void }
}

/** Lifecycle owner for bounded, expiring sign-in attempts. Nothing is written to Session logs. */
export class ProviderSignIns {
  private readonly attempts = new Map<ProviderSignInId, Attempt>()

  /** @param ctx - authorization registry and plugin lifecycle owner. */
  constructor(private readonly ctx: Context) {
    ctx.effect(() => () => {
      for (const id of this.attempts.keys()) this.cancel(id)
    }, 'settings: cancel provider sign-ins')
  }

  /**
   * Start one account sign-in attempt for a provider route.
   * @param provider - catalog route id.
   * @param method - requested flow method.
   * @returns opaque attempt and current user prompt.
   */
  begin(provider: string, method: string): ProviderSignInView {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(provider) || method !== 'oauth') throw new RemoteError('gateway/bad-request', 'Invalid provider sign-in', {})
    const authorization = this.ctx.get('authorization')
    const key = credentialKey('llm-pi-ai', provider)
    const flow = authorization?.describe(key)
    if (authorization === undefined || !flow?.methods.some(item => item.id === method)) throw new RemoteError('settings/rejected', 'This provider does not offer account sign-in in this installation', { ns: 'provider-sign-in' })
    if (flow.inFlight || this.attempts.size >= 64) throw new RemoteError('settings/rejected', 'A provider sign-in is already running', { ns: 'provider-sign-in' })
    const id = randomUUID() as ProviderSignInId
    const controller = new AbortController()
    const timer = setTimeout(() => { this.cancel(id) }, 15 * 60_000)
    timer.unref()
    const attempt: Attempt = { controller, timer, view: { id, status: 'pending' } }
    this.attempts.set(id, attempt)
    void authorization.begin({ key, method, signal: controller.signal, interaction: {
      notify: (notice) => { attempt.view = { ...attempt.view, notice: { ...notice } } },
      prompt: prompt => this.prompt(attempt, prompt),
    } }).then((outcome) => {
      attempt.view = { id, status: outcome.status }
    }, () => {
      // `begin` reports withdrawal as a `cancelled` outcome, so only a genuine
      // flow failure reaches this rejection.
      attempt.view = { id, status: 'failed' }
    })
    return this.read(id)
  }

  /**
   * Read notices and pending questions without returning their answers.
   * @param id - opaque attempt id.
   * @returns notices and question, never its answer.
   */
  read(id: ProviderSignInId): ProviderSignInView {
    const attempt = this.attempts.get(id)
    if (attempt === undefined) throw new RemoteError('settings/rejected', 'Provider sign-in expired; start again', { ns: 'provider-sign-in' })
    return structuredClone(attempt.view)
  }

  /**
   * Answer the exact pending question.
   * @param id - attempt identity.
   * @param promptId - exact pending question.
   * @param value - user answer, never logged or returned.
   */
  answer(id: ProviderSignInId, promptId: ProviderSignInPromptId, value: string): void {
    const attempt = this.attempts.get(id)
    if (value.length > 16_384 || attempt?.answer?.id !== promptId) throw new RemoteError('gateway/bad-request', 'Provider question is no longer pending', {})
    const answer = attempt.answer
    delete attempt.answer
    const { prompt: _prompt, ...remaining } = attempt.view
    attempt.view = remaining
    answer.resolve(value)
  }

  /**
   * Withdraw one attempt; unknown or already withdrawn ids are harmless.
   * @param id - attempt to withdraw.
   */
  cancel(id: ProviderSignInId): void {
    const attempt = this.attempts.get(id)
    if (attempt === undefined) return
    clearTimeout(attempt.timer)
    // The controller's abort listener rejects a pending question and clears it.
    attempt.controller.abort()
    this.attempts.delete(id)
  }

  private prompt(attempt: Attempt, prompt: AuthorizationPrompt): Promise<string> {
    const id = randomUUID() as ProviderSignInPromptId
    return new Promise((resolve, reject) => {
      const abort = (): void => {
        delete attempt.answer
        const { prompt: _prompt, ...remaining } = attempt.view
        attempt.view = remaining
        clean()
        reject(new AuthorizationDeclinedError())
      }
      if (prompt.signal?.aborted || attempt.controller.signal.aborted) { reject(new AuthorizationDeclinedError()); return }
      const clean = (): void => {
        prompt.signal?.removeEventListener('abort', abort)
        attempt.controller.signal.removeEventListener('abort', abort)
      }
      attempt.answer = { id, resolve: (value) => { clean(); resolve(value) } }
      const promptOptions = prompt.kind === 'select'
        ? { options: prompt.options.map(option => ({ ...option })) }
        : {}
      const promptPlaceholder = prompt.kind !== 'select' && prompt.placeholder !== undefined
        ? { placeholder: prompt.placeholder }
        : {}
      attempt.view = { ...attempt.view, prompt: {
        id, kind: prompt.kind, message: prompt.message,
        ...promptOptions,
        ...promptPlaceholder,
      } }
      prompt.signal?.addEventListener('abort', abort, { once: true })
      attempt.controller.signal.addEventListener('abort', abort, { once: true })
    })
  }
}

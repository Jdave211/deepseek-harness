/** Local-helper authorization state, cancellation and provider-page opening belong to the catalogue lifetime. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { createSnapshotStore, type SnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { IntegrationSignInResult, LocalIntegration } from '../types.ts'

/** The latest management request for one helper. */
export interface SignInState {
  readonly busy: boolean
  readonly result?: IntegrationSignInResult
  readonly failed: boolean
}

/** Account actions shared by the guided setup pages. */
export interface IntegrationSignInFace {
  readonly hooks: { readonly integrationSignIn: SnapshotStore<Readonly<Partial<Record<LocalIntegration, SignInState>>>> }
  readonly signIn: (provider: LocalIntegration, action: 'begin' | 'check', email: string) => void
  readonly resetSignIn: (provider: LocalIntegration) => void
}

/** Ignores retired replies and cancels requests when their page configuration changes or the catalogue unloads. */
export class IntegrationSignInController {
  private readonly store = createSnapshotStore<Readonly<Partial<Record<LocalIntegration, SignInState>>>>({})
  private readonly pending = new Map<LocalIntegration, AbortController>()
  private disposed = false

  /** @param ctx - Client context carrying the generated integration sign-in Remote. */
  constructor(private readonly ctx: Context) {}

  /**
   * Expose the page's narrow account actions and state.
   * @returns stable callbacks and a bindable state source.
   */
  face(): IntegrationSignInFace {
    return { hooks: { integrationSignIn: this.store }, signIn: (provider, action, email) => { void this.run(provider, action, email) },
      resetSignIn: (provider) => { this.reset(provider) } }
  }

  /** Abort remaining management requests and prevent late browser navigation. */
  dispose(): void {
    this.disposed = true
    for (const controller of this.pending.values()) controller.abort()
    this.pending.clear()
  }

  private reset(provider: LocalIntegration): void {
    this.pending.get(provider)?.abort()
    this.pending.delete(provider)
    this.store.set({ ...this.store.getSnapshot(), [provider]: undefined })
  }

  private async run(provider: LocalIntegration, action: 'begin' | 'check', email: string): Promise<void> {
    if (this.pending.has(provider) || this.disposed) return
    const controller = new AbortController()
    this.pending.set(provider, controller)
    this.patch(provider, { busy: true, failed: false })
    try {
      const answer = await this.ctx.remote.integrationSignIn.run(provider, action, email, controller.signal)
      if (!this.current(provider, controller)) return
      this.patch(provider, answer.ok ? { busy: false, failed: false, result: answer.value } : { busy: false, failed: true })
      if (answer.ok && answer.value.phase === 'waiting') window.open(answer.value.url, '_blank', 'noopener,noreferrer')
    } catch (_requestFailed) {
      if (this.current(provider, controller)) this.patch(provider, { busy: false, failed: true })
    } finally {
      if (this.pending.get(provider) === controller) this.pending.delete(provider)
    }
  }

  private current(provider: LocalIntegration, controller: AbortController): boolean {
    return !this.disposed && this.pending.get(provider) === controller
  }

  private patch(provider: LocalIntegration, state: SignInState): void {
    this.store.set({ ...this.store.getSnapshot(), [provider]: state })
  }
}

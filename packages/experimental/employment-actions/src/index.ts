/**
 * Composition-level owner of durable Employment actions.
 *
 * The Host opens `employment_actions` once; task controllers, the browser
 * broker and Outbound dispatch share the same intents, budgets and attempts.
 * Electron Main owns native dispatch and receives the same action ID, but
 * never shares this in-process domain.
 * @module @deepseek-ai/dsh-employment-actions
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { ActionCore } from './core.ts'
import { ActionController, type JournalReader, type RecoveryOutcome } from './controller.ts'
import { actionsDomain } from './domain.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Durable Employment action intents, budgets and attempts. */
    employmentActions: EmploymentActions
  }
}

/** The `employmentActions` service. */
export class EmploymentActions extends Service {
  static inject = ['storageDomain']

  private domain: Domain<typeof actionsDomain> | undefined
  private instance: ActionCore | undefined
  private journal: JournalReader | undefined

  /** @param ctx - Host services carrying the storage domain facility. */
  constructor(ctx: Context) {
    super(ctx, 'employmentActions')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(actionsDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-actions: domain')
    this.domain = domain
    this.instance = new ActionCore(domain)
  }

  /** The action state machine over the open domain. */
  get core(): ActionCore {
    if (this.instance === undefined) throw new Error('employment-actions: the store is not open yet')
    return this.instance
  }

  /**
   * Attach the native journal reader used for restart recovery.
   * @param reader - reads one action's native journal state.
   * @returns the disposer detaching this reader.
   */
  attachJournal(reader: JournalReader): () => void {
    if (this.journal !== undefined) throw new Error('employment-actions: a journal reader is already attached')
    this.journal = reader
    return () => { if (this.journal === reader) this.journal = undefined }
  }

  /**
   * Recover every unknown or expired-dispatched action against the attached journal.
   * @returns one outcome per recoverable action.
   */
  async recoverAll(): Promise<RecoveryOutcome[]> {
    if (this.journal === undefined) throw new Error('employment-actions: no journal reader is attached')
    return await new ActionController(this.core, this.journal).recoverAll()
  }

  /** The open domain, for diagnostics and migration readers. */
  get storage(): Domain<typeof actionsDomain> {
    if (this.domain === undefined) throw new Error('employment-actions: the store is not open yet')
    return this.domain
  }
}

export default EmploymentActions
export { ActionCore } from './core.ts'
export { ActionController, type JournalReader, type RecoveryOutcome } from './controller.ts'
export { ActionRuntime, type ActionExecutor, type DispatchResult } from './runtime.ts'
export { actionsDomain, attemptKey } from './domain.ts'
export { RecoveryWakeup, type RecoveryWakeupOptions } from './wakeup.ts'
export type * from './types.ts'

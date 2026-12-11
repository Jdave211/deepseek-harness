/**
 * Composition-level owner of the durable Apply state.
 *
 * The Apply tools live inside the Apply agent preset, which is instantiated once
 * per Session, while the answer bank and application records are shared by every
 * Apply Session. This service opens the `employment_apply` domain once for the
 * whole Host process and hands the tools the same {@link ApplyCore}.
 * @module @deepseek-ai/dsh-employment-apply/src/store
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { ApplyPolicy } from '@deepseek-ai/dsh-employment-automation/policy'
import { ApplyCore, type ApplyLimits } from './apply-core.ts'
import { applyDomain } from './domain.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Durable Apply answer bank and application records shared by every Apply Session. */
    applyStore: ApplyStore
  }
}

/**
 * The `applyStore` service: one open domain, one owned answer bank and one set
 * of application records for the Host process.
 */
export class ApplyStore extends Service {
  static inject = ['storageDomain']

  private instance: ApplyCore | undefined

  /** @param ctx - Host services carrying the storage domain facility. */
  constructor(ctx: Context) {
    super(ctx, 'applyStore')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(applyDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-apply: domain')
    this.instance = new ApplyCore(domain, () => this.limits())
  }

  /** The caps in force for the next write, or undefined when no policy plugin is mounted. */
  private limits(): ApplyLimits | undefined {
    const policy: ApplyPolicy | undefined = this.ctx.get('applyPolicy')
    if (policy === undefined) return undefined
    const current = policy.current()
    return { perRun: current.perRun, weeklyCap: current.weeklyCap }
  }

  /**
   * The answer bank and application records over the open domain.
   * @returns the shared core.
   * @throws when read before startup finished.
   */
  get core(): ApplyCore {
    if (this.instance === undefined) throw new Error('employment-apply: the apply store is not open yet')
    return this.instance
  }
}

export default ApplyStore

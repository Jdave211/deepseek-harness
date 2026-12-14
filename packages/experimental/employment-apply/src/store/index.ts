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
import { brandString } from '@deepseek-ai/dsh-brand'
import type { ApplyPolicy } from '@deepseek-ai/dsh-employment-automation/policy'
import type { FactId, RoleId } from '@deepseek-ai/dsh-employment-memory'
import type {} from '@deepseek-ai/dsh-employment-memory/store'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { ApplyCore, type ApplyLimits } from '../apply-core.ts'
import type { ApplyApplication, ApplyPosting } from '../domain.ts'
import { applyDomain } from '../domain.ts'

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
export class ApplyStore extends TypertRemoteService {
  static inject = ['storageDomain']

  private instance: ApplyCore | undefined

  /** @param ctx - Host services carrying the storage domain facility. */
  constructor(ctx: Context) {
    super(ctx, 'applyStore', { namespace: 'apply' })
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(applyDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-apply: domain')
    this.instance = new ApplyCore(domain, () => this.limits(), {
      factVersion: factId => this.ctx.get('memoryStore')?.core.getFact(brandString<FactId>(factId))?.version,
      hasRole: roleId => this.ctx.get('memoryStore')?.core.getRole(brandString<RoleId>(roleId)) !== undefined,
    })
    await this.instance.reconcileDuplicates()
  }

  /** The caps in force for the next write, or undefined when no policy plugin is mounted. */
  private limits(): ApplyLimits | undefined {
    const policy: ApplyPolicy | undefined = this.ctx.get('applyPolicy')
    if (policy === undefined) return undefined
    const current = policy.current()
    return { perRun: current.perRun, weeklyCap: current.weeklyCap }
  }

  /**
   * Read every application record for the pipeline page.
   * @returns the records, newest first.
   */
  @Remote('applications')
  // oxlint-disable-next-line typescript/require-await -- Remote callers expect a promise result
  async remoteApplications(): Promise<ApplyApplication[]> {
    return this.core.listApplications()
  }

  /**
   * Read every sourced posting.
   * @returns the postings, newest first.
   */
  @Remote('postings')
  // oxlint-disable-next-line typescript/require-await -- Remote callers expect a promise result
  async remotePostings(): Promise<ApplyPosting[]> {
    return this.core.listPostings()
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

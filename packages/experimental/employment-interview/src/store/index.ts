/**
 * Composition-level owner of Interview preparation state.
 *
 * The service opens the Interview-owned domain once for the Host process and
 * exposes a read-only selector over main memory. Apply and Outbound never
 * receive this service.
 * @module @deepseek-ai/dsh-employment-interview/store
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { MemorySelector } from '@deepseek-ai/dsh-employment-memory'
import type {} from '@deepseek-ai/dsh-employment-memory/store'
import Schema from '@deepseek-ai/schemastery'
import { InterviewCore } from './core.ts'
import { interviewDomain } from './domain.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Interview-owned preparation scopes and import snapshots. */
    interviewStore: InterviewStore
  }
}

/** Bounds chosen by the Interview deployment. */
export interface Config {
  /** Maximum job-description characters in one imported role. */
  maxJdChars?: number
}

/** Resolved Interview import bounds. */
export type ResolvedConfig = Config & Required<Pick<Config, 'maxJdChars'>>

/** Loader validation and defaults for Interview import bounds. */
export const Config: Schema<Config, ResolvedConfig> = Schema.object({
  maxJdChars: Schema.number().step(1).min(0).max(100_000).default(4_000),
})

/** The `interviewStore` service. */
export class InterviewStore extends Service {
  static inject = ['storageDomain', 'memoryStore']
  static Config = Config

  private domain: Domain<typeof interviewDomain> | undefined
  private instance: InterviewCore | undefined
  private readonly limits: ResolvedConfig

  /**
   * @param ctx - Host services carrying storage and main memory.
   * @param config - import bounds.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'interviewStore')
    this.limits = Config(config)
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(interviewDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-interview: domain')
    this.domain = domain
    this.instance = new InterviewCore(domain, this.selector())
  }

  /** Selector over main memory bounded by the Interview configuration. */
  private selector(): MemorySelector {
    return this.ctx.memoryStore.selector({ maxJdChars: this.limits.maxJdChars })
  }

  /** The preparation and import operations. */
  get core(): InterviewCore {
    if (this.instance === undefined) throw new Error('employment-interview: the store is not open yet')
    return this.instance
  }

  /** Ensure the open domain is returned for diagnostics and migration readers. */
  get storage(): Domain<typeof interviewDomain> {
    if (this.domain === undefined) throw new Error('employment-interview: the store is not open yet')
    return this.domain
  }
}

export default InterviewStore
export { InterviewCore } from './core.ts'
export { interviewDomain } from './domain.ts'
export type * from '../practice.ts'

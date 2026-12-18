/**
 * Composition-level owner of shared main memory.
 *
 * Apply and Outbound Sessions mount their own tool plugins, but the candidate
 * facts, employers, roles and artifacts belong to one Host-wide domain. The
 * Interview harness reads this store only through {@link MemorySelector}.
 * @module @deepseek-ai/dsh-employment-memory
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { MemoryCore } from '../core.ts'
import { memoryDomain } from '../domain.ts'
import { MemorySelector, type EpisodicSource, type SelectorLimits } from '../selector.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Durable main memory shared by Apply and Outbound. */
    memoryStore: MemoryStore
  }
}

/** The `memoryStore` service: one open domain for the Host process. */
export class MemoryStore extends Service {
  static inject = ['storageDomain']

  private domain: Domain<typeof memoryDomain> | undefined
  private instance: MemoryCore | undefined

  /** @param ctx - Host services carrying the storage domain facility. */
  constructor(ctx: Context) {
    super(ctx, 'memoryStore')
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(memoryDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-memory: domain')
    this.domain = domain
    this.instance = new MemoryCore(domain)
  }

  /** The shared core over the open domain. */
  get core(): MemoryCore {
    if (this.instance === undefined) throw new Error('employment-memory: the store is not open yet')
    return this.instance
  }

  /** The open domain, for consumers that build their own read view. */
  get storage(): Domain<typeof memoryDomain> {
    if (this.domain === undefined) throw new Error('employment-memory: the store is not open yet')
    return this.domain
  }

  /**
   * Build the read-only selector used by Interview preparation.
   * @param limits - import bounds chosen by the Interview consumer.
   * @param episodic - optional episodic reader supplied by the Interview consumer.
   * @returns a selector over this store.
   */
  selector(limits: SelectorLimits, episodic?: EpisodicSource): MemorySelector {
    return new MemorySelector(this.core, limits, episodic)
  }
}

export default MemoryStore
export { MemoryCore } from '../core.ts'
export { MemorySelector } from '../selector.ts'
export type {
  EpisodeSummary, EpisodicKind, EpisodicSource, SelectorLimits, SelectorQuery, SelectionResult,
} from '../selector.ts'
export type * from '../types.ts'

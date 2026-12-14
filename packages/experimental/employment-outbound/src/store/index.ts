/** Composition-level owner of the durable Outbound state. @module */
import { Service, type Context } from '@deepseek-ai/cordis'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import { OutboundCore } from '../core.ts'
import { outboundDomain } from '../domain.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Durable outbound contacts, suppressions, messages and threads. */
    outboundStore: OutboundStore
  }
}

/** One open outbound domain for the Host process. */
export class OutboundStore extends Service {
  static inject = ['storageDomain']

  private instance: OutboundCore | undefined

  /** @param ctx - Host services carrying the storage domain facility. */
  constructor(ctx: Context) {
    super(ctx, 'outboundStore')
  }

  protected async [Service.init](): Promise<void> {
    const domain: Domain<typeof outboundDomain> = await this.ctx.storageDomain.open(outboundDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-outbound: domain')
    this.instance = new OutboundCore(domain)
  }

  /** The outbound core over the open domain. */
  get core(): OutboundCore {
    if (this.instance === undefined) throw new Error('employment-outbound: the store is not open yet')
    return this.instance
  }
}

export default OutboundStore

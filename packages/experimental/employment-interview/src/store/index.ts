/**
 * Composition-level owner of Interview preparation state.
 *
 * The service opens the Interview-owned domain once for the Host process and
 * exposes a read-only selector over main memory. Apply and Outbound never
 * receive this service.
 * @module @deepseek-ai/dsh-employment-interview/store
 */

import { Service, type Context } from '@deepseek-ai/cordis'
import { Remote, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type { Domain } from '@deepseek-ai/dsh-storage-domain'
import type { MemorySelector } from '@deepseek-ai/dsh-employment-memory'
import type { ImportedContent } from '@deepseek-ai/dsh-employment-memory/types'
import type {} from '@deepseek-ai/dsh-employment-memory/store'
import type {} from '@deepseek-ai/dsh-employment-apply/store'
import type {} from '@deepseek-ai/dsh-employment-outbound/store'
import Schema from '@deepseek-ai/schemastery'
import { InterviewCore } from './core.ts'
import { InterviewRealtimeRegistry } from '../realtime.ts'
import { InterviewEpisodicSource } from '../episodes.ts'
import type { InterviewContextImport, InterviewContextView } from '../types.ts'
import type { InterviewImportView } from '../practice.ts'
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

/** Clip untrusted import text for the drawer summary. */
function clipSummary(value: string, max = 280): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`
}

/** Project one import snapshot into the plain wire shape the drawer renders. */
function projectImport(item: InterviewImportView): InterviewContextImport {
  const content: ImportedContent = item.content
  let sourceId: string
  let version: number
  let title: string
  let summary: string
  switch (content.kind) {
    case 'fact':
      sourceId = content.factId
      version = content.version
      title = `${content.category}: ${content.key}`
      summary = content.statement
      break
    case 'role':
      sourceId = content.roleId
      version = content.revision
      title = content.title
      summary = content.jdExcerpt ?? `Role captured from ${content.jdSha256.slice(0, 12)}`
      break
    case 'company':
      sourceId = content.companyId
      version = content.revision
      title = content.name
      summary = `Employer record revision ${String(content.revision)}`
      break
    case 'resume':
      sourceId = content.artifactId
      version = content.revision
      title = content.label ?? `Resume ${content.artifactId.slice(0, 8)}`
      summary = `Submitted resume with ${String(content.factRevisions.length)} bound fact version(s)`
        + (content.sha256 === undefined ? '' : `; sha256 ${content.sha256.slice(0, 12)}`)
      break
    case 'correspondence':
      sourceId = content.messageId
      version = content.revision
      title = content.subject
      summary = `To ${content.contactName} <${content.contactAddress}>: ${content.body}`
        + (content.replyText === undefined ? '' : ` | Reply: ${content.replyText}`)
      break
  }
  return {
    id: item.id,
    kind: content.kind,
    sourceId,
    version,
    title,
    summary: clipSummary(summary),
    importedAt: item.importedAt,
    stale: item.stale,
    inScope: item.inScope,
  }
}

/** The `interviewStore` service. */
export class InterviewStore extends TypertRemoteService {
  static inject = ['storageDomain', 'memoryStore']
  static Config = Config

  private domain: Domain<typeof interviewDomain> | undefined
  private instance: InterviewCore | undefined
  private readonly limits: ResolvedConfig
  /** Provider registry for realtime adapters; the realtime plugin registers a built-in adapter only when enabled and consented. */
  readonly realtime: InterviewRealtimeRegistry = new InterviewRealtimeRegistry()

  /**
   * @param ctx - Host services carrying storage and main memory.
   * @param config - import bounds.
   */
  constructor(ctx: Context, config: Config = {}) {
    super(ctx, 'interviewStore', { namespace: 'interview' })
    this.limits = Config(config)
  }

  protected async [Service.init](): Promise<void> {
    const domain = await this.ctx.storageDomain.open(interviewDomain)
    this.ctx.effect(() => () => domain.close(), 'employment-interview: domain')
    this.domain = domain
    this.instance = new InterviewCore(domain, this.selector())
  }

  /** Selector over main memory and permitted episodic records bounded by the Interview configuration. */
  private selector(): MemorySelector {
    const episodic = new InterviewEpisodicSource(
      this.ctx.memoryStore.core,
      this.ctx.get('applyStore')?.core,
      this.ctx.get('outboundStore')?.core,
    )
    return this.ctx.memoryStore.selector({ maxJdChars: this.limits.maxJdChars }, episodic)
  }

  /** The preparation and import operations. */
  get core(): InterviewCore {
    if (this.instance === undefined) throw new Error('employment-interview: the store is not open yet')
    return this.instance
  }

  /**
   * Read the active preparation and its imports for the client context drawer.
   * @returns the active preparation summary and import snapshots, empty when no preparation is active.
   */
  @Remote('context')
  // oxlint-disable-next-line typescript/require-await -- Remote callers expect a promise result
  async remoteContext(): Promise<InterviewContextView> {
    const preparation = this.core.activePreparation()
    if (preparation === undefined) return { imports: [] }
    return {
      preparation: {
        id: preparation.id,
        ...preparation.roleId === undefined ? {} : { roleId: preparation.roleId },
        ...preparation.companyId === undefined ? {} : { companyId: preparation.companyId },
        revision: preparation.revision,
        updatedAt: preparation.updatedAt,
      },
      imports: this.core.importViews(preparation).map(projectImport),
    }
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

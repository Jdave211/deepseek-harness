/**
 * Read-only episodic source for Interview preparation.
 *
 * The source exposes immutable submitted-resume metadata and selected sent
 * correspondence inside a preparation scope. It has no write route and never
 * exposes drafts, failed sends, credentials or unrelated messages. Suppression
 * blocks future outreach only; sent history stays selectable after a contact
 * opts out. Unbound records count as general, matching fact selection.
 * @module @deepseek-ai/dsh-employment-interview/episodes
 */

import { brandString } from '@deepseek-ai/dsh-brand'
import type {
  ArtifactId, CompanyId, FactId, ImportedCorrespondence, ImportedResume, InterviewScope, RoleId,
} from '@deepseek-ai/dsh-employment-memory/types'
import type {
  EpisodeSummary, EpisodicKind, EpisodicSource, SelectionResult, SelectorQuery,
} from '@deepseek-ai/dsh-employment-memory'
import type { MemoryCore } from '@deepseek-ai/dsh-employment-memory'

/** Minimal read view of an Apply core. */
interface ApplyEpisodeCore {
  listApplications(): readonly {
    readonly id: string
    readonly company: string
    readonly role: string
    readonly status: string
    readonly submittedAt?: number | undefined
    readonly resumeArtifactId?: string | undefined
    readonly resumeSha256?: string | undefined
    readonly updatedAt: number
  }[]
  submissions(): readonly {
    readonly id: string
    readonly applicationId: string
    readonly state: string
    readonly roleId?: string | undefined
    readonly resumeArtifactId: string
    readonly resumeSha256: string
    readonly createdAt: number
  }[]
}

/** Minimal read view of an Outbound core. */
interface OutboundEpisodeCore {
  listMessages(): readonly {
    readonly id: string
    readonly contactId: string
    readonly threadId?: string | undefined
    readonly companyId?: string | undefined
    readonly roleId?: string | undefined
    readonly subject: string
    readonly body: string
    readonly revision: number
    readonly status: string
    readonly sentAt?: number | undefined
    readonly createdAt: number
    readonly updatedAt: number
    readonly providerMessageId?: string | undefined
    readonly providerThreadId?: string | undefined
  }[]
  listContacts(): readonly { readonly id: string; readonly name: string; readonly address: string }[]
  listThreads(): readonly {
    readonly id: string
    readonly providerThreadId: string
    readonly lastMessageAt: number
    readonly lastReplyAt?: number | undefined
    readonly lastReplyText?: string | undefined
    readonly updatedAt: number
  }[]
}

interface ResumeRecord {
  readonly sourceId: string
  readonly version: number
  readonly roleId?: RoleId | undefined
  readonly companyId?: CompanyId | undefined
  readonly sha256?: string | undefined
  readonly reference?: string | undefined
  readonly label?: string | undefined
  readonly factRevisions: readonly { readonly factId: FactId; readonly version: number }[]
  readonly createdAt: number
}

interface CorrespondenceRecord {
  readonly sourceId: string
  readonly version: number
  readonly threadId?: string | undefined
  readonly contactName: string
  readonly contactAddress: string
  readonly companyId?: CompanyId | undefined
  readonly roleId?: RoleId | undefined
  readonly subject: string
  readonly body: string
  readonly sentAt: number
  readonly providerMessageId?: string | undefined
  readonly providerThreadId?: string | undefined
  readonly replyText?: string | undefined
  readonly replyAt?: number | undefined
}

/** Clip untrusted text for bounded summaries. */
function clip(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`
}

/**
 * Episodic reader over memory artifacts and optional Apply/Outbound stores.
 */
export class InterviewEpisodicSource implements EpisodicSource {
  /**
   * @param memory - main-memory core for resume artifacts and role lookups.
   * @param apply - optional Apply core for confirmed submission metadata.
   * @param outbound - optional Outbound core for sent correspondence.
   */
  constructor(
    private readonly memory: MemoryCore,
    private readonly apply?: ApplyEpisodeCore,
    private readonly outbound?: OutboundEpisodeCore,
  ) {}

  /** Whether role/company/time scope admits one episode. */
  private visible(scope: InterviewScope, roleId: RoleId | undefined, companyId: CompanyId | undefined, at: number): boolean {
    // An unbound record is general: visible under a role or company scope unless it names a different one.
    if (scope.roleId === undefined ? roleId !== undefined : roleId !== undefined && roleId !== scope.roleId) return false
    if (scope.companyId === undefined ? companyId !== undefined : companyId !== undefined && companyId !== scope.companyId) return false
    if (scope.from !== undefined && at < scope.from) return false
    if (scope.to !== undefined && at > scope.to) return false
    return true
  }

  /** Resolve a role's employer without inventing a role binding. */
  private companyFor(roleId: RoleId | undefined): CompanyId | undefined {
    if (roleId === undefined) return undefined
    return this.memory.getRole(roleId)?.companyId
  }

  /** Build current resume records from memory artifacts and submitted applications. */
  private resumes(): ResumeRecord[] {
    const records = new Map<string, ResumeRecord>()
    for (const artifact of this.memory.listArtifacts('resume')) {
      const roleId = artifact.roleId
      const companyId = this.companyFor(roleId)
      const companyFields = companyId === undefined ? {} : { companyId }
      records.set(artifact.id, {
        sourceId: artifact.id,
        version: 1,
        ...roleId === undefined ? {} : { roleId },
        ...companyFields,
        ...artifact.sha256 === undefined ? {} : { sha256: artifact.sha256 },
        ...artifact.reference === undefined ? {} : { reference: artifact.reference },
        label: artifact.reference ?? `Resume ${artifact.id.slice(0, 8)}`,
        factRevisions: artifact.factRevisions,
        createdAt: artifact.createdAt,
      })
    }
    if (this.apply !== undefined) {
      const submissions = this.apply.submissions()
      const confirmedByApplication = new Map<string, (typeof submissions)[number]>()
      for (const submission of submissions) {
        if (submission.state !== 'confirmed') continue
        const previous = confirmedByApplication.get(submission.applicationId)
        if (previous === undefined || submission.createdAt > previous.createdAt) {
          confirmedByApplication.set(submission.applicationId, submission)
        }
      }
      const applications = this.apply.listApplications()
      for (const application of applications) {
        const submission = confirmedByApplication.get(application.id)
        const artifactId = application.resumeArtifactId ?? submission?.resumeArtifactId
        const sha256 = application.resumeSha256 ?? submission?.resumeSha256
        if (artifactId === undefined || sha256 === undefined) continue
        if (application.status !== 'submitted' && submission === undefined) continue
        const roleId = submission?.roleId === undefined ? undefined : brandString<RoleId>(submission.roleId)
        const existing = records.get(artifactId)
        const recordRoleId = roleId ?? existing?.roleId
        const recordCompanyId = roleId === undefined ? existing?.companyId : this.companyFor(roleId)
        const recordRoleFields = recordRoleId === undefined ? {} : { roleId: recordRoleId }
        const recordCompanyFields = recordCompanyId === undefined ? {} : { companyId: recordCompanyId }
        records.set(artifactId, {
          sourceId: artifactId,
          version: existing?.version ?? 1,
          ...recordRoleFields,
          ...recordCompanyFields,
          sha256,
          ...existing?.reference === undefined ? {} : { reference: existing.reference },
          label: `${application.company} — ${application.role}`,
          factRevisions: existing?.factRevisions ?? [],
          createdAt: existing?.createdAt ?? application.submittedAt ?? submission?.createdAt ?? application.updatedAt,
        })
      }
    }
    return [...records.values()].sort((left, right) => right.createdAt - left.createdAt || left.sourceId.localeCompare(right.sourceId))
  }

  /** Build current correspondence records from sent Outbound messages. */
  private correspondence(): CorrespondenceRecord[] {
    const outbound = this.outbound
    if (outbound === undefined) return []
    const contacts = new Map(outbound.listContacts().map(contact => [contact.id, contact]))
    const threads = outbound.listThreads()
    const byId = new Map(threads.map(thread => [thread.id, thread]))
    const byProvider = new Map(threads.map(thread => [thread.providerThreadId, thread]))
    const result: CorrespondenceRecord[] = []
    for (const message of outbound.listMessages()) {
      if (message.status !== 'sent') continue
      const contact = contacts.get(message.contactId)
      if (contact === undefined) continue
      let thread: (typeof threads)[number] | undefined
      if (message.threadId !== undefined) thread = byId.get(message.threadId)
      else if (message.providerThreadId !== undefined) thread = byProvider.get(message.providerThreadId)
      const version = Math.max(1, message.updatedAt, thread?.updatedAt ?? 0)
      const threadId = thread?.id ?? message.threadId
      const providerThreadId = message.providerThreadId ?? thread?.providerThreadId
      result.push({
        sourceId: message.id,
        version,
        ...threadId === undefined ? {} : { threadId },
        contactName: contact.name,
        contactAddress: contact.address,
        ...message.companyId === undefined ? {} : { companyId: brandString<CompanyId>(message.companyId) },
        ...message.roleId === undefined ? {} : { roleId: brandString<RoleId>(message.roleId) },
        subject: message.subject,
        body: message.body,
        sentAt: message.sentAt ?? message.createdAt,
        ...message.providerMessageId === undefined ? {} : { providerMessageId: message.providerMessageId },
        ...providerThreadId === undefined ? {} : { providerThreadId },
        ...thread?.lastReplyText === undefined ? {} : { replyText: thread.lastReplyText },
        ...thread?.lastReplyAt === undefined ? {} : { replyAt: thread.lastReplyAt },
      })
    }
    return result.sort((left, right) => right.sentAt - left.sentAt || left.sourceId.localeCompare(right.sourceId))
  }

  /**
   * Current version of one episodic source.
   * @param kind - episode kind.
   * @param id - source identity.
   * @returns version, or undefined when absent.
   */
  currentVersion(kind: EpisodicKind, id: string): number | undefined {
    if (kind === 'resume') return this.resumes().find(record => record.sourceId === id)?.version
    return this.correspondence().find(record => record.sourceId === id)?.version
  }

  /**
   * Search episodic records inside the preparation scope.
   * @param scope - preparation scope.
   * @param query - text and limit.
   * @returns bounded summaries, newest first.
   */
  search(scope: InterviewScope, query: SelectorQuery): EpisodeSummary[] {
    const terms = query.text?.toLowerCase().split(/\s+/u).filter(term => term.length > 0) ?? []
    const limit = Math.max(1, Math.min(query.limit ?? 12, 50))
    const matches = (haystack: string): boolean => terms.every(term => haystack.toLowerCase().includes(term))
    const resumes: EpisodeSummary[] = this.resumes()
      .filter(record => this.visible(scope, record.roleId, record.companyId, record.createdAt))
      .map(record => ({
        kind: 'resume' as const,
        sourceId: record.sourceId,
        version: record.version,
        title: record.label ?? `Resume ${record.sourceId.slice(0, 8)}`,
        summary: clip(`Submitted resume with ${String(record.factRevisions.length)} bound fact version(s)`
          + (record.sha256 === undefined ? '' : `; sha256 ${record.sha256.slice(0, 12)}`), 240),
        observedAt: record.createdAt,
        ...record.roleId === undefined ? {} : { roleId: record.roleId },
        ...record.companyId === undefined ? {} : { companyId: record.companyId },
      }))
      .filter(episode => matches(`${episode.title} ${episode.summary}`))
    const correspondence: EpisodeSummary[] = this.correspondence()
      .filter(record => this.visible(scope, record.roleId, record.companyId, record.sentAt))
      .map(record => ({
        kind: 'correspondence' as const,
        sourceId: record.sourceId,
        version: record.version,
        title: record.subject,
        summary: clip(`To ${record.contactName} <${record.contactAddress}>: ${record.body}`
          + (record.replyText === undefined ? '' : ` | Reply: ${record.replyText}`), 240),
        observedAt: record.sentAt,
        ...record.roleId === undefined ? {} : { roleId: record.roleId },
        ...record.companyId === undefined ? {} : { companyId: record.companyId },
      }))
      .filter(episode => matches(`${episode.title} ${episode.summary}`))
    return [...resumes, ...correspondence]
      .sort((left, right) => right.observedAt - left.observedAt || left.sourceId.localeCompare(right.sourceId))
      .slice(0, limit)
  }

  /**
   * Select one episodic snapshot for import.
   * @param scope - preparation scope.
   * @param kind - episode kind.
   * @param id - source identity.
   * @param version - exact current version, or omitted.
   * @returns snapshot or refusal.
   */
  select(scope: InterviewScope, kind: EpisodicKind, id: string, version?: number): SelectionResult {
    if (kind === 'resume') {
      const record = this.resumes().find(candidate => candidate.sourceId === id)
      if (record === undefined) return { ok: false, reason: `resume ${id} is not a submitted resume version` }
      if (version !== undefined && version !== record.version) {
        return { ok: false, reason: `resume ${id} is at version ${String(record.version)}, not ${String(version)}` }
      }
      if (!this.visible(scope, record.roleId, record.companyId, record.createdAt)) {
        return { ok: false, reason: `resume ${id} is outside the preparation scope` }
      }
      const content: ImportedResume = {
        kind: 'resume',
        artifactId: brandString<ArtifactId>(record.sourceId),
        revision: record.version,
        ...record.roleId === undefined ? {} : { roleId: record.roleId },
        ...record.companyId === undefined ? {} : { companyId: record.companyId },
        ...record.sha256 === undefined ? {} : { sha256: record.sha256 },
        ...record.reference === undefined ? {} : { reference: record.reference },
        ...record.label === undefined ? {} : { label: record.label },
        factRevisions: record.factRevisions,
        createdAt: record.createdAt,
      }
      return { ok: true, content }
    }
    const record = this.correspondence().find(candidate => candidate.sourceId === id)
    if (record === undefined) return { ok: false, reason: `correspondence ${id} is not a sent outbound message` }
    if (version !== undefined && version !== record.version) {
      return { ok: false, reason: `correspondence ${id} is at version ${String(record.version)}, not ${String(version)}` }
    }
    if (!this.visible(scope, record.roleId, record.companyId, record.sentAt)) {
      return { ok: false, reason: `correspondence ${id} is outside the preparation scope` }
    }
    const content: ImportedCorrespondence = {
      kind: 'correspondence',
      messageId: record.sourceId,
      revision: record.version,
      ...record.threadId === undefined ? {} : { threadId: record.threadId },
      contactName: record.contactName,
      contactAddress: record.contactAddress,
      ...record.companyId === undefined ? {} : { companyId: record.companyId },
      ...record.roleId === undefined ? {} : { roleId: record.roleId },
      subject: record.subject,
      body: record.body,
      sentAt: record.sentAt,
      ...record.providerMessageId === undefined ? {} : { providerMessageId: record.providerMessageId },
      ...record.providerThreadId === undefined ? {} : { providerThreadId: record.providerThreadId },
      ...record.replyText === undefined ? {} : { replyText: record.replyText },
      ...record.replyAt === undefined ? {} : { replyAt: record.replyAt },
    }
    return { ok: true, content }
  }
}

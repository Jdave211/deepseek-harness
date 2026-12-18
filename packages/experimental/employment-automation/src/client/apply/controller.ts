/** Native Apply setup operations own public state; plaintext input is never retained in this store. @module */
import { createSnapshotStore } from '@deepseek-ai/dsh-client-store'
import type { ApplyDesktopBridge, ApplyState, ApplyUserRequest } from '@deepseek-ai/dsh-employment-apply/types'

/** User-facing public setup state. */
export interface ApplySetupState {
  readonly data?: ApplyState
  readonly busy: boolean
  readonly result?: 'saved' | 'failed'
}

/** One controller per plugin activation; views receive callbacks and the shared store. */
export class ApplySetupController {
  /** Public metadata only; form secrets stay outside this store. */
  readonly state = createSnapshotStore<ApplySetupState>({ busy: false })
  /** @param bridge - Trusted desktop API; absent in ordinary Web deployments. */
  constructor(readonly bridge: ApplyDesktopBridge | undefined,
    private readonly saveCredential?: (reference: string, value: string) => Promise<boolean>) {}

  /** Report a rejected import without retaining its content. */
  fail(): void { this.state.set({ ...this.state.getSnapshot(), busy: false, result: 'failed' }) }

  /**
   * Save user input directly to Main, or read public state.
   * @param request - Trusted product UI operation.
   * @param before - Optional credential-store write completed before changing public configuration.
   * @returns Whether Main accepted the operation.
   */
  async request(request: ApplyUserRequest, before?: () => Promise<void>): Promise<boolean> {
    if (this.bridge === undefined || this.state.getSnapshot().busy) return false
    this.state.set({ ...this.state.getSnapshot(), busy: true })
    try {
      await before?.()
      const data = await this.bridge.user(request)
      this.state.set({ data, busy: false, ...request.op === 'state' ? {} : { result: 'saved' } })
      return true
    } catch (_error) {
      this.state.set({ ...this.state.getSnapshot(), busy: false, result: 'failed' })
      return false
    }
  }

  /**
   * Save Google registration before individual account consent.
   * @param clientId - Public application registration ID.
   * @param secret - User-entered optional client secret, never retained in public state.
   * @returns Whether registration settings were saved.
   */
  async google(clientId: string, secret: string): Promise<boolean> {
    return await this.request({ op: 'configure-google', clientId, clientSecretConfigured: secret !== '' }, async () => {
      if (secret !== '' && !(await this.saveCredential?.('GOOGLE_OAUTH_CLIENT_SECRET', secret))) throw new Error('Credential write failed')
    })
  }

  /**
   * Configure the optional API-key connection path.
   * @param key - User-entered API key, or empty to select OAuth.
   * @returns Whether connection settings were saved.
   */
  async agentmail(key: string): Promise<boolean> {
    return await this.request({ op: 'configure-agentmail', mode: key === '' ? 'oauth' : 'api-key' }, async () => {
      if (key !== '' && !(await this.saveCredential?.('AGENTMAIL_API_KEY', key))) throw new Error('Credential write failed')
    })
  }
}

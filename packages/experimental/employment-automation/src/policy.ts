/**
 * The automation policy contract the Apply tools read to enforce run limits.
 *
 * Kept apart from the plugin entry so a consumer can type the `applyPolicy`
 * service without pulling in storage, scheduling or the settings page.
 * @module @deepseek-ai/dsh-employment-automation/policy
 */

import type { ApplyAutomationSettings } from './automation-settings.ts'

/** Current automation policy, provided by the automation plugin. */
export interface ApplyPolicy {
  /**
   * Read the live automation policy.
   * @returns the live policy snapshot; volatile settings change without remounting.
   */
  current(): ApplyAutomationSettings
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Standing Apply automation policy owned by the automation plugin. */
    applyPolicy: ApplyPolicy
  }
}

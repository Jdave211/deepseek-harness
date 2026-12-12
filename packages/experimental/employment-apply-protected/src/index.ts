/**
 * Compatibility row for profiles composed before the shared Career Harness
 * policy package. The Apply catalog itself lives in
 * `@deepseek-ai/dsh-employment-policy`.
 * @module @deepseek-ai/dsh-employment-apply-protected
 */

import type { Context } from '@deepseek-ai/cordis'
import { apply as applyPolicy } from '@deepseek-ai/dsh-employment-policy'

export const name = 'employment-apply-protected'
export const inject = ['tools']

/**
 * Enforce the Apply capability manifest in this preset scope.
 * @param ctx - Calling agent's preset scope.
 */
export function apply(ctx: Context): void {
  applyPolicy(ctx, { preset: 'apply' })
}

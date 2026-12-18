/**
 * Dispatch policy for a Career Harness preset. Loader validation selects one
 * capability manifest, and the scoped guard checks every dispatch in that
 * preset, including tools registered after composition.
 * @module @deepseek-ai/dsh-employment-policy
 */

import type { Context } from '@deepseek-ai/cordis'
import Schema from '@deepseek-ai/schemastery'
import { CAPABILITY_MANIFESTS, denialFor } from './capabilities.ts'
import type { PresetCapability } from './capabilities.ts'

export type { CapabilityManifest, PresetCapability } from './capabilities.ts'

/** Loader configuration naming the preset whose catalog this row enforces. */
export interface Config {
  /** Durable preset identity. */
  preset: PresetCapability
}

/** Loader validation for the preset identity. */
export const Config: Schema<Config> = Schema.object({
  preset: Schema.union(['apply', 'outbound', 'interviewing']).required(),
})

/** Cordis plugin identity. */
export const name = 'employment-policy'

/** Tool dispatch is the only service this policy reads. */
export const inject = ['tools']

/**
 * Guard every dispatch in the calling preset scope, including tools introduced
 * after composition.
 * @param ctx - the preset's scope context.
 * @param config - preset identity whose manifest applies.
 */
export function apply(ctx: Context, config: Config): void {
  const manifest = CAPABILITY_MANIFESTS[config.preset]
  ctx.tools.guard(exec => denialFor(manifest, exec.name))
}

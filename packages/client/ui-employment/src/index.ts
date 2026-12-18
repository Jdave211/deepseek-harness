/** Deployment-owned identity configuration for the browser. */
import z from '@deepseek-ai/schemastery'
import type { Context } from '@deepseek-ai/cordis'
import type { EmploymentBrandConfig } from './types.ts'

/** Public identity projected to the browser through synced Config. */
export type Config = EmploymentBrandConfig

/** Brand labels remain deployment data rather than component copy. */
export const Config = z.object({
  productName: z.string().default('Employment').volatile(),
  monogram: z.string().default('E').volatile(),
})

/** The Host declares Config; presentation belongs to the browser half. */
export function apply(_ctx: Context, _config: Config): void {}

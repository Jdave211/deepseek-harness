/** Employment branding attaches to existing slots without replacing the interface. */
import type { Context } from '@deepseek-ai/cordis'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { EmploymentBrandConfig } from '../types.ts'
import { EmploymentMark, EmploymentName } from './Brand.tsx'

/** The slot registry and locale terms; brand values arrive as synced Config. */
export const inject = ['slots', 'locale']

/**
 * Replace the upstream brand occupants while retaining their layout and lifecycle.
 * @param ctx - Browser plugin context.
 * @param config - Public deployment identity.
 */
export function apply(ctx: Context, config: SyncedConfig<EmploymentBrandConfig>): void {
  const brand = () => ({ hooks: { productName: config.productName, monogram: config.monogram } })
  // Shared dictionaries carry `{productName}` and `{productShortName}`; this
  // deployment fills both from one configured identity so no feature package
  // hardcodes the product name.
  ctx.effect(() => ctx.locale.provideTerms({
    getSnapshot: () => {
      const name = config.productName.getSnapshot()
      return name === undefined || name.trim() === ''
        ? { productName: 'Employment', productShortName: 'Employment' }
        : { productName: name, productShortName: name }
    },
    subscribe: listener => config.productName.subscribe(listener),
  }), 'employment brand: product terms')
  ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark', inject: brand }, EmploymentMark))
  ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name', inject: brand }, EmploymentName))
  ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark', inject: brand }, EmploymentMark))
}

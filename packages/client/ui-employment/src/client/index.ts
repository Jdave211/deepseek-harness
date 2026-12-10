/** Employment branding attaches to existing slots without replacing the interface. */
import type { Context } from '@deepseek-ai/cordis'
import type { SyncedConfig } from '@deepseek-ai/dsh-client-config/types'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-workspace/client'
import type { EmploymentBrandConfig } from '../types.ts'
import { EmploymentMark, EmploymentName } from './Brand.tsx'
import { PipelineMini } from './PipelineMini.tsx'
import { PipelinePage } from './PipelinePage.tsx'
import { en as pipelineEn, zh as pipelineZh, type PipelineLocaleKey } from './pipeline-locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.pipeline': PipelineLocaleKey }
}

/** The slot registry, locale terms, and the main-panel navigator. */
export const inject = ['slots', 'locale', 'layout']

/** Main-panel identity of the interactive pipeline page. */
const PIPELINE_PANEL = 'employment-pipeline' as MainPanelId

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
  ctx.effect(() => ctx.locale.register('employment.pipeline', { en: pipelineEn, zh: pipelineZh }), 'employment.pipeline: copy')
  ctx.slots.inject('sidebar.workspaces.pipeline', () => ctx.slots.register({
    name: 'sidebar.workspaces.pipeline', locale: 'employment.pipeline',
    inject: () => ({ open: () => { ctx.layout.selectPanel(PIPELINE_PANEL) } }),
  }, PipelineMini))
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main', key: PIPELINE_PANEL, locale: 'employment.pipeline',
    inject: () => ({ close: () => { ctx.layout.selectPanel(null) } }),
  }, PipelinePage))
}

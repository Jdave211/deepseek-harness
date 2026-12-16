/** Employment branding attaches to existing slots without replacing the interface. */
import type { Context } from '@deepseek-ai/cordis'
import type { ApplyApplication } from '@deepseek-ai/dsh-employment-apply/types'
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
import { fromRecords, type PipelineApplication } from './pipeline-data.ts'
import { en as pipelineEn, zh as pipelineZh, ja as pipelineJa, es as pipelineEs, fr as pipelineFr, de as pipelineDe, ru as pipelineRu, pt as pipelinePt, type PipelineLocaleKey } from './pipeline-locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap { 'employment.pipeline': PipelineLocaleKey }
}

/** The slot registry, locale terms, and the main-panel navigator. */
export const inject = ['slots', 'locale', 'layout']

/**
 * Application records the pipeline page reads. The Apply client publishes this
 * service; a composition without it keeps the page hidden.
 */
export interface ApplyPipelineSource {
  /**
   * List every stored application record.
   * @returns every stored application record, newest first.
   */
  list(): Promise<readonly ApplyApplication[]>
}

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Stored Apply records, provided by the Apply client plugin. */
    applyPipeline: ApplyPipelineSource
  }
}

/** Main-panel identity of the interactive pipeline page. */
const PIPELINE_PANEL = 'employment-pipeline' as MainPanelId

/**
 * Replace the upstream brand occupants while retaining their layout and lifecycle,
 * and read the pipeline from stored application records once their source exists.
 * @param ctx - Browser plugin context.
 * @param config - Public deployment identity.
 */
export function apply(ctx: Context, config: SyncedConfig<EmploymentBrandConfig>): void {
  // The sidebar renders its persistent icon rail only in this deployment.
  ctx.effect(() => {
    document.documentElement.setAttribute('data-persistent-rail', '')
    return () => { document.documentElement.removeAttribute('data-persistent-rail') }
  }, 'employment: persistent sidebar rail')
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
  ctx.effect(() => ctx.locale.register('employment.pipeline', { en: pipelineEn, zh: pipelineZh, ja: pipelineJa, es: pipelineEs, fr: pipelineFr, de: pipelineDe, ru: pipelineRu, pt: pipelinePt }), 'employment.pipeline: copy')
  // The Apply client owns the records; without it there is nothing to chart, so
  // both pipeline surfaces wait for its service instead of showing seed data.
  ctx.inject(['applyPipeline'], (child) => {
    const load = async (): Promise<readonly PipelineApplication[]> => fromRecords(await child.applyPipeline.list())
    child.slots.inject('sidebar.workspaces.pipeline', () => child.slots.register({
      name: 'sidebar.workspaces.pipeline', locale: 'employment.pipeline',
      inject: () => ({ open: () => { ctx.layout.selectPanel(PIPELINE_PANEL) }, load }),
    }, PipelineMini))
    child.slots.inject('main', () => child.slots.register({
      name: 'main', key: PIPELINE_PANEL, locale: 'employment.pipeline',
      inject: () => ({ close: () => { ctx.layout.selectPanel(null) }, load }),
    }, PipelinePage))
  })
}

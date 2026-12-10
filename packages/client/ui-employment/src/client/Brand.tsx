/** Identity occupants for the existing DSH brand positions. */
import type { PropsRuntime, InjectFace, HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Live brand data supplied by the plugin, not fetched by a component. */
export interface BrandInjected {
  hooks: { productName: HostObservable<string | undefined>; monogram: HostObservable<string | undefined> }
}

/** Render the configured mark at the size requested by its existing host. */
export function EmploymentMark({ size, useMonogram }: PropsRuntime<'sidebar.brand.mark'> & InjectFace<BrandInjected>) {
  const mark = useMonogram(value => value)
  if (mark === undefined || mark.trim() === '') return null
  return <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: size, height: size,
    fontSize: size, lineHeight: 1, fontWeight: 500 }}>{mark}</span>
}

/** Render the deployment's application name. */
export function EmploymentName({ useProductName }: PropsRuntime<'sidebar.brand.name'> & InjectFace<BrandInjected>) {
  return <span>{useProductName(value => value)}</span>
}

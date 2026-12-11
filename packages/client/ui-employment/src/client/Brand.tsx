/** Identity occupants for the existing DSH brand positions. */
import type { PropsRuntime, InjectFace, HostObservable } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/** Live brand data supplied by the plugin, not fetched by a component. */
export interface BrandInjected {
  hooks: { productName: HostObservable<string | undefined>; monogram: HostObservable<string | undefined> }
}

/**
 * Render the configured mark at the size requested by its existing host.
 * An empty monogram falls back to the deployment's colorful stone mark.
 */
export function EmploymentMark({ size, useMonogram }: PropsRuntime<'sidebar.brand.mark'> & InjectFace<BrandInjected>) {
  const mark = useMonogram(value => value)
  if (mark === undefined || mark.trim() === '') {
    return <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 32 32" fill="none" data-stone-mark="">
        <path d="M8.5 25C4.9 25 2 22.1 2 18.5 2 14.1 5.6 10.5 10 10.5h8c4.4 0 8 3.6 8 8s-3.6 8-8 8H8.5Z"
          fill="var(--dsw-alias-chart-messages)" />
        <circle cx="23" cy="8" r="5.5" fill="var(--dsw-alias-state-warn-primary)" />
        <circle cx="8.5" cy="7" r="3" fill="var(--dsw-alias-chart-tools)" />
        <circle cx="27" cy="20" r="3" fill="var(--dsw-alias-state-success-primary)" />
      </svg>
    </span>
  }
  return <span aria-hidden="true" style={{ display: 'inline-grid', placeItems: 'center', width: size, height: size,
    fontSize: size, lineHeight: 1, fontWeight: 500 }}>{mark}</span>
}

/** Render the deployment's application name. */
export function EmploymentName({ useProductName }: PropsRuntime<'sidebar.brand.name'> & InjectFace<BrandInjected>) {
  return <span style={{ display: 'block', maxWidth: '100%', overflow: 'hidden', textOverflow: 'ellipsis',
    whiteSpace: 'nowrap', fontSize: 16, lineHeight: '22px', fontWeight: 600, letterSpacing: '-0.02em' }}>
    {useProductName(value => value)}
  </span>
}

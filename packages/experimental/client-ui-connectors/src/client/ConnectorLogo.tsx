/** Brand artwork shares one visual size across catalogue rows and the installed rail. */
import type { ReactNode } from 'react'
import { IconCordisPluginOutlineRegular } from '@deepseek-ai/dsh-client-ui-primitives/client'
import css from './ConnectorLogo.module.css'

/** IDs retain the transparent canvas padding of the existing bundled marks. */
const padded = new Set(['notion', 'tencent-meeting', 'tencent-docs'])
const monochrome = new Set(['github', 'linear'])

/**
 * Render decorative brand artwork without stretching or competing with its label.
 * @param props - catalogue identity, bundled asset and optional compact placement.
 * @returns a fixed-size brand tile, or the shared plugin glyph when no artwork exists.
 */
export function ConnectorLogo({ id, src, compact = false }: {
  readonly id: string
  readonly src?: string | undefined
  readonly compact?: boolean
}): ReactNode {
  const classes = [css.logo, compact ? css.compact : '', padded.has(id) ? css.padded : '',
    id === 'agentmail' ? css.agentmail : '', id === 'apollo' ? css.apollo : ''].filter(Boolean).join(' ')
  const mask = src === undefined ? undefined : `url("${src}")`
  let artwork: ReactNode = <IconCordisPluginOutlineRegular size={compact ? 16 : 24} />
  if (src !== undefined) {
    artwork = monochrome.has(id)
      ? <span className={css.monochrome} style={{ maskImage: mask, WebkitMaskImage: mask }} />
      : <img className={css.artwork} src={src} width={24} height={24} alt="" />
  }
  return <span className={classes} data-brand-logo={id} aria-hidden="true">{artwork}</span>
}

/** Interactive Sankey for the local application pipeline. */
import { useMemo } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  countLink, countStage, STAGES, COLUMNS, type PipelineApplication, type PipelineStage,
} from './pipeline-data.ts'
import type { PipelineLocaleKey } from './pipeline-locales.ts'
import css from './Pipeline.module.css'

/** Locale key per stage. */
const LABEL_KEYS: Readonly<Record<PipelineStage, PipelineLocaleKey>> = {
  applied: 'applied', replied: 'replied', 'no-reply': 'noReply', 'rejected-early': 'rejectedEarly',
  initial: 'initial', 'too-late': 'tooLate', task: 'task', 'no-task': 'noTask',
  'rejected-by-me': 'rejectedByMe', 'rejected-interview': 'rejectedInterview',
  final: 'final', offer: 'offer', 'rejected-before-offer': 'rejectedBeforeOffer',
  accepted: 'accepted', 'rejected-offer': 'rejectedOffer',
}

interface NodeBox {
  readonly stage: PipelineStage
  readonly count: number
  readonly x: number
  readonly y: number
  readonly height: number
}

interface LinkBox {
  readonly source: PipelineStage
  readonly target: PipelineStage
  readonly count: number
  readonly path: string
  readonly width: number
}

/** Build a column-stacked Sankey layout. */
function layout(applications: readonly PipelineApplication[], width: number, height: number, compact: boolean): {
  readonly nodes: readonly NodeBox[]
  readonly links: readonly LinkBox[]
} {
  const maxTotal = Math.max(1, ...COLUMNS.map(column => column.reduce((sum, stage) => sum + countStage(applications, stage), 0)))
  const padding = compact ? 4 : 28
  const gap = compact ? 4 : 10
  const nodeWidth = compact ? 5 : 10
  const usable = height - padding * 2
  const scale = usable / maxTotal
  const columnX = COLUMNS.map((_column, index) => padding + index * ((width - padding * 2 - nodeWidth) / (COLUMNS.length - 1)))
  const nodes: NodeBox[] = []
  for (const [index, column] of COLUMNS.entries()) {
    const counts = column.map(stage => ({ stage, count: countStage(applications, stage) })).filter(row => row.count > 0)
    const columnHeight = counts.reduce((sum, row) => sum + Math.max(2, row.count * scale), 0) + gap * Math.max(0, counts.length - 1)
    let y = padding + Math.max(0, (usable - columnHeight) / 2)
    for (const row of counts) {
      const nodeHeight = Math.max(2, row.count * scale)
      nodes.push({ stage: row.stage, count: row.count, x: columnX[index] ?? padding, y, height: nodeHeight })
      y += nodeHeight + gap
    }
  }
  const byStage = new Map(nodes.map(node => [node.stage, node]))
  const links: LinkBox[] = []
  const sourceCursor = new Map<PipelineStage, number>()
  const targetCursor = new Map<PipelineStage, number>()
  for (const column of COLUMNS) {
    for (const source of column) {
      const sourceNode = byStage.get(source)
      if (sourceNode === undefined) continue
      const next = COLUMNS[STAGES[source].column + 1] ?? []
      for (const target of next) {
        const count = countLink(applications, source, target)
        if (count === 0) continue
        const targetNode = byStage.get(target)
        if (targetNode === undefined) continue
        const linkHeight = Math.max(1, count * scale)
        const sourceOffset = sourceCursor.get(source) ?? 0
        const targetOffset = targetCursor.get(target) ?? 0
        const sx = sourceNode.x + nodeWidth
        const sy = sourceNode.y + sourceOffset + linkHeight / 2
        const tx = targetNode.x
        const ty = targetNode.y + targetOffset + linkHeight / 2
        const control = Math.max(12, (tx - sx) / 2)
        links.push({
          source, target, count,
          width: Math.max(1, linkHeight * 0.55),
          path: `M ${sx} ${sy} C ${sx + control} ${sy}, ${tx - control} ${ty}, ${tx} ${ty}`,
        })
        sourceCursor.set(source, sourceOffset + linkHeight)
        targetCursor.set(target, targetOffset + linkHeight)
      }
    }
  }
  return { nodes, links }
}

/** Props of the pipeline chart. */
export interface PipelineChartProps {
  readonly applications: readonly PipelineApplication[]
  readonly width: number
  readonly height: number
  readonly compact?: boolean
  readonly selected?: PipelineStage | undefined
  readonly onSelect?: ((stage: PipelineStage) => void) | undefined
  readonly onZoom?: ((stage: PipelineStage) => void) | undefined
  readonly t: PropsLocale<'employment.pipeline'>['t']
}

/**
 * Render the application Sankey; stages are clickable and double-click zooms.
 * @param props - applications, geometry, selection callbacks and locale seat.
 */
export function PipelineChart({ applications, width, height, compact = false, selected, onSelect, onZoom, t }: PipelineChartProps) {
  const { nodes, links } = useMemo(() => layout(applications, width, height, compact), [applications, width, height, compact])
  const nodeWidth = compact ? 5 : 10
  return <svg className={css.chart} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('chartLabel')}>
    {links.map((link, index) => <path key={`${link.source}-${link.target}-${index}`} d={link.path}
      className={css.link} data-active={selected === link.source || selected === link.target || undefined}
      data-source={link.source} data-target={link.target} strokeWidth={link.width}
      style={{ stroke: STAGES[link.source].color }} />)}
    {nodes.map(node => <g key={node.stage} className={css.node} data-stage={node.stage}
      data-selected={selected === node.stage || undefined}
      onClick={() => { onSelect?.(node.stage) }}
      onDoubleClick={() => { onZoom?.(node.stage) }}>
      <rect x={node.x} y={node.y} width={nodeWidth} height={node.height} rx={2} style={{ fill: STAGES[node.stage].color }} />
      {compact ? null : <text
        x={STAGES[node.stage].column >= COLUMNS.length - 2 ? node.x - 6 : node.x + nodeWidth + 6}
        y={node.y + Math.max(2, node.height / 2)}
        className={css.label}
        textAnchor={STAGES[node.stage].column >= COLUMNS.length - 2 ? 'end' : 'start'}
        dominantBaseline="middle">{t(LABEL_KEYS[node.stage])}: {node.count}</text>}
      {compact ? <text x={node.x + nodeWidth / 2} y={node.y - 2} className={css.count} textAnchor="middle">{node.count}</text> : null}
    </g>)}
  </svg>
}

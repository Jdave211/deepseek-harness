/** Hand-built Sankey for the local application pipeline. */
import { useMemo, useRef, useState } from 'react'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import {
  COLUMNS, countLink, countStage, STAGES, type PipelineApplication, type PipelineStage,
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

/** Chart margins leave room for the first and last column labels. */
const MARGIN = { top: 26, right: 150, bottom: 26, left: 118 }
const COMPACT_MARGIN = { top: 4, right: 4, bottom: 4, left: 4 }
const NODE_WIDTH = 10
const COMPACT_NODE_WIDTH = 4
const NODE_GAP = 24
const COMPACT_NODE_GAP = 4
const LABEL_LIMIT = 18

/** One laid-out stage bar. */
interface FlowNode {
  readonly id: PipelineStage
  readonly value: number
  readonly x: number
  readonly y: number
  readonly height: number
}

/** One laid-out ribbon between two stage bars. */
interface FlowLink {
  readonly source: FlowNode
  readonly target: FlowNode
  readonly value: number
  readonly sourceY: number
  readonly targetY: number
  readonly thickness: number
}

/** A laid-out chart: stage bars and the ribbons between adjacent columns. */
interface FlowLayout {
  readonly nodes: readonly FlowNode[]
  readonly links: readonly FlowLink[]
}

/** Total applications that reached any stage in one column. */
function columnTotal(stages: readonly PipelineStage[], applications: readonly PipelineApplication[]): number {
  return stages.reduce((sum, stage) => sum + countStage(applications, stage), 0)
}

/**
 * Place stage bars by column and route one ribbon per consecutive stage pair.
 * @param applications - filtered pipeline.
 * @param width - logical drawing width.
 * @param height - logical drawing height.
 * @param compact - sidebar rendering without labels or padding for them.
 * @returns positioned bars and ribbons.
 */
function layout(
  applications: readonly PipelineApplication[], width: number, height: number, compact: boolean,
): FlowLayout {
  const margin = compact ? COMPACT_MARGIN : MARGIN
  const nodeWidth = compact ? COMPACT_NODE_WIDTH : NODE_WIDTH
  const gap = compact ? COMPACT_NODE_GAP : NODE_GAP
  const columns = COLUMNS
    .map(stages => stages.filter(stage => countStage(applications, stage) > 0))
    .filter(stages => stages.length > 0)
  if (columns.length === 0) return { nodes: [], links: [] }
  const totals = columns.map(stages => columnTotal(stages, applications))
  const maxTotal = Math.max(...totals)
  const maxCount = Math.max(...columns.map(stages => stages.length))
  const innerWidth = width - margin.left - margin.right
  const innerHeight = height - margin.top - margin.bottom
  const scale = (innerHeight - gap * (maxCount - 1)) / maxTotal
  const step = columns.length > 1 ? (innerWidth - nodeWidth) / (columns.length - 1) : 0

  const nodes = new Map<PipelineStage, FlowNode>()
  columns.forEach((stages, column) => {
    const stacked = stages.reduce((sum, stage) => sum + countStage(applications, stage) * scale, 0)
      + gap * (stages.length - 1)
    let y = margin.top + (innerHeight - stacked) / 2
    for (const stage of stages) {
      const value = countStage(applications, stage)
      const node: FlowNode = { id: stage, value, x: margin.left + column * step, y, height: value * scale }
      nodes.set(stage, node)
      y += node.height + gap
    }
  })

  const links: FlowLink[] = []
  for (const column of COLUMNS) {
    for (const sourceId of column) {
      const source = nodes.get(sourceId)
      if (source === undefined) continue
      const next = COLUMNS[STAGES[sourceId].column + 1] ?? []
      const cursors = new Map<PipelineStage, number>()
      let sourceY = source.y
      for (const targetId of next) {
        const target = nodes.get(targetId)
        const value = countLink(applications, sourceId, targetId)
        if (target === undefined || value === 0) continue
        const thickness = value * scale
        const targetY = cursors.get(targetId) ?? target.y
        links.push({ source, target, value, sourceY, targetY, thickness })
        sourceY += thickness
        cursors.set(targetId, targetY + thickness)
      }
    }
  }
  return { nodes: [...nodes.values()], links }
}

/** A ribbon path with a soft horizontal neck. */
function ribbon(link: FlowLink, nodeWidth: number): string {
  const x0 = link.source.x + nodeWidth
  const x1 = link.target.x
  const y0 = link.sourceY
  const y1 = link.targetY
  const thickness = link.thickness
  const curve = (x0 + x1) / 2
  return `M${String(x0)},${String(y0)}`
    + `C${String(curve)},${String(y0)} ${String(curve)},${String(y1)} ${String(x1)},${String(y1)}`
    + `L${String(x1)},${String(y1 + thickness)}`
    + `C${String(curve)},${String(y1 + thickness)} ${String(curve)},${String(y0 + thickness)} ${String(x0)},${String(y0 + thickness)}Z`
}

/** Split a stage name at the word nearest its midpoint so the count can follow the last line. */
function labelLines(name: string, value: string): readonly string[] {
  const words = name.split(' ')
  if (name.length + value.length + 3 <= LABEL_LIMIT || words.length < 2) return [name]
  const middle = name.length / 2
  let offset = 0
  let split = 1
  let closest = Infinity
  for (let index = 1; index < words.length; index += 1) {
    offset += (words[index - 1] ?? '').length + 1
    const distance = Math.abs(offset - middle)
    if (distance < closest) {
      split = index
      closest = distance
    }
  }
  return [words.slice(0, split).join(' '), words.slice(split).join(' ')]
}

/** Props of the pipeline chart. */
export interface PipelineChartProps {
  readonly applications: readonly PipelineApplication[]
  readonly width: number
  readonly height: number
  readonly compact?: boolean
  readonly selected?: PipelineStage | undefined
  readonly onSelect?: ((stage: PipelineStage) => void) | undefined
  readonly t: PropsLocale<'employment.pipeline'>['t']
}

/**
 * Render the application flow as stage bars and source-coloured ribbons.
 * @param props - pipeline data, logical size, selection callbacks and locale.
 */
export function PipelineChart({ applications, width, height, compact = false, selected, onSelect, t }: PipelineChartProps) {
  const data = useMemo(() => layout(applications, width, height, compact), [applications, width, height, compact])
  const canvasRef = useRef<HTMLDivElement | null>(null)
  const nodeWidth = compact ? COMPACT_NODE_WIDTH : NODE_WIDTH
  const [view, setView] = useState({ x: 0, y: 0, scale: 1 })
  const [hovered, setHovered] = useState<PipelineStage | null>(null)
  const [hoveredLink, setHoveredLink] = useState<{ source: PipelineStage; target: PipelineStage } | null>(null)
  const drag = useRef<{ pointerId: number; x: number; y: number; originX: number; originY: number } | null>(null)

  const zoomBy = (factor: number): void => {
    setView((current) => {
      const next = Math.min(2.8, Math.max(0.5, current.scale * factor))
      const rect = canvasRef.current?.getBoundingClientRect()
      const centerX = (rect?.width ?? width) / 2
      const centerY = (rect?.height ?? height) / 2
      return {
        scale: next,
        x: centerX - (centerX - current.x) * (next / current.scale),
        y: centerY - (centerY - current.y) * (next / current.scale),
      }
    })
  }
  const select = (node: FlowNode): void => { onSelect?.(node.id) }
  const zoomTo = (node: FlowNode): void => {
    const rect = canvasRef.current?.getBoundingClientRect()
    const drawWidth = rect?.width ?? width
    const drawHeight = rect?.height ?? height
    const targetX = ((node.x + nodeWidth / 2) / width) * drawWidth
    const targetY = ((node.y + node.height / 2) / height) * drawHeight
    const scale = 1.8
    setView({ scale, x: drawWidth / 2 - targetX * scale, y: drawHeight / 2 - targetY * scale })
    onSelect?.(node.id)
  }

  const linkOpacity = (link: FlowLink): number => {
    if (hoveredLink !== null) {
      return link.source.id === hoveredLink.source && link.target.id === hoveredLink.target ? 0.78 : 0.07
    }
    if (hovered !== null) {
      return link.source.id === hovered || link.target.id === hovered ? 0.6 : 0.08
    }
    if (selected !== undefined) {
      return link.source.id === selected || link.target.id === selected ? 0.5 : 0.28
    }
    return 0.4
  }

  const svg = <svg
    className={css.chart}
    viewBox={`0 0 ${String(width)} ${String(height)}`}
    preserveAspectRatio="xMidYMid meet"
    role="img"
    aria-label={t('chartLabel')}
  >
    <g>
      {data.links.map(link => <path
        key={`${link.source.id}-${link.target.id}`}
        data-link={`${link.source.id}-${link.target.id}`}
        d={ribbon(link, nodeWidth)}
        fill={STAGES[link.source.id].color}
        opacity={linkOpacity(link)}
        onPointerEnter={() => { setHoveredLink({ source: link.source.id, target: link.target.id }) }}
        onPointerLeave={() => { setHoveredLink(null) }}
        onDoubleClick={() => { zoomTo(link.target) }}
      />)}
    </g>
    {data.nodes.map((node) => {
      const onLeft = node.x <= MARGIN.left + 1
      const name = t(LABEL_KEYS[node.id])
      const value = String(node.value)
      const lines = compact ? [] : labelLines(name, value)
      const labelX = onLeft ? node.x - 10 : node.x + nodeWidth + 8
      const endpoint = hoveredLink !== null && (node.id === hoveredLink.source || node.id === hoveredLink.target)
      const emphasized = endpoint || hovered === node.id
      const dimmed = hoveredLink !== null ? !endpoint : hovered !== null && hovered !== node.id
      return <g
        key={node.id}
        data-stage={node.id}
        data-selected={selected === node.id || undefined}
        data-emphasized={emphasized || undefined}
        opacity={dimmed ? 0.45 : 1}
        onPointerEnter={() => { setHovered(node.id); setHoveredLink(null) }}
        onPointerLeave={() => { setHovered(null) }}
        onClick={() => { select(node) }}
        onDoubleClick={() => { zoomTo(node) }}
      >
        <rect
          x={node.x} y={node.y} width={nodeWidth} height={node.height} rx={2}
          fill={STAGES[node.id].color}
          className={css.node}
        />
        {selected === node.id && !compact ? <rect
          x={node.x - 4} y={node.y - 4} width={nodeWidth + 8} height={node.height + 8} rx={4}
          fill="none" stroke="var(--dsw-alias-label-primary)" strokeWidth={1.5} pointerEvents="none"
        /> : null}
        {compact ? null : <text
          x={labelX}
          y={onLeft ? node.y + node.height / 2 : node.y + 4}
          textAnchor={onLeft ? 'end' : 'start'}
          dominantBaseline={onLeft ? 'central' : 'hanging'}
          className={emphasized ? `${css.flowLabel} ${css.flowLabelActive}` : css.flowLabel}
        >
          {lines.map((line, index) => <tspan key={`${node.id}-${line}`} x={labelX} dy={index === 0 ? 0 : 17}>
            {line}{index === lines.length - 1 ? <tspan className={css.flowValue}> · {value}</tspan> : null}
          </tspan>)}
        </text>}
      </g>
    })}
  </svg>

  if (compact) {
    return <div className={css.compactChart} aria-hidden="true">{svg}</div>
  }
  return <div
    ref={canvasRef}
    className={css.canvas}
    onPointerDown={(event) => {
      const target = event.target as Element
      if (event.button !== 0 || target.closest('[data-stage]') !== null || target.closest('button') !== null) return
      drag.current = { pointerId: event.pointerId, x: event.clientX, y: event.clientY, originX: view.x, originY: view.y }
    }}
    onPointerMove={(event) => {
      const current = drag.current
      if (current === null || current.pointerId !== event.pointerId) return
      setView(value => ({ ...value, x: current.originX + event.clientX - current.x, y: current.originY + event.clientY - current.y }))
    }}
    onPointerUp={(event) => {
      if (drag.current?.pointerId === event.pointerId) drag.current = null
    }}
    onPointerCancel={() => { drag.current = null }}
  >
    <div className={css.canvasInner} style={{ transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})` }}>
      {svg}
    </div>
    <div className={css.zoomControls}>
      <button type="button" aria-label={t('zoomOut')} onClick={() => { zoomBy(1 / 1.25) }}>−</button>
      <button type="button" aria-label={t('zoomIn')} onClick={() => { zoomBy(1.25) }}>+</button>
    </div>
  </div>
}

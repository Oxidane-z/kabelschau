// The drawing of the harness. What is drawn is in canvas/*.tsx, a layer to each part, and what the
// pointer does is in canvas/usePointer.ts. A layer is drawn again only when what it shows has changed:
// none of the wires on a pointer move, a pan or a zoom step.
import { useMemo, useRef } from 'react'
import { type Pos, center, pinConnector } from './doc'
import { Bodies, Pins } from './canvas/Connectors'
import { litBy } from './canvas/lit'
import { placeTables } from './canvas/marks'
import { PinTables } from './canvas/PinTables'
import { endPoint } from './canvas/places'
import { Labels, LooseEnds, Mates, Nodes, Splices } from './canvas/Points'
import { FoldGrips, RunLabels, Sleeves } from './canvas/Runs'
import type { CanvasProps } from './canvas/types'
import { useDrawing } from './canvas/useDrawing'
import { usePointer } from './canvas/usePointer'
import { Bridges, Wires } from './canvas/Wires'

export type { Target, Tool, View } from './canvas/types'

export function Canvas(props: CanvasProps) {
  const { unscaled, doc, report, loading, sel, multi, tool, panKey, showPins, focus, mates, view } = props
  const svg = useRef<SVGSVGElement>(null)
  const { bodies, folds, curves, blocked, rooms, lengths, ways, wirePaths, bridges, labelMarks, mateLines, wiresAt, shieldsAt, matedAt } = useDrawing(doc, report, loading)
  const { drag, over, preview, on } = usePointer({ ...props, svg, bodies, curves })
  const hot = useMemo(() => litBy(doc, report, wiresAt, sel, focus, mates), [sel, focus, mates, doc.wires, wiresAt, report])
  const dim = hot.wires.size + hot.met.size > 0
  const tables = useMemo(() => placeTables(doc, curves, showPins, id => !!sel && ((sel.kind === 'connector' && sel.id === id) || (sel.kind === 'pin' && pinConnector(sel.id) === id)),
    view, svg.current?.clientWidth ?? 0, svg.current?.clientHeight ?? 0), [doc, curves, showPins, sel, view])

  // letters are set smaller only where they are larger than at 100 %, so below that a zoom step changes no text
  const zoom = Math.max(1, view.k)
  const { nodes, segments } = doc.topology, loads = report?.segment_load
  /** Where the line of a wire or a run being drawn ends: on what it would join, or at the pointer. */
  const rubberEnd = (): Pos => {
    if (!drag || (drag.type !== 'segment' && drag.type !== 'wire')) return [0, 0]
    return (over && (drag.type === 'segment' ? center(doc, over) : endPoint(doc, over))) || drag.at
  }
  const grid = 32 * view.k * 2 ** Math.max(0, Math.ceil(Math.log2(0.5 / view.k)))
  return (
    <svg ref={svg} className={`canvas tool-${panKey ? 'hand' : tool}${drag?.type === 'pan' ? ' panning' : ''}${drag?.type === 'segment' ? ' running' : ''}`} {...on}>
      <defs>
        <pattern id="grid" width={grid} height={grid} patternUnits="userSpaceOnUse"
                 x={view.tx} y={view.ty}>
          <circle cx="1" cy="1" r="1" className="grid-dot" />
        </pattern>
        <filter id="lift" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="#1d232a" floodOpacity="0.14" />
        </filter>
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
        <Sleeves {...{ segments, curves, folds, loads, sel, hot }} />
        <Bodies {...{ doc, rooms, zoom, sel, multi, over }} />
        <Wires paths={wirePaths} cables={doc.cables} {...{ sel, hot, dim }} />
        <Bridges bridges={bridges} cables={doc.cables} {...{ sel, hot, dim }} />
        <Labels marks={labelMarks} {...{ sel, hot }} />
        <FoldGrips folds={folds} sel={sel} size={Math.min(25, Math.max(11, 10 / view.k))} />
        <RunLabels {...{ segments, curves, lengths, blocked, unscaled, loads, sel }} scale={Math.min(unscaled ? 4 : 1.45, Math.max(0.7, 1 / view.k))} />
        <Nodes {...{ nodes, sel, multi, over }} />
        <Mates lines={mateLines} {...{ hot, dim }} />
        <Pins radius={ways.radius} {...{ doc, wiresAt, shieldsAt, matedAt, sel, hot, over }} />
        <PinTables places={tables} {...{ zoom, doc, wiresAt, shieldsAt, matedAt, sel, hot, over }} />
        <Splices {...{ doc, sel, hot, over }} />
        <LooseEnds {...{ doc, sel, hot, over }} />

        {(drag?.type === 'wire' && drag.moved || drag?.type === 'segment') && (
          <line x1={drag.start[0]} y1={drag.start[1]} x2={rubberEnd()[0]} y2={rubberEnd()[1]}
                className={`rubber ${drag.type}${over ? ' snapped' : ''}`} />
        )}
        {segments.length >= 30 && (drag?.type === 'fold' || drag?.type === 'move' || drag?.type === 'group') &&
          <path ref={preview} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinejoin="round"
                vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {drag?.type === 'marquee' && (
          <rect x={Math.min(drag.start[0], drag.at[0])} y={Math.min(drag.start[1], drag.at[1])}
                width={Math.abs(drag.at[0] - drag.start[0])} height={Math.abs(drag.at[1] - drag.start[1])} className="marquee" />
        )}
      </g>
    </svg>
  )
}

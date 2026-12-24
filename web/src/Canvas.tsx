// The drawing of the harness. What is drawn is in canvas/*.tsx, a layer to each part, and what the
// pointer does is in canvas/usePointer.ts, what the keyboard does in canvas/useWalk.ts. A layer is drawn again only when what it shows has changed:
// none of the wires on a pointer move, a pan or a zoom step.
import { useMemo, useRef, useState } from 'react'
import { type Pos, center, pinConnector } from './doc'
import { Bodies, Pins } from './canvas/Connectors'
import { drawingName, nextToMeasure } from './canvas/Keyboard'
import { LengthField } from './canvas/LengthField'
import { litBy } from './canvas/lit'
import { placeTables } from './canvas/marks'
import { PinTables } from './canvas/PinTables'
import { endPoint } from './canvas/places'
import { Labels, LooseEnds, Mates, Nodes, Splices } from './canvas/Points'
import { AT, KEYS, Ring } from './canvas/Ring'
import { FoldGrips, RunLabels, Sleeves, lengthSpot } from './canvas/Runs'
import type { CanvasProps, Drag } from './canvas/types'
import { useDrawing } from './canvas/useDrawing'
import { usePointer } from './canvas/usePointer'
import { useWalk } from './canvas/useWalk'
import { Twists } from './canvas/Twists'
import { Bridges, Wires } from './canvas/Wires'
import { WAVES } from './canvas/wound'
import { wouldBe } from './session/run'

export type { Target, Tool, View } from './canvas/types'

export function Canvas(props: CanvasProps) {
  const { unscaled, report, loading, sel, multi, wires, tool, panKey, showPins, focus, mates, view, covered, length, run } = props
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null), ask = drag && 'ask' in drag ? drag.ask : undefined
  /** what is drawn: the design, or as a drag would leave it */
  const doc = useMemo(() => wouldBe(props.doc, ask), [props.doc, ask])
  const { bodies, wide, folds, curves, blocked, rooms, lengths, ways, wirePaths, twistMarks, bridges, labelMarks, mateLines, wiresAt, shieldsAt, matedAt } = useDrawing(doc, report, loading, view.k >= WAVES)
  const { over, preview, on } = usePointer({ ...props, svg, bodies, curves, wirePaths, drag, setDrag })
  const { at, walking, label, hint, says, on: keys } = useWalk({ ...props, doc, svg })
  // wires selected together are lit in place of a way that is
  const several = !!wires?.length, lit = several ? wires : focus, met = several ? null : mates
  const hot = useMemo(() => litBy(doc, report, wiresAt, sel, lit, met), [sel, lit, met, doc.wires, wiresAt, report])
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
  const onto = `translate(${view.tx},${view.ty}) scale(${view.k})`
  const labelled = Math.min(unscaled ? 4 : 1.45, Math.max(0.7, 1 / view.k))
  /** The run whose length is being typed, and where: on the drawing, though it is read on the page. */
  const typing = covered || !length ? undefined : segments.find(s => s.id === length.id), spot = typing && lengthSpot(typing, segments, curves, lengths) || [0, 0]
  const grid = 32 * view.k * 2 ** Math.max(0, Math.ceil(Math.log2(0.5 / view.k)))
  return (<>
    <svg ref={svg} className={`canvas${walking ? ' walking' : ''} tool-${panKey ? 'hand' : tool}${drag?.type === 'pan' ? ' panning' : ''}${drag?.type === 'segment' ? ' running' : ''}`} {...on} {...keys}
         {...(covered ? { 'aria-hidden': true } : { tabIndex: 0, role: 'tree', 'aria-label': drawingName(doc), 'aria-describedby': KEYS, 'aria-activedescendant': at ? AT : undefined })}>
      <defs>
        <pattern id="grid" width={grid} height={grid} patternUnits="userSpaceOnUse"
                 x={view.tx} y={view.ty}>
          <circle cx="1" cy="1" r="1" className="grid-dot" />
        </pattern>
        <filter id="lift" x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="3" stdDeviation="5" floodColor="#1d232a" floodOpacity="0.14" />
        </filter>
        {/* A connector's picture without its ground, so no frame shows round the connector. A blend mode cannot
            do this: the canvas's colour lies behind the SVG, where a blend does not reach. A drawing is black
            lines on white: what is dark becomes the line, strong enough to last when it is drawn small. */}
        {([['light', '.13', '.18', '.22'], ['dark', '.86', '.89', '.92']] as const).map(([look, r, g, b]) => (
          <filter key={look} id={`drawing-${look}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feColorMatrix values={`0 0 0 0 ${r}  0 0 0 0 ${g}  0 0 0 0 ${b}  -1.06 -3.58 -0.36 5 0`} />
          </filter>))}
        {/* A photo keeps its colours; what is nearly white is clear, as its ground is not quite even. Against the
            dark canvas the shadow it casts would glow, so there more goes of what is grey, and gold stays. */}
        {([['light', '-1.28 -4.29 -0.43 5.52'], ['dark', '1.72 -4.29 -3.43 4.5']] as const).map(([look, cut]) => (
          <filter key={look} id={`photo-${look}`} x="0" y="0" width="1" height="1" colorInterpolationFilters="sRGB">
            <feColorMatrix values={`1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  ${cut} 0`} />
            <feComposite operator="in" in2="SourceGraphic" />
          </filter>))}
      </defs>
      <rect width="100%" height="100%" fill="url(#grid)" />
      {/* what is heard of it is the one thing the keyboard is at (Ring.tsx): the letters of all of it, one after another, say nothing */}
      <g transform={onto} aria-hidden="true">
        <Sleeves {...{ segments, curves, folds, wide, sel, hot }} />
        <Bodies {...{ doc, rooms, zoom, sel, multi, over }} />
        <Wires paths={wirePaths} cables={doc.cables} picked={wires} {...{ sel, hot, dim }} />
        <Bridges bridges={bridges} cables={doc.cables} picked={wires} {...{ sel, hot, dim }} />
        <Twists marks={twistMarks} size={Math.min(2.2, Math.max(0.8, 0.8 / view.k))} label={labelled} {...{ hot, dim }} />
        <Labels marks={labelMarks} {...{ sel, hot }} held={ask && drag?.type === 'label' ? drag.id : undefined} />
        <FoldGrips folds={folds} sel={sel} size={Math.min(25, Math.max(11, 10 / view.k))} />
      </g>
      {/* under the lengths and the pins, which can be read in it */}
      {at && <g transform={onto}>
        <Ring {...{ doc, at, label, curves, lengths, wirePaths, ways }} carries={wide.get(at.thing.id) ?? 0} zoom={at.thing.kind === 'wire' ? view.k : undefined} />
      </g>}
      <g transform={onto} aria-hidden="true">
        <RunLabels {...{ segments, curves, lengths, blocked, unscaled, loads, sel }} scale={labelled} typing={typing?.id} />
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
        {segments.length >= 30 && (drag?.type === 'fold' || drag?.type === 'move') &&
          <path ref={preview} fill="none" stroke="var(--accent)" strokeWidth={3} strokeLinejoin="round"
                vectorEffect="non-scaling-stroke" pointerEvents="none" />}
        {drag?.type === 'marquee' && (
          <rect x={Math.min(drag.start[0], drag.at[0])} y={Math.min(drag.start[1], drag.at[1])}
                width={Math.abs(drag.at[0] - drag.start[0])} height={Math.abs(drag.at[1] - drag.start[1])} className="marquee" />
        )}
      </g>
    </svg>
    {typing && length && <LengthField key={typing.id} id={typing.id} length={typing.length_mm} at={[spot[0] * view.k + view.tx, spot[1] * view.k + view.ty]} scale={Math.max(1, view.k * labelled)}
      room={[svg.current?.clientWidth ?? 0, svg.current?.clientHeight ?? 0]} run={run} next={back => nextToMeasure(doc, typing.id, back)}
      go={id => { void run('view.reveal', { target: { kind: 'segment', id }, inspect: false }); length.open(id) }} leave={length.leave} onWheel={on.onWheel} />}
    <p id={KEYS} className="canvas-keys" hidden={!at}>{hint}</p>
    <div ref={says} className="unseen" role="status" />
  </>)
}

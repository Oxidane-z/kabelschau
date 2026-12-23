// Everything worked out from the design and the report to draw them. Each part is kept until what it
// follows from changes, so that a selection, a pan or a zoom step works out none of it again.
import { useMemo, useRef } from 'react'
import { type Doc, type Pos, type Report, housings, matedPins, segPath, shieldEnds } from '../doc'
import { useSame } from '../keep'
import { type Lanes, laneOrder } from '../lanes'
import { LANE, crossings, distances, sleeveHits } from '../routing'
import { foldsOf, pinWays } from './lines'
import { wiresByPin } from './lit'
import { labelMarksOf, mateLinesOf } from './marks'
import { nameRooms } from './names'
import { bridgesOf, layWires } from './wireLines'

export function useDrawing(doc: Doc, report: Report | null, loading: boolean) {
  // The lines follow from these parts of the design and of the report only. A new name, length or note
  // leaves them all as they are, and so does a report that says the same of them.
  const runs = JSON.stringify(doc.topology.segments.map(({ length_mm: _, ...s }) => s))
  const shape = useMemo(() => doc, [doc.connectors, doc.styles, doc.wires, doc.cables, doc.splices, doc.mates, doc.loose_ends, doc.topology.nodes, runs])
  const load = report?.segment_load, routes = report?.routes, plan = useMemo(() => report, [!report, load, routes])

  const wiresAt = useMemo(() => wiresByPin(doc), [doc.wires, doc.styles, doc.connectors, doc.splices])
  /** The shields terminated on each pin at one end only: no wire is drawn for them. */
  const shieldsAt = shieldEnds(doc)
  const matedAt = useMemo(() => matedPins(doc), [doc.mates, doc.styles, doc.connectors, doc.splices])
  const mateLines = useMemo(() => mateLinesOf(shape), [shape])

  const bodies = housings(doc)
  const folds = useMemo(() => foldsOf(shape, load, bodies), [shape, load, bodies])
  const curves = useSame(useMemo(() => new Map(doc.topology.segments.map(s => {
    const legs = folds.get(s.id)?.legs
    return [s.id, legs ? [...legs[0], ...legs[1].slice(1)] : segPath(doc, s, report?.segment_load[s.id]?.length, bodies)] as const
  })), [shape, load, folds, bodies]))
  // the whole width of the bundle, not only its centre line: an outer wire can clip a corner the middle clears
  const blocked = useMemo(() => new Set([...curves].filter(([id, path]) =>
    path && sleeveHits(path, Math.max(0, ((report?.segment_load[id]?.length ?? 0) - 1) * LANE / 2), bodies)
  ).map(([id]) => id)), [curves, bodies, load])
  const rooms = useMemo(() => nameRooms(shape, bodies, curves), [shape, bodies, curves])
  const lengths = useMemo(() => new Map([...curves].map(([sid, path]) => [sid, path && distances(path)])), [curves])
  const lanes = useMemo(() => (plan ? laneOrder(shape, plan, curves) : new Map<string, Lanes>()), [shape, plan, curves])

  const ways = useMemo(() => pinWays(shape), [shape])
  const lines = useRef(new Map<string, Pos[]>())
  const wirePaths = useMemo(() => layWires(shape, plan, loading, { curves, lengths, lanes, ways, folds, kept: lines.current }), [shape, plan, curves, lanes, ways, lengths, loading, folds])

  const crossed = useMemo(() => crossings([...curves].filter((e): e is [string, Pos[]] => !!e[1] && !!load?.[e[0]]?.length)), [curves, load])
  const bridges = useMemo(() => bridgesOf(plan, crossed, { curves, lengths }, wirePaths), [plan, crossed, curves, lengths, wirePaths])
  const labelMarks = useMemo(() => labelMarksOf(doc, report, curves, wirePaths), [doc, report, curves, wirePaths])

  return { bodies, folds, curves, blocked, rooms, lengths, ways, wirePaths, bridges, labelMarks, mateLines, wiresAt, shieldsAt, matedAt }
}

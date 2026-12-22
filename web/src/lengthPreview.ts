import { connectedGroups, housings, packComponents, segPath, type Doc, type Pos, type Report, type Segment } from './doc'
import { distances } from './routing'

const add = ([x, y]: Pos, [u, v]: Pos): Pos => [x + u, y + v]
const delta = ([x, y]: Pos, [u, v]: Pos, k: number): Pos => [(x - u) * k, (y - v) * k]
const zero: Pos = [0, 0]

export function measured(s: Segment) {
  return Number.isFinite(s.length_mm) && Number(s.length_mm) > 0
}

/** Project a copy of the layout. Keep the housings at symbol size and scale the
 * routed centre lines, including both legs of a fold, in the same units per mm.
 * `bend_mm` asks for runs bent no tighter than that many millimetres, by segment id. */
export function lengthPreview(source: Doc, load: Report['segment_load'] = {}, bend_mm: Record<string, number> = {}) {
  const groups = connectedGroups(source)
  // Traverse each branch once from its root. A child inherits its parent's
  // displacement even when the connecting run has no specified length.
  const parent = new Map<string, Segment>()
  for (const ids of groups) {
    const seen = new Set<string>()
    for (const id of ids) {
      const edge = source.topology.segments.find(s => s.between.includes(id) && s.between.some(x => seen.has(x)))
      if (edge) parent.set(id, edge)
      seen.add(id)
    }
  }

  let scale = 0
  function measure(d: Doc) {
    const boxes = housings(d)
    return new Map(d.topology.segments.flatMap(s => {
      if (!measured(s)) return []
      const p = segPath(d, s, load[s.id]?.length, boxes, (bend_mm[s.id] ?? 0) * scale)
      return p ? [[s.id, { a: p[0], b: p[p.length - 1], length: distances(p)[p.length - 1] }] as const] : []
    }))
  }
  let doc = source, paths = measure(doc)
  const runs = source.topology.segments.filter(s => paths.has(s.id))
  // Extend rather than compress the shortest runs. Bound extreme input so
  // malformed lengths cannot create unbounded SVG coordinates.
  scale = Math.min(100000 / Math.max(1, ...runs.map(s => s.length_mm!)),
    Math.max(4, ...runs.map(s => paths.get(s.id)!.length / s.length_mm!)))
  if (Object.keys(bend_mm).length) paths = measure(doc)      // again, now that the radii have a size
  const target = (s: Segment) => s.length_mm! * scale
  const misses = (s: Segment) => Math.abs((paths.get(s.id)?.length ?? 0) - target(s)) > target(s) * 0.005

  // Re-measure after routing: exit bends and obstacles do not scale linearly.
  for (let pass = 0; pass < 14 && runs.some(misses); pass++) {
    // A run that misses is stretched about its parent's end, its child and its fold together, so it
    // spreads no further than its length asks. The fold is where it is now, not in the source: the
    // parts have been moved and packed since, and stretching about the old place threw it far off.
    const shift = new Map<string, Pos>(), folds = new Map<string, Pos>()
    const crease = new Map(doc.topology.segments.map(s => [s.id, s.fold]))
    for (const [child, edge] of parent) {
      const [a, b] = edge.between
      const base = shift.get(child === a ? b : a) ?? zero
      const path = paths.get(edge.id), fold = crease.get(edge.id)
      let move = base
      if (path && misses(edge)) {
        const start = child === a ? path.b : path.a, end = child === a ? path.a : path.b
        const k = (target(edge) / Math.max(1, path.length) - 1) * (pass < 2 ? 1 : 0.5)
        move = add(base, delta(end, start, k))
        if (fold) folds.set(edge.id, add(base, delta(fold, start, k)))
      }
      shift.set(child, move)
      if (fold && !folds.has(edge.id)) folds.set(edge.id, base)
    }
    const translate = <T extends { id: string; pos?: Pos }>(item: T) =>
      ({ ...item, pos: add(item.pos ?? zero, shift.get(item.id) ?? zero) })
    doc = packComponents({ ...doc, connectors: doc.connectors.map(translate), topology: {
      ...doc.topology,
      nodes: doc.topology.nodes.map(translate),
      segments: doc.topology.segments.map(s => s.fold
        ? { ...s, fold: add(s.fold, folds.get(s.id) ?? shift.get(s.between[0]) ?? zero) } : s),
    } })
    paths = measure(doc)
  }
  // Closing edges in loops and parallel runs may impose conflicting lengths.
  const approximate = source.topology.segments.filter(s => !paths.has(s.id) || misses(s)).map(s => s.id)
  return { doc, scale, approximate }
}

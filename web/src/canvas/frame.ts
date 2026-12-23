// What a frame drawn on open canvas takes.
import { type Doc, type Pos, center } from '../doc'
import type { Together } from '../session/selection'
import { endPoint } from './places'
import type { WirePath } from './wireLines'

type Box = readonly [left: number, top: number, right: number, bottom: number]
const boxOf = (a: Pos, b: Pos): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]

/** Whether the line from `p` to `q` is in the box somewhere, both ends outside it or not. */
export function meets([l, t, r, b]: Box, p: Pos, q: Pos): boolean {
  let from = 0, to = 1                                      // the part of the line that is between the sides looked at so far
  for (const [at, by, lo, hi] of [[p[0], q[0] - p[0], l, r], [p[1], q[1] - p[1], t, b]]) {
    if (!by) { if (at < lo || at > hi) return false; continue }
    const [near, far] = [(lo - at) / by, (hi - at) / by].sort((x, y) => x - y)
    from = Math.max(from, near); to = Math.min(to, far)
    if (from > to) return false
  }
  return true
}

/** The connectors and branch nodes whose middle is in the frame. In one that has none of them, the wires that pass
 *  through it: so a frame round connectors takes them alone, and one across a run takes its wires. */
export function framed(doc: Doc, paths: readonly WirePath[], a: Pos, b: Pos): Together {
  const box = boxOf(a, b)
  const ids = [...doc.connectors, ...doc.topology.nodes].map(x => x.id).filter(id => { const c = center(doc, id); return !!c && meets(box, c, c) })
  if (ids.length) return { ids, wires: [] }
  // a wire with no way yet is drawn straight from end to end, and has no points
  const line = ({ w, pts }: WirePath) => pts ?? [endPoint(doc, w.from), endPoint(doc, w.to)].filter((p): p is Pos => !!p)
  return { ids, wires: paths.filter(x => line(x).some((q, i, all) => i > 0 && meets(box, all[i - 1], q))).map(x => x.w.id) }
}

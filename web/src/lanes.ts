// Which wire takes which lane in each segment, at each of its two ends.
//
// A wire's lane at one end of a segment follows from where it goes there: one that turns off to the
// left at the node belongs on the left of the bundle, one bound for a connector's first pin belongs on
// that pin's side. So each end has its own order, and at each end the wires fan out without crossing.
// Where the two ends agree the lanes run straight through. Where they do not (two connectors wired
// 1 to 1 whose pin 1s are on opposite sides, say), the wires change lanes together in the middle of
// the segment: all the crossing is in one tidy place instead of scattered over both fans. Wires that
// lean the same way at an end keep the order they have in the neighbouring segment, and failing
// that the order of the segment's other end, so a group stays in formation through a node.
import { type Doc, type Pos, type Report, pinConnector, pinWorld } from './doc'
import { placeOf } from './loose'
import { coaxOf } from './model/coax'
import { LANE } from './routing'
import { type Winding, windingsOf } from './winding'

const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }

export interface Lanes { a: string[]; b: string[] }      // the order at the segment's first end, and its second

/** How many lanes a wire takes: one, and a coaxial cable two, for it is drawn with the sheath round it. */
export function lanesTaken(doc: Doc): (wire: string) => number {
  const coax = new Set(doc.wires.filter(w => coaxOf(doc, w)).map(w => w.id))
  return wire => (coax.has(wire) ? 2 : 1)
}
/** How many lanes wide each run is that has wires in it. */
export function widths(doc: Doc, load: Record<string, string[]> | undefined): Map<string, number> {
  const taken = lanesTaken(doc)
  return new Map(Object.entries(load ?? {}).map(([sid, wires]) => [sid, wires.reduce((n, w) => n + taken(w), 0)]))
}
/** Half the way from the middle of the first lane to that of the last. */
export const halfOf = (lanes = 0) => Math.max(0, (lanes - 1) * LANE / 2)
/** Where the middle of each wire lies across a run, in this order: 0 on its centre line. */
export function placesIn(order: string[], taken: (wire: string) => number): Map<string, number> {
  const all = order.reduce((n, w) => n + taken(w), 0)
  let before = 0
  return new Map(order.map(w => { const wide = taken(w), at = before + wide / 2 - all / 2; before += wide; return [w, at * LANE] }))
}

export function laneOrder(doc: Doc, report: Report, curves: Map<string, Pos[] | null>): Map<string, Lanes> {
  const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
  const nodeOf = (end: string) => placeOf(doc, end)
  const cableOf = new Map(doc.wires.filter(w => w.cable).map(w => [w.id, w.cable!]))
  const windings = windingsOf(doc)

  // every wire's passage through every segment of its route, in order
  interface Pass { wire: string; sid: string; forward: boolean; before: Pass | string; after: Pass | string }
  const passes = new Map<string, Pass[]>()            // by segment
  for (const w of doc.wires) {
    const route = report.routes[w.id]
    let at = nodeOf(w.from)
    if (!route?.length || !at) continue
    const mine: Pass[] = []
    for (const sid of route) {
      const seg = segs.get(sid)
      if (!seg || !curves.get(sid) || !seg.between.includes(at)) { mine.length = 0; break }
      const forward: boolean = at === seg.between[0]
      mine.push({ wire: w.id, sid, forward, before: w.from, after: w.to })
      at = forward ? seg.between[1] : seg.between[0]
    }
    mine.forEach((p, i) => {
      if (i > 0) p.before = mine[i - 1]
      if (i < mine.length - 1) p.after = mine[i + 1]
      passes.set(p.sid, [...(passes.get(p.sid) ?? []), p])
    })
  }

  // How far to the side (of the segment's own A-to-B direction) a pass's neighbour lies, at the end
  // of the segment where it meets that neighbour. Positive is the side of the higher lanes.
  const leaning = (p: Pass, other: Pass | string, atB: boolean): number => {
    const c = curves.get(p.sid)!
    const t = atB ? unit(c[c.length - 1][0] - c[c.length - 2][0], c[c.length - 1][1] - c[c.length - 2][1]) : unit(c[1][0] - c[0][0], c[1][1] - c[0][1])
    const n: Pos = [-t[1], t[0]]
    const out: Pos = atB ? t : [-t[0], -t[1]]         // onwards, past this end of the segment
    const here = atB ? c[c.length - 1] : c[0]
    let d: Pos
    if (typeof other === 'string') {
      const pin = pinConnector(other) ? pinWorld(doc, other) : null
      if (!pin) return 0                               // a splice or a loose end sits at the node itself
      const v: Pos = [pin[0] - here[0], pin[1] - here[1]]
      return Math.atan2(v[0] * n[0] + v[1] * n[1], Math.abs(v[0] * out[0] + v[1] * out[1]) + 20)
    } else {
      const o = curves.get(other.sid)!
      const node = segs.get(p.sid)!.between[atB ? 1 : 0]
      d = segs.get(other.sid)!.between[0] === node
        ? unit(o[1][0] - o[0][0], o[1][1] - o[0][1])
        : unit(o[o.length - 2][0] - o[o.length - 1][0], o[o.length - 2][1] - o[o.length - 1][1])
    }
    return Math.atan2(d[0] * n[0] + d[1] * n[1], d[0] * out[0] + d[1] * out[1])
  }
  // each pass at each end of its segment (0 = the segment's first end, 1 = its second): who it meets
  // there, how far to the side that is, and its place across the bundle, -0.5 to 0.5
  const meets = (p: Pass, end: number) => ((end === 1) === p.forward ? p.after : p.before)
  const lean = new Map<Pass, [number, number]>()
  const rank = new Map<Pass, [number, number]>()
  for (const list of passes.values()) {
    for (const p of list) { lean.set(p, [leaning(p, meets(p, 0), false), leaning(p, meets(p, 1), true)]); rank.set(p, [0, 0]) }
  }
  const order = new Map<string, Lanes>()
  for (let round = 0; round < 4; round++) {
    for (const [sid, list] of passes) {
      const ends = [0, 1].map(end => {
        const node = segs.get(sid)!.between[end]
        // the neighbour's place at this same node: the side of travel carries over from run to run
        const carried = (p: Pass) => {
          const q = meets(p, end)
          if (typeof q === 'string') return 0
          return rank.get(q)![segs.get(q.sid)!.between[0] === node ? 0 : 1] * (q.forward === p.forward ? 1 : -1)
        }
        const own = new Map(list.map(p => [p, lean.get(p)![end] + 0.05 * carried(p) + 0.002 * rank.get(p)![1 - end]]))
        // the cores of one cable stay side by side: the cable takes the place its cores want on average
        const mates = (p: Pass) => { const c = cableOf.get(p.wire); return c ? list.filter(q => cableOf.get(q.wire) === c) : [p] }
        const key = new Map(list.map(p => { const m = mates(p); return [p, m.reduce((t, q) => t + own.get(q)!, 0) / m.length + 0.001 * own.get(p)!] }))
        // and so do wires twisted together, among those of their cable if they are cores of one
        const twisted = new Map<Winding, Pass[]>()
        for (const p of list) { const g = windings.get(p.wire); if (g) twisted.set(g, [...twisted.get(g) ?? [], p]) }
        for (const some of twisted.values()) {
          const mean = some.reduce((t, q) => t + own.get(q)!, 0) / some.length
          for (const p of some) {
            const all = mates(p), place = mean + 0.001 * own.get(p)!
            if (some.length > 1 && all.length !== some.length) key.set(p, all.length > 1 ? all.reduce((t, q) => t + own.get(q)!, 0) / all.length + 0.001 * place : place)
          }
        }
        const sorted = [...list].sort((x, y) => key.get(x)! - key.get(y)! || x.wire.localeCompare(y.wire, undefined, { numeric: true }))
        // two groups that want the same place are not mixed
        return twisted.size ? [...new Set(sorted.flatMap(p => { const g = windings.get(p.wire); return g ? sorted.filter(q => windings.get(q.wire) === g) : [p] }))] : sorted
      })
      ends.forEach((sorted, end) => sorted.forEach((p, i) => { rank.get(p)![end] = sorted.length > 1 ? i / (sorted.length - 1) - 0.5 : 0 }))
      order.set(sid, { a: ends[0].map(p => p.wire), b: ends[1].map(p => p.wire) })
    }
  }
  return order
}

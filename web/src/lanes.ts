// Which wire takes which lane in each segment, chosen so wires cross as little as possible.
//
// A wire's lane should follow from where it goes at each end of the segment: one that turns off to
// the left at the far node belongs on the left of the bundle, one bound for a connector's first pin
// belongs on that pin's side. Each wire gets a "leaning" at both ends (how far to the side its
// continuation lies) and the wires are sorted by the sum. Wires that lean the same way are kept in
// the order they have in the neighbouring segment, so a group stays in formation through a node.
import { type Curve, type Doc, type Pos, type Report, pinConnector, pinWorld } from './doc'

const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }

export function laneOrder(doc: Doc, report: Report, curves: Map<string, Curve | null>): Map<string, string[]> {
  const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
  const nodeOf = (end: string) => doc.splices.find(s => s.id === end)?.at ?? pinConnector(end)

  // every wire's passage through every segment of its route, in order
  interface Pass { wire: string; sid: string; forward: boolean; before: Pass | string; after: Pass | string; lean: number }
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
      mine.push({ wire: w.id, sid, forward, before: w.from, after: w.to, lean: 0 })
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
    const t = atB ? unit(c[3][0] - c[2][0], c[3][1] - c[2][1]) : unit(c[1][0] - c[0][0], c[1][1] - c[0][1])
    const n: Pos = [-t[1], t[0]]
    const out: Pos = atB ? t : [-t[0], -t[1]]         // onwards, past this end of the segment
    const here = atB ? c[3] : c[0]
    let d: Pos
    if (typeof other === 'string') {
      const pin = pinConnector(other) ? pinWorld(doc, other) : null
      if (!pin) return 0                               // a splice sits at the node itself
      const v: Pos = [pin[0] - here[0], pin[1] - here[1]]
      return Math.atan2(v[0] * n[0] + v[1] * n[1], Math.abs(v[0] * out[0] + v[1] * out[1]) + 20)
    } else {
      const o = curves.get(other.sid)!
      const node = segs.get(p.sid)!.between[atB ? 1 : 0]
      d = segs.get(other.sid)!.between[0] === node
        ? unit(o[1][0] - o[0][0], o[1][1] - o[0][1])
        : unit(o[2][0] - o[3][0], o[2][1] - o[3][1])
    }
    return Math.atan2(d[0] * n[0] + d[1] * n[1], d[0] * out[0] + d[1] * out[1])
  }
  for (const list of passes.values()) {
    for (const p of list) p.lean = leaning(p, p.before, !p.forward) + leaning(p, p.after, p.forward)
  }

  // rank: each pass's place across its segment, -0.5 to 0.5 in the segment's own frame
  const rank = new Map<Pass, number>()
  const order = new Map<string, string[]>()
  for (let round = 0; round < 4; round++) {
    for (const [sid, list] of passes) {
      // a neighbour's rank, seen from this segment: the side of travel carries over from run to run
      const carried = (p: Pass, q: Pass | string) =>
        typeof q === 'string' ? 0 : (rank.get(q) ?? 0) * (q.forward === p.forward ? 1 : -1)
      const key = new Map(list.map(p => [p, p.lean + 0.05 * (carried(p, p.before) + carried(p, p.after))]))
      const sorted = [...list].sort((a, b) => key.get(a)! - key.get(b)! || a.wire.localeCompare(b.wire, undefined, { numeric: true }))
      sorted.forEach((p, i) => rank.set(p, sorted.length > 1 ? i / (sorted.length - 1) - 0.5 : 0))
      order.set(sid, sorted.map(p => p.wire))
    }
  }
  return order
}

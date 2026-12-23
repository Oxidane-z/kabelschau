// The line of every wire, laid in its lane along the runs it takes.
import { type Curve, type Doc, type Pos, type Report, type Wire, FOLD_R, exitDir, pinConnector } from '../doc'
import type { Lanes } from '../lanes'
import { placeOf } from '../loose'
import { type Crossing, LANE, distances, joinRuns, offsetPath, stretch, upperParts } from '../routing'
import { type Folds, type Ways, again, curveD, fan, polyD } from './lines'
import { endPoint } from './places'

export interface WirePath { w: Wire; d: string; bar?: boolean; preview?: boolean; fades?: [Pos, Pos][]; pts?: Pos[] }
interface Laid {
  curves: Map<string, Pos[] | null>
  lengths: Map<string, number[] | null>
  lanes: Map<string, Lanes>
  ways: Ways
  folds: Folds
  /** The lines of last time, by wire: one that comes out the same is handed on as it was. */
  kept: Map<string, Pos[]>
}

/** Each wire as one continuous line: out of its pin, into the bundle, along every segment of its
 *  route in its own lane, and out to the pin (or splice, or loose end) at the far end. */
export function layWires(doc: Doc, report: Report | null, loading: boolean, { curves, lengths, lanes, ways, folds, kept }: Laid): WirePath[] {
  if (!report && loading) return []
  const leave = (key: string, from: Pos): Pos[] => ways.out.get(key) ?? [from]
  const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
  const byId = new Map(doc.connectors.map(c => [c.id, c])), conn = (end: string) => byId.get(pinConnector(end) ?? '')
  const nodeOf = (end: string) => placeOf(doc, end)
  const out: WirePath[] = []
  for (const w of doc.wires) {
    const route = report?.routes[w.id]
    const a = endPoint(doc, w.from), b = endPoint(doc, w.to)
    let at = nodeOf(w.from)
    if (!a || !b || !at) continue
    if (!report || !route) {
      out.push({ w, d: polyD([a, b]), preview: true })
      continue
    }
    const ca = conn(w.from), cb = conn(w.to)
    const joint = [w.from, w.to].map(end => doc.splices.find(s => s.id === end && s.shield))
    if (!route.length && (joint[0] || joint[1]) && (ca || cb)) {
      // a pin tied to the cable's shield: straight out of the connector to the bar, then along it
      const pin = joint[0] ? b : a, at = joint[0] ? a : b, e = exitDir(doc, (ca ?? cb)!)
      const way = leave(joint[0] ? w.to : w.from, pin), last = way[way.length - 1]
      const reach = (at[0] - last[0]) * e[0] + (at[1] - last[1]) * e[1]
      out.push({ w, d: polyD([...way, [last[0] + e[0] * reach, last[1] + e[1] * reach], at]), bar: true })
      continue
    }
    if (!route.length) {                                   // both ends at one place: a short loop
      const e = ca ? exitDir(doc, ca) : cb ? exitDir(doc, cb) : ([0, -1] as Pos)
      const c: Curve = [a, [a[0] + e[0] * 42, a[1] + e[1] * 42], [b[0] + e[0] * 42, b[1] + e[1] * 42], b]
      out.push({ w, d: curveD(c) })
      continue
    }
    const parts: { pts: Pos[]; off: number; offEnd: number; half: number }[] = [], cuts: [Pos, Pos][] = [], fades: [Pos, Pos][] = []
    let ok = true
    for (const sid of route) {
      const seg = segs.get(sid), curve = curves.get(sid)
      if (!seg || !curve || !seg.between.includes(at)) { ok = false; break }   // report is a beat behind
      const load = report.segment_load[sid] ?? [], order = lanes.get(sid) ?? { a: load, b: load }
      const place = (list: string[]) => (list.indexOf(w.id) - (list.length - 1) / 2) * LANE
      const off = place(order.a), offB = place(order.b)   // its lane at each end; it changes over mid-way
      const fold = folds.get(sid)
      let pts: Pos[]
      if (fold) {
        // Up to the fold on its own lane, round a bend of the fold's radius, and away on the
        // mirror of that lane, since folding turns the cable over. The cable is rolled over there:
        // the part folded over lies on top, so a wire is not drawn from where it goes under that
        // part until it comes over the top of the roll, half way round its bend.
        const { legs, d1, d2, n2, c, cn, half, at: f, phi } = fold
        const p: Pos = [f[0] + c[0] * off / cn, f[1] + c[1] * off / cn]             // where a crease would be
        const reach = FOLD_R * Math.tan(phi / 2), side = d1[0] * d2[1] - d1[1] * d2[0] >= 0 ? 1 : -1
        const start: Pos = [p[0] - d1[0] * reach, p[1] - d1[1] * reach], end: Pos = [p[0] + d2[0] * reach, p[1] + d2[1] * reach]
        const centre: Pos = [start[0] - d1[1] * side * FOLD_R, start[1] + d1[0] * side * FOLD_R]
        const bend = (from: number): Pos[] => Array.from({ length: 9 }, (_, k) => {
          const t = from + (phi - from) * k / 8, cs = Math.cos(t) * FOLD_R, sn = Math.sin(t) * FOLD_R
          return [centre[0] + d1[1] * side * cs + d1[0] * sn, centre[1] - d1[0] * side * cs + d1[1] * sn] as Pos
        })
        const across = d1[0] * n2[0] + d1[1] * n2[1]
        const under = Math.max((-off - half) / across, (-off + half) / across)
        const covered = under > reach + 1
        // going under, it runs on a little way and fades out over that stretch
        const on = covered ? Math.min(7, under - reach - 1) : 0
        const stop: Pos = covered ? [p[0] - d1[0] * (under - on), p[1] - d1[1] * (under - on)] : start
        const seen: Pos = [stop[0] - d1[0] * (on + 12), stop[1] - d1[1] * (on + 12)]
        if (covered) fades.push([seen, stop])
        const before = offsetPath(legs[0], distances(legs[0]), off)
        const last = covered ? seen : stop
        while (before.length > 1 && (before[before.length - 1][0] - last[0]) * d1[0] + (before[before.length - 1][1] - last[1]) * d1[1] > -1) before.pop()
        const after = offsetPath(legs[1], distances(legs[1]), -off, offB)
        while (after.length > 1 && (after[0][0] - end[0]) * d2[0] + (after[0][1] - end[1]) * d2[1] < 1) after.shift()
        const round = bend(covered ? phi / 2 : 0)
        pts = covered ? [...before, seen, ...round, ...after] : [...before, ...round, ...after]
        if (covered) cuts.push([seen, round[0]])
      } else pts = offsetPath(curve, lengths.get(sid)!, off, offB)
      const forward: boolean = at === seg.between[0]
      // the offsets as seen along the wire's own direction of travel
      const half = Math.max(0, (load.length - 1) * LANE / 2)
      parts.push(forward ? { pts, off, offEnd: offB, half } : { pts: pts.reverse(), off: -offB, offEnd: -off, half })
      at = forward ? seg.between[1] : seg.between[0]
    }
    if (!ok) continue
    const run = joinRuns(parts)
    const wa = leave(w.from, a), wb = leave(w.to, b)
    const head = ca ? [...wa.slice(0, -1), ...fan(wa[wa.length - 1], run[0], exitDir(doc, ca))] : [a]
    const tail = cb ? [...wb.slice(0, -1), ...fan(wb[wb.length - 1], run[run.length - 1], exitDir(doc, cb))].reverse() : [b]
    // a wire is not drawn where it lies under a folded cable
    const whole = [...head, ...run, ...tail]
    const gaps = cuts.map(([p, q]) => [whole.indexOf(p), whole.indexOf(q)].sort((x, y) => x - y)).filter(([i, j]) => i >= 0 && j === i + 1).map(g => g[0]).sort((x, y) => x - y)
    out.push({ w, d: [...gaps, whole.length - 1].map((end, k) => {
      const key = `${w.id}/${k}`, line = again(kept.get(key), whole.slice(k ? gaps[k - 1] + 1 : 0, end + 1))
      kept.set(key, line)
      return polyD(line)
    }).join(' '), fades: fades.length ? fades : undefined, pts: whole })
  }
  return out
}

/** Where one run lies over another (or over itself): the upper run's stretch there, and its wires'
 *  lines along it, drawn again on top of everything so the eye reads which is above. */
export function bridgesOf(report: Report | null, crossed: Crossing[], { curves, lengths }: Pick<Laid, 'curves' | 'lengths'>, wirePaths: WirePath[]) {
  if (!report) return []
  const load = (sid: string) => report.segment_load[sid] ?? []
  return crossed.map((c, i) => {
    const halfO = (load(c.over).length - 1) * LANE / 2, halfU = (load(c.under).length - 1) * LANE / 2
    const path = curves.get(c.over)!, reach = Math.min(110, (halfU + LANE + 12) / c.sin)
    const band = stretch(path, lengths.get(c.over)!, c.along - reach, c.along + reach)
    const wires = load(c.over).flatMap(id => {
      const line = wirePaths.find(x => x.w.id === id)
      return line?.pts ? upperParts(line.pts, band, halfO + LANE * 0.75, c.dirUnder).map(pts => ({ w: line.w, d: polyD(pts) })) : []
    })
    return { key: `${c.over}-${c.under}-${i}`, d: polyD(band), width: 2 * halfO + LANE + 13, wires }
  })
}
export type Bridge = ReturnType<typeof bridgesOf>[number]

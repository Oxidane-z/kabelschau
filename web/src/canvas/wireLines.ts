// The line of every wire, laid in its lane along the runs it takes.
import { type Curve, type Doc, type Pos, type Report, type Wire, FOLD_R, bezier, exitDir, pinConnector, styleOf } from '../doc'
import { type Lanes, halfOf, lanesTaken, placesIn, widths } from '../lanes'
import { looseEnd, placeOf } from '../loose'
import { coaxOf, isRf } from '../model/coax'
import { type Crossing, LANE, type Stretch, distances, joinRuns, offsetPath, stretch, upperParts } from '../routing'
import { type Winding, windingWords } from '../winding'
import { type Folds, type Ways, again, curveD, fan, polyD } from './lines'
import { endPoint } from './places'
import { type Wound, rollOf } from './wound'

export interface WirePath {
  w: Wire; d: string; bar?: boolean; preview?: boolean; fades?: [Pos, Pos][]; pts?: Pos[]
  /** what it is besides a wire: a coaxial cable, or twisted with others */ says?: string
  /** the wires it is drawn winding round, by the key of the group, and the parts of it that lie in front of them */ group?: string; front?: Pos[][]
  /** of a coaxial cable: its line as far as its sheath goes */ sheath?: Pos[][]
}
interface Laid {
  curves: Map<string, Pos[] | null>
  lengths: Map<string, number[] | null>
  lanes: Map<string, Lanes>
  ways: Ways
  folds: Folds
  /** the wires twisted together, and their waves */
  windings: Map<string, Winding>
  wound: Map<string, Wound[]>
  /** The lines of last time, by wire: one that comes out the same is handed on as it was. */
  kept: Map<string, Pos[]>
}

/** Each wire as one continuous line: out of its pin, into the bundle, along every segment of its
 *  route in its own lane, and out to the pin (or splice, or loose end) at the far end. */
export function layWires(doc: Doc, report: Report | null, loading: boolean, { curves, lengths, lanes, ways, folds, windings, wound, kept }: Laid): WirePath[] {
  if (!report && loading) return []
  const leave = (key: string, from: Pos): Pos[] => ways.out.get(key) ?? [from]
  const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
  const byId = new Map(doc.connectors.map(c => [c.id, c])), conn = (end: string) => byId.get(pinConnector(end) ?? '')
  const nodeOf = (end: string) => placeOf(doc, end)
  const taken = lanesTaken(doc)
  /** Where each wire lies across a run at its two ends, and half the width of the run. */
  const across = new Map<string, { a: Map<string, number>; b: Map<string, number>; out: number; half: number }>()
  const placesOf = (sid: string) => {
    let at = across.get(sid)
    if (!at) {
      const load = report!.segment_load[sid] ?? [], order = lanes.get(sid) ?? { a: load, b: load }, lanesOf = (list: string[]) => list.reduce((n, w) => n + taken(w), 0)
      across.set(sid, at = { a: placesIn(order.a, taken), b: placesIn(order.b, taken), out: (-1 - (lanesOf(order.a) - 1) / 2) * LANE, half: halfOf(lanesOf(load)) })
    }
    return at
  }
  /** How much of the end of a coaxial cable has no sheath: none at a connector for one, whose shell the sheath is on. */
  const bare = (end: string) => {
    const c = conn(end)
    return !c ? (looseEnd(doc, end) ? 14 : 19) : isRf(styleOf(doc, c)) ? 0 : (ways.radius.get(c.id) ?? 0) + 9
  }
  const sheathOf = (w: Wire, lines: Pos[][]): Pos[][] => {
    const all = lines.reduce((n, l) => n + distances(l)[l.length - 1], 0), cut = (l: Pos[], a: number, b: number) => (a || b ? stretch(l, distances(l), a, distances(l)[l.length - 1] - b) : l)
    return lines.map((l, i) => {
      const line = cut(l, i ? 0 : Math.min(all * 0.3, bare(w.from)), i < lines.length - 1 ? 0 : Math.min(all * 0.3, bare(w.to))), key = `${w.id}/sheath ${i}`
      kept.set(key, again(kept.get(key), line))
      return kept.get(key)!
    })
  }
  const out: WirePath[] = []
  for (const w of doc.wires) {
    const coax = !!coaxOf(doc, w), says = windingWords(doc, w, windings) || undefined
    const route = report?.routes[w.id]
    const a = endPoint(doc, w.from), b = endPoint(doc, w.to)
    let at = nodeOf(w.from)
    if (!a || !b || !at) continue
    if (!report || !route) {
      out.push({ w, d: polyD([a, b]), preview: true, says })
      continue
    }
    const ca = conn(w.from), cb = conn(w.to)
    const joint = [w.from, w.to].map(end => doc.splices.find(s => s.id === end && s.shield))
    if (!route.length && (joint[0] || joint[1]) && (ca || cb)) {
      // a pin tied to the cable's shield: straight out of the connector to the bar, then along it
      const pin = joint[0] ? b : a, at = joint[0] ? a : b, e = exitDir(doc, (ca ?? cb)!)
      const way = leave(joint[0] ? w.to : w.from, pin), last = way[way.length - 1]
      const reach = (at[0] - last[0]) * e[0] + (at[1] - last[1]) * e[1]
      out.push({ w, d: polyD([...way, [last[0] + e[0] * reach, last[1] + e[1] * reach], at]), bar: true, says })
      continue
    }
    if (!route.length) {                                   // both ends at one place: a short loop
      const e = ca ? exitDir(doc, ca) : cb ? exitDir(doc, cb) : ([0, -1] as Pos)
      const c: Curve = [a, [a[0] + e[0] * 42, a[1] + e[1] * 42], [b[0] + e[0] * 42, b[1] + e[1] * 42], b]
      out.push({ w, d: curveD(c), says, sheath: coax ? sheathOf(w, [Array.from({ length: 25 }, (_, i) => bezier(c, i / 24))]) : undefined })
      continue
    }
    const parts: Stretch[] = [], cuts: [Pos, Pos][] = [], fades: [Pos, Pos][] = [], waves = wound.get(w.id)
    let ok = true
    for (let i = 0; i < route.length; i++) {
      const sid = route[i], seg = segs.get(sid), curve = curves.get(sid)
      if (!seg || !curve || !seg.between.includes(at)) { ok = false; break }   // report is a beat behind
      const wave = waves?.find(x => x.first === i)
      if (wave?.part) {                                    // laid with the wires it is twisted with, over all the runs they share
        parts.push(wave.part)
        for (; i <= wave.last; i++) { const s = segs.get(route[i])!; at = at === s.between[0] ? s.between[1] : s.between[0] }
        i--
        continue
      }
      const { a: first, b: second, half, out: none } = placesOf(sid)
      const off = first.get(w.id) ?? none, offB = second.get(w.id) ?? none     // its lane at each end; it changes over mid-way
      const fold = folds.get(sid)
      let pts: Pos[]
      if (fold) {
        // Up to the fold on its own lane, round a bend of the fold's radius, and away on the
        // mirror of that lane, since folding turns the cable over. The cable is rolled over there:
        // the part folded over lies on top, so a wire is not drawn from where it goes under that
        // part until it comes over the top of the roll, half way round its bend.
        const { legs, d1, d2, phi } = fold, { start, end, covered, stop, seen } = rollOf(fold, off)
        const side = d1[0] * d2[1] - d1[1] * d2[0] >= 0 ? 1 : -1
        const centre: Pos = [start[0] - d1[1] * side * FOLD_R, start[1] + d1[0] * side * FOLD_R]
        const bend = (from: number): Pos[] => Array.from({ length: 9 }, (_, k) => {
          const t = from + (phi - from) * k / 8, cs = Math.cos(t) * FOLD_R, sn = Math.sin(t) * FOLD_R
          return [centre[0] + d1[1] * side * cs + d1[0] * sn, centre[1] - d1[0] * side * cs + d1[1] * sn] as Pos
        })
        if (covered) fades.push([seen, stop])
        const before = [...wave?.legs?.[0] ?? offsetPath(legs[0], distances(legs[0]), off)]
        const last = covered ? seen : stop
        while (before.length > 1 && (before[before.length - 1][0] - last[0]) * d1[0] + (before[before.length - 1][1] - last[1]) * d1[1] > -1) before.pop()
        const after = [...wave?.legs?.[1] ?? offsetPath(legs[1], distances(legs[1]), -off, offB)]
        while (after.length > 1 && (after[0][0] - end[0]) * d2[0] + (after[0][1] - end[1]) * d2[1] < 1) after.shift()
        const round = bend(covered ? phi / 2 : 0)
        pts = covered ? [...before, seen, ...round, ...after] : [...before, ...round, ...after]
        if (covered) cuts.push([seen, round[0]])
      } else pts = offsetPath(curve, lengths.get(sid)!, off, offB)
      const forward: boolean = at === seg.between[0]
      // the offsets as seen along the wire's own direction of travel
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
    const lines = [...gaps, whole.length - 1].map((end, k) => {
      const key = `${w.id}/${k}`, line = again(kept.get(key), whole.slice(k ? gaps[k - 1] + 1 : 0, end + 1))
      kept.set(key, line)
      return line
    })
    const there = waves && new Set(whole), front = there && waves.flatMap(x => x.front).map(part => (part.every(p => there.has(p)) ? part : part.filter(p => there.has(p)))).filter(part => part.length > 1)
    out.push({ w, d: lines.map(polyD).join(' '), fades: fades.length ? fades : undefined, pts: whole, says, group: waves && windings.get(w.id)?.key, front, sheath: coax ? sheathOf(w, lines) : undefined })
  }
  return out
}

/** Where one run lies over another (or over itself): the upper run's stretch there, and its wires'
 *  lines along it, drawn again on top of everything so the eye reads which is above. */
export function bridgesOf(doc: Doc, report: Report | null, crossed: Crossing[], { curves, lengths }: Pick<Laid, 'curves' | 'lengths'>, wirePaths: WirePath[]) {
  if (!report || !crossed.length) return []
  const load = (sid: string) => report.segment_load[sid] ?? [], wide = widths(doc, report.segment_load)
  return crossed.map((c, i) => {
    const halfO = halfOf(wide.get(c.over)), halfU = halfOf(wide.get(c.under))
    const path = curves.get(c.over)!, reach = Math.min(110, (halfU + LANE + 12) / c.sin)
    const band = stretch(path, lengths.get(c.over)!, c.along - reach, c.along + reach)
    const lines = load(c.over).flatMap(id => wirePaths.find(x => x.w.id === id) ?? [])
    const parts = (line: Pos[]) => upperParts(line, band, halfO + LANE * 0.75, c.dirUnder).map(pts => polyD(pts))
    const wires: { w: Wire; d: string; sheath?: string; front?: boolean }[] = stacked(lines).flatMap(({ path: { w, pts, sheath, front: over }, front }) => {
      if (front) return over!.flatMap(parts).map(d => ({ w, d, sheath: sheath && d, front }))
      const tube = sheath?.flatMap(parts)
      return pts ? parts(pts).map((d, k) => ({ w, d, sheath: tube && (k ? '' : tube.join(' ')) })) : []
    })
    return { key: `${c.over}-${c.under}-${i}`, d: polyD(band), width: 2 * halfO + LANE + 13, wires }
  })
}
/** The wires in the order they are drawn in, the lowest first. Those wound round each other come together, all of them
 *  and then what is in front where they cross, so that another wire lies over all of them or under. */
export function stacked(paths: WirePath[]): { path: WirePath; nth: number; front: boolean }[] {
  const groups = new Map<string, { path: WirePath; nth: number; front: boolean }[]>(), out: { path: WirePath; nth: number; front: boolean }[][] = []
  paths.forEach((path, nth) => {
    const line = { path, nth, front: false }, group = path.group && groups.get(path.group)
    if (group) { group.push(line); return }
    const own = [line]
    if (path.group) groups.set(path.group, own)
    out.push(own)
  })
  return out.flatMap(own => (own[0].path.group ? [...own, ...own.filter(x => x.path.front?.length).map(x => ({ ...x, front: true }))] : own))
}
export type Bridge = ReturnType<typeof bridgesOf>[number]

import { useMemo, useRef, useState } from 'react'
import {
  type Curve, type Doc, type Pos, type Report, type Sel, type Wire,
  PANEL_HEAD, PANEL_W, ROW, THROAT, bezier, bodyOf, center, exitDir, exitOf, imageBox, housings, pairMates, panelBox, panelPos, pinRadius, pinSpacing,
  matedPins, pinKey, pinLocal, pinWorld, pinsOf, pinConnector, segPath, shieldEnds, styleOf, throat, turns, wireCss,
  addNode, addSegment, addWire, joinLooseParts, move, moveBy, segFold, setFold, freeFold, FOLD_R, labelTarget, patchLabel,
} from './doc'
import { LANE, crossings, distances, joinRuns, offsetPath, sleeveHits, stretch, upperParts } from './routing'
import { type Lanes, laneOrder } from './lanes'
import { useSame } from './keep'
import { endSel, joinEnd, looseEnd, loosePos, looseWire, looseWords, placeOf } from './loose'
import { isoFor } from './shelf'

export interface View { tx: number; ty: number; k: number }
export type Tool = 'select' | 'hand'
/** What was under the pointer when a menu was asked for. */
export type Target = { kind: 'pin' | 'splice' | 'loose' | 'node' | 'seg' | 'wire' | 'handle'; id: string } | null

type Drag =
  | { type: 'pan'; sx: number; sy: number; tx: number; ty: number; moved: boolean }
  | { type: 'move'; id: string; ox: number; oy: number; moved: boolean }
  | { type: 'group'; ids: string[]; base: Doc; start: Pos; moved: boolean }
  | { type: 'marquee'; start: Pos; at: Pos; add: boolean }
  | { type: 'fold'; id: string; ox: number; oy: number; moved: boolean }
  | { type: 'label'; id: string; seg: string; moved: boolean }
  | { type: 'segment'; from: string; start: Pos; at: Pos; over?: string }   // `over`: what it would join if let go now
  | { type: 'wire'; from: string; start: Pos; at: Pos; moved: boolean; over?: string }

interface Props {
  unscaled?: string[]
  doc: Doc
  report: Report | null
  loading: boolean
  sel: Sel
  setSel: (s: Sel) => void
  /** Connectors and branch nodes selected together (two or more), for moving and lining up. */
  multi: string[]
  setMulti: (ids: string[]) => void
  tool: Tool
  /** True while the space bar is held: any drag pans. */
  panKey: boolean
  onMenu: (x: number, y: number, at: Target) => void
  onOpen: (s: NonNullable<Sel>) => void
  showPins: boolean
  /** Wires picked in the System view: lit, with the rest dimmed, while nothing is selected here. */
  focus?: string[] | null
  /** Pins mated with no wire picked with them, as the engine names them (`P.1=S.2`). */
  mates?: string[] | null
  view: View
  setView: (v: View) => void
  commit: (d: Doc) => void
  live: (d: Doc) => void
  checkpoint: () => void
  say: (msg: string) => void
}

const CABLE_TINTS = ['#e5484d', '#f08c2e', '#e6c229', '#46a758', '#3e9bd6', '#8e6ad8', '#d6609b', '#2bb3a3']


/** What a pointer event landed on, read from the data-* attributes the canvas writes. */
function hit(el: Element | null): Target {
  const t = el?.closest('[data-handle],[data-pin],[data-splice],[data-loose],[data-node],[data-wire],[data-seg]') as HTMLElement | null
  if (!t) return null
  const d = t.dataset
  if (d.handle) return { kind: 'handle', id: d.handle }
  if (d.pin) return { kind: 'pin', id: d.pin }
  if (d.splice) return { kind: 'splice', id: d.splice }
  if (d.loose) return { kind: 'loose', id: d.loose }
  if (d.node) return { kind: 'node', id: d.node }
  if (d.wire) return { kind: 'wire', id: d.wire }
  return { kind: 'seg', id: d.seg! }
}

const curveD = (c: Curve) => `M${c[0]} C${c[1]} ${c[2]} ${c[3]}`
const polyD = (pts: Pos[]) => {
  let d = written.get(pts)
  if (d == null) written.set(pts, d = 'M' + pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L'))
  return d
}
// Writing lines out is most of the work of drawing them, so the text is kept with the line, and a wire
// laid anew keeps the line it had if it is the same.
const written = new WeakMap<Pos[], string>()
const again = (was: Pos[] | undefined, pts: Pos[]) =>
  was?.length === pts.length && was.every((p, i) => p[0] === pts[i][0] && p[1] === pts[i][1]) ? was : pts

/** A wire's free run between a pin and the bundle: it leaves and arrives travelling along `dir`. */
function fan(from: Pos, to: Pos, dir: Pos, n = 12): Pos[] {
  const dx = to[0] - from[0], dy = to[1] - from[1]
  const l = Math.min(Math.hypot(dx, dy), Math.max(0, dx * dir[0] + dy * dir[1]) * 1.4)
  const c: Curve = [from, [from[0] + dir[0] * l * 0.5, from[1] + dir[1] * l * 0.5],
                    [to[0] - dir[0] * l * 0.45, to[1] - dir[1] * l * 0.45], to]
  return Array.from({ length: n }, (_, i) => bezier(c, i / n))
}

export function Canvas({ unscaled, doc, report, loading, sel, setSel, multi, setMulti, tool, panKey, onMenu, onOpen, showPins, focus, mates, view, setView, commit, live, checkpoint, say }: Props) {
  const svg = useRef<SVGSVGElement>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const preview = useRef<SVGPathElement>(null)
  const pending = useRef<Doc | null>(null)
  // The lines follow from these parts of the design and of the report only. A new name, length or note
  // leaves them all as they are, and so does a report that says the same of them.
  const runs = JSON.stringify(doc.topology.segments.map(({ length_mm: _, ...s }) => s))
  const shape = useMemo(() => doc, [doc.connectors, doc.styles, doc.wires, doc.cables, doc.splices, doc.mates, doc.loose_ends, doc.topology.nodes, runs])
  const load = report?.segment_load, routes = report?.routes, plan = useMemo(() => report, [!report, load, routes])

  const world = (e: { clientX: number; clientY: number }): Pos => {
    const r = svg.current!.getBoundingClientRect()
    return [(e.clientX - r.left - view.tx) / view.k, (e.clientY - r.top - view.ty) / view.k]
  }

  // by the cavity each end is on, as the engine counts them: J1.01 and J1.1 are one pin, and so are
  // J1.C and J1.3 on a model that names pin 3 C
  const wiresAt = useMemo(() => {
    const m = new Map<string, Wire[]>()
    for (const w of doc.wires) for (const end of [w.from, w.to]) { const k = pinKey(doc, end); m.set(k, [...(m.get(k) ?? []), w]) }
    return m
  }, [doc.wires, doc.styles, doc.connectors, doc.splices])
  /** The shields terminated on each pin at one end only: no wire is drawn for them. */
  const shieldsAt = shieldEnds(doc)
  const matedAt = useMemo(() => matedPins(doc), [doc.mates, doc.styles, doc.connectors, doc.splices])
  // a mate is no wire: a dashed line from pin to pin, or from housing to housing for connectors mated as a whole
  const mateLines = useMemo(() => (doc.mates ?? []).flatMap((m, i) => {
    const a = doc.connectors.find(c => c.id === m.from), b = doc.connectors.find(c => c.id === m.to)
    if (!a || !b) return []
    const middle = (c: typeof a): Pos => { const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0]; return [x + w / 2, y + h / 2] }
    const pairs: [Pos | null, Pos | null, string][] = m.pins && Object.keys(m.pins).length
      ? Object.entries(m.pins).map(([p, q]) => [`${m.from}.${p}`, `${m.to}.${q}`]).map(([p, q]) => [pinWorld(doc, p), pinWorld(doc, q), `${pinKey(doc, p)}=${pinKey(doc, q)}`])
      : [[middle(a), middle(b), '']]
    return pairs.flatMap(([p, q, id], j) => p && q ? [{ key: `${i}:${j}`, id, mate: `${m.from}-${m.to}`, d: `M${p[0]},${p[1]} L${q[0]},${q[1]}`, whole: !m.pins }] : [])
  }), [shape])

  // Everything electrically or physically tied to the selection lights up.
  const hot = useMemo(() => {
    const pins = new Set<string>(), segs = new Set<string>(), wires = new Set<string>(), met = new Set<string>(sel ? [] : mates ?? [])
    if (!sel && !focus?.length && !met.size) return { pins, segs, wires, met }
    let list: Wire[] = []
    if (!sel) list = doc.wires.filter(w => focus?.includes(w.id))       // exactly these wires: no partner, no net
    else if (sel.kind === 'wire') {
      list = doc.wires.filter(w => w.id === sel.id)          // one wire: its own run, and its partner's in a differential pair
      list = [...list, ...pairMates(doc, sel.id)]
    } else if (sel.kind === 'pin' || sel.kind === 'splice' || sel.kind === 'loose') {
      const seed = wiresAt.get(sel.id) ?? []
      const net = report?.nets.find(n => seed.some(w => n.wires.includes(w.id)))
      list = net ? doc.wires.filter(w => net.wires.includes(w.id)) : seed
      for (const m of report?.system?.nets.find(n => n.nodes.includes(sel.id))?.mates ?? []) met.add(m)       // the net goes on through them
      list = [...new Set([...list, ...seed.flatMap(w => pairMates(doc, w.id))])]
    } else if (sel.kind === 'segment') {
      const ids = report?.segment_load[sel.id] ?? []
      list = doc.wires.filter(w => ids.includes(w.id))
    } else if (sel.kind === 'connector') {
      list = doc.wires.filter(w => pinConnector(w.from) === sel.id || pinConnector(w.to) === sel.id)
    }
    for (const w of list) {
      wires.add(w.id); pins.add(pinKey(doc, w.from)); pins.add(pinKey(doc, w.to))
      for (const s of report?.routes[w.id] ?? []) segs.add(s)
    }
    for (const m of met) for (const pin of m.split('=')) pins.add(pin)
    return { pins, segs, wires, met }
  }, [sel, focus, mates, doc.wires, wiresAt, report])

  const bodies = housings(doc)
  /** The folded runs: their two legs, and which way the cable turns at the fold. */
  const folds = useMemo(() => {
    return new Map(doc.topology.segments.flatMap(s => {
      const n = report?.segment_load[s.id]?.length ?? 0, f = segFold(doc, s, n, bodies)
      if (!f) return []
      // the crease halves the angle between the way in and the way back out; `cn` is how square it lies to the cable
      const { d1, d2 } = f, at = s.fold!, n1: Pos = [-d1[1], d1[0]], n2: Pos = [-d2[1], d2[0]]
      const l = Math.hypot(d1[0] + d2[0], d1[1] + d2[1]) || 1, c: Pos = [(d1[0] + d2[0]) / l, (d1[1] + d2[1]) / l]
      const cn = c[0] * n1[0] + c[1] * n1[1], half = Math.max(9, n * LANE + 9) / 2      // half the width of the sleeve
      // where the folded-over part lies on the part it came from: between the crease and the corner
      // where the edges of the two parts meet
      let a: Pos = [at[0] + c[0] * half / cn, at[1] + c[1] * half / cn], b: Pos = [at[0] - c[0] * half / cn, at[1] - c[1] * half / cn]
      const x = d1[0] * d2[1] - d1[1] * d2[0]
      let back = ((a[0] - b[0]) * d2[1] - (a[1] - b[1]) * d2[0]) / x
      if (back < 0) { [a, b] = [b, a]; back = -back }
      const apex: Pos = [a[0] - d1[0] * back, a[1] - d1[1] * back]
      // nothing of the cable lies past the crease: that corner is cut off the sleeve
      const ml = Math.hypot(at[0] - apex[0], at[1] - apex[1]) || 1, m: Pos = [(at[0] - apex[0]) / ml, (at[1] - apex[1]) / ml]
      // The wires are not creased but bent to a radius, so the cable is rolled over: its edge there
      // is the line of the tops of those bends, a little inside where a crease would be.
      const phi = Math.acos(Math.max(-1, Math.min(1, d1[0] * d2[0] + d1[1] * d2[1])))
      const inset = FOLD_R * (1 / Math.cos(phi / 2) - 1) - LANE * 0.7
      const shift = (q: Pos): Pos => [q[0] - m[0] * inset, q[1] - m[1] * inset]
      const roll = shift(at)
      a = shift(a); b = shift(b)
      const far = half / Math.abs(cn) + half * 2, deep = half * 4
      const cut = [[roll[0] + c[0] * far, roll[1] + c[1] * far], [roll[0] - c[0] * far, roll[1] - c[1] * far],
        [roll[0] - c[0] * far + m[0] * deep, roll[1] - c[1] * far + m[1] * deep], [roll[0] + c[0] * far + m[0] * deep, roll[1] + c[1] * far + m[1] * deep]]
      const clip = `M${at[0] - 1e5},${at[1] - 1e5} h2e5 v2e5 h-2e5 Z M${cut.map(q => q.join(',')).join(' L')} Z`
      return [[s.id, { ...f, at, n1, n2, c, cn, half, a, b, apex, clip, phi, roll }] as const]
    }))
  }, [shape, load, bodies])
  const curves = useSame(useMemo(() => new Map(doc.topology.segments.map(s => {
    const legs = folds.get(s.id)?.legs
    return [s.id, legs ? [...legs[0], ...legs[1].slice(1)] : segPath(doc, s, report?.segment_load[s.id]?.length, bodies)] as const
  })), [shape, load, folds, bodies]))
  // the whole width of the bundle, not only its centre line: an outer wire can clip a corner the middle clears
  const blocked = useMemo(() => new Set([...curves].filter(([id, path]) =>
    path && sleeveHits(path, Math.max(0, ((report?.segment_load[id]?.length ?? 0) - 1) * LANE / 2), bodies)
  ).map(([id]) => id)), [curves, bodies, load])
  const lengths = useMemo(() => new Map([...curves].map(([sid, path]) => [sid, path && distances(path)])), [curves])
  const lanes = useMemo(() => (plan ? laneOrder(shape, plan, curves) : new Map<string, Lanes>()), [shape, plan, curves])

  /** How a wire leaves each pin. A pin with another row of pins in front of it (towards where the
   *  wires go) cannot run straight out, over the pin in front: it steps half a pitch aside and passes
   *  between two pins of that row. Empty for a pin with a clear way out. */
  const ways = useMemo(() => {
    const out = new Map<string, Pos[]>(), radius = new Map<string, number>()
    for (const c of doc.connectors) {
      const e = exitDir(doc, c), l: Pos = [-e[1], e[0]], gap = pinSpacing(doc, c), r = pinRadius(gap)
      radius.set(c.id, r)
      const pins = pinsOf(doc, c).map(pin => { const key = `${c.id}.${pin}`, p = pinWorld(doc, key)!; return { key, p, f: p[0] * e[0] + p[1] * e[1], t: p[0] * l[0] + p[1] * l[1] } })
      for (const q of pins) {
        const front = pins.filter(o => o.f > q.f + r && Math.abs(o.t - q.t) < gap * 0.45)
        if (!front.length) continue
        const rows = pins.filter(o => o.f > q.f + r)                    // every pin further out
        const side = [1, -1].find(sg => !rows.some(o => Math.abs(o.t - (q.t + sg * gap / 2)) < gap * 0.3)) ?? 1
        const reach = Math.max(...rows.map(o => o.f)) - q.f + r + 4, first = Math.min(...front.map(o => o.f)) - q.f
        const at = (f: number): Pos => [q.p[0] + e[0] * f + l[0] * side * gap / 2, q.p[1] + e[1] * f + l[1] * side * gap / 2]
        out.set(q.key, [...fan(q.p, at(Math.max(r + 3, first - r - 3)), e, 8), at(reach)])
      }
    }
    return { out, radius }
  }, [shape])
  const leave = (key: string, from: Pos): Pos[] => ways.out.get(key) ?? [from]

  /** A wire with no colour of its own: the cores of one cable share a tint, so a pair reads as a pair. */
  const tint = (w: Wire) => {
    const i = w.cable ? (doc.cables ?? []).findIndex(c => c.id === w.cable) : -1
    return i < 0 ? wireCss(undefined) : CABLE_TINTS[i % CABLE_TINTS.length]
  }

  /** A splice sits just off the node (or the connector's throat) it belongs to. */
  const splicePos = (id: string): Pos => {
    const sp = doc.splices.find(s => s.id === id)!
    const i = doc.splices.filter(s => s.at === sp.at).findIndex(s => s.id === id)
    const conn = doc.connectors.find(c => c.id === sp.at)
    if (conn && sp.shield) {
      // where a cable's shields are joined: beside the wires, just clear of the body, so the pins
      // tied to it can be drawn as a bar across the connector's mouth
      const e = exitDir(doc, conn), t = throat(doc, conn), { w, h } = bodyOf(doc, conn)
      const side = (Math.abs(e[1]) * w + Math.abs(e[0]) * h) / 2 + 14
      return [t[0] - e[0] * (THROAT - 12) - e[1] * side, t[1] - e[1] * (THROAT - 12) + e[0] * side]
    }
    const base = conn ? throat(doc, conn) : center(doc, sp.at) ?? [0, 0]
    return [base[0] + 22 + i * 22, base[1] - 22]
  }
  const looseAt = (id: string) => {
    const at = looseEnd(doc, id)!.at, conn = doc.connectors.find(c => c.id === at)
    return loosePos(doc, id, conn ? throat(doc, conn) : center(doc, at) ?? [0, 0])
  }
  const endPoint = (end: string): Pos | null =>
    doc.splices.some(s => s.id === end) ? splicePos(end) : looseEnd(doc, end) ? looseAt(end).at : pinWorld(doc, end)

  // Each wire as one continuous line: out of its pin, into the bundle, along every segment of its
  // route in its own lane, and out to the pin (or splice, or loose end) at the far end.
  const lines = useRef(new Map<string, Pos[]>())
  const wirePaths = useMemo(() => {
    if (!report && loading) return []
    const segs = new Map(doc.topology.segments.map(s => [s.id, s]))
    const byId = new Map(doc.connectors.map(c => [c.id, c])), conn = (end: string) => byId.get(pinConnector(end) ?? '')
    const nodeOf = (end: string) => placeOf(doc, end)
    const out: { w: Wire; d: string; bar?: boolean; preview?: boolean; fades?: [Pos, Pos][]; pts?: Pos[] }[] = []
    for (const w of doc.wires) {
      const route = report?.routes[w.id]
      const a = endPoint(w.from), b = endPoint(w.to)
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
        const key = `${w.id}/${k}`, line = again(lines.current.get(key), whole.slice(k ? gaps[k - 1] + 1 : 0, end + 1))
        lines.current.set(key, line)
        return polyD(line)
      }).join(' '), fades: fades.length ? fades : undefined, pts: whole })
    }
    return out
  }, [shape, plan, curves, lanes, ways, lengths, loading, folds])

  // Where one run lies over another (or over itself): the upper run's stretch there, and its wires'
  // lines along it, drawn again on top of everything so the eye reads which is above.
  const crossed = useMemo(() => crossings([...curves].filter((e): e is [string, Pos[]] => !!e[1] && !!load?.[e[0]]?.length)), [curves, load])
  const bridges = useMemo(() => {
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
  }, [plan, crossed, curves, lengths, wirePaths])

  // Where each label sits on the canvas: a point on its run, and the direction across the run there.
  const labelMarks = useMemo(() => {
    const out: { id: string; text: string; at: Pos; n: Pos; half: number; seg?: string; wire?: string }[] = []
    const mark = (path: Pos[], t: number): [Pos, Pos] => {
      const len = distances(path), want = Math.max(0, Math.min(1, t)) * len[len.length - 1]
      const i = Math.max(1, len.findIndex(d => d >= want)), a = path[i - 1], b = path[i]
      const span = len[i] - len[i - 1] || 1, u = (want - len[i - 1]) / span
      let n: Pos = [-(b[1] - a[1]) / span, (b[0] - a[0]) / span]
      if (n[1] > 0 || (n[1] === 0 && n[0] > 0)) n = [-n[0], -n[1]]          // the text goes above the run
      return [[a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u], n]
    }
    for (const l of doc.labels ?? []) {
      const row = report?.labels.find(r => r.label === l.id), target = labelTarget(doc, l)
      if (!target) continue
      if ('segment' in target) {
        const s = target.segment, path = curves.get(s.id)
        if (!path || path.length < 2) continue
        const at = l.at_mm ?? (s.length_mm ?? 0) / 2
        const [p, n] = mark(path, s.length_mm ? at / s.length_mm : 0.5)
        out.push({ id: l.id, text: row?.text ?? l.text, at: p, n, half: Math.max(0, ((report?.segment_load[s.id]?.length ?? 1) - 1) * LANE / 2), seg: s.id })
      } else {
        const path = wirePaths.find(x => x.w.id === target.wire.id)?.pts
        if (!path || path.length < 2 || row?.at_mm == null || !row.run_mm) continue
        const t = row.at_mm / row.run_mm
        const [p, n] = mark(path, target.end === 'from' ? t : 1 - t)
        out.push({ id: l.id, text: row.text, at: p, n, half: 0, wire: target.wire.id })
      }
    }
    return out
  }, [doc, report, curves, wirePaths])

  const onDown = (e: React.PointerEvent) => {
    if (e.button === 2) return                           // the context menu's business
    pending.current = null
    svg.current!.setPointerCapture(e.pointerId)
    const h = hit(e.target as Element)
    const p = world(e)
    const foldId = e.button === 0 && tool !== 'hand' && !panKey ? ((e.target as Element).closest('[data-fold]') as HTMLElement | null)?.dataset.fold : undefined
    const labelEl = e.button === 0 && tool !== 'hand' && !panKey ? (e.target as Element).closest('[data-label]') as HTMLElement | null : null
    if (labelEl?.dataset.seg) {
      setSel({ kind: 'segment', id: labelEl.dataset.seg })
      setDrag({ type: 'label', id: labelEl.dataset.label!, seg: labelEl.dataset.seg, moved: false })
    } else if (foldId) {
      setSel({ kind: 'segment', id: foldId })
      const at = doc.topology.segments.find(s => s.id === foldId)?.fold ?? p
      setDrag({ type: 'fold', id: foldId, ox: p[0] - at[0], oy: p[1] - at[1], moved: false })
    } else if (e.button === 1 || tool === 'hand' || panKey) {
      setDrag({ type: 'pan', sx: e.clientX, sy: e.clientY, tx: view.tx, ty: view.ty, moved: false })
    } else if (e.button !== 0) {
      return
    } else if (!h) {
      setDrag({ type: 'marquee', start: p, at: p, add: e.shiftKey })
    } else if (h.kind === 'handle') {
      setDrag({ type: 'segment', from: h.id, start: center(doc, h.id) ?? p, at: p })
    } else if (h.kind === 'pin' || h.kind === 'splice') {
      setDrag({ type: 'wire', from: h.id, start: endPoint(h.id) ?? p, at: p, moved: false })
    } else if (h.kind === 'seg') {
      setSel({ kind: 'segment', id: h.id })
    } else if (h.kind === 'wire') {
      setSel({ kind: 'wire', id: h.id })
    } else if (e.shiftKey) {                             // add to, or take out of, the group
      const cur = multi.length ? multi : sel && (sel.kind === 'connector' || sel.kind === 'node') ? [sel.id] : []
      const next = cur.includes(h.id) ? cur.filter(i => i !== h.id) : [...cur, h.id]
      setMulti(next)
    } else if (multi.length > 1 && multi.includes(h.id)) {
      setDrag({ type: 'group', ids: multi, base: doc, start: p, moved: false })
    } else {
      // a loose end is moved with the branch point or connector it hangs at
      const id = h.kind === 'loose' ? looseEnd(doc, h.id)!.at : h.id, c = doc.connectors.find(c => c.id === id)
      setSel({ kind: h.kind === 'loose' ? 'loose' : c ? 'connector' : 'node', id: h.id })
      const pos = (c ? c.pos : doc.topology.nodes.find(n => n.id === id)?.pos) ?? [0, 0]
      setDrag({ type: 'move', id, ox: p[0] - pos[0], oy: p[1] - pos[1], moved: false })
    }
  }

  /** What a run dragged from `from` would join at the pointer: the connector or node under it, or
   *  failing that a branch node within a finger's width, so a small dot is easy to land on. */
  const joinAt = (e: React.PointerEvent, p: Pos, from: string): string | undefined => {
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (h && (h.kind === 'node' || h.kind === 'handle')) return h.id === from ? undefined : h.id
    if (h?.kind === 'pin') {
      const id = pinConnector(h.id)
      return id && id !== from ? id : undefined
    }
    let best: string | undefined, reach = 22 / view.k
    for (const n of doc.topology.nodes) {
      const c = n.id !== from && center(doc, n.id)
      const d = c ? Math.hypot(c[0] - p[0], c[1] - p[1]) : Infinity
      if (d < reach) { reach = d; best = n.id }
    }
    return best
  }

  // Use the same screen-space hit test for the hover preview and the final drop.
  const wireAt = (e: React.PointerEvent, from: string) => {
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (h?.kind === 'pin' || h?.kind === 'splice' || h?.kind === 'loose') return h.id === from ? undefined : h.id
    const p = world(e)
    let reach = 12 / view.k, best: string | undefined
    const consider = (id: string, q: Pos) => {
      const d = Math.hypot(p[0] - q[0], p[1] - q[1])
      if (id !== from && d < reach) { best = id; reach = d }
    }
    for (const c of doc.connectors) {
      const [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c)
      if (p[0] < x - reach || p[0] > x + w + reach || p[1] < y - reach || p[1] > y + h + reach) continue
      for (const pin of pinsOf(doc, c)) {
        const key = c.id + '.' + pin
        consider(key, pinWorld(doc, key)!)
      }
    }
    for (const s of doc.splices) consider(s.id, splicePos(s.id))
    for (const s of doc.loose_ends ?? []) consider(s.id, looseAt(s.id).at)
    return best
  }

  const onMove = (e: React.PointerEvent) => {
    if (!drag) return
    const p = world(e)
    // On large drawings preview only the moving parts and their routes. Rebuild
    // the full lane order and SVG once, when the pointer is released.
    if (preview.current && (drag.type === 'fold' || drag.type === 'move' || drag.type === 'group')) {
      const ids = new Set(drag.type === 'group' ? drag.ids : drag.type === 'move' ? [drag.id] : [])
      let next: Doc
      if (drag.type === 'group') next = moveBy(drag.base, drag.ids, p[0] - drag.start[0], p[1] - drag.start[1])
      else if (drag.type === 'move') next = move(doc, drag.id, [Math.round(p[0] - drag.ox), Math.round(p[1] - drag.oy)])
      else {
        const q: Pos = [p[0] - drag.ox, p[1] - drag.oy]
        next = setFold(doc, drag.id, e.altKey ? q : freeFold(q, bodies, report?.segment_load[drag.id]?.length ?? 0))
      }
      const boxes = housings(next), lines: string[] = []
      next.connectors.forEach((c, i) => {
        if (!ids.has(c.id)) return
        const [l, t, r, b] = boxes[i]
        lines.push(`M${l},${t}H${r}V${b}H${l}Z`)
      })
      for (const n of next.topology.nodes) if (ids.has(n.id) && n.pos) lines.push(`M${n.pos}m-8,0h16m-8,-8v16`)
      for (const s of next.topology.segments) {
        if (drag.type === 'fold' ? s.id !== drag.id : !s.between.some(id => ids.has(id))) continue
        const path = segPath(next, s, report?.segment_load[s.id]?.length, boxes)
        if (path) lines.push(polyD(path))
      }
      preview.current.setAttribute('d', lines.join(' '))
      pending.current = next
      return
    }
    if (drag.type === 'pan') {
      setView({ ...view, tx: drag.tx + e.clientX - drag.sx, ty: drag.ty + e.clientY - drag.sy })
      if (!drag.moved) setDrag({ ...drag, moved: true })
    } else if (drag.type === 'move') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }   // one undo step per drag
      live(move(doc, drag.id, [Math.round(p[0] - drag.ox), Math.round(p[1] - drag.oy)]))
    } else if (drag.type === 'label') {
      // along its run: the nearest place on the drawn line, as a share of the segment's length
      const s = doc.topology.segments.find(x => x.id === drag.seg), path = curves.get(drag.seg)
      if (!s || !path || !s.length_mm) return
      const len = distances(path)
      let best = Infinity, along = 0
      for (let i = 1; i < path.length; i++) {
        const a = path[i - 1], b = path[i], dx = b[0] - a[0], dy = b[1] - a[1], q = dx * dx + dy * dy || 1
        const u = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q))
        const d = Math.hypot(p[0] - a[0] - dx * u, p[1] - a[1] - dy * u)
        if (d < best) { best = d; along = len[i - 1] + (len[i] - len[i - 1]) * u }
      }
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      live(patchLabel(doc, drag.id, { at_mm: Math.round(along / len[len.length - 1] * s.length_mm) }))
    } else if (drag.type === 'fold') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      const target: Pos = [p[0] - drag.ox, p[1] - drag.oy]
      live(setFold(doc, drag.id, e.altKey ? target : freeFold(target, bodies, report?.segment_load[drag.id]?.length ?? 0)))
    } else if (drag.type === 'group') {
      if (!drag.moved) { checkpoint(); setDrag({ ...drag, moved: true }) }
      live(moveBy(drag.base, drag.ids, p[0] - drag.start[0], p[1] - drag.start[1]))
    } else if (drag.type === 'wire') {
      const over = wireAt(e, drag.from)
      setDrag({ ...drag, at: p, over, moved: drag.moved || !!over || Math.hypot(p[0] - drag.start[0], p[1] - drag.start[1]) > 5 / view.k })
    } else if (drag.type === 'segment') {
      setDrag({ ...drag, at: p, over: joinAt(e, p, drag.from) })
    } else {
      setDrag({ ...drag, at: p })
    }
  }

  /** The connectors and branch nodes whose middle lies inside a rectangle. */
  const inside = (a: Pos, b: Pos): string[] => {
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1])
    return [...doc.connectors, ...doc.topology.nodes].map(x => x.id).filter(id => {
      const c = center(doc, id)
      return !!c && c[0] >= x0 && c[0] <= x1 && c[1] >= y0 && c[1] <= y1
    })
  }

  /** Marks what a wire or a run being dragged would join, and where its rubber line ends. */
  const over = drag?.type === 'segment' || drag?.type === 'wire' ? drag.over : undefined
  const tgt = (id: string) => (over === id ? ' target' : '')
  const rubberEnd = (): Pos => {
    if (!drag || (drag.type !== 'segment' && drag.type !== 'wire')) return [0, 0]
    return (over && (drag.type === 'segment' ? center(doc, over) : endPoint(over))) || drag.at
  }

  const onUp = (e: React.PointerEvent) => {
    const d = drag
    setDrag(null)
    if (!d) return
    if (pending.current) {
      commit(pending.current)
      pending.current = null
      return
    }
    const h = hit(document.elementFromPoint(e.clientX, e.clientY))
    if (d.type === 'pan') {
      if (!d.moved && tool !== 'hand' && !panKey) setSel(null)
    } else if (d.type === 'marquee') {
      const tiny = Math.hypot(d.at[0] - d.start[0], d.at[1] - d.start[1]) < 4 / view.k
      const ids = tiny ? [] : inside(d.start, d.at)
      const all = d.add ? [...new Set([...multi, ...ids])] : ids
      if (all.length === 1) { setSel({ kind: doc.connectors.some(c => c.id === all[0]) ? 'connector' : 'node', id: all[0] }) }
      else if (all.length) setMulti(all)
      else if (!d.add) setSel(null)
    } else if (d.type === 'wire') {
      const to = wireAt(e, d.from), here = placeOf(doc, d.from)
      const far = Math.hypot(d.at[0] - d.start[0], d.at[1] - d.start[1]) > 24
      // let go over open canvas, or on a branch point: the wire ends there, in no connector
      const node = (h?.kind === 'node' || h?.kind === 'handle') && doc.topology.nodes.some(n => n.id === h.id) ? h.id : null
      if (d.moved && !to && far && node !== here && (node || !h || h.kind === 'seg' || h.kind === 'wire')) {
        const [next, made] = looseWire(doc, d.from, node ?? d.at)
        commit(next)
        setSel({ kind: 'loose', id: made.loose })
        say(`${made.wire} ends loose at ${looseEnd(next, made.loose)!.at}, as ${made.loose}. Say on the right how it is finished${made.run ? ', and set the length of its new segment' : ''}.`)
      } else if (!d.moved || !to) {
        if (d.moved && h?.id !== d.from) say('Drop a wire on a pin or a splice, or on open canvas to leave its end loose.')
        setSel(endSel(doc, d.from))
      } else if (looseEnd(doc, to) && doc.wires.some(w => w.from === to || w.to === to)) {
        // the wire that ended there now ends at this pin or splice
        const joined = joinEnd(doc, to, d.from)
        if (!joined) return say('That is the other end of the same wire.')
        commit(joined[0])
        setSel({ kind: 'wire', id: joined[1] })
        say(`${joined[1]} now ends at ${d.from}, and is loose there no more.`)
      } else if (doc.wires.some(w => (w.from === d.from && w.to === to) || (w.from === to && w.to === d.from))) {
        say('Those two ends are already joined by a wire.')
      } else {
        const base = joinLooseParts(doc, pinConnector(d.from) ?? '', pinConnector(to) ?? '')
        const [next, id] = addWire(base, d.from, to)
        if (base !== doc) say('Added a segment. Double-click its label to set the length.')
        commit(next)
        setSel({ kind: 'wire', id })
      }
    } else if (d.type === 'segment') {
      const far = Math.hypot(d.at[0] - d.start[0], d.at[1] - d.start[1]) > 24
      const onto = joinAt(e, world(e), d.from)
      const self = h && (h.kind === 'node' || h.kind === 'handle') && h.id === d.from
      if (onto) {
        const [next, id] = addSegment(doc, d.from, onto)
        commit(next)
        setSel({ kind: 'segment', id })
      } else if (!self && far && (!h || h.kind === 'seg' || h.kind === 'wire')) {
        // let go over open canvas: the run ends in a new branch node there
        const [withNode, nid] = addNode(doc, [Math.round(d.at[0]), Math.round(d.at[1])])
        const [next] = addSegment(withNode, d.from, nid)
        commit(next)
        setSel({ kind: 'node', id: nid })
      }
    }
  }

  const onWheel = (e: React.WheelEvent) => {
    const r = svg.current!.getBoundingClientRect()
    const k = Math.min(3, Math.max(unscaled ? 0.001 : 0.02, view.k * (e.deltaY < 0 ? 1.1 : 1 / 1.1)))
    const mx = e.clientX - r.left, my = e.clientY - r.top
    // keep the point under the cursor fixed while zooming
    setView({ k, tx: mx - ((mx - view.tx) / view.k) * k, ty: my - ((my - view.ty) / view.k) * k })
  }

  // Segments that join the same two places share one curve; group them so their labels can be
  // slid apart along it and each stays selectable.
  const twinsOf = useMemo(() => {
    const groups = new Map<string, string[]>()
    for (const s of doc.topology.segments) {
      const key = [...s.between].sort().join('|')
      groups.set(key, [...(groups.get(key) ?? []), s.id])
    }
    return (between: [string, string]) => groups.get([...between].sort().join('|')) ?? []
  }, [doc.topology.segments])

  const is = (kind: NonNullable<Sel>['kind'], id: string) => sel?.kind === kind && sel.id === id
  const dim = hot.wires.size + hot.met.size > 0

  // Place auto-opened pin tables only in clear, visible space. The inspector still
  // lists every pin when the entire viewport is occupied by the drawing.
  const tablePositions = useMemo(() => {
    const placed = new Map<string, Pos>()
    const occupied = [...housings(doc)]
    const w = svg.current?.clientWidth ?? 0, h = svg.current?.clientHeight ?? 0
    for (const c of doc.connectors) {
      const current = is('connector', c.id) || (sel?.kind === 'pin' && pinConnector(sel.id) === c.id)
      if (!showPins && !current) continue
      const { w: pw, h: ph } = panelBox(doc, c), [x, y] = c.pos ?? [0, 0]
      const { w: cw, h: ch } = bodyOf(doc, c)
      const candidates: Pos[] = [
        panelPos(doc, c), [x + (cw - pw) / 2, y + ch + 24], [x + (cw - pw) / 2, y - ph - 36],
        [x - pw - 22, y + (ch - ph) / 2], [x + cw + 22, y + (ch - ph) / 2],
      ]
      const free = ([l, t]: Pos) => {
        const r = l + pw, b = t + ph
        if (l * view.k + view.tx < 6 || r * view.k + view.tx > w - 6 ||
            t * view.k + view.ty < 6 || b * view.k + view.ty > h - 48) return false
        if (occupied.some(([x0, y0, x1, y1]) => x0 < r + 8 && x1 > l - 8 && y0 < b + 8 && y1 > t - 8)) return false
        for (const path of curves.values()) {
          if (path?.some(([px, py]) => px > l - 14 && px < r + 14 && py > t - 14 && py < b + 14)) return false
        }
        return true
      }
      const pos = candidates.find(free) ?? (showPins ? candidates[0] : null)
      if (!pos) continue
      placed.set(c.id, pos)
      occupied.push([pos[0], pos[1], pos[0] + pw, pos[1] + ph])
    }
    return placed
  }, [doc, curves, showPins, sel, view])

  const grid = 32 * view.k * 2 ** Math.max(0, Math.ceil(Math.log2(0.5 / view.k)))
  return (
    <svg ref={svg} className={`canvas tool-${panKey ? 'hand' : tool}${drag?.type === 'pan' ? ' panning' : ''}${drag?.type === 'segment' ? ' running' : ''}`}
         onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => setDrag(null)} onWheel={onWheel}
         onContextMenu={e => { e.preventDefault(); if (!unscaled) onMenu(e.clientX, e.clientY, hit(e.target as Element)) }}
         onDoubleClick={e => {
           const element = document.elementFromPoint(e.clientX, e.clientY)
           const fold = element?.closest('[data-fold]')?.getAttribute('data-fold')
           if (fold && !unscaled) { commit(setFold(doc, fold)); return }
           const h = hit(element)
           if (h?.kind === 'seg') onOpen({ kind: 'segment', id: h.id })
           else if (h?.kind === 'pin') onOpen({ kind: 'pin', id: h.id })
           else if (h?.kind === 'node') onOpen({ kind: doc.connectors.some(c => c.id === h.id) ? 'connector' : 'node', id: h.id })
         }}>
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
      <g transform={`translate(${view.tx},${view.ty}) scale(${view.k})`}>
        {/* the sleeve of each run, under its wires */}
        {doc.topology.segments.map(s => {
          const c = curves.get(s.id)
          if (!c) return null
          const load = report?.segment_load[s.id]?.length ?? 0
          return (
            <g key={s.id} data-seg={s.id}
               className={`seg${is('segment', s.id) ? ' selected' : ''}${hot.segs.has(s.id) ? ' hot' : ''}${load ? '' : ' bare'}`}>
              <path d={polyD(c)} className="seg-hit" />
              {folds.has(s.id) && <clipPath id={`fold-${s.id}`}><path d={folds.get(s.id)!.clip} clipRule="evenodd" /></clipPath>}
              <path d={polyD(c)} className="seg-sleeve" strokeWidth={Math.max(9, load * LANE + 9)}
                    clipPath={folds.has(s.id) && load ? `url(#fold-${CSS.escape(s.id)})` : undefined} />
              {folds.has(s.id) && load > 0 && (({ a, b, apex }) => <>
                <path d={`M${a[0]},${a[1]} L${b[0]},${b[1]} L${apex[0]},${apex[1]} Z`} className="fold-face" />
                <path d={`M${apex[0]},${apex[1]} L${b[0]},${b[1]}`} className="fold-lip" />
                <path d={`M${a[0]},${a[1]} L${b[0]},${b[1]}`} className="crease" />
              </>)(folds.get(s.id)!)}
            </g>
          )
        })}

        {/* connector bodies sit under the wires, so a wire is seen coming out of its pin */}
        {doc.connectors.map(c => {
          const [x, y] = c.pos ?? [0, 0]
          const { w, h } = bodyOf(doc, c)
          const style = styleOf(doc, c)
          const side = exitOf(doc, c) === 'up' || exitOf(doc, c) === 'down'
          return (
            <g key={c.id} data-node={c.id} className={`conn${is('connector', c.id) || multi.includes(c.id) ? ' selected' : ''}${tgt(c.id)}`}>
              <rect x={x - 7} y={y - 7} width={w + 14} height={h + 14} rx={10} className="conn-halo" />
              {imageBox(style)
                ? (() => {
                    // the picture keeps its own shape and is turned about the middle of the body
                    const q = turns(doc, c), iw = q % 2 ? h : w, ih = q % 2 ? w : h, cx = x + w / 2, cy = y + h / 2
                    return <image href={style!.image} x={cx - iw / 2} y={cy - ih / 2} width={iw} height={ih}
                                  transform={`rotate(${q * 90} ${cx} ${cy})`} className={style?.pitch_mm || isoFor(style) ? 'conn-img drawn' : 'conn-img'} />
                  })()
                : <rect x={x} y={y} width={w} height={h} rx={6} className="conn-housing" />}
              <text x={side ? x - 12 : x + w / 2} y={side ? y + h / 2 + 4 : y - 12}
                    textAnchor={side ? 'end' : 'middle'} className="conn-tag">
                <tspan className="id">{c.id}</tspan>
                {(c.label || style?.model) && <tspan dx="6">{(c.label || style?.model)!.slice(0, 22)}</tspan>}
              </text>
              <g data-handle={c.id} className="handle">
                <title>Drag to run the harness from here</title>
                <circle cx={x + w + 7} cy={y - 7} r={9} />
                <path d={`M${x + w + 3},${y - 7} h8 M${x + w + 7},${y - 11} v8`} />
              </g>
            </g>
          )
        })}

        <g className={dim ? 'wires dim' : 'wires'}>
          {wirePaths.map(({ w, d, bar, preview, fades }, wi) => (
            <g key={w.id} data-wire={w.id}
               className={`wire${preview ? ' preview' : ''}${bar ? ' bar' : ''}${is('wire', w.id) ? ' selected' : ''}${hot.wires.has(w.id) ? ' hot' : ''}`}>
              <path d={d} className="wire-hit" />
              <path d={d} className="wire-case" />
              <path d={d} className="wire-core" stroke={w.color ? wireCss(w.color) : tint(w)} />
              {/* going under a folded cable: the last stretch in sight fades out */}
              {fades?.map(([a, b], i) => {
                const ends = { gradientUnits: 'userSpaceOnUse', x1: a[0], y1: a[1], x2: b[0], y2: b[1] } as const
                const core = w.color ? wireCss(w.color) : tint(w), line = `M${a[0]},${a[1]} L${b[0]},${b[1]}`
                return (
                  <g key={i} className="wire-fade">
                    <linearGradient id={`wf${wi}-${i}a`} {...ends}><stop offset="0" style={{ stopColor: 'var(--case)' }} /><stop offset="1" style={{ stopColor: 'var(--case)' }} stopOpacity="0" /></linearGradient>
                    <linearGradient id={`wf${wi}-${i}b`} {...ends}><stop offset="0" style={{ stopColor: core }} /><stop offset="1" style={{ stopColor: core }} stopOpacity="0" /></linearGradient>
                    <path d={line} className="wire-case" style={{ stroke: `url(#wf${wi}-${i}a)` }} />
                    <path d={line} className="wire-core" style={{ stroke: `url(#wf${wi}-${i}b)` }} />
                  </g>
                )
              })}
            </g>
          ))}
        </g>

        {/* one run over another: a shadow on what lies beneath, then the upper run again on top */}
        <g className={dim ? 'bridges wires dim' : 'bridges wires'}>
          {bridges.map(b => (
            <g key={b.key}>
              <path d={b.d} className="bridge-shade" strokeWidth={b.width + 10} />
              <path d={b.d} className="bridge-bed" strokeWidth={b.width} />
              <path d={b.d} className="seg-sleeve" strokeWidth={b.width} />
              {b.wires.map(({ w, d }, k) => (
                <g key={k} className={`wire${is('wire', w.id) ? ' selected' : ''}${hot.wires.has(w.id) ? ' hot' : ''}`}>
                  <path d={d} className="wire-case" />
                  <path d={d} className="wire-core" stroke={w.color ? wireCss(w.color) : tint(w)} />
                </g>
              ))}
            </g>
          ))}
        </g>

        {/* labels: a band across the run where each sits. One on a segment carries its text and can
            be dragged along; one on a wire end shows its text when the wire is picked out. */}
        {labelMarks.map(m => {
          const r = m.half + (m.seg ? 5 : 4), shown = m.seg || is('wire', m.wire!) || hot.wires.has(m.wire!)
          const tx = m.at[0] + m.n[0] * (r + 9), ty = m.at[1] + m.n[1] * (r + 9)
          return (
            <g key={m.id} data-label={m.id} {...(m.seg ? { 'data-seg': m.seg } : { 'data-wire': m.wire })}
               className={`label-mark${m.seg ? ' on-seg' : ''}${m.seg ? (is('segment', m.seg) ? ' selected' : '') : (is('wire', m.wire!) ? ' selected' : '')}`}>
              <path d={`M${m.at[0] - m.n[0] * r},${m.at[1] - m.n[1] * r} L${m.at[0] + m.n[0] * r},${m.at[1] + m.n[1] * r}`} className="label-band" />
              {shown && <text x={tx} y={ty + 3} textAnchor={Math.abs(m.n[0]) > 0.7 ? (m.n[0] > 0 ? 'start' : 'end') : 'middle'} className="tag">{m.text}</text>}
              <title>{m.seg ? `Label ${m.id}: “${m.text}”. Drag to move it along the run.` : `Label ${m.id}: “${m.text}”`}</title>
            </g>
          )
        })}

        {/* each fold: its crease across the cable, and a grip to drag it by */}
        {[...folds].map(([sid, { at, c, cn, half }]) => {
          const reach = half / Math.abs(cn) + 13
          const gx = at[0] - c[0] * reach, gy = at[1] - c[1] * reach
          return (
            <g key={sid} data-fold={sid} className={`fold${is('segment', sid) ? ' selected' : ''}`}>
              <path d={`M${at[0] - c[0] * (reach - 13)},${at[1] - c[1] * (reach - 13)} L${gx},${gy}`} className="stalk" />
              <circle cx={gx} cy={gy} r={Math.min(25, Math.max(11, 10 / view.k))} className="fold-hit" />
              <rect x={gx - 5} y={gy - 5} width={10} height={10} rx={2} transform={`rotate(45 ${gx} ${gy})`} className="fold-grip" />
              <title>Drag to move the fold. Hold Alt for exact placement. Double-click to reset.</title>
            </g>
          )
        })}

        {doc.topology.segments.map(s => {
          const c = curves.get(s.id)
          if (!c) return null
          const load = report?.segment_load[s.id]?.length ?? 0
          const twins = twinsOf(s.between)
          const len = lengths.get(s.id)!
          const target = len[len.length - 1] * (s.fold ? 0.78 : (twins.indexOf(s.id) + 1) / (twins.length + 1))   // clear of a fold
          const [mx, my] = c[len.findIndex(d => d >= target)]
          const label = (unscaled?.includes(s.id) ? 'NTS ' : '') + (blocked.has(s.id) ? '⚠ ' : '') + (s.length_mm == null ? 'length?' : `${s.length_mm} mm`)
          const wide = label.length * 7.3 + 16
          return (
            <g key={s.id} data-seg={s.id} transform={`translate(${mx},${my}) scale(${Math.min(unscaled ? 4 : 1.45, Math.max(0.7, 1 / view.k))})`} className={`seg-label${is('segment', s.id) ? ' selected' : ''}${s.length_mm == null ? ' missing' : ''}`}>
              {blocked.has(s.id) && <title>The bundle runs through a housing. Move the parts apart, move the fold or rotate the connector.</title>}
              <rect x={-wide / 2} y={-10} width={wide} height={20} rx={10} style={blocked.has(s.id) ? { stroke: 'var(--danger)' } : undefined} />
              <text x={0} y={4} textAnchor="middle">{label}</text>
              {load > 0 && <text x={0} y={23} textAnchor="middle" className="count">{load} wire{load > 1 ? 's' : ''}</text>}
            </g>
          )
        })}

        {doc.topology.nodes.map(n => {
          const [x, y] = n.pos ?? [0, 0]
          return (
            <g key={n.id} data-node={n.id} className={`node${is('node', n.id) || multi.includes(n.id) ? ' selected' : ''}${tgt(n.id)}`}>
              <circle cx={x} cy={y} r={17} className="node-hit" />
              <circle cx={x} cy={y} r={6.5} className="node-dot" />
              <text x={x} y={y + 24} textAnchor="middle" className="tag">{n.id}</text>
              <g data-handle={n.id} className="handle">
                <title>Drag to run the harness from here</title>
                <circle cx={x + 14} cy={y - 14} r={8} />
                <path d={`M${x + 10.5},${y - 14} h7 M${x + 14},${y - 17.5} v7`} />
              </g>
            </g>
          )
        })}

        {mateLines.length > 0 && (
          <g className={`mates${dim ? ' dim' : ''}`}>
            {mateLines.map(l => <path key={l.key} d={l.d} data-mate={l.mate} data-pins={l.id || undefined} className={`mate${l.whole ? ' whole' : ''}${hot.met.has(l.id) ? ' hot' : ''}`}><title>{`${l.mate.replace('-', ' mated with ')}: no wire`}</title></path>)}
          </g>
        )}

        {/* pins on top of the wires: the wire's end, and the handle to drag a new one from */}
        {doc.connectors.map(c => {
          const [x, y] = c.pos ?? [0, 0]
          const pins = pinsOf(doc, c), r = ways.radius.get(c.id) ?? 6.6
          return pins.map((pin, i) => {
            const key = `${c.id}.${pin}`
            const ws = wiresAt.get(key) ?? [], shields = shieldsAt.get(key) ?? []
            const [lx, ly] = pinLocal(doc, c, pin, i, pins.length)
            const cls = `pin-dot${is('pin', key) ? ' selected' : ''}${hot.pins.has(key) ? ' hot' : ''}${ws.length ? '' : shields.length ? ' shield' : matedAt.has(key) ? ' mated' : ' free'}${tgt(key)}`
            return (
              <g key={key} data-pin={key} className={cls}>
                <circle cx={x + lx} cy={y + ly} r={r + 2.4} className="pin-hit" />
                <circle cx={x + lx} cy={y + ly} r={r} className="pin-face" fill={ws.length ? (ws[0].color ? wireCss(ws[0].color) : tint(ws[0])) : undefined} />
                <text x={x + lx} y={y + ly + r * 0.42} textAnchor="middle" style={{ fontSize: `${(pin.length > 1 ? 1.02 : 1.14) * r}px` }}>{pin}</text>
              </g>
            )
          })
        })}

        {/* the floating pin table beside each connector */}
        {doc.connectors.map(c => {
          const pins = pinsOf(doc, c)
          const active = is('connector', c.id) || pins.some(p => is('pin', `${c.id}.${p}`) || hot.pins.has(`${c.id}.${p}`))
          const pos = tablePositions.get(c.id)
          if (!pos) return null
          const [px, py] = pos
          const { w: pw, h: ph, col, grid } = panelBox(doc, c)
          const cell = new Map(grid.flatMap((line, i) => line.map((pin, j) => [pin, [px + j * col, py + PANEL_HEAD + i * ROW] as Pos])))
          const style = styleOf(doc, c)
          const title = c.label || style?.model || ''
          const room = Math.floor(pw / 8.6) - 2, wide = col >= PANEL_W
          return (
            <g key={c.id} className={`panel${active ? ' active' : ''}`}>
              {pins.map(pin => {
                const key = `${c.id}.${pin}`
                if (!is('pin', key)) return null
                const p = pinWorld(doc, key)!, [cx, cy] = cell.get(pin)!, ry = cy + ROW / 2
                const ex = Math.abs(p[0] - cx) < Math.abs(p[0] - (cx + col)) ? cx : cx + col
                return <path key={key} d={`M${ex},${ry} L${p[0]},${p[1]}`} className="pin-leader" />
              })}
              <rect x={px} y={py} width={pw} height={ph} rx={9} className="panel-bg" filter="url(#lift)" />
              <text x={px + 10} y={py + 16} className="panel-title">
                <tspan className="id">{c.id}</tspan>
                <tspan dx="6">{title.length > room ? title.slice(0, room - 1) + '…' : title}</tspan>
              </text>
              {grid[0].slice(1).map((_, j) => <path key={j} d={`M${px + (j + 1) * col},${py + PANEL_HEAD} v${ph - PANEL_HEAD - 6}`} className="panel-rule" />)}
              {pins.map(pin => {
                const key = `${c.id}.${pin}`
                const ws = wiresAt.get(key) ?? [], shields = shieldsAt.get(key) ?? []
                const [cx, ry] = cell.get(pin)!
                // a shield on the pin is named, as W1.s: it ends here, and goes nowhere else
                const mate = matedAt.get(key)
                const peers = [...ws.map(w => (pinKey(doc, w.from) === key ? w.to : w.from)), ...shields, ...mate ? [`⇄${mate}`] : []].join(' ')
                const signal = ws.find(w => w.signal)?.signal ?? ''
                const cls = `pin${is('pin', key) ? ' selected' : ''}${hot.pins.has(key) ? ' hot' : ''}${ws.length || shields.length || mate ? '' : ' free'}${tgt(key)}`
                return (
                  <g key={key} data-pin={key} className={cls}>
                    <rect x={cx + 3} y={ry} width={col - 6} height={ROW} rx={5} className="pin-bg" />
                    <text x={cx + 12} y={ry + 14} className="pin-no">{pin}</text>
                    {ws.map((w, j) => (
                      <rect key={w.id} x={cx + 30 + j * 9} y={ry + 5} width={7} height={10} rx={2}
                            fill={w.color ? wireCss(w.color) : tint(w)} className="chip" />
                    ))}
                    <text x={cx + 34 + ws.length * 9} y={ry + 14} className="pin-sig">
                      {signal.length > (wide ? 10 : 7) ? signal.slice(0, wide ? 9 : 6) + '…' : signal}
                    </text>
                    <text x={cx + col - 10} y={ry + 14} textAnchor="end" className="pin-peer">
                      {peers.length > (wide ? 13 : 8) ? peers.slice(0, wide ? 12 : 7) + '…' : peers}
                    </text>
                  </g>
                )
              })}
            </g>
          )
        })}

        {doc.splices.map(sp => {
          const [x, y] = splicePos(sp.id)
          // splices at one node sit side by side: their labels start clear of the last of them and
          // step upwards, so none covers a splice or another label
          const beside = doc.splices.filter(s => s.at === sp.at), nth = beside.findIndex(s => s.id === sp.id)
          const tagX = Math.max(...beside.map(s => splicePos(s.id)[0])) + 14
          const cls = `splice${is('splice', sp.id) ? ' selected' : ''}${hot.pins.has(sp.id) ? ' hot' : ''}${tgt(sp.id)}`
          return (
            <g key={sp.id} data-splice={sp.id} className={cls}>
              <circle cx={x} cy={y} r={13} className="pin-hit" />
              <rect x={x - 6.5} y={y - 6.5} width={13} height={13} rx={2.5} transform={`rotate(45 ${x} ${y})`} />
              <text x={tagX} y={y + 4 - 13 * nth} className="tag">{sp.label || sp.id}</text>
            </g>
          )
        })}

        {(doc.loose_ends ?? []).map(end => {
          const { at: [x, y], tag, anchor } = looseAt(end.id)
          const cls = `loose${is('loose', end.id) ? ' selected' : ''}${hot.pins.has(end.id) ? ' hot' : ''}${end.finish === 'soldered' ? ' soldered' : ''}${tgt(end.id)}`
          return (
            <g key={end.id} data-loose={end.id} className={cls}>
              <title>{`${end.id}: no connector, ${looseWords(end)}`}</title>
              <circle cx={x} cy={y} r={9} className="pin-hit" />
              <circle cx={x} cy={y} r={5} className="loose-dot" />
              <text x={tag[0]} y={tag[1]} textAnchor={anchor} className="tag">{end.id}{anchor !== 'middle' && end.finish ? ` · ${end.finish}` : ''}</text>
            </g>
          )
        })}

        {(drag?.type === 'wire' && drag.moved || drag?.type === 'segment') && (
          <line x1={drag.start[0]} y1={drag.start[1]} x2={rubberEnd()[0]} y2={rubberEnd()[1]}
                className={`rubber ${drag.type}${over ? ' snapped' : ''}`} />
        )}
        {doc.topology.segments.length >= 30 && (drag?.type === 'fold' || drag?.type === 'move' || drag?.type === 'group') &&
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

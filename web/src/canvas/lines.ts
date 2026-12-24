// The lines of the canvas: how one is written and coloured, how a wire leaves its pin, and where a
// folded run turns.
import { type Cable, type Curve, type Doc, type Pos, type Wire, FOLD_R, bezier, exitDir, pinRadius, pinSpacing, pinWorld, pinsOf, segFold, wireCss } from '../doc'
import { isCoax } from '../model/coax'
import { type Bounds, LANE } from '../routing'

export const curveD = (c: Curve) => `M${c[0]} C${c[1]} ${c[2]} ${c[3]}`
export const polyD = (pts: Pos[]) => {
  let d = written.get(pts)
  if (d == null) written.set(pts, d = 'M' + pts.map(p => `${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' L'))
  return d
}
// Writing lines out is most of the work of drawing them, so the text is kept with the line, and a wire
// laid anew keeps the line it had if it is the same.
const written = new WeakMap<Pos[], string>()
export const again = (was: Pos[] | undefined, pts: Pos[]) =>
  was?.length === pts.length && was.every((p, i) => p[0] === pts[i][0] && p[1] === pts[i][1]) ? was : pts

const CABLE_TINTS = ['#e5484d', '#f08c2e', '#e6c229', '#46a758', '#3e9bd6', '#8e6ad8', '#d6609b', '#2bb3a3']
/** The colour a wire is drawn in. One with no colour of its own takes that of its cable: the cores of
 *  one cable share a tint, so a pair reads as a pair. A coaxial cable has no cores to tell apart: it
 *  stays as grey as any colour that is not given. */
export const inkOf = (w: Wire, cables: Cable[] | undefined) => {
  const i = !w.color && w.cable ? (cables ?? []).findIndex(c => c.id === w.cable) : -1
  return i < 0 || isCoax(cables![i]) ? wireCss(w.color) : CABLE_TINTS[i % CABLE_TINTS.length]
}

/** A wire's free run between a pin and the bundle: it leaves and arrives travelling along `dir`. */
export function fan(from: Pos, to: Pos, dir: Pos, n = 12): Pos[] {
  const dx = to[0] - from[0], dy = to[1] - from[1]
  const l = Math.min(Math.hypot(dx, dy), Math.max(0, dx * dir[0] + dy * dir[1]) * 1.4)
  const c: Curve = [from, [from[0] + dir[0] * l * 0.5, from[1] + dir[1] * l * 0.5],
                    [to[0] - dir[0] * l * 0.45, to[1] - dir[1] * l * 0.45], to]
  return Array.from({ length: n }, (_, i) => bezier(c, i / n))
}

export type Loads = Record<string, string[]>
/** The folded runs: their two legs, and which way the cable turns at the fold. `wide` is how many lanes each run has. */
export function foldsOf(doc: Doc, wide: Map<string, number>, bodies: readonly Bounds[]) {
  return new Map(doc.topology.segments.flatMap(s => {
    const n = wide.get(s.id) ?? 0, f = segFold(doc, s, n, bodies)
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
}
export type Folds = ReturnType<typeof foldsOf>

/** How a wire leaves each pin. A pin with another row of pins in front of it (towards where the
 *  wires go) cannot run straight out, over the pin in front: it steps half a pitch aside and passes
 *  between two pins of that row. Empty for a pin with a clear way out. */
export function pinWays(doc: Doc) {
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
}
export type Ways = ReturnType<typeof pinWays>

import { type Bounds, type Pose, BEND, LANE, distances, port, resample, route } from '../routing'
import type { Cable, Connector, Doc, Exit, Mate, Pos, Segment, Style, Wire } from './types'

// A connector is drawn as its body (its picture, or a generated housing when it has none). `pos` is
// the body's top-left corner. Wires leave each pin, gather at the "throat" a little way out along the
// connector's exit direction, and run from there along the segments.
export const PANEL_W = 176      // floating pin table
export const ROW = 20
export const PANEL_HEAD = 24
const IMG_MAX_W = 150, IMG_MAX_H = 120, CAVITY = 16, PIN_GAP = 18, IMG_CAP_W = 440, IMG_CAP_H = 340
export const THROAT = 34

const DIRS: Record<Exit, Pos> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] }
export const styleOf = (doc: Doc, c: Connector): Style | undefined => doc.styles.find(s => s.id === c.style)

export const ORDER: Exit[] = ['up', 'right', 'down', 'left']        // clockwise
/** A model that is drawn with each pin in its place: on its picture, or on a plain housing where it has the places and no picture (face.ts). */
export const hasFace = (s: Style | undefined): boolean => !!s?.image_size && (!!s.image || Object.keys(s.pin_at ?? {}).length > 0)
/** A model that fixes which way its cable leaves: it has a face, or says so. */
export const fixedModel = (doc: Doc, c: Connector): Style | undefined => {
  const st = styleOf(doc, c)
  return st && (st.exit || hasFace(st)) ? st : undefined
}
/** Quarter turns clockwise that a connector is rotated by (0-3). Only a connector with such a model
 *  has a rotation; a plain one just has a side its wires leave from. */
export function turns(doc: Doc, c: Connector): number {
  return fixedModel(doc, c) ? ((Math.round(Number(c.rot ?? 0) / 90) % 4) + 4) % 4 : 0
}

/** The side a connector's wires leave from. With a pictured model: where the cable leaves the
 *  picture, turned by the connector's rotation. Otherwise the connector's own `exit`. */
export function exitOf(doc: Doc, c: Connector): Exit {
  const st = fixedModel(doc, c)
  if (st) return ORDER[(Math.max(0, ORDER.indexOf(st.exit ?? 'up')) + turns(doc, c)) % 4]
  return c.exit && c.exit in DIRS ? c.exit : 'up'
}
export const exitDir = (doc: Doc, c: Connector): Pos => DIRS[exitOf(doc, c)]
/** True if nothing says which way this connector's wires leave, so the editor may choose. */
export const undecided = (doc: Doc, c: Connector) => !c.exit && !fixedModel(doc, c)

/** Where a pin is marked on its model's picture: by its name, or by the number of its cavity (`i` from 0). */
const markOf = (style: Style | undefined, pin: string, i: number): [number, number] | undefined =>
  style?.pin_at?.[pin] ?? style?.pin_at?.[String(i + 1)]

// Styles are immutable. Compute the quadratic pin-distance check once per model.
const imageSizes = new WeakMap<Style, { w: number; h: number }>()
/** Drawn size of a style's picture, or of the plain housing in its place, or null if it has neither. */
export function imageBox(style: Style | undefined): { w: number; h: number } | null {
  if (!style?.image_size || !hasFace(style)) return null
  const cached = imageSizes.get(style)
  if (cached) return cached
  const [w, h] = style.image_size
  let k = Math.min(IMG_MAX_W / w, IMG_MAX_H / h)
  // fine-pitch parts are drawn larger, until their pins stand clear of each other and a wire from a
  // row behind can pass between two pins of the row in front
  const near = nearest(Object.values(style.pin_at ?? {}).map(([fx, fy]) => [fx * w, fy * h] as Pos))
  if (near * k < PIN_GAP) k = Math.min(PIN_GAP / near, IMG_CAP_W / w, IMG_CAP_H / h)
  const size = { w: Math.round(w * k), h: Math.round(h * k) }
  imageSizes.set(style, size)
  return size
}
/** The smallest distance between any two of some points (infinite for fewer than two). */
function nearest(pts: Pos[]): number {
  let best = Infinity
  for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) best = Math.min(best, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]))
  return best
}
/** How far apart a connector's closest pins are drawn, and the radius of the dot each gets: smaller
 *  where pins are close, so that numbers never overlap. */
export function pinSpacing(doc: Doc, c: Connector): number {
  const style = styleOf(doc, c), box = imageBox(style)
  if (!box) return CAVITY
  return nearest(Object.values(style!.pin_at ?? {}).map(([fx, fy]) => [fx * box.w, fy * box.h] as Pos))
}
export const pinRadius = (spacing: number) => Math.max(3.4, Math.min(6.6, spacing / 2 - 2.8))

/** Size of a connector's body, unrotated. A generated housing lies across its exit direction, one
 *  cavity per pin. */
export function bodySize(style: Style | undefined, pins: number, exit: Exit): { w: number; h: number } {
  const img = imageBox(style)
  if (img) return img
  const long = pins * CAVITY + 14, short = 38
  return exit === 'up' || exit === 'down' ? { w: long, h: short } : { w: short, h: long }
}
/** Size of a connector's body as drawn: a quarter or three-quarter turn swaps width and height. */
export function bodyOf(doc: Doc, c: Connector): { w: number; h: number } {
  const b = bodySize(styleOf(doc, c), pinsOf(doc, c).length, exitOf(doc, c))
  return turns(doc, c) % 2 ? { w: b.h, h: b.w } : b
}

/** Where pin number `index` (0-based, of `count`) sits on the body, relative to its top-left corner. */
export function pinLocal(doc: Doc, c: Connector, pin: string, index: number, count: number): Pos {
  const style = styleOf(doc, c), { w, h } = bodyOf(doc, c)
  if (imageBox(style)) {
    // position on the unrotated picture, as fractions; then turn it with the connector
    let [fx, fy] = markOf(style, pin, index) ?? [(index + 1) / (count + 1), 0.62]
    for (let i = turns(doc, c); i > 0; i--) [fx, fy] = [1 - fy, fx]
    return [fx * w, fy * h]
  }
  // a generated housing: pin 1 is on the left when the wires leave upwards, and turns with them
  const along = 7 + CAVITY / 2 + index * CAVITY
  switch (exitOf(doc, c)) {
    case 'up': return [along, h / 2]
    case 'right': return [w / 2, along]
    case 'down': return [w - along, h / 2]
    case 'left': return [w / 2, h - along]
  }
}

export function pinWorld(doc: Doc, key: string): Pos | null {
  const id = pinConnector(key), c = doc.connectors.find(c => c.id === id)
  if (!c) return null
  const pins = pinsOf(doc, c), i = pins.indexOf(pinName(pinKey(doc, key)))
  if (i < 0) return null
  const [x, y] = c.pos ?? [0, 0], l = pinLocal(doc, c, pins[i], i, pins.length)
  return [x + l[0], y + l[1]]
}

/** Where a connector's wires gather before running off along its segments. */
export function throat(doc: Doc, c: Connector): Pos {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0], d = exitDir(doc, c)
  return [x + w / 2 + d[0] * (w / 2 + THROAT), y + h / 2 + d[1] * (h / 2 + THROAT)]
}

// Separate runs sharing a large connector where their own pin groups emerge.
// A through route or a splice without a pin group still uses the common throat.
export function pinGroupPort(doc: Doc, c: Connector, seg: Segment): Pos {
  const p = throat(doc, c)
  if (!doc.topology.segments.some(s => s.id !== seg.id && s.between.includes(c.id))) return p
  const axis = exitDir(doc, c)[0] ? 1 : 0
  const other = seg.between.find(id => id !== c.id)
  let sum = 0, count = 0
  for (const w of doc.wires) {
    const from = pinConnector(w.from) === c.id
    if (!from && pinConnector(w.to) !== c.id) continue
    if (w.via?.length ? w.via[from ? 0 : w.via.length - 1] !== seg.id
      : pinConnector(from ? w.to : w.from) !== other) continue
    const pin = pinWorld(doc, from ? w.from : w.to)
    if (pin) { sum += pin[axis]; count++ }
  }
  if (count) p[axis] = sum / count
  return p
}

function runPort(doc: Doc, c: Connector, seg: Segment): Pos {
  const runs = doc.topology.segments.filter(s => s.between.includes(c.id))
  if (runs.length < 2) return throat(doc, c)
  const p = pinGroupPort(doc, c, seg)
  // Two rows can put several pin groups on almost the same axis. Give each
  // direct cable its own exit strip in the physical order of the groups.
  const axis = exitDir(doc, c)[0] ? 1 : 0
  if (runs.length >= 3 && runs.every(s => doc.wires.some(w => w.via?.length === 1 && w.via[0] === s.id))) {
    const order = runs.map(s => ({ id: s.id, at: pinGroupPort(doc, c, s)[axis] })).sort((a, b) => a.at - b.at)
    if (order.some((v, i) => i && v.at - order[i - 1].at < 26)) {
      const { w, h } = bodyOf(doc, c)
      const offset = (order.findIndex(s => s.id === seg.id) + 0.5) / order.length - 0.5
      p[axis] = throat(doc, c)[axis] + offset * (axis ? h : w)
    }
  }
  return p
}

/** A connector's pins as its pin table lists them: one line per position along the housing, with a
 *  column for each row of pins, so a two-row part reads as two columns (1 | 2, 3 | 4 for a zigzag
 *  count). The column of pin 1 comes first and the lines start from pin 1's end. A shorter row whose pins
 *  stand between those of the longest, as in a D-Sub, has '' where it has no pin (1 | 6 … 5 | ). */
export function pinGrid(doc: Doc, c: Connector): string[][] {
  const pins = pinsOf(doc, c), style = styleOf(doc, c)
  const single = pins.map(p => [p]), marks = pins.map((p, i) => [p, markOf(style, p, i)] as const)
  if (marks.some(([, m]) => !m)) return single
  const at = Object.fromEntries(marks) as Record<string, [number, number]>
  const ys = pins.map(p => at[p][1]), span = Math.max(...ys) - Math.min(...ys)
  const rows: string[][] = []
  for (const p of [...pins].sort((a, b) => at[a][1] - at[b][1])) {
    const row = rows[rows.length - 1]
    if (row && at[p][1] - at[row[row.length - 1]][1] < Math.max(0.02, span * 0.2)) row.push(p); else rows.push([p])
  }
  if (rows.length < 2 || rows.length > 4) return single
  for (const r of rows) r.sort((a, b) => at[a][0] - at[b][0])
  const long = rows.reduce((a, b) => (b.length > a.length ? b : a)), between = (p: string, i: number) => at[p][0] > at[long[i]][0] && at[p][0] < at[long[i + 1]]?.[0]
  if (rows.some(r => r.length !== long.length && !r.every(between))) return single
  const first = rows.find(r => r.includes(pins[0]))!
  if (first.indexOf(pins[0]) > first.length / 2) for (const r of rows) r.reverse()
  rows.sort((a, b) => pins.indexOf(a[0]) - pins.indexOf(b[0]))
  return long.map((_, i) => rows.map(r => r[i] ?? ''))
}
const PANEL_COL = 150       // a column of a pin table that has several
/** Size of a connector's pin table, and the width of each of its columns. */
export function panelBox(doc: Doc, c: Connector): { w: number; h: number; col: number; grid: string[][] } {
  const grid = pinGrid(doc, c), cols = grid[0]?.length ?? 1, col = cols > 1 ? PANEL_COL : PANEL_W
  return { w: col * cols, h: PANEL_HEAD + grid.length * ROW + 6, col, grid }
}

/** Top-left corner of a connector's floating pin table: on the side its wires do not leave from. */
export function panelPos(doc: Doc, c: Connector): Pos {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0]
  const { w: pw, h: ph } = panelBox(doc, c), gap = 18
  switch (exitOf(doc, c)) {
    case 'up': return [x + w / 2 - pw / 2, y + h + gap]
    case 'down': return [x + w / 2 - pw / 2, y - gap - ph]
    case 'left': return [x + w + gap, y + h / 2 - ph / 2]
    case 'right': return [x - gap - pw, y + h / 2 - ph / 2]
  }
}

/** Everything a connector occupies on the canvas (body, throat, pin table): [x0, y0, x1, y1]. */
export function footprint(doc: Doc, c: Connector): [number, number, number, number] {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0], t = throat(doc, c), p = panelPos(doc, c)
  const { w: pw, h: ph } = panelBox(doc, c)
  return [Math.min(x, t[0], p[0]), Math.min(y - 22, t[1], p[1]),
          Math.max(x + w, t[0], p[0] + pw), Math.max(y + h, t[1], p[1] + ph)]
}

export type Curve = [Pos, Pos, Pos, Pos]
const PARALLEL_GAP = 90     // how far apart the control points of parallel runs are pushed

/** The two ends of a run as poses: where it starts and the way it sets off, where it ends and the
 *  way it arrives. Out of a connector it heads along the connector's exit. At a branch node the runs
 *  share one axis (the node's main line through its neighbours), so the trunk carries straight on
 *  and a branch peels away from it instead of meeting it at a corner. Given the housings, a
 *  connector's end is its port, drawn in where another part stands close in front of it. `bow` is
 *  how far this run is pushed aside to part it from others between the same two ends. */
function runEnds(doc: Doc, seg: Segment, boxes?: readonly Bounds[]): { a: Pose; b: Pose; bow: Pos } | null {
  const at = (id: string): Pos | null => {
    const c = doc.connectors.find(c => c.id === id)
    if (c) return runPort(doc, c, seg)
    const n = doc.topology.nodes.find(n => n.id === id)
    return n ? (n.pos ?? [0, 0]) : null
  }
  const leave = (id: string, p: Pos, other: Pos): Pos => {
    const c = doc.connectors.find(c => c.id === id)
    if (c) return exitDir(doc, c)
    const dx = other[0] - p[0], dy = other[1] - p[1], d = Math.hypot(dx, dy) || 1
    let xx = 0, xy = 0, yy = 0
    for (const s of doc.topology.segments) {
      if (!s.between.includes(id)) continue
      const q = at(s.between[0] === id ? s.between[1] : s.between[0])
      if (!q) continue
      const ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey) || 1
      xx += (ex / l) ** 2; xy += (ex / l) * (ey / l); yy += (ey / l) ** 2
    }
    const th = 0.5 * Math.atan2(2 * xy, xx - yy)
    const along = Math.cos(th) * (dx / d) + Math.sin(th) * (dy / d)
    const sign = along >= 0 ? 1 : -1, w = Math.min(0.75, Math.abs(along) * 1.5)   // side branches keep their own heading
    const tx = sign * Math.cos(th) * w + (dx / d) * (1 - w), ty = sign * Math.sin(th) * w + (dy / d) * (1 - w)
    const l = Math.hypot(tx, ty) || 1
    return [tx / l, ty / l]
  }
  const a = at(seg.between[0]), b = at(seg.between[1])
  if (!a || !b) return null
  const ta = leave(seg.between[0], a, b), tb = leave(seg.between[1], b, a)
  // Several runs between the same two points (a loop of two, or alternative ways) bow apart, so each
  // can be seen and picked. The bow is measured in a frame that does not depend on which end is first.
  const twins = doc.topology.segments.filter(s => s.between.includes(seg.between[0]) && s.between.includes(seg.between[1]) && s.between[0] !== s.between[1])
  const bow: Pos = [0, 0]
  if (twins.length > 1) {
    const flip = seg.between[0] < seg.between[1] ? 1 : -1
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const by = (twins.findIndex(s => s.id === seg.id) - (twins.length - 1) / 2) * PARALLEL_GAP * flip
    bow[0] = (-(b[1] - a[1]) / d) * by
    bow[1] = ((b[0] - a[0]) / d) * by
  }
  const place = (id: string, p: Pos, dir: Pos): Pos =>
    boxes && doc.connectors.some(c => c.id === id) ? port([p[0] - dir[0] * THROAT, p[1] - dir[1] * THROAT], dir, THROAT, boxes) : p
  return { a: { at: place(seg.between[0], a, ta), dir: ta }, b: { at: place(seg.between[1], b, tb), dir: [-tb[0], -tb[1]] }, bow }
}

/** A segment's centre line where nothing is in its way: a cubic that leaves each connector along
 *  its exit direction, the way a cable leaves a housing before it bends towards where it is going.
 *  Null if an end is missing. What is drawn is `segPath`, which also keeps to the bend radius and
 *  goes round the housings. */
export function segCurve(doc: Doc, seg: Segment): Curve | null {
  const e = runEnds(doc, seg)
  if (!e) return null
  const [a, b] = [e.a.at, e.b.at], [bx, by] = e.bow
  const k = Math.max(20, Math.min(170, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.42))
  return [a, [a[0] + e.a.dir[0] * k + bx, a[1] + e.a.dir[1] * k + by],
    [b[0] - e.b.dir[0] * k + bx, b[1] - e.b.dir[1] * k + by], b]
}

/** Every connector's body. The same list comes back, not to be written to, until one is moved or changes size. */
export function housings(doc: Doc): readonly Bounds[] {
  const kept = bodies.get(doc.connectors)
  if (kept && PIN_PARTS.every(k => kept.doc[k] === doc[k])) return kept.boxes
  let boxes: readonly Bounds[] = doc.connectors.map((c): Bounds => {
    const [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c)
    return [x, y, x + w, y + h]
  })
  if (kept && boxes.every((b, i) => b.every((v, k) => v === kept.boxes[i][k]))) boxes = kept.boxes
  bodies.set(doc.connectors, { doc, boxes })
  return boxes
}
const bodies = new WeakMap<Connector[], { doc: Doc; boxes: readonly Bounds[] }>()

/** The radius a wire is bent to where its cable is folded over: the tightest any wire is bent. */
export const FOLD_R = BEND

/** The headings into and out of a fold at `f`, on a run from `a` (which it leaves along `ta`) to `b`
 *  (left along `tb`), and the angle `phi` it turns by. A fold is at rest as a right angle. Otherwise
 *  it gives, like a spring: it opens or closes half way towards the angle its two legs ask for, and
 *  the legs bend for the rest. */
export function foldHeadings(a: Pos, ta: Pos, f: Pos, b: Pos, tb: Pos): { d1: Pos; d2: Pos; phi: number; asked: number } {
  const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }
  const turned = (d: Pos, by: number): Pos => [d[0] * Math.cos(by) - d[1] * Math.sin(by), d[0] * Math.sin(by) + d[1] * Math.cos(by)]
  // The heading a wire comes to the fold with, were it free there: one that sets off along `t` and
  // swings round to the fold evenly arrives with that heading mirrored in the straight line between
  // the two. Half way from the straight line to that, since the fold pulls it straight as well.
  const natural = (from: Pos, to: Pos, t: Pos): Pos => {
    const u = unit(to[0] - from[0], to[1] - from[1]), along = t[0] * u[0] + t[1] * u[1]
    const x = 2 * along * u[0] - t[0] + u[0], y = 2 * along * u[1] - t[1] + u[1]
    return Math.hypot(x, y) < 0.3 ? u : unit(x, y)
  }
  const u1 = natural(a, f, ta), back = natural(b, f, tb), u2: Pos = [-back[0], -back[1]]
  const asked = Math.atan2(u1[0] * u2[1] - u1[1] * u2[0], u1[0] * u2[0] + u1[1] * u2[1]), right = Math.PI / 2
  const phi = Math.min(right * 1.5, Math.max(right / 2, right + (Math.abs(asked) - right) / 2))
  const give = (asked < 0 ? -phi : phi) - asked
  return { d1: turned(u1, -give / 2), d2: turned(u2, give / 2), phi, asked: Math.abs(asked) }
}

/** A folded run: two legs that meet at the fold, the first arriving along `d1` and the second leaving
 *  along `d2` (see foldHeadings). Null for a run with no fold. The cable lies flat and straight for a
 *  little way on both sides of the fold. Up to there each leg is a line like any other: from its
 *  end's pose to the pose the fold asks for, bent no tighter than the bundle may be. */
export function segFold(doc: Doc, seg: Segment, count = 0, boxes = housings(doc), least = 0): { legs: [Pos[], Pos[]]; d1: Pos; d2: Pos } | null {
  const e = seg.fold ? runEnds(doc, seg, boxes) : null
  if (!e || !seg.fold) return null
  const f = seg.fold, { a, b } = e
  const half = Math.max(0, (count - 1) * LANE / 2)
  const { d1, d2, phi } = foldHeadings(a.at, a.dir, f, b.at, [-b.dir[0], -b.dir[1]])
  // straight as far as the crease and the bends of its wires reach, and some
  const flat = (half + LANE) / Math.tan(phi / 2) + FOLD_R * Math.tan(phi / 2) + 22
  const p: Pos = [f[0] - d1[0] * flat, f[1] - d1[1] * flat], q: Pos = [f[0] + d2[0] * flat, f[1] + d2[1] * flat]
  return { d1, d2, legs: [
    resample([...route([a, { at: p, dir: d1 }], boxes, half, least), f]),
    resample([f, ...route([{ at: q, dir: d2 }, b], boxes, half, least)]),
  ] }
}

/** One path shared by the sleeve, hit target, label, lane ordering and individual wires. */
export function segPath(doc: Doc, seg: Segment, count = 0, boxes = housings(doc), least = 0): Pos[] | null {
  const folded = segFold(doc, seg, count, boxes, least)
  if (folded) return [...folded.legs[0], ...folded.legs[1].slice(1)]
  const e = runEnds(doc, seg, boxes)
  if (!e) return null
  const { a, b, bow } = e, half = Math.max(0, (count - 1) * LANE / 2)
  if (!bow[0] && !bow[1]) return resample(route([a, b], boxes, half, least))
  // one of several runs between the same two ends: it passes through a point of its own half way
  const l = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) || 1
  const mid: Pose = { at: [(a.at[0] + b.at[0]) / 2 + bow[0] * 0.75, (a.at[1] + b.at[1]) / 2 + bow[1] * 0.75], dir: [(b.at[0] - a.at[0]) / l, (b.at[1] - a.at[1]) / l] }
  return resample(route([a, mid, b], boxes, half, least))
}

/** Keep the crease and its rolled edge clear while dragging. Alt allows exact placement. */
export function freeFold(point: Pos, boxes: readonly Bounds[], count: number): Pos {
  const gap = Math.ceil(FOLD_R + 12 + count * LANE / 2)
  const [x, y] = point
  const clear = ([u, v]: Pos) => !boxes.some(([l, t, r, b]) =>
    u > l - gap && u < r + gap && v > t - gap && v < b + gap)
  if (clear(point)) return point
  const choices = boxes.flatMap(([l, t, r, b]): Pos[] =>
    [[l - gap, y], [r + gap, y], [x, t - gap], [x, b + gap]])
  const distance = ([u, v]: Pos) => Math.hypot(u - x, v - y)
  return choices.filter(clear).sort((a, b) => distance(a) - distance(b))[0] ?? point
}

/** How long a segment is drawn on the canvas, in canvas units. */
export function drawnLength(doc: Doc, seg: Segment): number {
  const path = segPath(doc, seg)
  if (!path) return 0
  return distances(path)[path.length - 1]
}

/** How a segment's drawn length compares with the others, given their real lengths: 1 means in
 *  proportion, 2 means drawn twice as long as its `length_mm` suggests. Null if it cannot be told. */
export function drawnRatio(doc: Doc, seg: Segment): number | null {
  const rates = doc.topology.segments.filter(s => s.length_mm).map(s => drawnLength(doc, s) / s.length_mm!).filter(r => r > 0).sort((a, b) => a - b)
  if (rates.length < 3 || !seg.length_mm) return null
  return drawnLength(doc, seg) / seg.length_mm / rates[rates.length >> 1]
}

export const bezier = (c: Curve, t: number): Pos => {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t
  return [a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0], a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1]]
}

// ---- reading ---------------------------------------------------------------------------------
export function pinCount(doc: Doc, c: Connector): number {
  const style = doc.styles.find(s => s.id === c.style)
  const n = Number(c.pincount ?? style?.pincount ?? (style?.pins?.length || 1))
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

// ---- cavities: the same rule as src/kabelschau/design.py Design.cavity -----------------------
const NUMBER = /^[0-9]+$/
const pinNames = (doc: Pick<Doc, 'styles'>, c: Connector): string[] =>
  (doc.styles.find(s => s.id === c.style)?.pins ?? []).map(p => String(p ?? '').trim())
/** The cavities, by number, that `pin` can name on connector `c`: the one its model names so and
 *  the one of its number. One as a rule; none for a name it does not have; several where its model
 *  gives a name twice, which a wire end must not pick from. */
export function cavitiesOf(doc: Pick<Doc, 'styles'>, c: Connector, pin: string): number[] {
  const text = String(pin).trim(), num = NUMBER.test(text) ? Number(text) : null
  const found = pinNames(doc, c).flatMap((n, i) => n === text || (num != null && NUMBER.test(n) && Number(n) === num) ? [i + 1] : [])
  if (num != null && num >= 1 && !found.includes(num)) found.push(num)
  return found
}
/** The cavity `pin` names on connector `c`, as it is kept: its model's name for it, else its number
 *  (`01` is `1`); "" for a name the model does not have or gives twice. Without names, any other
 *  text is a pin of its own, as written. */
export function cavityOf(doc: Pick<Doc, 'styles'>, c: Connector, pin: string): string {
  const text = String(pin).trim(), names = pinNames(doc, c)
  if (!names.length) return NUMBER.test(text) ? String(Number(text)) : text
  const found = cavitiesOf(doc, c, text)
  return found.length !== 1 ? '' : found[0] <= names.length ? names[found[0] - 1] : String(found[0])
}
/** A wire end as the pin it is on, `J1.3` (`J1.03` and, on a model that names pin 3 so, `J1.C`,
 *  are the same); a splice, or an end that names no cavity, as written. */
export function pinKey(doc: Pick<Doc, 'styles' | 'connectors' | 'splices'>, end: string): string {
  if (doc.splices.some(s => s.id === end)) return end
  const id = pinConnector(end), c = id == null ? undefined : doc.connectors.find(x => x.id === id)
  const cav = c ? cavityOf(doc, c, pinName(end)) : ''
  return cav ? `${id}.${cav}` : end
}
/** Each cavity of a connector in order, as its pins are written: by name, else by number. */
export function cavityNames(doc: Doc, c: Connector): string[] {
  const names = pinNames(doc, c)
  return Array.from({ length: Math.max(pinCount(doc, c), names.length) }, (_, i) => names[i] || String(i + 1))
}
/** The number of the cavity a wire end is on, counted from 1, or 0 if it is on none. */
export function cavityNumber(doc: Doc, end: string): number {
  const c = doc.connectors.find(x => x.id === pinConnector(end))
  const found = c ? cavitiesOf(doc, c, pinName(end)) : []
  return found.length === 1 ? found[0] : 0
}

/** Connector id of a pin key ("J1.3" -> "J1"), or null for the id of a splice or a loose end. */
export const pinConnector = (key: string): string | null =>
  key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : null
export const pinName = (key: string) => key.slice(key.lastIndexOf('.') + 1)

/** What the pins of a connector follow from, besides the connector itself. */
const PIN_PARTS = ['styles', 'wires', 'cables', 'mates', 'splices'] as const
// A connector's pins are asked for by every measurement of its housing and every line to it. They are
// worked out again only once one of those parts has changed; moving another connector changes none.
const pinLists = new WeakMap<Connector, { doc: Doc; pins: string[] }>()
const wireEnds = new WeakMap<Wire[], Map<string | null, string[]>>()
/** The pins to draw for a connector: 1..pincount, then any named pins its wires, the ends of
 *  shields, or its mates use. */
export function pinsOf(doc: Doc, c: Connector): string[] {
  const kept = pinLists.get(c)
  if (kept && PIN_PARTS.every(k => kept.doc[k] === doc[k])) return kept.pins
  let ends = wireEnds.get(doc.wires)
  if (!ends) {
    ends = new Map()
    for (const w of doc.wires) for (const end of [w.from, w.to]) {
      const id = pinConnector(end), list = ends.get(id)
      if (list) list.push(end); else ends.set(id, [end])
    }
    wireEnds.set(doc.wires, ends)
  }
  const pins = cavityNames(doc, c)
  for (const k of [...(ends.get(c.id) ?? []).map(end => pinKey(doc, end)), ...shieldEnds(doc).keys(), ...doc.mates?.length ? matedPins(doc).keys() : []]) {
    if (pinConnector(k) === c.id && !pins.includes(pinName(k))) pins.push(pinName(k))
  }
  pinLists.set(c, { doc, pins })
  return pins
}

/** Centre of a connector's body, or a branch node's position. */
export function center(doc: Doc, id: string): Pos | null {
  const c = doc.connectors.find(c => c.id === id)
  if (c) { const p = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c); return [p[0] + w / 2, p[1] + h / 2] }
  const n = doc.topology.nodes.find(n => n.id === id)
  return n ? (n.pos ?? [0, 0]) : null
}

/** The side of `from` that faces `to`: the natural way for its wires to leave. */
export function facing(doc: Doc, from: string, to: string): Exit {
  const a = center(doc, from) ?? [0, 0], b = center(doc, to) ?? [0, 0]
  const dx = b[0] - a[0], dy = b[1] - a[1]
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'down' : 'up')
}

/** The shields terminated on each pin or splice at one end only, as `W1.s`, by the pin (its cavity,
 *  see `pinKey`) or splice they are on. */
const shieldLists = new WeakMap<Cable[], { styles: Style[]; connectors: Connector[]; m: Map<string, string[]> }>()
export function shieldEnds(doc: Pick<Doc, 'cables' | 'styles' | 'connectors' | 'splices'>): Map<string, string[]> {
  const cables = doc.cables ?? NO_CABLES, kept = shieldLists.get(cables)
  if (kept && kept.styles === doc.styles && kept.connectors === doc.connectors) return kept.m
  const m = new Map<string, string[]>()
  for (const c of cables) for (const e of c.shield_ends ?? []) {
    if (e.to == null || e.to === '') continue
    const at = pinKey(doc, String(e.to))
    m.set(at, [...(m.get(at) ?? []), `${c.id}.s`])
  }
  shieldLists.set(cables, { styles: doc.styles, connectors: doc.connectors, m })
  return m
}
const NO_CABLES: Cable[] = []

/** The mates of a connector: each with the other connector, and the pairs of pins that meet, its own first. */
export function matesOf(doc: Doc, id: string): { other: string; mate: Mate; pins: [string, string][] }[] {
  return (doc.mates ?? []).flatMap(m => m.from === id || m.to === id ? [{
    other: m.from === id ? m.to : m.from, mate: m,
    pins: Object.entries(m.pins ?? {}).map(([a, b]) => (m.from === id ? [String(a), String(b)] : [String(b), String(a)]) as [string, string]),
  }] : [])
}

/** Each pin mated pin to pin, by its key (`X2.1`), with the pin it meets. */
export function matedPins(doc: Doc): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of doc.mates ?? []) for (const [a, b] of Object.entries(m.pins ?? {})) {
    const x = pinKey(doc, `${m.from}.${a}`), y = pinKey(doc, `${m.to}.${b}`)
    out.set(x, y); out.set(y, x)
  }
  return out
}

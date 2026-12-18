// The design document (format 2, see docs/format-v2.md) and the pure edits the editor makes to it.
// Every edit returns a new Doc; nothing here mutates its input.

export type Pos = [number, number]

/** A connector model. `image` is a data URL of a photo or render; `pin_at` says where each pin is on
 *  it, as fractions of the image's width and height, so a pin can be pointed at on the real part. */
export interface Style { exit?: Exit;
  id: string; model?: string; pincount?: number
  image?: string; image_size?: [number, number]; pin_at?: Record<string, [number, number]>
  /** What to order: the maker and its part number; the crimp terminal and mating part if known. */
  maker?: string; part?: string; terminal?: string; mates?: string
  /** True if the harness cannot be made by hand: it is bought as a finished cable assembly. */
  prebuilt?: boolean
  /** For a finished cable: the ways its two ends are joined; `to[i]` is the far pin for pin i + 1. */
  wirings?: { name: string; to: number[] }[]
  /** For a finished cable of shielded pairs: each pair's pins, and the pins tied to the pairs' shields. */
  pairs?: number[][]; shield_pins?: number[]; cable_type?: string
  /** For a connector with a fixed pinout (Qwiic, Grove): each pin's signal and wire colour, pin 1 first. */
  signals?: string[]; colors?: string[]
  [k: string]: unknown
}
export type Exit = 'up' | 'right' | 'down' | 'left'
export interface Connector { id: string; label?: string; style?: string; model?: string; pincount?: number; pos?: Pos; exit?: Exit; rot?: number; [k: string]: unknown }
export interface TNode { id: string; pos?: Pos; [k: string]: unknown }
export interface Segment { id: string; between: [string, string]; length_mm?: number | null; covering?: string; [k: string]: unknown }
export interface Splice { id: string; at: string; label?: string; [k: string]: unknown }
export interface Wire { id: string; from: string; to: string; signal?: string; color?: string; awg?: number; cable?: string; via?: string[]; extra_mm?: number; [k: string]: unknown }
/** A multi-core cable that wires can belong to (by its id, in their `cable`). */
export interface Cable { id: string; type?: string; shield?: boolean; twisted?: boolean; /** its two cores are a differential pair */ pair?: boolean; [k: string]: unknown }

export interface Doc {
  kabelschau: 2
  name: string
  styles: Style[]
  connectors: Connector[]
  topology: { nodes: TNode[]; segments: Segment[] }
  splices: Splice[]
  wires: Wire[]
  cables?: Cable[]
  /** Extra length added to every cut: a percentage, and a fixed amount at each end. */
  allowance?: { per_end_mm?: number; percent?: number }
}

export type Sel =
  | { kind: 'connector' | 'node' | 'segment' | 'splice' | 'wire' | 'pin'; id: string }
  | null

// What the Python engine derives from a Doc (Design.report()).
export interface Issue { level: 'error' | 'warning'; code: string; where: string; message: string }
export interface Net { name: string; pins: string[]; splices: string[]; wires: string[]; signals: string[] }
export interface CutRow { wire: string; signal: string; color: string; awg: number | string; cable: string; from: string; to: string; length_mm: number | null; cut_mm: number | null; route: string }
export interface Report {
  issues: Issue[]
  nets: Net[]
  routes: Record<string, string[] | null>
  segment_load: Record<string, string[]>
  double_crimps: Record<string, string[]>
  cut_list: CutRow[]
  cut_summary: { awg: number | string; color: string; wires: number; total_mm: number; unknown: number }[]
  segments: Record<string, { wires: number; diameter_mm: number; min_bend_mm: number }>
  coverings: { covering: string; segments: string[]; total_mm: number; unknown: number }[]
  cables: { cable: string; type: string; shield: boolean; twisted: boolean; wires: string[]; length_mm: number | null; cut_mm: number | null }[]
}

// ---- geometry ----------------------------------------------------------------------------------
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

const ORDER: Exit[] = ['up', 'right', 'down', 'left']        // clockwise
/** A model that fixes which way its cable leaves: it has a picture, or says so. */
const fixedModel = (doc: Doc, c: Connector): Style | undefined => {
  const st = styleOf(doc, c)
  return st && (st.exit || (st.image && st.image_size)) ? st : undefined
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
const undecided = (doc: Doc, c: Connector) => !c.exit && !fixedModel(doc, c)

/** Drawn size of a style's picture, or null if it has none. */
export function imageBox(style: Style | undefined): { w: number; h: number } | null {
  if (!style?.image || !style.image_size) return null
  const [w, h] = style.image_size
  let k = Math.min(IMG_MAX_W / w, IMG_MAX_H / h)
  // fine-pitch parts are drawn larger, until their pins stand clear of each other and a wire from a
  // row behind can pass between two pins of the row in front
  const near = nearest(Object.values(style.pin_at ?? {}).map(([fx, fy]) => [fx * w, fy * h] as Pos))
  if (near * k < PIN_GAP) k = Math.min(PIN_GAP / near, IMG_CAP_W / w, IMG_CAP_H / h)
  return { w: Math.round(w * k), h: Math.round(h * k) }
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
    let [fx, fy] = style!.pin_at?.[pin] ?? [(index + 1) / (count + 1), 0.62]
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
  const c = doc.connectors.find(c => c.id === pinConnector(key))
  if (!c) return null
  const pins = pinsOf(doc, c), i = pins.indexOf(pinName(key))
  if (i < 0) return null
  const [x, y] = c.pos ?? [0, 0], l = pinLocal(doc, c, pins[i], i, pins.length)
  return [x + l[0], y + l[1]]
}

/** Where a connector's wires gather before running off along its segments. */
export function throat(doc: Doc, c: Connector): Pos {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0], d = exitDir(doc, c)
  return [x + w / 2 + d[0] * (w / 2 + THROAT), y + h / 2 + d[1] * (h / 2 + THROAT)]
}

/** A connector's pins as its pin table lists them: one line per position along the housing, with a
 *  column for each row of pins, so a two-row part reads as two columns (1 | 2, 3 | 4 for a zigzag
 *  count). The column of pin 1 comes first and the lines start from pin 1's end. */
export function pinGrid(doc: Doc, c: Connector): string[][] {
  const pins = pinsOf(doc, c), at = styleOf(doc, c)?.pin_at
  const single = pins.map(p => [p])
  if (!at || pins.some(p => !at[p])) return single
  const ys = pins.map(p => at[p][1]), span = Math.max(...ys) - Math.min(...ys)
  const rows: string[][] = []
  for (const p of [...pins].sort((a, b) => at[a][1] - at[b][1])) {
    const row = rows[rows.length - 1]
    if (row && at[p][1] - at[row[row.length - 1]][1] < Math.max(0.02, span * 0.2)) row.push(p); else rows.push([p])
  }
  if (rows.length < 2 || rows.length > 4 || rows.some(r => r.length !== rows[0].length)) return single
  for (const r of rows) r.sort((a, b) => at[a][0] - at[b][0])
  const first = rows.find(r => r.includes(pins[0]))!
  if (first.indexOf(pins[0]) > first.length / 2) for (const r of rows) r.reverse()
  rows.sort((a, b) => pins.indexOf(a[0]) - pins.indexOf(b[0]))
  return rows[0].map((_, i) => rows.map(r => r[i]))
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

/** A segment's centre line: a cubic that leaves each connector along its exit direction, the way a
 *  cable leaves a housing before it bends towards where it is going. Null if an end is missing. */
export function segCurve(doc: Doc, seg: Segment): Curve | null {
  const at = (id: string): Pos | null => {
    const c = doc.connectors.find(c => c.id === id)
    if (c) return throat(doc, c)
    const n = doc.topology.nodes.find(n => n.id === id)
    return n ? (n.pos ?? [0, 0]) : null
  }
  // Which way a run leaves one of its ends. Out of a connector: along its exit. At a branch node the
  // runs share one axis (the node's main line through its neighbours), so the trunk carries straight
  // on and a branch peels away from it instead of meeting it at a corner.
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
  const k = Math.max(20, Math.min(170, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.42))
  const ta = leave(seg.between[0], a, b), tb = leave(seg.between[1], b, a)
  // Several runs between the same two points (a loop of two, or alternative ways) bow apart, so each
  // can be seen and picked. The bow is measured in a frame that does not depend on which end is first.
  const twins = doc.topology.segments.filter(s => s.between.includes(seg.between[0]) && s.between.includes(seg.between[1]) && s.between[0] !== s.between[1])
  let bx = 0, by = 0
  if (twins.length > 1) {
    const flip = seg.between[0] < seg.between[1] ? 1 : -1
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const bow = (twins.findIndex(s => s.id === seg.id) - (twins.length - 1) / 2) * PARALLEL_GAP * flip
    bx = (-(b[1] - a[1]) / d) * bow
    by = ((b[0] - a[0]) / d) * bow
  }
  // A connector whose wires leave away from where the run is going: the run swings out to one side
  // and comes back round the housing, instead of doubling back over it.
  const handle = (id: string, p: Pos, t: Pos, far: Pos): Pos => {
    const c = doc.connectors.find(c => c.id === id)
    const dx = far[0] - p[0], dy = far[1] - p[1], d = Math.hypot(dx, dy) || 1
    if (!c || (t[0] * dx + t[1] * dy) / d > -0.25) return [p[0] + t[0] * k + bx, p[1] + t[1] * k + by]
    const { w, h } = bodyOf(doc, c), side = (Math.abs(t[1]) * w + Math.abs(t[0]) * h) / 2
    const sg = -t[1] * dx + t[0] * dy >= 0 ? 1 : -1, out = side + 70
    return [p[0] + t[0] * 80 - t[1] * sg * out + bx, p[1] + t[1] * 80 + t[0] * sg * out + by]
  }
  return [a, handle(seg.between[0], a, ta, b), handle(seg.between[1], b, tb, a), b]
}

/** How long a segment is drawn on the canvas, in canvas units. */
export function drawnLength(doc: Doc, seg: Segment): number {
  const c = segCurve(doc, seg)
  if (!c) return 0
  let len = 0, prev = c[0]
  for (let i = 1; i <= 24; i++) { const p = bezier(c, i / 24); len += Math.hypot(p[0] - prev[0], p[1] - prev[1]); prev = p }
  return len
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

/** `n + 1` points along a curve, each pushed `offset` sideways (to the left of travel when negative).
 *  With `to`, the offset goes over smoothly from `offset` to `to` in a short stretch a third of the
 *  way along: short, so that wires changing lanes together read as one twist in the bundle, and off
 *  centre, to stay clear of the segment's label. */
export function offsetSamples(c: Curve, offset: number, n = 28, to = offset): Pos[] {
  const out: Pos[] = []
  const half = Math.min(0.2, 34 / (Math.hypot(c[3][0] - c[0][0], c[3][1] - c[0][1]) || 1)), mid = 0.3
  if (to !== offset) n = Math.max(n, Math.ceil(8 / half))
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t
    const p = bezier(c, t)
    let tx = 3 * u * u * (c[1][0] - c[0][0]) + 6 * u * t * (c[2][0] - c[1][0]) + 3 * t * t * (c[3][0] - c[2][0])
    let ty = 3 * u * u * (c[1][1] - c[0][1]) + 6 * u * t * (c[2][1] - c[1][1]) + 3 * t * t * (c[3][1] - c[2][1])
    const l = Math.hypot(tx, ty) || 1
    tx /= l; ty /= l
    const s = Math.min(1, Math.max(0, (t - mid + half) / (2 * half))), off = offset + (to - offset) * s * s * (3 - 2 * s)
    const q: Pos = [p[0] - ty * off, p[1] + tx * off], last = out[out.length - 1]
    // on the inside of a bend tighter than the offset, the offset curve runs backwards and ties
    // itself in a knot: leave those points out, and the lane turns a plain corner there instead
    if (last && i < n && (q[0] - last[0]) * tx + (q[1] - last[1]) * ty <= 0) continue
    out.push(q)
  }
  return out
}

/** A segment's centre line with a fold in it, for a bundle whose wires arrive in the opposite order
 *  to the one they left in. A flat cable folded over a diagonal crease turns a right angle and comes
 *  out with its wires the other way round; so the run is two curves that meet at a right angle, half
 *  way along. `d1` and `d2` are the directions of travel into and out of the fold. */
export function foldCurve(c: Curve): { pieces: [Curve, Curve]; d1: Pos; d2: Pos } {
  const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }
  const f = bezier(c, 0.5), ahead = bezier(c, 0.52)
  // the cable runs square to the page on both sides of the fold: its heading there, taken to the nearest diagonal
  const t = unit(ahead[0] - f[0] >= 0 ? 1 : -1, ahead[1] - f[1] >= 0 ? 1 : -1)
  const ta = unit(c[1][0] - c[0][0], c[1][1] - c[0][1]), tb = unit(c[3][0] - c[2][0], c[3][1] - c[2][1])
  const r = Math.SQRT1_2, left: Pos = [(t[0] + t[1]) * r, (t[1] - t[0]) * r], right: Pos = [(t[0] - t[1]) * r, (t[1] + t[0]) * r]
  // of the two ways to turn, the one that sets off most nearly as the run started and ends as it arrives
  const fit = (a: Pos, b: Pos) => a[0] * ta[0] + a[1] * ta[1] + b[0] * tb[0] + b[1] * tb[1]
  const [d1, d2] = fit(left, right) >= fit(right, left) ? [left, right] : [right, left]
  // long handles at the fold, so that the cable runs straight into and out of it
  const k1 = Math.hypot(f[0] - c[0][0], f[1] - c[0][1]) * 0.42, k2 = Math.hypot(c[3][0] - f[0], c[3][1] - f[1]) * 0.42
  const h1 = Math.max(k1 * 1.5, 120), h2 = Math.max(k2 * 1.5, 120)
  return { d1, d2, pieces: [
    [c[0], [c[0][0] + ta[0] * k1, c[0][1] + ta[1] * k1], [f[0] - d1[0] * h1, f[1] - d1[1] * h1], f],
    [f, [f[0] + d2[0] * h2, f[1] + d2[1] * h2], [c[3][0] - tb[0] * k2, c[3][1] - tb[1] * k2], c[3]],
  ] }
}

export const emptyDoc = (): Doc => ({
  kabelschau: 2, name: 'Untitled harness', styles: [], connectors: [],
  topology: { nodes: [], segments: [] }, splices: [], wires: [],
})

// ---- reading ---------------------------------------------------------------------------------
export function pinCount(doc: Doc, c: Connector): number {
  const n = Number(c.pincount ?? doc.styles.find(s => s.id === c.style)?.pincount ?? 1)
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

/** Connector id of a pin key ("J1.3" -> "J1"), or null for a splice id. */
export const pinConnector = (key: string): string | null =>
  key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : null
export const pinName = (key: string) => key.slice(key.lastIndexOf('.') + 1)

/** The pins to draw for a connector: 1..pincount, then any named pins its wires use. */
export function pinsOf(doc: Doc, c: Connector): string[] {
  const out = Array.from({ length: pinCount(doc, c) }, (_, i) => String(i + 1))
  for (const w of doc.wires) for (const end of [w.from, w.to]) {
    if (pinConnector(end) === c.id && !out.includes(pinName(end))) out.push(pinName(end))
  }
  return out
}

/** Centre of a connector's body, or a branch node's position. */
export function center(doc: Doc, id: string): Pos | null {
  const c = doc.connectors.find(c => c.id === id)
  if (c) { const p = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c); return [p[0] + w / 2, p[1] + h / 2] }
  const n = doc.topology.nodes.find(n => n.id === id)
  return n ? (n.pos ?? [0, 0]) : null
}

/** The side of `from` that faces `to`: the natural way for its wires to leave. */
function facing(doc: Doc, from: string, to: string): Exit {
  const a = center(doc, from) ?? [0, 0], b = center(doc, to) ?? [0, 0]
  const dx = b[0] - a[0], dy = b[1] - a[1]
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'down' : 'up')
}

function nextId(prefix: string, used: Iterable<string>): string {
  const set = new Set(used)
  let i = 1
  while (set.has(prefix + i)) i++
  return prefix + i
}
const placeIds = (d: Doc) => [...d.connectors, ...d.topology.nodes, ...d.splices].map(x => x.id)

// ---- edits -----------------------------------------------------------------------------------
/** Add a connector: of a library model (`style`), or a plain one with `pincount` pins. */
export function addConnector(doc: Doc, pos: Pos, spec: { style: string } | { pincount: number }): [Doc, string] {
  const id = nextId('J', placeIds(doc))
  return [{ ...doc, connectors: [...doc.connectors, { id, ...spec, pos }] }, id]
}

export function addStyle(doc: Doc): [Doc, string] {
  const id = nextId('cs', doc.styles.map(s => s.id))
  return [{ ...doc, styles: [...doc.styles, { id, model: 'New connector', pincount: 4 }] }, id]
}
export const patchStyle = (d: Doc, id: string, p: Partial<Style>): Doc =>
  ({ ...d, styles: d.styles.map(s => (s.id === id ? { ...s, ...p } : s)) })
export const removeStyle = (d: Doc, id: string): Doc => ({ ...d, styles: d.styles.filter(s => s.id !== id) })

/** How two connectors are joined pin by pin: `to(i, n)` is the pin of the second for pin i of the first. */
export interface Mapping { key: string; name: string; to: (i: number, n: number) => number | undefined
  /** A cable of shielded pairs: only the pairs run pin to pin, each as its own cable; the shield pins are joined at each end. */
  pairs?: number[][]; shield?: number[]; cable?: string }
export const STRAIGHT: Mapping = { key: 'straight', name: '1 to 1', to: i => i }
export const REVERSED: Mapping = { key: 'reversed', name: '1 to N', to: (i, n) => n + 1 - i }

/** The mappings on offer between two connectors: 1 to 1 and 1 to N, or, for the two ends of a
 *  finished cable, the ways its maker wires it. */
export function mappingsFor(doc: Doc, a: string, b: string): Mapping[] {
  const sa = doc.connectors.find(c => c.id === a)?.style, sb = doc.connectors.find(c => c.id === b)?.style
  const st = sa && sa === sb ? doc.styles.find(s => s.id === sa) : undefined
  return st?.wirings?.length
    ? st.wirings.map((w, k) => ({ key: `made${k}`, name: w.name, to: i => w.to[i - 1], pairs: st.pairs, shield: st.shield_pins, cable: st.cable_type }))
    : [STRAIGHT, REVERSED]
}

/** The wires that run straight from a pin of connector `a` to a pin of connector `b`. */
export const wiresBetween = (doc: Doc, a: string, b: string): Wire[] => doc.wires.filter(w =>
  (pinConnector(w.from) === a && pinConnector(w.to) === b) || (pinConnector(w.from) === b && pinConnector(w.to) === a))

/** How `a` is wired to `b` now: the key of a mapping on offer, 'other', or null for not at all. */
export function mappingOf(doc: Doc, a: string, b: string): string | null {
  const ws = wiresBetween(doc, a, b)
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ws.length || !ca || !cb) return null
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb))
  const pairs = new Set(ws.map(w => (pinConnector(w.from) === a ? [w.from, w.to] : [w.to, w.from]).map(e => e.slice(e.indexOf('.') + 1)).join('>')))
  for (const mode of mappingsFor(doc, a, b)) {
    const pins = mode.pairs?.flat() ?? Array.from({ length: n }, (_, k) => k + 1)
    if (pairs.size === pins.length && ws.length === pins.length && pins.every(i => pairs.has(`${i}>${mode.to(i, n)}`))) return mode.key
  }
  return 'other'
}

/** Wire connector `a` to connector `b` pin by pin: straight (1-1, 2-2, ...) or reversed (1-N, 2-(N-1),
 *  ...), over as many pins as the smaller one has. This is how the two are wired afterwards: wires
 *  already running between them are replaced, each new wire keeping the signal, colour and gauge its
 *  pin of `a` had. Returns the new document, the wires added, and the wires taken away. */
export function mapPins(doc: Doc, a: string, b: string, mode: Mapping): [Doc, number, number] {
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ca || !cb || a === b) return [doc, 0, 0]
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb))
  // what goes: the wires between the two, and the shield joints a cable of pairs put at them
  const joints = doc.splices.filter(s => s.shield && (s.at === a || s.at === b)).map(s => s.id)
  const old = doc.wires.filter(w => wiresBetween(doc, a, b).includes(w) || joints.includes(w.from) || joints.includes(w.to))
  const was = new Map(old.filter(w => pinConnector(w.from) === a || pinConnector(w.to) === a).map(w => [pinConnector(w.from) === a ? w.from : w.to, w]))
  const wires = doc.wires.filter(w => !old.includes(w))
  let next: Doc = { ...doc, wires, splices: doc.splices.filter(s => !joints.includes(s.id)),
    cables: doc.cables?.filter(c => wires.some(w => w.cable === c.id) || !old.some(w => w.cable === c.id)) }
  let added = 0
  const join = (from: string, to: string, extra: Partial<Wire> = {}) => {
    const [d, id] = addWire(next, from, to)
    const { signal, color, awg } = was.get(from) ?? {}
    const kept = Object.fromEntries(Object.entries({ signal, color, awg, ...extra }).filter(([, v]) => v != null))
    next = { ...d, wires: d.wires.map(w => (w.id === id ? { ...w, ...kept } : w)) }
    added++
  }
  if (mode.pairs) {
    for (const pair of mode.pairs) {
      const cable = nextId('C', (next.cables ?? []).map(c => c.id))
      next = { ...next, cables: [...(next.cables ?? []), { id: cable, type: mode.cable ?? 'shielded pair', shield: true, pair: true }] }
      for (const i of pair) { const far = mode.to(i, n); if (far) join(`${a}.${i}`, `${b}.${far}`, { cable }) }
    }
  } else {
    for (let i = 1; i <= n; i++) { const far = mode.to(i, n); if (far) join(`${a}.${i}`, `${b}.${far}`) }
  }
  if (mode.shield?.length) {
    // the pairs' shields are one conductor from end to end: at each end every shield pin joins it
    const ends = [a, b].map(at => {
      const [d, id] = addSplice(next, at)
      next = { ...d, splices: d.splices.map(s => (s.id === id ? { ...s, shield: true, label: 'shield' } : s)) }
      for (const i of mode.shield!) join(`${at}.${i}`, id, { signal: 'GND' })
      return id
    })
    join(ends[0], ends[1], { signal: 'GND' })
  }
  return [next, added, old.length]
}

/** The wires that go with this one as a differential pair (the other cores of its cable, if the cable is marked a pair). */
export function pairMates(doc: Doc, id: string): Wire[] {
  const w = doc.wires.find(x => x.id === id), cable = w?.cable && doc.cables?.find(c => c.id === w.cable && c.pair)
  return cable ? doc.wires.filter(x => x.cable === cable.id && x.id !== id) : []
}
/** Mark two wires as a differential pair (a cable of their own), or with no `mate` take a wire out of its pair. */
export function setPair(doc: Doc, id: string, mate?: string): Doc {
  const old = doc.wires.find(w => w.id === id)?.cable, wasPair = !!doc.cables?.find(c => c.id === old && c.pair)
  let wires = doc.wires.map(w => (wasPair && w.cable === old ? { ...w, cable: undefined } : w))   // a pair of one is no pair
  let cables = (doc.cables ?? []).filter(c => !(wasPair && c.id === old))
  if (mate && mate !== id) {
    const cable = nextId('C', cables.map(c => c.id))
    const twin = wires.find(w => w.id === mate)?.cable, twinPair = cables.find(c => c.id === twin && c.pair)
    if (twinPair) { wires = wires.map(w => (w.cable === twin ? { ...w, cable: undefined } : w)); cables = cables.filter(c => c !== twinPair) }
    wires = wires.map(w => (w.id === id || w.id === mate ? { ...w, cable } : w))
    cables = [...cables, { id: cable, type: 'differential pair', pair: true }]
  }
  return { ...doc, wires, cables: cables.filter(c => wires.some(w => w.cable === c.id) || Object.keys(c).length > 1) }
}

export function addNode(doc: Doc, pos: Pos): [Doc, string] {
  const id = nextId('B', placeIds(doc))
  return [{ ...doc, topology: { ...doc.topology, nodes: [...doc.topology.nodes, { id, pos }] } }, id]
}

export function addSegment(doc: Doc, a: string, b: string): [Doc, string] {
  const id = nextId('S', doc.topology.segments.map(s => s.id))
  const seg: Segment = { id, between: [a, b], length_mm: null }
  // a connector's first run decides which way its wires leave, unless that was already chosen
  const connectors = doc.connectors.map(c =>
    !undecided(doc, c) || (c.id !== a && c.id !== b) ? c : { ...c, exit: facing(doc, c.id, c.id === a ? b : a) })
  return [{ ...doc, connectors, topology: { ...doc.topology, segments: [...doc.topology.segments, seg] } }, id]
}

export function addSplice(doc: Doc, at: string): [Doc, string] {
  const id = nextId('SP', placeIds(doc))
  return [{ ...doc, splices: [...doc.splices, { id, at }] }, id]
}

export function addWire(doc: Doc, from: string, to: string): [Doc, string] {
  const id = nextId('W', doc.wires.map(w => w.id))
  // a new wire continues whatever net it joins: inherit signal/colour/gauge from a wire already there
  const peer = doc.wires.find(w => [w.from, w.to].some(e => e === from || e === to))
  const wire: Wire = { id, from, to }
  // ... or, on a connector with a fixed pinout, starts with that pin's signal and colour
  const fixed = [from, to].map(end => {
    const k = doc.connectors.find(c => end.startsWith(c.id + '.'))
    const style = k && doc.styles.find(s => s.id === k.style)
    const i = k ? Number(end.slice(k.id.length + 1)) - 1 : -1
    return { signal: style?.signals?.[i], color: style?.colors?.[i] }
  })
  const signal = peer?.signal ?? fixed[0].signal ?? fixed[1].signal
  const color = peer?.color ?? fixed[0].color ?? fixed[1].color
  if (signal) wire.signal = signal
  if (color) wire.color = color
  if (peer?.awg != null) wire.awg = peer.awg
  return [{ ...doc, wires: [...doc.wires, wire] }, id]
}

/** Turn a connector a quarter turn (clockwise unless `back`), about the middle of its body. */
export function rotate(doc: Doc, id: string, back = false): Doc {
  const c = doc.connectors.find(c => c.id === id)
  if (!c) return doc
  const step = back ? 3 : 1
  const { exit: _, ...rest } = c
  const next: Connector = fixedModel(doc, c)
    ? { ...rest, rot: ((turns(doc, c) + step) % 4) * 90 }
    : { ...c, exit: ORDER[(ORDER.indexOf(exitOf(doc, c)) + step) % 4] }
  const was = bodyOf(doc, c), now = bodyOf(doc, next), [x, y] = c.pos ?? [0, 0]
  next.pos = [Math.round(x + (was.w - now.w) / 2), Math.round(y + (was.h - now.h) / 2)]
  return { ...doc, connectors: doc.connectors.map(k => (k.id === id ? next : k)) }
}

export function move(doc: Doc, id: string, pos: Pos): Doc {
  return {
    ...doc,
    connectors: doc.connectors.map(c => (c.id === id ? { ...c, pos } : c)),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => (n.id === id ? { ...n, pos } : n)) },
  }
}

/** Move several connectors and branch nodes together by the same amount. */
export function moveBy(doc: Doc, ids: string[], dx: number, dy: number): Doc {
  const set = new Set(ids)
  const shift = <T extends { id: string; pos?: Pos }>(x: T): T =>
    set.has(x.id) ? { ...x, pos: [Math.round((x.pos?.[0] ?? 0) + dx), Math.round((x.pos?.[1] ?? 0) + dy)] } : x
  return { ...doc, connectors: doc.connectors.map(shift), topology: { ...doc.topology, nodes: doc.topology.nodes.map(shift) } }
}

/** Copy connectors and branch nodes, with the segments that run between two of them, shifted by
 *  (dx, dy). Wires are not copied: they belong to the pins they were drawn between. Returns the new
 *  document and the ids of the copies. */
export function duplicate(doc: Doc, ids: string[], dx = 40, dy = 40): [Doc, string[]] {
  let next = doc
  const twin = new Map<string, string>()
  for (const id of ids) {
    const c = doc.connectors.find(x => x.id === id), n = doc.topology.nodes.find(x => x.id === id)
    const pos: Pos = [((c ?? n)?.pos?.[0] ?? 0) + dx, ((c ?? n)?.pos?.[1] ?? 0) + dy]
    if (c) {
      const nid = nextId('J', placeIds(next))
      next = { ...next, connectors: [...next.connectors, { ...c, id: nid, pos }] }
      twin.set(id, nid)
    } else if (n) {
      const [d, nid] = addNode(next, pos)
      next = d
      twin.set(id, nid)
    }
  }
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    if (!twin.has(a) || !twin.has(b)) continue
    const sid = nextId('S', next.topology.segments.map(x => x.id))
    next = { ...next, topology: { ...next.topology, segments: [...next.topology.segments, { ...s, id: sid, between: [twin.get(a)!, twin.get(b)!] }] } }
  }
  return [next, [...twin.values()]]
}

export type Align = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down'

/** Line up connectors and branch nodes by their middles ('left' ... 'bottom'), or space them evenly
 *  between the outermost two ('across', 'down'). */
export function align(doc: Doc, ids: string[], how: Align): Doc {
  const at = ids.map(id => ({ id, c: center(doc, id) })).filter((x): x is { id: string; c: Pos } => !!x.c)
  if (at.length < 2) return doc
  const axis = how === 'left' || how === 'center' || how === 'right' || how === 'across' ? 0 : 1
  const vals = at.map(x => x.c[axis]), lo = Math.min(...vals), hi = Math.max(...vals)
  let next = doc
  const sorted = [...at].sort((a, b) => a.c[axis] - b.c[axis])
  sorted.forEach((x, i) => {
    const target = how === 'left' || how === 'top' ? lo : how === 'right' || how === 'bottom' ? hi
      : how === 'center' || how === 'middle' ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (sorted.length - 1)
    const d = target - x.c[axis]
    next = moveBy(next, [x.id], axis === 0 ? d : 0, axis === 1 ? d : 0)
  })
  return next
}

/** Delete several connectors and branch nodes, with everything that hangs on them. */
export const removeMany = (doc: Doc, ids: string[]): Doc =>
  ids.reduce((d, id) => (d.connectors.some(c => c.id === id) ? remove(d, { kind: 'connector', id })
    : d.topology.nodes.some(n => n.id === id) ? remove(d, { kind: 'node', id }) : d), doc)

type Patch<T> = Partial<T> & Record<string, unknown>
const patchIn = <T extends { id: string }>(list: T[], id: string, p: Patch<T>): T[] =>
  list.map(x => {
    if (x.id !== id) return x
    const next: Record<string, unknown> = { ...x, ...p }
    for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') delete next[k]   // blank clears
    return next as T
  })

export const patchConnector = (d: Doc, id: string, p: Patch<Connector>): Doc => ({ ...d, connectors: patchIn(d.connectors, id, p) })
export const patchSplice = (d: Doc, id: string, p: Patch<Splice>): Doc => ({ ...d, splices: patchIn(d.splices, id, p) })
export const patchWire = (d: Doc, id: string, p: Patch<Wire>): Doc => ({ ...d, wires: patchIn(d.wires, id, p) })
export const patchSegment = (d: Doc, id: string, p: Patch<Segment>): Doc =>
  ({ ...d, topology: { ...d.topology, segments: d.topology.segments.map(s => {
    if (s.id !== id) return s
    const next: Record<string, unknown> = { ...s, ...p }
    if (p.covering === '' || ('covering' in p && p.covering === undefined)) delete next.covering
    return next as Segment
  }) } })

/** Set (or, with every field blank, drop) the description of a cable. */
export function patchCable(d: Doc, id: string, p: Partial<Cable>): Doc {
  const cur = d.cables?.find(c => c.id === id) ?? { id }
  const next: Record<string, unknown> = { ...cur, ...p }
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] === false || next[k] === undefined) delete next[k]
  const rest = (d.cables ?? []).filter(c => c.id !== id)
  return { ...d, cables: Object.keys(next).length > 1 ? [...rest, next as Cable] : rest }
}

/** Delete the selected item and everything that cannot exist without it. */
export function remove(doc: Doc, sel: NonNullable<Sel>): Doc {
  switch (sel.kind) {
    case 'wire': return { ...doc, wires: doc.wires.filter(w => w.id !== sel.id) }
    case 'pin': return { ...doc, wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'segment':
      return { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.filter(s => s.id !== sel.id) } }
    case 'splice':
      return { ...doc, splices: doc.splices.filter(s => s.id !== sel.id), wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'connector':
    case 'node': {
      const gone = new Set(doc.splices.filter(s => s.at === sel.id).map(s => s.id))
      const dead = (end: string) => gone.has(end) || pinConnector(end) === sel.id
      return {
        ...doc,
        connectors: doc.connectors.filter(c => c.id !== sel.id),
        topology: {
          nodes: doc.topology.nodes.filter(n => n.id !== sel.id),
          segments: doc.topology.segments.filter(s => !s.between.includes(sel.id)),
        },
        splices: doc.splices.filter(s => !gone.has(s.id)),
        wires: doc.wires.filter(w => !dead(w.from) && !dead(w.to)),
      }
    }
  }
}

// ---- import: tolerate hand-written files -------------------------------------------------------
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[] : []

/** Turn parsed YAML into a Doc: fill in the implicit segment/wire ids and lay out anything unplaced. */
export function normalize(raw: unknown): Doc {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const topo = (r.topology && typeof r.topology === 'object' ? r.topology : {}) as Record<string, unknown>
  const doc: Doc = {
    kabelschau: 2,
    name: String(r.name ?? 'Untitled harness'),
    styles: list(r.styles) as Style[],
    connectors: list(r.connectors).map(c => ({ ...c, id: String(c.id) })) as Connector[],
    topology: {
      nodes: list(topo.nodes).map(n => ({ ...n, id: String(n.id) })) as TNode[],
      // ids default by position, exactly as the Python model numbers them
      segments: list(topo.segments).map((s, i) => ({ ...s, id: String(s.id ?? `S${i + 1}`) })) as Segment[],
    },
    splices: list(r.splices).map(s => ({ ...s, id: String(s.id), at: String(s.at) })) as Splice[],
    wires: list(r.wires).map((w, i) => ({ ...w, id: String(w.id ?? `W${i + 1}`), from: String(w.from), to: String(w.to) })) as Wire[],
    ...(list(r.cables).length ? { cables: list(r.cables).map(c => ({ ...c, id: String(c.id) })) as Cable[] } : {}),
    ...(r.allowance && typeof r.allowance === 'object' ? { allowance: r.allowance as Doc['allowance'] } : {}),
  }
  const placed = [...doc.connectors, ...doc.topology.nodes].every(x => Array.isArray(x.pos) && x.pos.length === 2)
  if (!placed) return autoLayout(doc)
  // files from before connectors had an exit direction: turn each towards its first run
  const next = (id: string) => doc.topology.segments.find(s => s.between.includes(id))?.between.find(x => x !== id)
  return { ...doc, connectors: doc.connectors.map(c => (!undecided(doc, c) || !next(c.id) ? c : { ...c, exit: facing(doc, c.id, next(c.id)!) })) }
}

/** A plain left-to-right layout: each tree's first connector on the left, branches to the right,
 *  every connector turned so its wires leave towards the rest of the harness. */
export function autoLayout(doc: Doc): Doc {
  const DX = 380, DY = 330
  const adj = new Map<string, string[]>()
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    adj.set(a, [...(adj.get(a) ?? []), b])
    adj.set(b, [...(adj.get(b) ?? []), a])
  }
  const at = new Map<string, Pos>(), depth = new Map<string, number>()
  let row = 0
  const place = (id: string, d: number, from: string | null): number => {
    at.set(id, [0, 0])                                  // mark visited before recursing
    depth.set(id, d)
    const kids = (adj.get(id) ?? []).filter(k => k !== from && !at.has(k))
    const ys = kids.map(k => place(k, d + 1, id))
    const y = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++ * DY
    at.set(id, [d * DX, y])
    return y
  }
  for (const id of [...doc.connectors, ...doc.topology.nodes].map(x => x.id)) if (!at.has(id)) place(id, 0, null)
  return {
    ...doc,
    connectors: doc.connectors.map(c => {
      const [x, y] = at.get(c.id)!
      const next = (adj.get(c.id) ?? [])[0]
      const turned = undecided(doc, c) ? { ...c, exit: (next && depth.get(next)! < depth.get(c.id)! ? 'left' : 'right') as Exit } : c
      const { w, h } = bodyOf(doc, turned)
      return { ...turned, pos: [Math.round(x - w / 2), Math.round(y - h / 2)] as Pos }
    }),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => ({ ...n, pos: at.get(n.id)! })) },
  }
}

// ---- wire colours (DIN/IEC two-letter codes, as the Python renderer reads them) ----------------
export const WIRE_COLORS: Record<string, string> = {
  BK: '#000000', WH: '#ffffff', GY: '#999999', PK: '#ff66cc', RD: '#ff0000', OG: '#ff8000',
  YE: '#ffff00', GN: '#00c000', TQ: '#00ffff', BU: '#0066ff', VT: '#8000ff', BN: '#895956',
}
export const wireCss = (color?: string): string =>
  !color ? '#b8c2c9' : color.startsWith('#') ? color.split(':')[0] : WIRE_COLORS[color.slice(0, 2).toUpperCase()] ?? '#b8c2c9'

// Canvas paths describe the shape of a physical run, independently of its specified cut length.
//
// One rule holds for every line laid here: a wire is never bent tighter than BEND. A run is as wide
// as its wires lie side by side, so its centre line is never bent tighter than BEND plus half that
// width, and the wire on the inside of a turn keeps BEND. This is not left to each kind of run to
// arrange. Every stretch of line, whether a plain run, a way round a housing, a leg of a fold or a
// wire passing from one run to the next at a node, is laid by the same two steps:
//
//   1. its two ends are poses: a place and the heading the line has there (out of a connector along
//      its exit, into a fold along the fold's heading, through a node along the node's axis);
//   2. between two poses the line is straights and arcs of at least the radius, and nothing else.
//
// Step 2 always has an answer, whatever the poses, so the rule cannot be broken by an awkward
// layout. Staying clear of the housings comes second: where there is no room for both, the line
// keeps its radius and the canvas marks the run as passing through a housing.
import type { Curve, Pos } from './doc'

export type Bounds = readonly [number, number, number, number]
export const LANE = 3.6
/** The tightest radius a single wire is bent to, anywhere on the canvas. */
export const BEND = 14
/** The tightest radius for the centre line of a bundle `half` wide on each side. */
export const bendRadius = (half: number) => BEND + Math.max(0, half)
/** A place on a line and the heading the line has there. */
export type Pose = { at: Pos; dir: Pos }
const step = (a: Pos, v: Pos, d: number): Pos => [a[0] + v[0] * d, a[1] + v[1] * d]
const distance = (a: Pos, b: Pos) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (a: Pos, b: Pos): Pos => {
  const d = distance(a, b) || 1
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
}
const dot = (a: Pos, b: Pos) => a[0] * b[0] + a[1] * b[1]
export const inside = ([x, y]: Pos, [l, t, r, b]: Bounds) => x > l && x < r && y > t && y < b
const padded = ([l, t, r, b]: Bounds, margin: number): Bounds => [l - margin, t - margin, r + margin, b + margin]

// For connectors almost touching, reserve room for both fans instead of extending each
// throat through the opposite body. Keep the port on the connector's own exit axis.
export function port(rim: Pos, dir: Pos, reach: number, boxes: readonly Bounds[]): Pos {
  const axis = dir[0] ? 0 : 1, across = 1 - axis
  for (const box of boxes) {
    if (rim[across] < box[across] || rim[across] > box[across + 2]) continue
    const gap = (box[dir[axis] > 0 ? axis : axis + 2] - rim[axis]) * dir[axis]
    if (gap > 0) reach = Math.min(reach, gap * 0.38)
  }
  return step(rim, dir, reach)
}

/** Does the straight line from `p` to `q` pass through the inside of `box`? */
export function crosses(p: Pos, q: Pos, [l, t, r, b]: Bounds): boolean {
  let from = 0, to = 1
  for (const [at, d, lo, hi] of [[p[0], q[0] - p[0], l, r], [p[1], q[1] - p[1], t, b]]) {
    if (Math.abs(d) < 1e-9) { if (at <= lo || at >= hi) return false; continue }
    const u = (lo - at) / d, v = (hi - at) / d
    from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v))
  }
  return to - from > 1e-6
}


const TAU = Math.PI * 2
/** An angle in [0, 2 pi). A hair short of a full turn is no turn. */
const turnOf = (x: number) => { const m = ((x % TAU) + TAU) % TAU; return m > TAU - 1e-9 ? 0 : m }
const angleOf = (v: Pos) => Math.atan2(v[1], v[0])
const between = (u: Pos, v: Pos) => Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], dot(u, v)))

/** A line from one pose to another, bent no tighter than its radius. */
export type Way = { pts: Pos[]; length: number; turn: number; word: string }

/** Every shortest line from pose `a` to pose `b` that is made of arcs of radius `r` and at most one
 *  straight: an arc, a straight and an arc (the arcs turning the same way or opposite ways), or
 *  three arcs. The shortest comes first. There is always at least one, whatever the two poses.
 *  These are Dubins' paths; `turn` is how far the line turns in all, in radians. */
export function dubins(a: Pose, b: Pose, r: number): Way[] {
  const dx = b.at[0] - a.at[0], dy = b.at[1] - a.at[1], d = Math.hypot(dx, dy) / r
  const base = Math.atan2(dy, dx), h0 = angleOf(a.dir), h1 = angleOf(b.dir)
  const al = turnOf(h0 - base), be = turnOf(h1 - base)
  const sa = Math.sin(al), ca = Math.cos(al), sb = Math.sin(be), cb = Math.cos(be), cab = Math.cos(al - be)
  const words: [string, number[]][] = []
  let sq = 2 + d * d - 2 * cab + 2 * d * (sa - sb)
  if (sq >= 0) { const t = Math.atan2(cb - ca, d + sa - sb); words.push(['LSL', [turnOf(t - al), Math.sqrt(sq), turnOf(be - t)]]) }
  sq = 2 + d * d - 2 * cab + 2 * d * (sb - sa)
  if (sq >= 0) { const t = Math.atan2(ca - cb, d - sa + sb); words.push(['RSR', [turnOf(al - t), Math.sqrt(sq), turnOf(t - be)]]) }
  sq = -2 + d * d + 2 * cab + 2 * d * (sa + sb)
  if (sq >= 0) { const p = Math.sqrt(sq), t = Math.atan2(-ca - cb, d + sa + sb) - Math.atan2(-2, p); words.push(['LSR', [turnOf(t - al), p, turnOf(t - be)]]) }
  sq = -2 + d * d + 2 * cab - 2 * d * (sa + sb)
  if (sq >= 0) { const p = Math.sqrt(sq), t = Math.atan2(ca + cb, d - sa - sb) - Math.atan2(2, p); words.push(['RSL', [turnOf(al - t), p, turnOf(be - t)]]) }
  let mid = (6 - d * d + 2 * cab + 2 * d * (sa - sb)) / 8
  if (Math.abs(mid) <= 1) { const p = turnOf(TAU - Math.acos(mid)), t = turnOf(al - Math.atan2(ca - cb, d - sa + sb) + p / 2); words.push(['RLR', [t, p, turnOf(al - be - t + p)]]) }
  mid = (6 - d * d + 2 * cab + 2 * d * (sb - sa)) / 8
  if (Math.abs(mid) <= 1) { const p = turnOf(TAU - Math.acos(mid)), t = turnOf(-al - Math.atan2(ca - cb, d + sa - sb) + p / 2); words.push(['LRL', [t, p, turnOf(be - al - t + p)]]) }
  const ways: Way[] = []
  for (const [word, parts] of words) {
    // Walk it. A word is kept only if the walk ends on the far pose, so nothing rests on the
    // formulas above alone.
    let x = a.at[0], y = a.at[1], h = h0, turn = 0, length = 0
    const pts: Pos[] = [[x, y]]
    parts.forEach((len, i) => {
      if (!(len > 1e-9)) return
      length += len * r
      if (word[i] === 'S') {
        x += Math.cos(h) * len * r; y += Math.sin(h) * len * r
        pts.push([x, y])
        return
      }
      const way = word[i] === 'L' ? 1 : -1, cx = x - way * Math.sin(h) * r, cy = y + way * Math.cos(h) * r
      const n = Math.max(1, Math.ceil(len * r / 4), Math.ceil(len / 0.2))
      for (let k = 1; k <= n; k++) {
        const g = h + way * len * k / n
        pts.push([cx + way * Math.sin(g) * r, cy - way * Math.cos(g) * r])
      }
      ;[x, y] = pts[pts.length - 1]
      h += way * len; turn += len
    })
    const slack = 1e-6 * r * (1 + d)
    if (Math.hypot(x - b.at[0], y - b.at[1]) > slack || Math.abs(Math.sin((h - h1) / 2)) > 1e-6) continue
    pts[pts.length - 1] = [b.at[0], b.at[1]]
    ways.push({ pts, length, turn, word })
  }
  return ways.sort((u, v) => u.length - v.length)
}

/** The tightest radius a line through these points is bent to: the smallest circle through three
 *  points in a row. Nought where it doubles straight back on itself. */
export function tightest(pts: Pos[]): number {
  let least = Infinity
  for (let i = 1; i < pts.length - 1; i++) {
    const p = pts[i - 1], q = pts[i], s = pts[i + 1]
    const pq = distance(p, q), qs = distance(q, s), ps = distance(p, s)
    if (pq < 1e-6 || qs < 1e-6) continue
    const twice = Math.abs((q[0] - p[0]) * (s[1] - p[1]) - (q[1] - p[1]) * (s[0] - p[0]))
    if (twice < 1e-9 * pq * qs) { if (ps < Math.max(pq, qs)) least = 0; continue }
    least = Math.min(least, pq * qs * ps / (2 * twice))
  }
  return least
}

const cubicAt = (c: Curve, t: number): Pos => {
  const u = 1 - t, k0 = u * u * u, k1 = 3 * u * u * t, k2 = 3 * u * t * t, k3 = t * t * t
  return [k0 * c[0][0] + k1 * c[1][0] + k2 * c[2][0] + k3 * c[3][0], k0 * c[0][1] + k1 * c[1][1] + k2 * c[2][1] + k3 * c[3][1]]
}

/** The shortest way from `start` to `end` that passes through none of the `boxes`: straight from
 *  one box's corner to the next, as a string pulled taut between the two would lie. Every point it
 *  turns at is a corner it is wrapped round. Null if an end is inside a box or shut in. */
export function around(start: Pos, end: Pos, boxes: readonly Bounds[]): Pos[] | null {
  const free = (p: Pos) => !boxes.some(box => inside(p, box))
  if (!free(start) || !free(end)) return null
  const nodes = [start, end, ...boxes.flatMap(([l, t, r, b]): Pos[] => [[l, t], [r, t], [r, b], [l, b]]).filter(free)]
  const cost = nodes.map((_, i) => (i ? Infinity : 0)), prev = nodes.map(() => -1), done = nodes.map(() => false)
  for (;;) {
    let i = -1
    for (let k = 0; k < nodes.length; k++) if (!done[k] && cost[k] < Infinity && (i < 0 || cost[k] < cost[i])) i = k
    if (i < 0) return null
    if (i === 1) break
    done[i] = true
    for (let k = 1; k < nodes.length; k++) {
      if (done[k]) continue
      const c = cost[i] + distance(nodes[i], nodes[k])
      if (c < cost[k] && !boxes.some(box => crosses(nodes[i], nodes[k], box))) { cost[k] = c; prev[k] = i }
    }
  }
  const path: Pos[] = []
  for (let i = 1; i >= 0; i = prev[i]) path.push(nodes[i])
  return path.reverse()
}

/** A line through these poses in turn, each stretch the shortest its radius allows. */
function through(poses: Pose[], r: number): Pos[] {
  const out: Pos[] = [poses[0].at]
  for (let i = 1; i < poses.length; i++) out.push(...(dubins(poses[i - 1], poses[i], r)[0]?.pts.slice(1) ?? [poses[i].at]))
  return out
}

/** How far a line runs straight out of a pose before it may start to turn. */
const STUB = 8

/** One stretch of line from pose `a` to pose `b`, for a bundle `half` wide on each side.
 *  In order of preference: an easy curve where one fits, the gentlest arcs that stay clear of the
 *  housings, a way round them, and at last the shortest line whatever is in the way. Each of them
 *  starts along `a.dir`, ends along `b.dir` and keeps the bundle's radius. */
function link(a: Pose, b: Pose, obstacles: readonly Bounds[], half: number, least = 0): Pos[] {
  const start = a.at, end = b.at, span = distance(start, end)
  if (span < 0.01) return [start, end]
  const r = Math.max(bendRadius(half), least)
  // Keep the search local. If a way round leaves this window, repeat with every obstacle.
  const margin = 180 + 2 * r
  const l = Math.min(start[0], end[0]) - margin, right = Math.max(start[0], end[0]) + margin
  const t = Math.min(start[1], end[1]) - margin, bottom = Math.max(start[1], end[1]) + margin
  const nearby = obstacles.filter(box => box[0] < right && box[2] > l && box[1] < bottom && box[3] > t)
  // The same ends with the same housings about them give the same line, and one edit moves few of them.
  // (A heading of -0 turns the other way than one of 0, which text would not tell apart.)
  const key = [half, least, ...a.at, ...a.dir, ...b.at, ...b.dir, ...nearby.flat()].map(v => Object.is(v, -0) ? '-0' : v).join()
  const known = links.get(key)
  if (known) return known
  let local = true
  const keep = (line: Pos[]) => {
    if (links.size > 4000) links.clear()
    if (local) links.set(key, line)
    return line
  }
  // A wide bundle must still leave its own port. Limit inflation locally at either end.
  const inflate = (box: Bounds, gap: number) => {
    const room = ([x, y]: Pos) => Math.max(box[0] - x, x - box[2], box[1] - y, y - box[3])
    return padded(box, Math.min(gap, Math.max(1, Math.min(room(start), room(end)) - 1)))
  }
  const clear = (pts: Pos[], boxes: readonly Bounds[]) => !pts.some((p, i) => boxes.some(box => inside(p, box) || (i > 0 && crosses(pts[i - 1], p, box))))
  const safe = nearby.map(box => inflate(box, 8 + half))

  // An easy curve, as a cable lies when nothing asks more of it.
  const k = Math.max(20, Math.min(170, span * 0.42)), forward = unit(start, end)
  const curve: Curve = [start, step(start, a.dir, k), step(end, b.dir, -k), end]
  // sampled closely enough that no later resampling has to split a chord of it: every point of a
  // curve stays on the curve, and how tightly the line is bent can be read off its points
  const fine = Math.min(400, Math.max(40, Math.ceil(3 * Math.max(k, distance(curve[1], curve[2])) / 5)))
  const easy = Array.from({ length: fine + 1 }, (_, i) => cubicAt(curve, i / fine))
  if (easy.every((p, i) => !i || dot(unit(easy[i - 1], p), forward) >= -0.02) && tightest(easy) >= r && clear(easy, safe)) return keep(easy)

  // Arcs and a straight. Of the shortest ways that stay clear, the one with the widest arcs that
  // does not turn much further for it.
  const stub = Math.min(STUB, span / 5)
  const from: Pose = { at: step(start, a.dir, stub), dir: a.dir }, to: Pose = { at: step(end, b.dir, -stub), dir: b.dir }
  const whole = (pts: Pos[]) => resample([start, ...pts, end])
  const ways = dubins(from, to, r)
  const direct = ways.find(w => w.length <= ways[0].length * 1.6 + 40 && clear(whole(w.pts), safe))
  if (direct) {
    for (const wider of [3, 2.2, 1.6, 1.25]) {
      const w = dubins(from, to, r * wider).find(w => w.word === direct.word)
      if (!w || w.turn > direct.turn + 0.8) continue
      const pts = whole(w.pts)
      if (clear(pts, safe)) return keep(pts)
    }
    return keep(whole(direct.pts))
  }

  // A way round. A string pulled taut from a little way out of one end to a little way out of the
  // other says which corners to turn at; those become poses, heading as the string does half way
  // round each, and the line between them is arcs and straights again, bulging away from the
  // housing it is wrapped round. Keep the outside of the bundle clear, then relax the spacing for
  // narrow channels.
  const lead = Math.max(32, r + 20)
  for (const gap of [18 + half, 8, 1]) {
    let boxes = nearby.map(box => inflate(box, gap)), held = nearby.map(box => inflate(box, Math.min(gap, half + 3)))
    const out = (at: Pos, dir: Pos, way: number): Pos => {
      for (const reach of [lead, lead / 2]) {
        const p = step(at, dir, way * reach)
        if (clear([at, p], boxes)) return p
      }
      return at
    }
    const first = out(start, a.dir, 1), last = out(end, b.dir, -1)
    let string = around(first, last, boxes)
    if (string && nearby.length !== obstacles.length && string.some(([x, y]) => x < l + gap || x > right - gap || y < t + gap || y > bottom - gap)) {
      local = false
      boxes = obstacles.map(box => inflate(box, gap)); held = obstacles.map(box => inflate(box, Math.min(gap, half + 3)))
      string = around(first, last, boxes)
    }
    if (!string) continue
    const corners = string.slice(1, -1)
    const laid = [[from.at, ...corners, to.at], [from.at, first, ...corners, last, to.at]].map(line => whole(through([
      from,
      ...line.slice(1, -1).map((at, i): Pose => {
        if (at === first) return { at, dir: a.dir }
        if (at === last) return { at, dir: b.dir }
        const u = unit(line[i], at), v = unit(at, line[i + 2]), sum: Pos = [u[0] + v[0], u[1] + v[1]]
        return { at, dir: Math.hypot(sum[0], sum[1]) > 0.05 ? unit([0, 0], sum) : v }
      }),
      to,
    ], r))).filter(pts => clear(pts, held))
    if (laid.length) return keep(laid.sort((u, v) => distances(u)[u.length - 1] - distances(v)[v.length - 1])[0])
  }
  // No room to go round with this radius. The radius is kept; the canvas marks the run.
  return keep(ways.length ? whole(ways[0].pts) : [start, end])
}
const links = new Map<string, Pos[]>()

/** A line through `poses` in turn: it has each pose's heading where it passes it, is bent no tighter
 *  than a bundle `half` wide on each side may be, and stays out of the `obstacles` where it can. */
/** `least` asks for a centre line bent no tighter than that, where the bundle's own radius is less:
 *  a drawing at full size has the bundle's least bend radius in its own units. */
export function route(poses: Pose[], obstacles: readonly Bounds[] = [], half = 0, least = 0): Pos[] {
  if (poses.length === 2) return link(poses[0], poses[1], obstacles, half, least)
  const out: Pos[] = []
  for (let i = 1; i < poses.length; i++) {
    const leg = link(poses[i - 1], poses[i], obstacles, half, least)
    out.push(...(i > 1 ? leg.slice(1) : leg))
  }
  return out
}

/** Equal arc-length spacing along long straights gives lane changes room to happen. A stretch
 *  shorter than the spacing is left as it is, so the points of a curve are not moved off it. */
export function resample(points: Pos[]): Pos[] {
  const known = evened.get(points)
  if (known) return known
  const spacing = 7, pts = [points[0]]
  for (const p of points.slice(1)) {
    const prev = pts[pts.length - 1], len = distance(prev, p)
    if (len < 0.001) continue
    const steps = Math.min(256, Math.ceil(len / spacing)), v = unit(prev, p)
    for (let i = 1; i < steps; i++) pts.push(step(prev, v, len * i / steps))
    pts.push(p)
  }
  const out = pts.length > 1 ? pts : [points[0], points[points.length - 1]]
  evened.set(points, out)
  return out
}
const evened = new WeakMap<Pos[], Pos[]>()

export function distances(pts: Pos[]): number[] {
  const lengths = [0]
  for (let i = 1; i < pts.length; i++) lengths.push(lengths[i - 1] + distance(pts[i - 1], pts[i]))
  return lengths
}

/** The wire changes lanes in a short section of the run. Even a total reversal
 *  stays on the routed centre line, without forcing a crease through a housing. */
export function offsetPath(pts: Pos[], lengths: number[], offset: number, to = offset): Pos[] {
  const total = lengths[lengths.length - 1], half = Math.max(1, Math.min(38, total * 0.22))
  const out: Pos[] = []
  for (let i = 0; i < pts.length; i++) {
    const prev = pts[Math.max(0, i - 1)], next = pts[Math.min(pts.length - 1, i + 1)]
    const t = unit(prev, next)
    const s = Math.min(1, Math.max(0, (lengths[i] - total * 0.32 + half) / (2 * half)))
    const off = offset + (to - offset) * s * s * (3 - 2 * s)
    const p = step(pts[i], [-t[1], t[0]], off)
    // Drop backwards samples on the inside of a turn tighter than the lane offset.
    const last = out[out.length - 1]
    if (last && i < pts.length - 1 && dot(unit(last, p), t) <= 0) continue
    out.push(p)
  }
  return out
}


/** A wire's stretch along one run, in the wire's own direction of travel: its points, the lane it
 *  lies in at each end (to the left of travel is positive) and half the width of the run (at its end, if
 *  it lies on several). */
export type Stretch = { pts: Pos[]; off: number; offEnd?: number; half?: number; halfEnd?: number }

/** The place a distance `s` along a line, and the line's heading there. */
function poseAt(pts: Pos[], lengths: number[], s: number): Pose {
  let i = 1
  while (i < pts.length - 1 && lengths[i] < s) i++
  const span = lengths[i] - lengths[i - 1] || 1, f = Math.min(1, Math.max(0, (s - lengths[i - 1]) / span))
  return { at: [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * f, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * f], dir: unit(pts[i - 1], pts[i]) }
}

/** Join the stretches of a wire that lie on consecutive runs into one line. A wire cannot fold at a
 *  point. Where it changes run it leaves the first a little before the node and joins the second a
 *  little after it, on arcs no tighter than BEND; the wires of a bundle turning together nest, the
 *  one on the inside of the turn at BEND and the others outside it. Where it has to turn back
 *  towards where it came from it does what a real wire does: it carries straight on through the
 *  node, comes round, and returns through the node to leave along the next run. */
export function joinRuns(parts: Stretch[]): Pos[] {
  const lens = parts.map(p => distances(p.pts))
  const taken = parts.map(() => [0, 0])                       // how much of each stretch its joins use, at its start and its end
  const joins: Pos[][] = []
  for (let i = 0; i + 1 < parts.length; i++) {
    const A = parts[i].pts, B = parts[i + 1].pts, la = lens[i], lb = lens[i + 1]
    const La = la[la.length - 1], Lb = lb[lb.length - 1]
    joins.push([])
    if (A.length < 2 || B.length < 2 || La < 1e-6 || Lb < 1e-6) continue
    const pa = poseAt(A, la, La), pb = poseAt(B, lb, 0)
    const cross = pa.dir[0] * pb.dir[1] - pa.dir[1] * pb.dir[0], bend = between(pa.dir, pb.dir)
    if (bend < 0.03 && distance(pa.at, pb.at) < 0.5) continue          // straight on
    // the wire's lane, measured from the inside of the turn
    const half = Math.max(parts[i].halfEnd ?? parts[i].half ?? 0, parts[i + 1].half ?? 0)
    const lane = ((parts[i].offEnd ?? parts[i].off) + parts[i + 1].off) / 2 * (cross >= 0 ? 1 : -1)
    const r = BEND + Math.min(2 * half, Math.max(0, half - lane))
    let made: { pts: Pos[]; sa: number; sb: number } | null = null
    for (const extra of [0.5, 1.6]) {
      for (const reach of [1, 1.5, 2.2, 3.2]) {
        const sa = Math.min(reach * r, La * 0.45), sb = Math.min(reach * r, Lb * 0.45)
        const a = poseAt(A, la, La - sa), b = poseAt(B, lb, sb), way = dubins(a, b, r)[0]
        if (way && way.turn <= between(a.dir, b.dir) + extra) { made = { pts: way.pts, sa, sb }; break }
      }
      if (made) break
    }
    if (!made) {
      const over = 2 * r, way = dubins({ at: step(pa.at, pa.dir, over), dir: pa.dir }, { at: step(pb.at, pb.dir, -over), dir: pb.dir }, r)[0]
      made = { pts: way ? [pa.at, ...way.pts, pb.at] : [pa.at, pb.at], sa: 0, sb: 0 }
    }
    taken[i][1] = made.sa; taken[i + 1][0] = made.sb
    joins[i] = made.pts
  }
  const out: Pos[] = []
  const add = (p: Pos) => { const last = out[out.length - 1]; if (!last || distance(last, p) > 1e-6) out.push(p) }
  parts.forEach((part, i) => {
    const lengths = lens[i], total = lengths[lengths.length - 1] ?? 0, from = taken[i][0], to = total - taken[i][1]
    if (part.pts.length < 2 || total < 1e-6) part.pts.forEach(add)
    else {
      if (from > 0) add(poseAt(part.pts, lengths, from).at)
      part.pts.forEach((p, k) => { if (lengths[k] >= from && lengths[k] <= to) add(p) })
      if (to < total) add(poseAt(part.pts, lengths, to).at)
    }
    for (const p of joins[i] ?? []) add(p)
  })
  return out
}

/** Does any part of a bundle `half` wide on each side of `pts` lie inside a housing? Checks the
 *  centre line and both outer lanes, and each lane between its samples, so a thin part cannot slip
 *  between two of them. A box an end of the run sits in is the part it comes out of. */
export function sleeveHits(pts: Pos[], half: number, boxes: readonly Bounds[]): boolean {
  if (pts.length < 2) return false
  // most housings are nowhere near the run: only those its outermost lane can reach are looked at closely
  const [l, t, r, b] = padded(extent(pts), half)
  const others = boxes.filter(o => o[0] < r && o[2] > l && o[1] < b && o[3] > t && !inside(pts[0], o) && !inside(pts[pts.length - 1], o))
  if (!others.length) return false
  const lengths = distances(pts)
  for (const off of half > 0.5 ? [0, half, -half] : [0]) {
    const lane = off ? offsetPath(pts, lengths, off) : pts
    for (let i = 0; i < lane.length; i++) for (const box of others) {
      if (inside(lane[i], box) || (i && crosses(lane[i - 1], lane[i], box))) return true
    }
  }
  return false
}

/** Whether two boxes are clear of each other. */
const apart = (a: Bounds, b: Bounds) => a[2] < b[0] || b[2] < a[0] || a[3] < b[1] || b[3] < a[1]

/** The smallest box round some points. */
function extent(pts: Pos[]): Bounds {
  const e: [...Bounds] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, y] of pts) { e[0] = Math.min(e[0], x); e[1] = Math.min(e[1], y); e[2] = Math.max(e[2], x); e[3] = Math.max(e[3], y) }
  return e
}

// ---- one run lying over another ---------------------------------------------------------------
/** Where one run crosses another, or itself. `over` is the one drawn on top: of two runs the later
 *  in the list, and of one run its later part, as a cable laid down along its length would lie.
 *  `along` is how far along the upper run the crossing is; `sin` is the sine of the angle between
 *  the two there. */
export interface Crossing { over: string; under: string; at: Pos; along: number; dirOver: Pos; dirUnder: Pos; sin: number }

/** Every crossing of the given centre lines. Runs that only meet at a shared end do not cross, and
 *  neither do two that run nearly side by side (under about 17 degrees), where no top can be shown. */
export function crossings(paths: [string, Pos[]][]): Crossing[] {
  const out: Crossing[] = []
  const boxes = paths.map(([, p]) => extent(p))
  // a line that never turns back on the way from its start to its end cannot cross itself
  const onward = (p: Pos[]) => { const to = unit(p[0], p[p.length - 1]); return p.every((q, i) => !i || dot([q[0] - p[i - 1][0], q[1] - p[i - 1][1]], to) > 0) }
  const lens = paths.map(([, p]) => distances(p))
  const PIECE = 16, pieces = paths.map(([, p]) => Array.from({ length: Math.ceil(p.length / PIECE) }, (_, i) => extent(p.slice(i * PIECE, (i + 1) * PIECE + 1))))
  const far = (p: Pos, q: Pos, [l, t, r, b]: Bounds) => (p[0] < l && q[0] < l) || (p[0] > r && q[0] > r) || (p[1] < t && q[1] < t) || (p[1] > b && q[1] > b)
  for (let a = 0; a < paths.length; a++) for (let b = a; b < paths.length; b++) {
    const A = paths[a][1], B = paths[b][1], la = lens[a], lb = lens[b]
    if (A.length < 2 || B.length < 2) continue
    if (a === b ? onward(A) : apart(boxes[a], boxes[b])) continue
    for (let i = 0; i + 1 < A.length; i++) for (let j = a === b ? i + 2 : far(A[i], A[i + 1], boxes[b]) ? B.length : 0; j + 1 < B.length; j++) {
      // only the pieces of one run that come near the other can cross it: the rest is passed over, a stretch at a time
      if (j % PIECE === 0 && far(A[i], A[i + 1], pieces[b][j / PIECE])) { j += PIECE - 1; continue }
      const p = A[i], r: Pos = [A[i + 1][0] - p[0], A[i + 1][1] - p[1]], q = B[j], s: Pos = [B[j + 1][0] - q[0], B[j + 1][1] - q[1]]
      const den = r[0] * s[1] - r[1] * s[0]
      if (Math.abs(den) < 1e-9) continue
      const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / den, u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / den
      if (t < 0 || t >= 1 || u < 0 || u >= 1) continue
      const sa = la[i] + (la[i + 1] - la[i]) * t, sb = lb[j] + (lb[j + 1] - lb[j]) * u
      if (a === b && sb - sa < 24) continue                       // a kink, not a loop
      const nearEnd = (len: number[], at: number) => Math.min(at, len[len.length - 1] - at) < 14
      if (a !== b && nearEnd(la, sa) && nearEnd(lb, sb)) continue   // two runs leaving one node
      const dU = unit([0, 0], r), dO = unit([0, 0], s), sin = Math.abs(dU[0] * dO[1] - dU[1] * dO[0])
      if (sin < 0.3) continue
      out.push({ over: paths[b][0], under: paths[a][0], at: [p[0] + r[0] * t, p[1] + r[1] * t], along: sb, dirOver: dO, dirUnder: dU, sin })
    }
  }
  return out
}

/** The stretch of a line from `from` to `to`, measured along it. */
export function stretch(pts: Pos[], lengths: number[], from: number, to: number): Pos[] {
  const total = lengths[lengths.length - 1], a = Math.max(0, from), b = Math.min(total, to)
  const at = (d: number): Pos => {
    const i = Math.min(pts.length - 1, Math.max(1, lengths.findIndex(x => x >= d))), span = lengths[i] - lengths[i - 1] || 1
    return step(pts[i - 1], [pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]], (d - lengths[i - 1]) / span)
  }
  return [at(a), ...pts.filter((_, i) => lengths[i] > a && lengths[i] < b), at(b)]
}

/** The parts of a wire's line that belong to the upper run at a crossing: those lying within
 *  `reach` of the upper run's stretch `band` and heading its way rather than the lower run's. */
export function upperParts(wire: Pos[], band: Pos[], reach: number, dirUnder: Pos): Pos[][] {
  const out: Pos[][] = []
  let open: Pos[] | null = null
  for (let i = 0; i + 1 < wire.length; i++) {
    const m: Pos = [(wire[i][0] + wire[i + 1][0]) / 2, (wire[i][1] + wire[i + 1][1]) / 2]
    let best = Infinity, dir: Pos = [0, 0]
    for (let k = 0; k + 1 < band.length; k++) {
      const a = band[k], dx = band[k + 1][0] - a[0], dy = band[k + 1][1] - a[1], q = dx * dx + dy * dy
      if (!q) continue
      const u = Math.max(0, Math.min(1, ((m[0] - a[0]) * dx + (m[1] - a[1]) * dy) / q))
      const d = Math.hypot(m[0] - a[0] - dx * u, m[1] - a[1] - dy * u)
      if (d < best) { best = d; dir = [dx / Math.sqrt(q), dy / Math.sqrt(q)] }
    }
    const w = unit(wire[i], wire[i + 1])
    if (best <= reach && Math.abs(dot(w, dir)) > Math.abs(dot(w, dirUnder))) {
      if (!open) out.push(open = [wire[i]])
      open.push(wire[i + 1])
    } else open = null
  }
  return out
}

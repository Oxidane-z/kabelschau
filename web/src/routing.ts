// Canvas paths describe the shape of a physical run, independently of its specified cut length.
import type { Curve, Pos } from './doc'

export type Bounds = [number, number, number, number]
export const LANE = 3.6
const step = (a: Pos, v: Pos, d: number): Pos => [a[0] + v[0] * d, a[1] + v[1] * d]
const distance = (a: Pos, b: Pos) => Math.hypot(a[0] - b[0], a[1] - b[1])
const unit = (a: Pos, b: Pos): Pos => {
  const d = distance(a, b) || 1
  return [(b[0] - a[0]) / d, (b[1] - a[1]) / d]
}
const dot = (a: Pos, b: Pos) => a[0] * b[0] + a[1] * b[1]
const dirs: Pos[] = [[1, 0], [0, 1], [-1, 0], [0, -1]]
const inside = ([x, y]: Pos, [l, t, r, b]: Bounds) => x > l && x < r && y > t && y < b
const padded = ([l, t, r, b]: Bounds, margin: number): Bounds => [l - margin, t - margin, r + margin, b + margin]

// For connectors almost touching, reserve room for both fans instead of extending each
// throat through the opposite body. Keep the port on the connector's own exit axis.
export function port(rim: Pos, dir: Pos, reach: number, boxes: Bounds[]): Pos {
  const axis = dir[0] ? 0 : 1, across = 1 - axis
  for (const box of boxes) {
    if (rim[across] < box[across] || rim[across] > box[across + 2]) continue
    const gap = (box[dir[axis] > 0 ? axis : axis + 2] - rim[axis]) * dir[axis]
    if (gap > 0) reach = Math.min(reach, gap * 0.38)
  }
  return step(rim, dir, reach)
}

/** Search a rectilinear grid through the ports and the edges of the inflated housings.
 *  Keep arrival direction in the state: a slightly longer leg can save two bends later. */
function detour(start: Pos, end: Pos, startDir: Pos | null, endDir: Pos | null, boxes: Bounds[], lead: number): Pos[] | null {
  if (boxes.some(b => inside(start, b) || inside(end, b))) return null
  const axis = (i: number) => {
    const vals = [start[i], end[i], (start[i] + end[i]) / 2, ...boxes.flatMap(b => [b[i], b[i + 2]])]
    for (const p of [start, end]) vals.push(p[i] - lead, p[i] + lead)
    return [...new Set(vals)].sort((a, b) => a - b)
  }
  const xs = axis(0), ys = axis(1)
  const direction = (v: Pos | null) => dirs.findIndex(d => v && dot(v, d) > 0.99)
  const first = direction(startDir), last = direction(endDir)
  type State = { x: number; y: number; dir: number; cost: number; score: number; prev?: State }
  const open: State[] = [], best = new Map<number, number>()
  const key = (x: number, y: number, dir: number) => (y * xs.length + x) * 5 + dir
  const push = (x: number, y: number, dir: number, cost: number, prev?: State) => {
    const k = key(x, y, dir)
    if (cost >= (best.get(k) ?? Infinity)) return
    best.set(k, cost)
    const score = cost + Math.abs(xs[x] - end[0]) + Math.abs(ys[y] - end[1])
    let lo = 0, hi = open.length
    while (lo < hi) {
      const m = (lo + hi) >> 1
      if (open[m].score > score) lo = m + 1
      else hi = m
    }
    open.splice(lo, 0, { x, y, dir, cost, score, prev })
  }
  push(xs.indexOf(start[0]), ys.indexOf(start[1]), -1, 0)
  while (open.length) {
    const p = open.pop()!
    if (best.get(key(p.x, p.y, p.dir)) !== p.cost) continue
    const here: Pos = [xs[p.x], ys[p.y]]
    if (here[0] === end[0] && here[1] === end[1]) {
      const path = [end]
      for (let q = p; q.prev; q = q.prev) {
        if (q.prev.dir !== q.dir) path.push([xs[q.prev.x], ys[q.prev.y]])
      }
      return path.reverse()
    }
    dirs.forEach(([dx, dy], dir) => {
      if (p.dir < 0 ? first >= 0 && dir !== first : (p.dir + 2) % 4 === dir) return
      const x = p.x + dx, y = p.y + dy
      if (xs[x] == null || ys[y] == null) return
      const next: Pos = [xs[x], ys[y]]
      if (next[0] === end[0] && next[1] === end[1] && last >= 0 && dir !== (last + 2) % 4) return
      // Grid edges cannot cross a box boundary between vertices.
      const mid: Pos = [(here[0] + next[0]) / 2, (here[1] + next[1]) / 2]
      if (boxes.some(b => inside(mid, b))) return
      const bend = p.dir >= 0 && p.dir !== dir
      const short = bend && ((first >= 0 && distance(here, start) < lead) || (last >= 0 && distance(here, end) < lead))
      push(x, y, dir, p.cost + distance(here, next) + (bend ? 42 : 0) + (short ? 32 : 0), p)
    })
  }
  return null
}

// Fillet each turn. The radius is limited by the shorter neighbouring leg. Circular
// arcs preserve lane spacing through a bend better than a single cubic over the run.
function roundTurns(path: Pos[], radius: number): Pos[] {
  const pts = [path[0]]
  for (let i = 1; i < path.length - 1; i++) {
    const a = path[i - 1], b = path[i], c = path[i + 1]
    const r = Math.min(radius, distance(a, b) * (i === 1 ? 0.95 : 0.49), distance(b, c) * (i === path.length - 2 ? 0.95 : 0.49))
    const u = unit(b, a), v = unit(b, c)
    const centre = step(step(b, u, r), v, r)
    for (let j = 0; j <= 10; j++) {
      const angle = j * Math.PI / 20
      pts.push(step(step(centre, v, -r * Math.cos(angle)), u, -r * Math.sin(angle)))
    }
  }
  pts.push(path[path.length - 1])
  return pts
}

/** Split sharp corners left by obstacle projection without changing either tangent.
 *  Reject cuts that would consume the space reserved for the outside lane. */
export function softenLeg(points: Pos[], boxes: Bounds[], clearance: number): Pos[] {
  let pts = points
  for (let pass = 0; pass < 6; pass++) {
    const next = [pts[0]]
    for (let i = 1; i < pts.length - 1; i++) {
      const a = pts[i - 1], b = pts[i], c = pts[i + 1]
      const u = unit(b, a), v = unit(b, c)
      if (dot(u, v) > -0.97) {
        const reach = 0.35 * Math.min(distance(a, b), distance(b, c))
        const p = step(b, u, reach), q = step(b, v, reach)
        const mid: Pos = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]
        if (reach > 0.002 && !boxes.some(box => inside(mid, padded(box, clearance)))) {
          next.push(p, q)
          continue
        }
      }
      next.push(b)
    }
    next.push(pts[pts.length - 1])
    if (next.length === pts.length) break
    pts = next
  }
  return pts
}

/** Does the straight line from `p` to `q` pass through the inside of `box`? */
function crosses(p: Pos, q: Pos, [l, t, r, b]: Bounds): boolean {
  let from = 0, to = 1
  for (const [at, d, lo, hi] of [[p[0], q[0] - p[0], l, r], [p[1], q[1] - p[1], t, b]]) {
    if (Math.abs(d) < 1e-9) { if (at <= lo || at >= hi) return false; continue }
    const u = (lo - at) / d, v = (hi - at) / d
    from = Math.max(from, Math.min(u, v)); to = Math.min(to, Math.max(u, v))
  }
  return to - from > 1e-6
}

/** A way round found on the grid, laid as a wire would lie along it. The grid's way says which
 *  side of each part the wire passes. It is then pulled taut, so it runs straight from one part's
 *  corner to the next instead of marching round in right angles, and each turn is eased as far as
 *  the room allows. `boxes` are the housings with the room the bundle needs already added, `held`
 *  the same with only the room no turn may cut into. A short stub at either end stays put, so the wire still
 *  leaves and arrives square to its ports. If it cannot be laid cleanly the squared way is kept. */
function laid(path: Pos[], boxes: Bounds[], held: Bounds[], radius: number): Pos[] {
  const squared = roundTurns(path, radius), pts = resample(path, 8), n = pts.length
  // as much of the first and last straight as it has, up to a point
  const stubOf = (a: Pos, b: Pos) => Math.min(6, Math.floor(distance(a, b) / 8))
  const head = stubOf(path[0], path[1]), tail = stubOf(path[path.length - 2], path[path.length - 1])
  if (head < 2 || tail < 2 || n < head + tail + 3) return squared
  const taut = [pts[0], pts[head]]
  for (let i = head; i < n - 1 - tail;) {
    let j = n - 1 - tail
    while (j > i + 1 && boxes.some(box => crosses(pts[i], pts[j], box))) j--
    taut.push(pts[j])
    i = j
  }
  taut.push(pts[n - 1])
  // drop points in line with their neighbours, so that every one left is a turn
  const turns = taut.filter((q, i) => !i || i === taut.length - 1 || dot(unit(taut[i - 1], q), unit(q, taut[i + 1])) < 0.9995)
  for (const reach of [radius * 2.2, radius * 1.2, radius * 0.6, 6]) {
    const out = [turns[0]]
    for (let i = 1; i < turns.length - 1; i++) {
      const a = turns[i - 1], at = turns[i], c = turns[i + 1]
      // the stubs stay straight for a little way out of the ports
      const r = Math.max(2, Math.min(reach, i === 1 ? distance(a, at) - 12 : distance(a, at) * 0.48, i === turns.length - 2 ? distance(at, c) - 12 : distance(at, c) * 0.48))
      const from = step(at, unit(at, a), r), to = step(at, unit(at, c), r)
      for (let k = 0; k <= 10; k++) {
        const t = k / 10, u = 1 - t
        out.push([u * u * from[0] + 2 * u * t * at[0] + t * t * to[0], u * u * from[1] + 2 * u * t * at[1] + t * t * to[1]])
      }
    }
    out.push(turns[turns.length - 1])
    const clear = (line: Pos[]) => line.every((q, i) => i < 2 || i > line.length - 3 || !held.some(box => inside(q, box)))
    if (!clear(out)) continue
    // A wire has no small steps in it: let what is left of the grid's even out into a slow S.
    const even = resample(out, 6).map(q => [q[0], q[1]] as Pos), keep = 2
    for (let round = 0; round < 24; round++) {
      const prev = even.map(q => [q[0], q[1]] as Pos)
      for (let i = keep; i < even.length - keep; i++) for (const k of [0, 1]) even[i][k] += ((prev[i - 1][k] + prev[i + 1][k]) / 2 - prev[i][k]) * 0.5
    }
    return clear(even) ? even : out
  }
  return squared
}

/** Prefer a natural curve for uncomplicated runs. Reject reversals, near-cusps and
 *  paths that cut across a housing. Only spend time on a grid when actually needed. */
export function planPath(curve: Curve, smooth: Pos[], a: Pos | null, b: Pos | null, obstacles: Bounds[], width: number, stagger: number): Pos[] {
  const start = curve[0], end = curve[3], span = distance(start, end)
  if (span < 0.01) return [start, end]
  // Keep the search local. If a detour leaves this window, repeat with every obstacle.
  const margin = 180 + width * 2 + stagger
  const l = Math.min(start[0], end[0]) - margin, r = Math.max(start[0], end[0]) + margin
  const t = Math.min(start[1], end[1]) - margin, bottom = Math.max(start[1], end[1]) + margin
  const nearby = obstacles.filter(box => box[0] < r && box[2] > l && box[1] < bottom && box[3] > t)
  // A wide bundle must still leave its own port. Limit inflation locally at either end.
  const inflate = (box: Bounds, gap: number) => {
    const room = ([x, y]: Pos) => Math.max(box[0] - x, x - box[2], box[1] - y, y - box[3])
    return padded(box, Math.min(gap, Math.max(1, Math.min(room(start), room(end)) - 1)))
  }
  const padding = 8 + width
  const safe = nearby.map(box => inflate(box, padding))
  const forward = unit(start, end)
  const clear = smooth.every((point, i) => {
    if (safe.some(box => inside(point, box))) return false
    if (!i) return true
    const v = unit(smooth[i - 1], point)
    return dot(v, forward) >= -0.02 && (i < 2 || dot(v, unit(smooth[i - 2], smooth[i - 1])) > 0.94)
  })
  if (clear) return smooth

  // Ports facing the same way can share one broad U instead of two small elbows.
  if (a && b && dot(a, b) > 0.99 && Math.abs(dot(a, forward)) < 0.65 && span > 60 + 2 * width) {
    const reach = Math.min(240, span * 0.58) + stagger
    const bow = Array.from({ length: 49 }, (_, i) => {
      const u = i / 48, v = u * u * (3 - 2 * u)
      return step(step(start, forward, span * v), a, 3 * reach * u * (1 - u))
    })
    if (bow.every(p => !safe.some(box => inside(p, box)))) return bow
  }

  // Keep the outside of a rounded bundle clear, then progressively relax the spacing
  // for narrow channels. A last resort lets a blocked port turn at the throat.
  for (const gap of [18 + width + stagger, 8, 1]) {
    const boxes = nearby.map(box => inflate(box, gap))
    const path = detour(start, end, a, b, boxes, Math.max(32, width + 20) + stagger)
      ?? (gap === 1 ? detour(start, end, null, null, boxes, 32) : null)
    if (path) {
      if (nearby.length !== obstacles.length && path.some(([x, y]) =>
        x < l + gap || x > r - gap || y < t + gap || y > bottom - gap)) {
        const full = detour(start, end, a, b, obstacles.map(box => inflate(box, gap)), Math.max(32, width + 20) + stagger)
        if (full) return laid(full, obstacles.map(box => inflate(box, gap)), obstacles.map(box => inflate(box, Math.min(gap, width + 3))), Math.min(46, gap * 2.4))
        continue
      }
      return laid(path, boxes, nearby.map(box => inflate(box, Math.min(gap, width + 3))), Math.min(46, gap * 2.4))
    }
  }
  // Overlapping parts can cover a port completely. Avoid loops while they are being moved.
  return [start, end]
}

/** Equal arc-length spacing along long straights gives lane changes room to happen. */
export function resample(points: Pos[], spacing = 7): Pos[] {
  const pts = [points[0]]
  for (const p of points.slice(1)) {
    const prev = pts[pts.length - 1], len = distance(prev, p)
    if (len < 0.001) continue
    const steps = Math.min(256, Math.ceil(len / spacing)), v = unit(prev, p)
    for (let i = 1; i < steps; i++) pts.push(step(prev, v, len * i / steps))
    pts.push(p)
  }
  return pts.length > 1 ? pts : [points[0], points[points.length - 1]]
}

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

/** A wire let settle: where the line it was laid along runs through a housing it is pushed out to
 *  one side of it, and its own stiffness and tension smooth the rest. Its first and last few points
 *  stay where they are, so it still leaves and arrives the way it was laid. Never squared off: this
 *  is for runs that must keep their heading at the ends, such as the two legs of a fold. */
export function settle(points: Pos[], obstacles: Bounds[], clearance: number): Pos[] {
  const n = points.length, pin = 3
  if (n < pin * 2 + 3) return points
  const first = points[0], last = points[n - 1]
  // a housing an end sits against is the part the wire comes out of: nothing to go round
  const xs = points.map(p => p[0]), ys = points.map(p => p[1])
  const left = Math.min(...xs) - 100, right = Math.max(...xs) + 100
  const top = Math.min(...ys) - 100, bottom = Math.max(...ys) + 100
  const boxes = obstacles.map(b => padded(b, clearance)).filter(b => b[0] < right && b[2] > left &&
    b[1] < bottom && b[3] > top && !inside(first, b) && !inside(last, b))
  if (!boxes.some(b => points.some(p => inside(p, b)))) return points
  const pts = points.map(p => [p[0], p[1]] as Pos)
  for (let round = 0; round < 400; round++) {
    for (const [l, t, r, b] of boxes) {
      const caught = []
      for (let i = pin; i < n - pin; i++) if (inside(pts[i], [l, t, r, b])) caught.push(i)
      if (!caught.length) continue
      // all of it goes out by the one side that takes the least pushing
      const need = [0, 0, 0, 0]
      for (const i of caught) {
        need[0] = Math.max(need[0], pts[i][0] - l); need[1] = Math.max(need[1], r - pts[i][0])
        need[2] = Math.max(need[2], pts[i][1] - t); need[3] = Math.max(need[3], b - pts[i][1])
      }
      // When the leg enters and exits on opposite faces, pushing back towards
      // either face just leaves a single long edge through the housing.
      const before = pts[caught[0] - 1], after = pts[caught[caught.length - 1] + 1]
      if (Math.min(before[0], after[0]) <= l && Math.max(before[0], after[0]) >= r) need[0] = need[1] = Infinity
      else if (Math.min(before[1], after[1]) <= t && Math.max(before[1], after[1]) >= b) need[2] = need[3] = Infinity
      const side = need.indexOf(Math.min(...need))
      for (const i of caught) {
        if (side === 0) pts[i][0] = l
        else if (side === 1) pts[i][0] = r
        else if (side === 2) pts[i][1] = t
        else pts[i][1] = b
      }
    }
    const prev = pts.map(p => [p[0], p[1]] as Pos)
    for (let i = pin; i < n - pin; i++) for (const k of [0, 1]) {
      const tension = (prev[i - 1][k] + prev[i + 1][k]) / 2 - prev[i][k]
      const bend = prev[i - 2][k] - 4 * prev[i - 1][k] + 6 * prev[i][k] - 4 * prev[i + 1][k] + prev[i + 2][k]
      pts[i][k] += tension * 0.12 - bend * 0.05
    }
  }
  return pts
}

/** Does any part of a bundle `half` wide on each side of `pts` lie inside a housing? Checks the
 *  centre line and both outer lanes, and each lane between its samples, so a thin part cannot slip
 *  between two of them. A box an end of the run sits in is the part it comes out of. */
export function sleeveHits(pts: Pos[], half: number, boxes: Bounds[]): boolean {
  if (pts.length < 2) return false
  const lengths = distances(pts)
  const others = boxes.filter(b => !inside(pts[0], b) && !inside(pts[pts.length - 1], b))
  for (const off of half > 0.5 ? [0, half, -half] : [0]) {
    const lane = off ? offsetPath(pts, lengths, off) : pts
    for (let i = 0; i < lane.length; i++) for (const box of others) {
      if (inside(lane[i], box) || (i && crosses(lane[i - 1], lane[i], box))) return true
    }
  }
  return false
}

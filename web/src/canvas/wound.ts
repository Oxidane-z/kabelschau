// Wires twisted together, along the runs they take together: the wave of each (winding.ts), or where there is no
// room for one, or the drawing is too small for it to be seen, a mark on them where they lie side by side.
import { type Doc, type Pos, type Report, FOLD_R } from '../doc'
import { type Lanes, halfOf, lanesTaken, placesIn } from '../lanes'
import { placeOf } from '../loose'
import { BEND, type Stretch, distances, joinRuns, offsetPath } from '../routing'
import { type Winding, strandsOf, woundLines } from '../winding'
import { type Folds, again } from './lines'

/** Below this zoom the waves of two wires are no wider than a pixel or so. */
export const WAVES = 0.5

/** A wire's line along runs `first` to `last` of its route. A folded run is one by itself: its two legs, each in the
 *  run's own direction, with no line where the leg has no room for a wave. */
export interface Wound { first: number; last: number; part?: Stretch; legs?: [Pos[] | null, Pos[] | null]; front: Pos[][] }
/** Wires twisted together that lie side by side, the middle line of them along a run, and which group there it is. */
export interface TwistMark { key: string; wires: string[]; id: string; line: Pos[]; nth: number }
interface Made { is: string; of: unknown[]; wound: Map<string, Wound>; /** the run a mark is on, and the line of it, or of a leg of it */ mark: { sid: string; line: Pos[] } | null }
export type WoundBefore = Map<string, Made>
/** Whether two are alike: a line that was laid anew is, if it has the same points. */
const alike = (x: unknown, y: unknown) => x === y || (Array.isArray(x) && Array.isArray(y) && again(x, y) === x)

/** Where one wire of a folded run turns: its bend begins at `start` and ends at `end`, and from `seen` to where it
 *  comes over the top it lies under the part folded over. `on` is how far it still fades out there. */
export function rollOf({ d1, d2, n2, c, cn, half, at: f, phi }: NonNullable<ReturnType<Folds['get']>>, off: number) {
  const p: Pos = [f[0] + c[0] * off / cn, f[1] + c[1] * off / cn]             // where a crease would be
  const reach = FOLD_R * Math.tan(phi / 2)
  const start: Pos = [p[0] - d1[0] * reach, p[1] - d1[1] * reach], end: Pos = [p[0] + d2[0] * reach, p[1] + d2[1] * reach]
  const across = d1[0] * n2[0] + d1[1] * n2[1]
  const under = Math.max((-off - half) / across, (-off + half) / across)
  const covered = under > reach + 1
  // going under, it runs on a little way and fades out over that stretch
  const on = covered ? Math.min(7, under - reach - 1) : 0
  const stop: Pos = covered ? [p[0] - d1[0] * (under - on), p[1] - d1[1] * (under - on)] : start
  const seen: Pos = [stop[0] - d1[0] * (on + 12), stop[1] - d1[1] * (on + 12)]
  return { start, end, covered, stop, seen }
}

interface Pass { sid: string; forward: boolean }
interface Together { group: Winding; wires: string[]; runs: Pass[]; /** for each wire: the place of the first run in its route, and whether it goes the same way */ on: Map<string, { i: number; same: boolean }> }

/** The way of each wire that is twisted with another, run by run. One that goes through a run twice has none here. */
function waysOf(doc: Doc, report: Report, windings: Map<string, Winding>, curves: Map<string, Pos[] | null>): Map<string, Pass[]> {
  const segs = new Map(doc.topology.segments.map(s => [s.id, s])), ways = new Map<string, Pass[]>()
  for (const w of doc.wires) {
    const route = report.routes[w.id]
    let at = windings.has(w.id) && route?.length ? placeOf(doc, w.from) : undefined
    if (!route || !at || new Set(route).size !== route.length) continue
    const way: Pass[] = []
    for (const sid of route) {
      const seg = segs.get(sid)
      if (!seg || !curves.get(sid) || !seg.between.includes(at)) { way.length = 0; break }
      const forward: boolean = at === seg.between[0]
      way.push({ sid, forward })
      at = forward ? seg.between[1] : seg.between[0]
    }
    if (way.length) ways.set(w.id, way)
  }
  return ways
}

/** The runs that wires twisted together take together, one after another. A folded one is by itself. */
export function togetherOf(windings: Map<string, Winding>, ways: Map<string, Pass[]>, folded: (sid: string) => boolean): Together[] {
  const out: Together[] = []
  for (const group of new Set(windings.values())) {
    const through = new Map<string, Map<string, { i: number; forward: boolean }>>()
    for (const w of group.wires) ways.get(w)?.forEach(({ sid, forward }, i) => { const on = through.get(sid) ?? new Map(); on.set(w, { i, forward }); through.set(sid, on) })
    const done = new Set<string>()
    for (const w of group.wires) {
      const way = ways.get(w) ?? []
      for (let i = 0; i < way.length; i++) {
        const here = through.get(way[i].sid)!
        if (done.has(way[i].sid) || here.size < 2) continue
        const on = new Map([...here].map(([x, p]) => [x, { i: p.i, same: p.forward === way[i].forward }]))
        let n = 1
        const goesOn = (next: Pass | undefined) => {
          const there = next && !folded(way[i].sid) && !folded(next.sid) && !done.has(next.sid) ? through.get(next.sid)! : undefined
          return there?.size === on.size && [...on].every(([x, { i: at, same }]) => { const p = there.get(x); return p && p.i === at + (same ? n : -n) && (p.forward === next!.forward) === same })
        }
        while (goesOn(way[i + n])) n++
        const runs = way.slice(i, i + n)
        for (const r of runs) done.add(r.sid)
        out.push({ group, wires: [...on.keys()], runs, on })
      }
    }
  }
  return out
}

interface Drawn { curves: Map<string, Pos[] | null>; lengths: Map<string, number[] | null>; lanes: Map<string, Lanes>; folds: Folds }

/** The waves of all wires twisted together, by wire, and the marks where they have none. `before` is what was made
 *  last time: of wires that lie as they did then it is handed on. It holds what is made now afterwards. */
export function woundOf(doc: Doc, report: Report, windings: Map<string, Winding>, { curves, lengths, lanes, folds }: Drawn, waves: boolean, before: WoundBefore): { wound: Map<string, Wound[]>; marks: TwistMark[] } {
  const wound = new Map<string, Wound[]>(), marks: TwistMark[] = [], now: WoundBefore = new Map(), beside = new Map<string, number>()
  const ways = windings.size ? waysOf(doc, report, windings, curves) : new Map<string, Pass[]>(), taken = lanesTaken(doc)
  for (const t of togetherOf(windings, ways, sid => folds.has(sid))) {
    const { wires, runs, on } = t
    /** Where each of them lies at the two ends of each run, as they go along it, and how wide that is. */
    const lies = runs.map(({ sid, forward }) => {
      const load = report.segment_load[sid] ?? [], order = lanes.get(sid) ?? { a: load, b: load }, side = forward ? 1 : -1
      const ends = [order.a, order.b].map(list => {
        const at = placesIn(list, taken), nth = wires.map(w => list.indexOf(w))
        return { at: wires.map(w => side * at.get(w)!), beside: !nth.includes(-1) && Math.max(...nth) - Math.min(...nth) === wires.length - 1 }
      })
      const [from, to] = forward ? ends : ends.reverse()
      return { from: from.at, to: to.at, beside: from.beside && to.beside, half: halfOf(load.reduce((n, w) => n + taken(w), 0)) }
    })
    if (!lies.every(l => l.beside)) continue                  // the report is a beat behind
    // where one of them goes on to another run it is bent there, and has to be in its lane for that
    const joins = [wires.some(w => { const { i, same } = on.get(w)!; return same ? i > 0 : i < ways.get(w)!.length - 1 }),
      wires.some(w => { const { i, same } = on.get(w)!; return same ? i + runs.length < ways.get(w)!.length : i - runs.length >= 0 })]
    const fold = folds.get(runs[0].sid), key = `${t.group.key} ${runs[0].sid} ${wires}`
    const is = JSON.stringify([waves, joins, runs, lies, [...on]]), of = fold ? [...fold.legs, fold.at[0], fold.at[1], fold.phi, fold.half] : runs.map(r => curves.get(r.sid))
    const was = before.get(key)
    const made = was?.is === is && was.of.length === of.length && was.of.every((x, i) => alike(x, of[i])) ? was : { is, of, ...make(t, lies, joins, { curves, lengths, fold }, waves) }
    now.set(key, made)
    for (const [w, x] of made.wound) wound.set(w, [...wound.get(w) ?? [], x])
    if (made.mark) {
      const { sid, line } = made.mark, nth = beside.get(sid) ?? 0
      beside.set(sid, nth + 1)
      marks.push({ key, wires, id: t.group.id, line, nth })
    }
  }
  before.clear()
  for (const [k, v] of now) before.set(k, v)
  return { wound, marks }
}

/** Where along a run its marks are, one group after another. */
const PLACES = [0.25, 0.35, 0.15, 0.7, 0.8, 0.9]
/** Where a mark goes that is `size` times its own size, and how it is turned, in degrees: on its wires, clear of the length
 *  of the run, which stands on the middle of it `label` times its size; and beside that where the run is too short. */
export function markAt({ line, nth }: TwistMark, size: number, label: number): { at: Pos; turn: number } {
  const along = distances(line), total = along[along.length - 1], free = total / 2 - 32 * label - 12 * size, place = PLACES[nth % PLACES.length] * total
  const want = free < 6 * size ? total / 2 : place < total / 2 ? Math.min(place, free) : Math.max(place, total - free)
  const i = Math.max(1, along.findIndex(d => d >= want)), p = line[i - 1], q = line[i], span = along[i] - along[i - 1] || 1, f = (want - along[i - 1]) / span
  let up: Pos = [-(q[1] - p[1]) / span, (q[0] - p[0]) / span]
  if (up[1] > 0 || (up[1] === 0 && up[0] > 0)) up = [-up[0], -up[1]]
  const off = free < 6 * size ? (Math.abs(up[1]) > 0.7 ? 10 : 32) * label + 7 * size + nth * 12 * size : 0
  return { at: [p[0] + (q[0] - p[0]) * f + up[0] * off, p[1] + (q[1] - p[1]) * f + up[1] * off], turn: Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI }
}

type Lies = { from: number[]; to: number[]; half: number }
const middleOf = (at: number[]) => (Math.min(...at) + Math.max(...at)) / 2

function make({ wires, runs, on }: Together, lies: Lies[], joins: boolean[], { curves, lengths, fold }: Pick<Drawn, 'curves' | 'lengths'> & { fold: ReturnType<Folds['get']> }, waves: boolean): Pick<Made, 'wound' | 'mark'> {
  const wound = new Map<string, Wound>()
  /** The common middle of them along one run, or one leg of it. */
  const middle = (line: Pos[], along: number[], from: number[], to: number[]) => offsetPath(line, along, middleOf(from), middleOf(to))
  /** Their waves along a middle: null if it has no room for them. */
  const wave = (line: Pos[], from: number[], to: number[], clear: [number, number]) => {
    const along = distances(line), a = middleOf(from), b = middleOf(to)
    const strands = waves ? strandsOf(from.map(x => x - a), to.map(x => x - b), along[along.length - 1], clear) : null
    return strands && woundLines(line, strands, clear)
  }
  const bend = (at: number[], half: number) => BEND + half + Math.max(...at.map(Math.abs))
  if (fold) {
    // folded over, the lanes are mirrored; and near the fold each wire is in its own, for its bend
    const [{ from, to, half }] = lies, forward = runs[0].forward, a = forward ? from : to.map(x => -x), b = forward ? to : from.map(x => -x), over = a.map(x => -x)
    const [atA, atB] = forward ? joins : [joins[1], joins[0]], { d1, d2, at: f } = fold, rolls = a.map(off => rollOf(fold, off))
    const upTo = Math.max(...rolls.map(({ covered, seen, stop }) => { const p = covered ? seen : stop; return (f[0] - p[0]) * d1[0] + (f[1] - p[1]) * d1[1] })) + 2
    const after = Math.max(...rolls.map(({ end }) => (end[0] - f[0]) * d2[0] + (end[1] - f[1]) * d2[1])) + 2
    const [l1, l2] = fold.legs, m1 = middle(l1, distances(l1), a, a), m2 = middle(l2, distances(l2), over, b)
    const one = wave(m1, a, a, [atA ? bend(a, half) : 0, upTo]), two = wave(m2, over, b, [after, atB ? bend(b, half) : 0])
    if (one || two) wires.forEach((w, i) => { const { i: first } = on.get(w)!; wound.set(w, { first, last: first, legs: [one?.[i].line ?? null, two?.[i].line ?? null], front: [...one?.[i].front ?? [], ...two?.[i].front ?? []] }) })
    return { wound, mark: one || two ? null : { sid: runs[0].sid, line: m1 } }
  }
  const parts = runs.map(({ sid, forward }, i): Stretch => {
    const { from, to, half } = lies[i], line = curves.get(sid)!, along = lengths.get(sid)!
    const pts = forward ? middle(line, along, from, to) : middle(line, along, to.map(x => -x), from.map(x => -x)).reverse()
    return { pts, off: middleOf(from), offEnd: middleOf(to), half }
  })
  const line = parts.length > 1 ? joinRuns(parts) : parts[0].pts, start = lies[0], end = lies[lies.length - 1]
  const lines = wave(line, start.from, end.to, [joins[0] ? bend(start.from, start.half) : 0, joins[1] ? bend(end.to, end.half) : 0])
  if (!lines) return { wound, mark: parts.map((p, i) => ({ sid: runs[i].sid, line: p.pts })).sort((p, q) => distances(q.line).at(-1)! - distances(p.line).at(-1)!)[0] }
  wires.forEach((w, i) => {
    const { i: at, same } = on.get(w)!, first = same ? at : at - runs.length + 1
    const part: Stretch = same ? { pts: lines[i].line, off: start.from[i], offEnd: end.to[i], half: start.half, halfEnd: end.half }
      : { pts: lines[i].line.reverse(), off: -end.to[i], offEnd: -start.from[i], half: end.half, halfEnd: start.half }
    wound.set(w, { first, last: first + runs.length - 1, part, front: lines[i].front })
  })
  return { wound, mark: null }
}

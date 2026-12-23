import { looseEnd, placeOf } from '../loose'
import { connectedGroups } from '../model/layout'
import { center, exitOf, footprint, housings, pinConnector, pinWorld, segPath, throat } from '../model/geometry'
import type { Report } from '../model/report'
import type { Doc, Pos, Sel } from '../model/types'
import type { RevealTarget } from '../commands/types'

// Where the canvas is looked at from, worked out and nothing else: no page and no state (useView.ts has those).
// A box is left, top, right, bottom; of the drawing in its own units, of the page in pixels from the stage's corner.

/** A point p of the drawing is at p * k + (tx, ty) on the stage. */
export interface View { tx: number; ty: number; k: number }
export type Box = readonly [left: number, top: number, right: number, bottom: number]
type Loads = Report['segment_load']

export const MOST = 3
/** The smallest zoom: True length may need far less. */
export const LEAST = 0.02, LEAST_TRUE = 0.001
/** Below this the names on the canvas cannot be read (12 px letters are under 7), so going to something comes closer. */
export const READABLE = 0.55

const within = (x: number, least: number, most: number) => Math.min(most, Math.max(least, x))
const grown = ([l, t, r, b]: Box, by: number): Box => [l - by, t - by, r + by, b + by]
const around = (boxes: readonly Box[]): Box => [
  Math.min(...boxes.map(b => b[0])), Math.min(...boxes.map(b => b[1])), Math.max(...boxes.map(b => b[2])), Math.max(...boxes.map(b => b[3]))]
/** How large a box can be shown in a room. */
const scaleIn = (b: Box, room: Box) => Math.min((room[2] - room[0]) / (b[2] - b[0]), (room[3] - room[1]) / (b[3] - b[1]))
const centred = (b: Box, room: Box, k: number): View =>
  ({ k, tx: (room[0] + room[2] - (b[0] + b[2]) * k) / 2, ty: (room[1] + room[3] - (b[1] + b[3]) * k) / 2 })

/** The part of the stage to put things in: what no panel covers, clear of its edges and of the zoom buttons below.
 *  A panel that leaves hardly anything is not reckoned with. */
export function roomOf([w, h]: readonly [number, number], covers: readonly Box[] = []): Box {
  let free: Box = [0, 0, w, h]
  for (const c of covers) {
    const [l, t, r, b] = free
    if (c[0] >= r || c[2] <= l || c[1] >= b || c[3] <= t) continue
    const left: Box[] = [[l, t, c[0], b], [c[2], t, r, b], [l, t, r, c[1]], [l, c[3], r, b]]
    const size = (x: Box) => Math.max(0, x[2] - x[0]) * Math.max(0, x[3] - x[1])
    free = left.reduce((a, x) => (size(x) > size(a) ? x : a))
  }
  if (free[2] - free[0] < 160 || free[3] - free[1] < 160) free = [0, 0, w, h]
  return [free[0] + 28, free[1] + 32, free[2] - 28, free[3] - 58]
}

/** Everything drawn, or only what is at these connectors and nodes: the housings with the wires at them, or with
 *  their pin tables where all are shown, the nodes and the runs. */
export function boxesOf(d: Doc, { tables = false, only, loads }: { tables?: boolean; only?: ReadonlySet<string>; loads?: Loads } = {}): Box[] {
  const rects = housings(d), shown = (id: string) => !only || only.has(id)
  const all: Box[] = []
  d.connectors.forEach((c, i) => {
    if (!shown(c.id)) return
    if (tables) return all.push(footprint(d, c))
    const [x, y, r, b] = rects[i], beside = ['up', 'down'].includes(exitOf(d, c)) ? 176 : 34
    all.push([x - beside, y - 32, r + 34, b + 32])
  })
  for (const n of d.topology.nodes) if (shown(n.id)) { const [x, y] = n.pos ?? [0, 0]; all.push([x - 30, y - 40, x + 70, y + 32]) }
  for (const s of d.topology.segments) {
    const p = s.between.every(shown) && segPath(d, s, loads?.[s.id]?.length, rects)
    if (p) all.push(pathBox(p))
  }
  return all
}
const pathBox = (p: Pos[]): Box => { const [l, t, r, b] = around(p.map(([x, y]) => [x, y, x, y])); return [l - 36, t - 28, r + 36, b + 28] }

/** All of it, as large as it goes, and with nothing to show the corner of an empty canvas. */
export function fit(boxes: readonly Box[], room: Box, least = LEAST): View {
  if (!boxes.length) return { tx: 80, ty: 80, k: 1 }
  const all = around(boxes)
  return centred(all, room, within(scaleIn(all, room), least, 1.35))
}

/** The zoom changed to `k`, with the middle of the stage staying where it is. */
export function zoomed(v: View, k: number, [w, h]: readonly [number, number], least = LEAST): View {
  const next = within(k, least, MOST), x = w / 2, y = h / 2
  return { k: next, tx: x - ((x - v.tx) / v.k) * next, ty: y - ((y - v.ty) / v.k) * next }
}

/** Where a new item of this size goes: the free place nearest the middle of the screen, so that it never hides
 *  under (or on top of) something already placed. The top-left corner. */
export function freeSpot(d: Doc, w: number, h: number, v: View, [sw, sh]: readonly [number, number]): Pos {
  const cx = (sw / 2 - v.tx) / v.k - w / 2, cy = (sh / 2 - v.ty) / v.k - h / 2, gap = 24
  const taken: Box[] = [...d.connectors.map(c => footprint(d, c)), ...d.topology.nodes.map((n): Box => { const [x, y] = n.pos ?? [0, 0]; return [x - 30, y - 45, x + 60, y + 35] })]
  const free = (x: number, y: number) => taken.every(b => x + w + gap <= b[0] || x >= b[2] + gap || y + h + gap <= b[1] || y >= b[3] + gap)
  for (let ring = 0; ring < 40; ring++) for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
    if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
    const x = cx + i * 60, y = cy + j * 60
    if (free(x, y)) return [Math.round(x), Math.round(y)]
  }
  return [Math.round(cx), Math.round(cy)]
}

/** Every connector and node that runs join to what is selected. */
export function groupOf(d: Doc, sel: Sel, multi: string[] = []): Set<string> | null {
  const at = (end?: string) => (end ? placeOf(d, end) : undefined)
  const root = !sel ? multi[0] : sel.kind === 'segment' ? d.topology.segments.find(s => s.id === sel.id)?.between[0]
    : sel.kind === 'wire' ? at(d.wires.find(w => w.id === sel.id)?.from)
    : sel.kind === 'pin' || sel.kind === 'splice' || sel.kind === 'loose' ? at(sel.id) : sel.id
  const ids = root && connectedGroups(d).find(g => g.includes(root))
  return ids ? new Set(ids) : null
}

/** The connectors and nodes these wires and mates end at and pass. */
export function wayOf(d: Doc, wires: string[], mates: string[] = [], routes: Report['routes'] = {}): Set<string> {
  const ids = new Set<string>(), seg = new Map(d.topology.segments.map(s => [s.id, s]))
  for (const w of d.wires.filter(x => wires.includes(x.id))) {
    for (const end of [w.from, w.to]) { const at = placeOf(d, end); if (at) ids.add(at) }
    for (const s of routes[w.id] ?? []) seg.get(s)?.between.forEach(n => ids.add(n))
  }
  for (const m of mates) for (const end of m.split('=')) ids.add(pinConnector(end) ?? end)
  return ids
}

/** What going to something has to show. */
export interface Place {
  /** all of it, shown if there is room */ frame: Box
  /** the parts it is known by: with one of them in view it is seen. The first that fits is shown before the rest */ marks: Box[]
}
/** Where one item, or the way of some wires and mates, is drawn. Null for what is not on the canvas. */
export function placeOn(d: Doc, target: NonNullable<RevealTarget>, report?: Pick<Report, 'routes' | 'segment_load'> | null): Place | null {
  const loads = report?.segment_load
  if ('wires' in target) {
    const boxes = boxesOf(d, { only: wayOf(d, target.wires, target.mates, report?.routes), loads })
    return boxes.length ? { frame: around(boxes), marks: [around(boxes)] } : null
  }
  const { kind, id } = target
  if (kind === 'wire') {
    const w = d.wires.find(x => x.id === id), ends = w ? [w.from, w.to].map(end => endBox(d, end)).filter(b => !!b) : []
    if (!ends.length) return null
    const runs = d.topology.segments.filter(s => report?.routes[id]?.includes(s.id)).flatMap(s => segPath(d, s, loads?.[s.id]?.length) ?? [])
    return { frame: around([...ends, ...(runs.length ? [pathBox(runs)] : [])]), marks: ends }
  }
  if (kind === 'segment') {
    const s = d.topology.segments.find(x => x.id === id), p = s && segPath(d, s, loads?.[id]?.length)
    return p ? { frame: pathBox(p), marks: [half(p)] } : null
  }
  if (kind === 'connector') {
    const i = d.connectors.findIndex(c => c.id === id)
    if (i < 0) return null
    const body = housings(d)[i], [l, t, r, b] = body
    // a long housing may not fit where names can be read: then it is known by its head, with its name above
    return { frame: grown(footprint(d, d.connectors[i]), 34), marks: [grown(body, 6), ...(Math.max(r - l, b - t) > 300 ? [[l - 6, t - 24, l + 90, t + 40] as const] : [])] }
  }
  const mark = kind === 'node' ? nodeBox(center(d, id)) : endBox(d, id), on = kind === 'pin' && d.connectors.findIndex(c => c.id === pinConnector(id))
  return mark && { frame: typeof on === 'number' && on >= 0 ? grown(housings(d)[on], 34) : grown(mark, 60), marks: [mark] }
}
const nodeBox = (p: Pos | null): Box | null => p && [p[0] - 20, p[1] - 28, p[0] + 40, p[1] + 20]
/** A wire's end: its pin, or the row of splices or loose ends beside what they are at. */
function endBox(d: Doc, end: string): Box | null {
  const splice = d.splices.find(s => s.id === end), loose = looseEnd(d, end), at = splice?.at ?? loose?.at
  if (at === undefined) { const p = pinWorld(d, end); return p && grown([...p, ...p], 12) }
  const c = d.connectors.find(x => x.id === at), p = c ? throat(d, c) : center(d, at)
  const n = (splice ? d.splices : d.loose_ends ?? []).filter(x => x.at === at).length
  return p && [p[0] - 34, p[1] - 44, p[0] + 34 + 22 * n, p[1] + 58]
}
/** About the middle of a run, where its length is written. */
function half(p: Pos[]): Box {
  const steps = p.slice(1).map((q, i) => Math.hypot(q[0] - p[i][0], q[1] - p[i][1]))
  let left = steps.reduce((a, b) => a + b, 0) / 2, i = 0
  while (i < steps.length - 1 && left > steps[i]) left -= steps[i++]
  const t = steps[i] ? left / steps[i] : 0, a = p[i], b = p[i + 1] ?? a
  const x = a[0] + (b[0] - a[0]) * t, y = a[1] + (b[1] - a[1]) * t
  return [x - 40, y - 16, x + 40, y + 16]
}

/** The view with something in it, large enough to read. It stays as it is where that is so already; otherwise it
 *  comes no closer than 100 %, and keeps the zoom where that will do. Doing it again changes nothing. */
export function bring(v: View, { frame, marks }: Place, room: Box): View {
  const seen = ([l, t, r, b]: Box) => l * v.k + v.tx >= room[0] - 0.5 && t * v.k + v.ty >= room[1] - 0.5 && r * v.k + v.tx <= room[2] + 0.5 && b * v.k + v.ty <= room[3] + 0.5
  const readable = v.k >= READABLE - 1e-9, most = scaleIn(frame, room)
  if (readable && marks.some(seen)) return v
  const k = readable && most >= v.k ? v.k : within(most, READABLE, 1)
  return centred([frame, ...marks].find(b => scaleIn(b, room) >= k - 1e-9) ?? marks.at(-1)!, room, k)
}

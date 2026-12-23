// The system: the boards, the harness connectors that mate none, and what joins them, as the engine
// derives it (src/kabelschau/system.py, `report.system`). Connectivity is never kept here: only where
// the System view draws each box (`system_view` in the design), which changes nothing else.
import type { Doc, EndRow, Pos, Report } from './doc'
import type { View } from './model/types'
import { type Bounds, around, crosses, distances, inside } from './routing'

export interface SystemDevice { id: string; name: string; board: string; instances: string[]
  interfaces: { id: string; ref: string; connector: string | null; pins: number }[]; connectors: string[] }
export interface SystemConnector { id: string; device: string | null; interface: string | null; network: string | null }
export interface SystemNode { id: string; kind: 'pin' | 'splice' | 'loose'; connector: string | null; pin: string | null; device: string | null
  interface: string | null; board_pin: Record<string, unknown> | null; board_net: string | null; splice: string | null; at: string
  network: string | null; net: string | null; wires: string[]
  /** the shields terminated on it at one end only (W1.s), and the mates at it (edges of kind mate) */
  shields: string[]; mates: string[] }
/** A wire, or (kind `mate`) two pins mated pin to pin with no wire: no route, length, cable or signal. */
export interface SystemEdge { id: string; kind: 'wire' | 'mate'; from: string; to: string; route: string[] | null; length_mm: number | null; cable: string | null
  signal: string | null; network: string | null; net: string | null; mate?: string; direction?: string }
export interface SystemNet { name: string; nodes: string[]; pins: string[]; splices: string[]; loose?: string[]; wires: string[]; mates: string[]; shields: string[]
  signals: string[]; devices: string[]; board_pins: { node: string; device: string; interface: string; pin: string; net: string | null }[]
  /** the electrical rules' verdict on the net (rules.states), for a design with boards or declared pins */ erc?: NetCheck }
/** `verified` only when every rule could be decided and none found anything; `missing` says what is
 *  still to be declared where a rule could not be decided (`net`: on that other net, which a board
 *  carries this one on to). `unchecked` are the optional rules that nothing on the net asks for: they
 *  were not made, and hold nothing back. `through` are the boards that carry the net on to others. */
export interface NetCheck { state: 'verified' | 'confirmed' | 'not-enough-data' | 'review' | 'error'; rules: string[]
  missing: { at: string; pin: string; needs: string; net?: string }[]
  unchecked: string[]; through: { device: string; net: string; nets: string[] }[] }
export const CHECK_WORDS: Record<NetCheck['state'], string> = { verified: 'verified', confirmed: 'confirmed',
  'not-enough-data': 'not enough data', review: 'to review', error: 'to fix' }
/** What a verdict leaves unsaid, in a sentence each: which optional checks were not made, and which
 *  boards carry the net on. */
export function checkNotes(c: NetCheck): string[] {
  const levels = ([['logic-high', 'high', 'VOH and VIH'], ['logic-low', 'low', 'VOL and VIL']] as const).filter(([r]) => c.unchecked.includes(r))
  return [
    ...(levels.length ? [`Logic ${levels.map(l => l[1]).join(' and ')} levels are not checked: no pin on it declares ${levels.map(l => l[2]).join(', ')}.`] : []),
    ...c.through.map(t => `Board ${t.device} carries it on (${t.net}) to ${t.nets.join(', ')}.`),
  ]
}
/** The pins of one board on one net of it, which its own copper joins: no part of the harness, so no
 *  net, link or picking here follows it, only the electrical rules. */
export interface SystemCopper { id: string; kind: 'board'; device: string; net: string; nodes: string[] }
export interface SystemTest { net: string; from: string; to: string; expect: string; probe?: string; wires: string[] }
export type Place = { device: string } | { connector: string }
export interface SystemLink { id: string; between: [Place, Place]; interfaces: string[]; connectors: string[]; nets: string[]; wires: string[]; mates: string[] }
export interface SystemNetwork { name: string; segments: string[]; nodes: string[]; connectors: string[]; splices: string[]; wires: string[]; devices: string[] }
export interface SystemGraph { devices: SystemDevice[]; connectors: SystemConnector[]; nodes: SystemNode[]; edges: SystemEdge[]; copper: SystemCopper[]; nets: SystemNet[]
  tests: SystemTest[]; links: SystemLink[]; networks: SystemNetwork[]; issues: { level: string; code: string; where: string; message: string; refs: string[] }[] }

/** Where the System view draws each board and each connector that mates none: the top-left of its box. */
export interface SystemView { devices?: Record<string, Pos>; connectors?: Record<string, Pos> }

/** What the person picked in the system, to find in the harness and its manufacturing rows: one or
 *  more items (`keys`), and every wire in them, and every two pins mated with no wire (`P.1=S.2`). */
export interface Focus { label: string; keys: string[]; wires: string[]; mates?: string[] }
export interface Pick { key: string; label: string; wires: string[]; mates?: string[] }
/** What is in the focus (or a connection), in a few words: "2 wires", "2 wires and 1 mate". */
export function focusCount(f: { wires: string[]; mates?: string[] }): string {
  const n = (k: number, one: string) => `${k} ${one}${k === 1 ? '' : 's'}`
  return !f.mates?.length ? n(f.wires.length, 'wire') : [...f.wires.length ? [n(f.wires.length, 'wire')] : [], n(f.mates.length, 'mate')].join(' and ')
}

/** The focus with `item` alone, or (adding) with it added or, if it is there, taken out. */
export function pickInto(focus: Focus | null, item: Pick, adding: boolean, all: Pick[], order: string[]): Focus | null {
  const keys = !adding || !focus ? [item.key]
    : focus.keys.includes(item.key) ? focus.keys.filter(k => k !== item.key) : [...focus.keys, item.key]
  if (!keys.length) return null
  const items = keys.map(k => (k === item.key ? item : all.find(x => x.key === k))).filter((x): x is Pick => !!x)
  const set = new Set(items.flatMap(x => x.wires))
  const rank = new Map(order.map((w, i) => [w, i])), mates = [...new Set(items.flatMap(x => x.mates ?? []))]
  return { ...(mates.length ? { mates } : {}), keys, label: items.map(x => x.label).join(', '), wires: [...set].sort((a, b) => (rank.get(a) ?? 0) - (rank.get(b) ?? 0)) }
}

/** The manufacturing rows of the wires in focus: each end's termination, and each continuity test
 *  that goes through one of them. Without a focus, every row. */
export function manufacturing(report: Report, focus: Focus | null): { ends: EndRow[]; tests: SystemTest[] } {
  const tests = report.system?.tests ?? report.test_table.map(t => ({ ...t, wires: [] as string[] }))
  if (!focus) return { ends: report.ends, tests }
  const set = new Set(focus.wires)
  return { ends: report.ends.filter(r => set.has(r.wire)), tests: tests.filter(t => t.wires.some(w => set.has(w))) }
}

// ---- boxes ---------------------------------------------------------------------------------------
export const BOX_W = 200, LOOSE_W = 150, ROW_H = 18, HEAD_H = 36
const COLUMN = 100, GAP = 28, TALL = 12           // between two columns; between two boxes of one; how many boxes one has at most
const MANY = 30                                   // more boxes than this are not all shown at first
const GROUP_W = 230, GROUP_H = 58, PAD = 20, TITLE = 34      // a closed network; what an open one's frame leaves about its boxes, and above them
const ASPECT = 1.3                                // how much wider than high it is all laid out
/** `network` is the system network it is in, "" for none; `hidden`: that network is closed, so it is not drawn. */
export interface Box { key: string; kind: 'device' | 'connector'; id: string; w: number; h: number; pos: Pos; saved: boolean; network: string; hidden?: boolean }
/** A system network as the view draws it, where there are several: a frame round its boxes, or closed, one box for them all. */
export interface Group { name: string; open: boolean; w: number; h: number; pos: Pos }
export interface Layout { boxes: Box[]; groups: Group[] }
export const placeKey = (p: Place) => ('device' in p ? `device:${p.device}` : `connector:${p.connector}`)
/** The smallest box round some others. */
const extent = (all: Bounds[]): Bounds => [0, 1, 2, 3].map(k => (k < 2 ? Math.min : Math.max)(...all.map(b => b[k]))) as unknown as Bounds
export const rect = (b: { pos: Pos; w: number; h: number }): Bounds => [b.pos[0], b.pos[1], b.pos[0] + b.w, b.pos[1] + b.h]

/** Every box there is to draw, not laid out yet. */
function toDraw(g: SystemGraph): Box[] {
  const connector = new Map(g.connectors.map(c => [c.id, c.network ?? ''])), device = new Map<string, string>()
  for (const c of g.connectors) if (c.device && c.network && !device.has(c.device)) device.set(c.device, c.network)
  return [
    ...g.devices.map((d): Box => ({ key: `device:${d.id}`, kind: 'device', id: d.id, w: BOX_W,
      h: HEAD_H + ROW_H * Math.max(1, d.interfaces.length) + 8, pos: [0, 0], saved: false, network: device.get(d.id) ?? '' })),
    ...g.connectors.filter(c => !c.device).map((c): Box => ({ key: `connector:${c.id}`, kind: 'connector', id: c.id, w: LOOSE_W,
      h: HEAD_H, pos: [0, 0], saved: false, network: connector.get(c.id)! })),
  ]
}
const savedAt = (doc: Doc, b: Box): Pos | undefined => (b.kind === 'device' ? doc.system_view?.devices : doc.system_view?.connectors)?.[b.id]

/** Every box to draw, where the design puts it, or else laid out. What is joined stands together, in
 *  columns by how far each box is from the busiest one; such blocks fill an area wider than high, and so
 *  do the networks, each in a frame of its own. Those in `closed` are one box each. The networks and
 *  what is closed are only shown: neither is in the design. */
export function layout(doc: Doc, g: SystemGraph, closed: ReadonlySet<string> = new Set()): Layout {
  const list = toDraw(g)
  const near = new Map<string, string[]>()
  for (const l of g.links) {
    const [a, b] = l.between.map(placeKey)
    near.set(a, [...(near.get(a) ?? []), b]); near.set(b, [...(near.get(b) ?? []), a])
  }
  const names = [...new Set(list.map(b => b.network))].sort(), several = names.filter(Boolean).length > 1
  const tiles = names.map(name => {
    const boxes = list.filter(b => b.network === name), framed = several && !!name, shut = framed && closed.has(name)
    const parts = blocks(boxes, near), { at, w, h } = pack(parts, 60, GAP)
    parts.forEach((p, i) => p.boxes.forEach(b => { b.pos = [b.pos[0] + at[i][0] + (framed ? PAD : 0), b.pos[1] + at[i][1] + (framed ? TITLE : 0)] }))
    for (const b of boxes) b.hidden = shut
    return { name, boxes, framed, shut, w: shut ? Math.max(GROUP_W, name.length * 8 + 60) : framed ? w + 2 * PAD : w, h: shut ? GROUP_H : framed ? h + TITLE + PAD : h }
  })
  const place = pack(tiles, 40, 40).at.map(([x, y]): Pos => [x + 40, y + 40])
  tiles.forEach((t, i) => { for (const b of t.boxes) b.pos = [b.pos[0] + place[i][0], b.pos[1] + place[i][1]] })

  // What a person has placed stays there, and everything else keeps clear of it.
  for (const b of list) { const p = savedAt(doc, b); if (p) { b.pos = p; b.saved = true } }
  const taken = list.filter(b => b.saved && !b.hidden).map(rect), groups = new Map<string, Group>()
  const frame = (t: typeof tiles[number]) => {
    const [l, top, r, bottom] = extent(t.boxes.map(rect))
    const f: Group = { name: t.name, open: true, pos: [l - PAD, top - TITLE], w: r - l + 2 * PAD, h: bottom - top + TITLE + PAD }
    groups.set(t.name, f); taken.push(rect(f))
  }
  const placed = (t: typeof tiles[number]) => !t.shut && t.boxes.some(b => b.saved)
  for (const t of tiles.filter(placed)) {
    for (const b of t.boxes) if (!b.saved) { b.pos = spot(b, b.pos, taken, GAP); taken.push(rect(b)) }
    if (t.framed) frame(t)
  }
  tiles.forEach((t, i) => {
    if (placed(t)) return
    const own = t.boxes.filter(b => b.saved).map(rect), [l, top] = own.length ? extent(own) : [0, 0]
    const at = spot(t, own.length ? [l - PAD, top - TITLE] : place[i], taken, 40)
    if (t.shut) { const f = { name: t.name, open: false, pos: at, w: t.w, h: t.h }; groups.set(t.name, f); taken.push(rect(f)); return }
    for (const b of t.boxes) b.pos = [b.pos[0] + at[0] - place[i][0], b.pos[1] + at[1] - place[i][1]]
    if (t.framed) frame(t); else taken.push(...t.boxes.map(rect))
  })
  return { boxes: list, groups: [...groups.values()] }
}
/** Every box, with every network open. */
export const boxes = (doc: Doc, g: SystemGraph): Box[] => layout(doc, g).boxes

/** Which networks are closed until the person opens them: where the boxes are too many to read at once,
 *  each in which the person has placed none. */
export function closedAtFirst(doc: Doc, g: SystemGraph): string[] {
  const all = toDraw(g)
  return all.length > MANY && g.networks.length > 1 ? g.networks.map(n => n.name).filter(n => !all.some(b => b.network === n && savedAt(doc, b))) : []
}

/** Which networks are closed now: as at first, but for those the person has opened (true) or closed. */
export const closedNow = (doc: Doc, g: SystemGraph, choice: Record<string, boolean>): Set<string> =>
  new Set([...closedAtFirst(doc, g).filter(n => !(n in choice)), ...Object.keys(choice).filter(n => !choice[n])])

/** The view that shows everything, or the network named, in `width` by `height`; never larger than life. */
export function fitted({ boxes, groups }: Layout, width: number, height: number, network = ''): View {
  const one = groups.find(x => x.name === network), all = one ? [one] : [...boxes.filter(b => !b.hidden), ...groups]
  if (!all.length) return { k: 1, tx: 0, ty: 0 }
  const [l, t, r, b] = extent(all.map(rect)), k = Math.min(1, Math.max(0.02, Math.min((width - 32) / (r - l), (height - 72) / (b - t))))
  return { k, tx: (width - (l + r) * k) / 2, ty: (height - 40 - (t + b) * k) / 2 }                  // the zoom buttons are below it
}

/** The boxes that are joined to each other, however far, from the top left of each such block on. */
function blocks(all: Box[], near: Map<string, string[]>): { boxes: Box[]; w: number; h: number }[] {
  const left = new Map(all.map(b => [b.key, b])), busy = (b: Box) => near.get(b.key)?.length ?? 0, out: ReturnType<typeof blocks> = []
  for (const start of [...all].sort((a, b) => busy(b) - busy(a))) {
    if (!left.delete(start.key)) continue
    const boxes: Box[] = []
    let layer = [start], x = 0, h = 0
    while (layer.length) {
      for (let i = 0; i < layer.length; i += TALL) {
        const column = layer.slice(i, i + TALL)
        let y = 0
        for (const b of column) { b.pos = [x, y]; y += b.h + GAP }
        h = Math.max(h, y - GAP); x += Math.max(...column.map(b => b.w)) + COLUMN
      }
      boxes.push(...layer)
      layer = layer.flatMap(b => near.get(b.key) ?? []).flatMap(k => { const b = left.get(k); left.delete(k); return b ? [b] : [] })
    }
    out.push({ boxes, w: x - COLUMN, h })
  }
  return out.sort((a, b) => b.h - a.h)
}

/** Where to put things side by side, `gx` and `gy` apart: each in turn as high up as it goes, within the
 *  width that makes the whole fit best into an area ASPECT times as wide as high. */
function pack(sizes: { w: number; h: number }[], gx: number, gy: number): { at: Pos[]; w: number; h: number } {
  const all = sizes.reduce((n, s) => n + s.w + gx, 0)
  let best = { at: [] as Pos[], w: 0, h: 0 }, score = Infinity
  for (let width = Math.max(0, ...sizes.map(s => s.w)); sizes.length; width *= 1.15) {
    let edge: Pos[] = [[0, 0]], w = 0, h = 0                   // how far down it is filled: from each x on, to y
    const at = sizes.map((s): Pos => {
      let [x, y] = [0, Infinity]
      edge.forEach(([from], i) => {
        const down = Math.max(...edge.filter(([e], k) => k >= i && e < from + s.w + gx).map(e => e[1]))
        if (from + s.w <= width + 0.5 && down < y) [x, y] = [from, down]
      })
      const end = x + s.w + gx, after = edge.filter(([e]) => e <= end).at(-1)![1]
      edge = [...edge.filter(([e]) => e < x), [x, y + s.h + gy], [end, after], ...edge.filter(([e]) => e > end)]
      w = Math.max(w, x + s.w); h = Math.max(h, y + s.h)
      return [x, y]
    })
    if (Math.max(w / ASPECT, h) < score) { best = { at, w, h }; score = Math.max(w / ASPECT, h) }
    if (width >= all) break
  }
  return best
}

/** The place nearest to `want` where something `w` by `h` lies clear of all that is `taken`. */
function spot({ w, h }: { w: number; h: number }, want: Pos, taken: Bounds[], gap: number): Pos {
  const free = ([x, y]: Pos) => !taken.some(([l, t, r, b]) => x < r + gap && x + w > l - gap && y < b + gap && y + h > t - gap)
  if (free(want)) return want
  let best = want, least = Infinity
  for (const x of [want[0], ...taken.flatMap(([l, , r]) => [l - gap - w, r + gap])]) for (const y of [want[1], ...taken.flatMap(([, t, , b]) => [t - gap - h, b + gap])]) {
    const far = Math.hypot(x - want[0], y - want[1])
    if (far < least && free([x, y])) { best = [x, y]; least = far }
  }
  return best
}

// ---- the lines between them ----------------------------------------------------------------------
const CLEAR = 10                                  // how far off a box a line passes it
/** A connection as it is drawn (several, where a closed network has them together): its line and where its label is centred. */
export interface Line { id: string; links: SystemLink[]; wires: string[]; mates: string[]; path: Pos[]; label: Pos }
export const lineText = (l: { wires: string[]; mates: string[] }) => (l.wires.length || !l.mates.length ? `${l.wires.length} wire${l.wires.length === 1 ? '' : 's'}` : 'mated')

/** Whether a line passes behind a box: through the inside of it. */
export const behind = (path: Pos[], box: Bounds): boolean => path.some((p, i) => inside(p, box) || (i > 0 && crosses(path[i - 1], p, box)))

/** The lines of all connections, from the side of one box to the side of the other: straight where
 *  nothing is between them, else round what is. A connection within a closed network is not drawn. */
export function lines(g: SystemGraph, { boxes, groups }: Layout): Line[] {
  const shut = new Map(groups.filter(x => !x.open).map(x => [x.name, x])), end = new Map<string, { key: string; box: Bounds }>()
  for (const b of boxes) { const x = b.hidden && shut.get(b.network); end.set(b.key, x ? { key: `network:${x.name}`, box: rect(x) } : { key: b.key, box: rect(b) }) }
  const out = new Map<string, Line & { a: Bounds; b: Bounds }>()
  for (const l of g.links) {
    const [a, b] = l.between.map(p => end.get(placeKey(p)))
    if (!a || !b || a.key === b.key) continue
    const key = [a.key, b.key].sort().join('|'), was = out.get(key)
    if (was) { was.links.push(l); was.wires = [...new Set([...was.wires, ...l.wires])]; was.mates = [...new Set([...was.mates, ...l.mates])] }
    else out.set(key, { id: l.id, links: [l], wires: l.wires, mates: l.mates, path: [], label: [0, 0], a: a.box, b: b.box })
  }
  const solid = [...new Map([...end.values()].map(e => [e.key, e.box])).values()], labels: Bounds[] = []
  return [...out.values()].map(({ a, b, ...l }) => ({ ...l, path: way(a, b, solid) })).map((l, i, all) => {
    const { path } = l, w = lineText(l).length * 6.8, len = distances(path), total = len[len.length - 1]
    // the label sits above its line, half way or as near to that as nothing else is in its place
    const at = (t: number): Pos => {
      const i = Math.max(1, len.findIndex(d => d >= total * t)), u = (total * t - len[i - 1]) / (len[i] - len[i - 1] || 1)
      return [path[i - 1][0] + (path[i][0] - path[i - 1][0]) * u, path[i - 1][1] + (path[i][1] - path[i - 1][1]) * u - 6]
    }
    const room = ([x, y]: Pos): Bounds => [x - w / 2, y - 10, x + w / 2, y + 3]
    const places = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8].map(at).filter(p => ![...solid, ...labels].some(r => overlap(room(p), r)))
    const label = places.find(p => !all.some((o, k) => k !== i && behind(o.path, room(p)))) ?? places[0] ?? at(0.5)
    labels.push(room(label))
    return { ...l, label }
  })
}
const overlap = (a: Bounds, b: Bounds) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** The way from box `a` to box `b`, clear of all the others and of themselves. */
function way(a: Bounds, b: Bounds, all: Bounds[]): Pos[] {
  type Side = { at: Pos; dir: Pos }
  const sides = ([l, t, r, u]: Bounds): Side[] => [{ at: [r, (t + u) / 2], dir: [1, 0] }, { at: [l, (t + u) / 2], dir: [-1, 0] },
    { at: [(l + r) / 2, u], dir: [0, 1] }, { at: [(l + r) / 2, t], dir: [0, -1] }]
  const out = ({ at, dir }: Side): Pos => [at[0] + dir[0] * CLEAR, at[1] + dir[1] * CLEAR]
  const long = (p: Pos[]) => distances(p)[p.length - 1]
  const pairs = sides(a).flatMap(p => sides(b).map(q => [p, q])), wide = (by: number) => all.map(([l, t, r, u]): Bounds => [l - by, t - by, r + by, u + by])
  const others = wide(CLEAR / 2).filter((_, i) => all[i] !== a && all[i] !== b)
  const ahead = (p: Side, q: Side) => (q.at[0] - p.at[0]) * p.dir[0] + (q.at[1] - p.at[1]) * p.dir[1] > 0
  const straight = pairs.filter(([p, q]) => ahead(p, q) && ahead(q, p)).map(([p, q]) => [p.at, q.at]).filter(p => !others.some(o => behind(p, o)))
  if (straight.length) return straight.sort((p, q) => long(p) - long(q))[0]
  const near = pairs.map(([p, q]) => [p.at, out(p), out(q), q.at]).sort((p, q) => long(p) - long(q))
  for (const by of [CLEAR - 1, 1]) {                                 // closer to them where they stand too close for more
    const solid = wide(by)
    let best: Pos[] | null = null, least = Infinity
    for (const [p, p1, q1, q] of near) {
      // Only what turns out to be in the way is gone round. The way so found is the shortest past all the
      // rest too; and until it is found it only gets longer, so one that is no shorter is given up.
      const walls: Bounds[] = []
      for (let line: Pos[] = [p, p1, q1, q]; long(line) < least;) {
        const more = solid.filter(s => !walls.includes(s) && behind(line.slice(1, -1), s))
        if (!more.length) { best = line; least = long(line); break }
        walls.push(...more)
        const mid = around(p1, q1, walls)
        if (!mid) break
        line = [p, ...mid, q]
      }
    }
    if (best) return best
  }
  return near[0]
}

/** The design with box `key` drawn at `pos`, and every other box where it is drawn now, so that what
 *  the person has laid out stays put as the design changes. One in a closed network keeps the place it
 *  had, if any. Boxes of things the design no longer has are forgotten. Nothing but `system_view` changes. */
export function placeBox(doc: Doc, all: Box[], key: string, pos: Pos): Doc {
  const at = (b: Box): Pos => (b.key === key ? [Math.round(pos[0]), Math.round(pos[1])] : [Math.round(b.pos[0]), Math.round(b.pos[1])])
  const kept = (kind: Box['kind']) => Object.fromEntries(all.filter(b => b.kind === kind && (b.saved || !b.hidden)).map(b => [b.id, at(b)]))
  const devices = kept('device'), connectors = kept('connector')
  return { ...doc, system_view: { ...(Object.keys(devices).length ? { devices } : {}), ...(Object.keys(connectors).length ? { connectors } : {}) } }
}

/** `system_view` as a file has it, kept only where it says something: a point is two numbers. */
export function readView(raw: unknown): SystemView | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const out: SystemView = {}
  for (const k of ['devices', 'connectors'] as const) {
    const m = (raw as Record<string, unknown>)[k]
    if (!m || typeof m !== 'object' || Array.isArray(m)) continue
    const pts = Object.entries(m).filter(([, p]) => Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && Number.isFinite(n)))
    if (pts.length) out[k] = Object.fromEntries(pts.map(([id, p]) => [String(id), [p[0], p[1]] as Pos]))
  }
  return Object.keys(out).length ? out : undefined
}

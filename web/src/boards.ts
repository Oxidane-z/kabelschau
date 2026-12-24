// A board added to a harness that has some already (kicad.add_board in src/kabelschau/kicad.py): what
// the dialog needs to know about the open design, and where the new connector goes on the canvas.
// Nothing here talks to the engine.
import { type Connector, type Doc, type Pos, bodyOf, center, footprint, mateOf, move, normalize, pinName, pinConnector, pinsOf } from './doc'
import type { Board, BoardPinState } from './model/answers'
import type { Half } from './boardWires'
import type { Wires } from './requests'

/** A net's name without the sheet path KiCad puts before it, which starts with a slash (kicad.base_name). */
export const baseName = (net = '') => (net.startsWith('/') ? net.slice(net.lastIndexOf('/') + 1) : net)
/** An id as the engine makes one of a name (kicad._id). */
export const idOf = (text: string, fallback: string) => text.replace(/[^0-9A-Za-z_-]+/g, '_').replace(/^_+|_+$/g, '') || fallback
/** `base`, or `base-2`, `base-3`… where it is taken (kicad._free). */
export function freeId(base: string, taken: Iterable<string>): string {
  const used = new Set(taken)
  let out = base
  for (let n = 2; used.has(out); n++) out = `${base}-${n}`
  return out
}

const filesOf = (x: { source?: Record<string, unknown> | { file?: string }; sources?: (Record<string, unknown> | { file?: string })[] }) =>
  new Set([x.source, ...(x.sources ?? [])].map(s => (s && typeof s.file === 'string' ? s.file : '')).filter(Boolean))

/** The boards of the design read from the same files as `board`: the physical boards of that design. */
export function sameDesign(doc: Doc, board: Board): string[] {
  const mine = filesOf(board)
  return (doc.devices ?? []).filter(d => [...filesOf(d)].some(f => mine.has(f))).map(d => d.id)
}

/** What a harness connector's pin carries, as far as the design says: the net of the board pin it
 *  meets, else the signal of a wire on it. A net named by the board's program itself (KiCad's Net-(…), `auto`) names nothing. */
export interface HarnessPin extends Half { pin: string; name: string; wires: string[]; /** the name is a wire's, not a board's */ wire?: boolean }
export function harnessPins(doc: Doc, connector: string): HarnessPin[] {
  const c = doc.connectors.find(x => x.id === connector)
  if (!c) return []
  const mate = mateOf(doc, connector)
  const byHarness = new Map<string, string>(), half = new Map<string, Half>()
  for (const [bp, hp] of Object.entries(mate?.binding.pins ?? {})) {
    const rec = mate!.iface.pins?.find(p => p.pin === bp)
    if (rec?.net && !rec.nc && !rec.nets && !rec.auto && !/^(Net-\(|unconnected-\()/.test(rec.net)) byHarness.set(String(hp), baseName(rec.net))
    if (rec?.pair && rec.polarity) half.set(String(hp), { pair: rec.pair, polarity: rec.polarity })
  }
  return pinsOf(doc, c).map(pin => {
    const wires = doc.wires.filter(w => [w.from, w.to].some(e => pinConnector(e) === connector && pinName(e) === pin))
    const name = byHarness.get(pin), signal = wires.find(w => w.signal)?.signal ?? ''
    return { pin, name: name ?? signal, wires: wires.map(w => w.id), ...(name === undefined && signal ? { wire: true } : {}), ...half.get(pin) }
  })
}

/** The harness connector's pins as the engine takes a board connector's (kicad.propose_wires). A wire's
 *  name does not say whose transmit line it is, so it is marked. */
export const partOf = (pins: HarnessPin[]) => ({ pins: pins.map(p => (p.name
  ? { pin: p.pin, state: 'net' as const, net: p.name, ...(p.wire ? { wire: true } : {}) } : { pin: p.pin, state: 'none' as const })) })

/** Wires proposed by net name, by harness pin: each to the board pin whose net has the same name. A
 *  name proposes a wire, nothing more; pins without one are left for the person. */
export function proposeOnto(pins: HarnessPin[], board: BoardPinState[]): Wires {
  const out: Wires = {}, taken = new Set<string>()
  for (const p of pins) {
    if (!p.name) continue
    const q = board.find(x => x.state === 'net' && !taken.has(x.pin) && baseName(x.net).toUpperCase() === p.name.toUpperCase())
    if (q) { out[p.pin] = { to: q.pin, basis: 'same net name' }; taken.add(q.pin) }
  }
  return out
}

/** The harness connector a new board connector most likely plugs into: one on a board of another
 *  design, with the most pins whose names the new connector's nets share; the first such. */
export function likelyPartner(doc: Doc, board: Board, pins: BoardPinState[]): string {
  const same = new Set(sameDesign(doc, board))
  const names = new Set(pins.filter(p => p.state === 'net').map(p => baseName(p.net).toUpperCase()))
  const score = (c: Connector) => {
    const dev = mateOf(doc, c.id)?.device.id
    return (dev && same.has(dev) ? -1000 : 0) + harnessPins(doc, c.id).filter(p => p.name && names.has(p.name.toUpperCase())).length
  }
  let best = doc.connectors[0]?.id ?? '', top = -Infinity
  for (const c of doc.connectors) { const s = score(c); if (s > top) { top = s; best = c.id } }
  return best
}

const overlaps = (a: number[], b: number[], pad = 16) => a[0] - pad < b[2] && b[0] - pad < a[2] && a[1] - pad < b[3] && b[1] - pad < a[3]
/** Whether the straight line from p to q passes through box b (sampled: boxes are large beside a step). */
const crosses = (p: Pos, q: Pos, b: number[]) => Array.from({ length: 25 }, (_, i) => i / 24)
  .some(t => { const x = p[0] + (q[0] - p[0]) * t, y = p[1] + (q[1] - p[1]) * t; return x > b[0] && x < b[2] && y > b[1] && y < b[3] })

/** The design the engine made, with the connector it added put on the canvas beside where its run
 *  starts: across from the runs already there, clear of every connector and run. Everything else
 *  keeps its place. */
export function placeAdded(raw: { connectors?: unknown }, connector: string, near: string, before: Doc): Doc {
  const at = center(before, near) ?? [0, 0]
  const tryAt = (pos: Pos) => {
    const r = { ...raw, connectors: (raw.connectors as Record<string, unknown>[]).map(c => (c.id === connector ? { ...c, pos } : c)) }
    return normalize(r)
  }
  const first = tryAt([at[0] + 240, at[1] - 40])
  const mine = first.connectors.find(c => c.id === connector)!, { w, h } = bodyOf(first, mine)
  const others = first.connectors.filter(c => c.id !== connector).map(c => footprint(first, c))
  const runs = before.topology.segments.map(s => s.between.map(id => center(before, id))).filter((r): r is [Pos, Pos] => !!r[0] && !!r[1])
  // the way the runs from `near` go, on average: the new one goes off square to it, or back from it
  const out = before.topology.segments.filter(s => s.between.includes(near))
    .map(s => center(before, s.between.find(x => x !== near) ?? near)).filter((p): p is Pos => !!p)
  const base = out.length ? Math.atan2(out.reduce((t, p) => t + p[1] - at[1], 0), out.reduce((t, p) => t + p[0] - at[0], 0)) : 0
  const turns = out.length ? [90, -90, 135, -135, 180, 45, -45, 0] : [0, 90, -90, 180]
  for (const r of [300, 450, 600, 800]) for (const deg of turns) {
    const a = base + deg * Math.PI / 180, c: Pos = [at[0] + r * Math.cos(a), at[1] + r * Math.sin(a)]
    const pos: Pos = [Math.round(c[0] - w / 2), Math.round(c[1] - h / 2)]
    const moved = move(first, connector, pos), box = footprint(moved, moved.connectors.find(x => x.id === connector)!)
    if (!others.some(o => overlaps(box, o)) && !runs.some(([p, q]) => crosses(p, q, box))) return tryAt(pos)
  }
  return first
}

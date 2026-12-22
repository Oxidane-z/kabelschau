// A board added to a harness that has some already (kicad.add_board in src/kabelschau/kicad.py): what
// the dialog needs to know about the open design, and where the new connector goes on the canvas.
// Nothing here talks to the engine.
import { type Connector, type Doc, type Pos, center, footprint, mateOf, move, normalize, pinName, pinConnector, pinsOf } from './doc'
import type { Board, BoardPinState } from './BoardHarness'
import type { Wires } from './requests'

const baseName = (net = '') => net.slice(net.lastIndexOf('/') + 1)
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
 *  meets, else the signal of a wire on it. A net named by KiCad itself (Net-(…)) names nothing. */
export interface HarnessPin { pin: string; name: string; wires: string[] }
export function harnessPins(doc: Doc, connector: string): HarnessPin[] {
  const c = doc.connectors.find(x => x.id === connector)
  if (!c) return []
  const mate = mateOf(doc, connector)
  const byHarness = new Map<string, string>()
  for (const [bp, hp] of Object.entries(mate?.binding.pins ?? {})) {
    const rec = mate!.iface.pins?.find(p => p.pin === bp)
    if (rec?.net && !rec.nc && !rec.nets && !/^(Net-\(|unconnected-\()/.test(rec.net)) byHarness.set(String(hp), baseName(rec.net))
  }
  return pinsOf(doc, c).map(pin => {
    const wires = doc.wires.filter(w => [w.from, w.to].some(e => pinConnector(e) === connector && pinName(e) === pin))
    return { pin, name: byHarness.get(pin) ?? wires.find(w => w.signal)?.signal ?? '', wires: wires.map(w => w.id) }
  })
}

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

const overlaps = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]

/** The design the engine made, with the connector it added put on the canvas beside where its run
 *  starts, clear of every other connector. Everything else keeps its place. */
export function placeAdded(raw: Record<string, unknown>, connector: string, near: string, before: Doc): Doc {
  const at = center(before, near) ?? [0, 0]
  const tryAt = (pos: Pos) => {
    const r = { ...raw, connectors: (raw.connectors as Record<string, unknown>[]).map(c => (c.id === connector ? { ...c, pos } : c)) }
    return normalize(r)
  }
  const first = tryAt([at[0] + 240, at[1] - 40])
  const others = first.connectors.filter(c => c.id !== connector).map(c => footprint(first, c))
  for (let k = 0; k < 24; k++) {
    const step = Math.ceil(k / 2) * (k % 2 ? 1 : -1)
    for (const dx of [240, 480]) {
      const pos: Pos = [at[0] + dx, at[1] - 40 + step * 140]
      const moved = move(first, connector, pos), c = moved.connectors.find(x => x.id === connector)!
      if (!others.some(o => overlaps(footprint(moved, c), o))) return tryAt(pos)
    }
  }
  return first
}

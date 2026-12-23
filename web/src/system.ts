// The system: the boards, the harness connectors that mate none, and what joins them, as the engine
// derives it (src/kabelschau/system.py, `report.system`). Connectivity is never kept here: only where
// the System view draws each box (`system_view` in the design), which changes nothing else.
import type { Doc, EndRow, Pos, Report } from './doc'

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
export interface Box { key: string; kind: 'device' | 'connector'; id: string; w: number; h: number; pos: Pos; saved: boolean }
export const placeKey = (p: Place) => ('device' in p ? `device:${p.device}` : `connector:${p.connector}`)

/** Every box to draw, where the design puts it, or else laid out: each system network in a band of
 *  its own, and within it columns by how far each box is from the busiest one. */
export function boxes(doc: Doc, g: SystemGraph): Box[] {
  const saved = doc.system_view ?? {}
  const list: Box[] = [
    ...g.devices.map(d => ({ key: `device:${d.id}`, kind: 'device' as const, id: d.id, w: BOX_W,
      h: HEAD_H + ROW_H * Math.max(1, d.interfaces.length) + 8, pos: [0, 0] as Pos, saved: false })),
    ...g.connectors.filter(c => !c.device).map(c => ({ key: `connector:${c.id}`, kind: 'connector' as const, id: c.id, w: LOOSE_W,
      h: HEAD_H, pos: [0, 0] as Pos, saved: false })),
  ]
  const network = (b: Box) => (b.kind === 'connector' ? g.connectors.find(c => c.id === b.id)?.network
    : g.connectors.find(c => c.device === b.id && c.network)?.network) ?? ''
  const near = new Map<string, string[]>()
  for (const l of g.links) {
    const [a, b] = l.between.map(placeKey)
    near.set(a, [...(near.get(a) ?? []), b]); near.set(b, [...(near.get(b) ?? []), a])
  }
  const bands = [...new Set(list.map(network))].sort()
  let top = 40
  for (const band of bands) {
    const mine = list.filter(b => network(b) === band)
    const left = new Set(mine.map(b => b.key)), columns: Box[][] = []
    while (left.size) {
      // a part of the band not reached yet: from its busiest box, outwards
      const start = mine.filter(b => left.has(b.key)).sort((a, b) => (near.get(b.key)?.length ?? 0) - (near.get(a.key)?.length ?? 0))[0]
      let layer = [start.key], depth = 0
      left.delete(start.key)
      while (layer.length) {
        (columns[depth] ??= []).push(...layer.map(k => mine.find(b => b.key === k)!))
        const next = layer.flatMap(k => near.get(k) ?? []).filter((k, i, all) => left.has(k) && all.indexOf(k) === i)
        next.forEach(k => left.delete(k))
        layer = next; depth++
      }
    }
    let bottom = top
    columns.forEach((col, i) => {
      let y = top
      for (const b of col) { b.pos = [40 + i * 300, y]; y += b.h + 28 }
      bottom = Math.max(bottom, y)
    })
    top = bottom + 60
  }
  for (const b of list) {
    const p = b.kind === 'device' ? saved.devices?.[b.id] : saved.connectors?.[b.id]
    if (p) { b.pos = p; b.saved = true }
  }
  return list
}

/** The design with box `key` drawn at `pos`, and every other box where it is drawn now, so that what
 *  the person has laid out stays put as the design changes. Boxes of things the design no longer has
 *  are forgotten. Nothing but `system_view` changes. */
export function placeBox(doc: Doc, all: Box[], key: string, pos: Pos): Doc {
  const at = (b: Box): Pos => (b.key === key ? [Math.round(pos[0]), Math.round(pos[1])] : [Math.round(b.pos[0]), Math.round(b.pos[1])])
  const devices = Object.fromEntries(all.filter(b => b.kind === 'device').map(b => [b.id, at(b)]))
  const connectors = Object.fromEntries(all.filter(b => b.kind === 'connector').map(b => [b.id, at(b)]))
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

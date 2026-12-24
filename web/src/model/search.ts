import { placeOf } from '../loose'
import { pinConnector } from './geometry'
import type { Net } from './report'
import type { Doc, Sel, Style } from './types'

// Finding something in a design by a text: for the search of the editor (Search.tsx) and for the command `find`.
// What can be found is listed once for a design (`namedIn`), and looked through at every key press (`search`).

/** Everything with a name in the design itself. */
export const KINDS = ['connector', 'wire', 'cable', 'signal', 'part', 'segment', 'splice', 'board', 'node', 'loose', 'label', 'finished-cable'] as const
/** A net is not in the design: the engine works out what is joined, so nets are found only where its report is. */
export type Kind = typeof KINDS[number] | 'net'
export interface Found {
  kind: Kind; id: string; /** what else to tell it by, in a line */ text: string
  item?: unknown
  /** of a signal, a net, a cable or a finished cable: its wires */ wires?: string[]
  /** of a part number: the connectors, wires, cables, segments and labels it is for */ used_by?: string[]
  /** of a board: the connectors that plug into it */ connectors?: string[]
}
/** One of them as it is looked through: all that is written on it, first its id. */
export interface Named { found: Found; says: string[]; /** `says` in lower case */ low: string[]; /** beside each: a part number without its dashes and spaces, else '' */ plain: string[] }
/** `rank`: 0 is the best. `by` is what matched, where that is neither its id nor in its line. */
export interface Hit { found: Found; rank: number; by?: string }

const lower = (v: unknown) => String(v ?? '').toLowerCase()
const plainly = (v: unknown) => lower(v).replace(/[^\p{L}\p{N}]+/gu, '')
const line = (...of: unknown[]) => of.filter(Boolean).join(' · ')
const same = (a: string[], b: string[]) => a.length === b.length && a.every(x => b.includes(x))

/** What is ordered with a connector of this model, besides itself. */
const along = (s: Style): [is: string, number: string | undefined][] => [
  ['terminal', s.terminal], ['seal', s.seal], ['plug', s.plug], ...(s.terminals ?? []).flatMap(t => [['terminal', t.part], ['seal', t.seal]] as [string, string | undefined][])]

/** Everything with a name in a design, and the nets of its report if that is there. */
export function namedIn(doc: Doc, nets: readonly Net[] = []): Named[] {
  const all: Named[] = []
  const add = (found: Found, says: unknown[] = [], numbers: unknown[] = []) => {
    const given = (of: unknown[]) => of.filter(v => v != null && v !== '').map(String), own = [found.id, ...given(says)], ordered = given(numbers)
    all.push({ found, says: [...own, ...ordered], low: [...own, ...ordered].map(lower), plain: [...own.map(() => ''), ...ordered.map(plainly)] })
  }
  const styles = new Map(doc.styles.map(s => [s.id, s])), wires = new Set(doc.wires.map(w => w.id))
  const signals = new Map<string, string[]>(), parts = new Map<string, { maker: string; is: string; used: Set<string> }>()
  for (const w of doc.wires) if (w.signal) signals.set(w.signal, [...signals.get(w.signal) ?? [], w.id])
  const part = (number: unknown, maker: unknown, used: string[], is: unknown = '') => {
    if (!number) return
    const p = parts.get(String(number)) ?? { maker: String(maker ?? ''), is: String(is ?? ''), used: new Set<string>() }
    for (const id of used) p.used.add(id)
    parts.set(String(number), p)
  }

  for (const c of doc.connectors) {
    const s = styles.get(c.style ?? '')
    add({ kind: 'connector', id: c.id, text: line(c.label, s?.model ?? c.style), item: c }, [c.label, s?.model, c.style], s && [s.part, ...along(s).map(([, number]) => number)])
  }
  for (const w of doc.wires) add({ kind: 'wire', id: w.id, text: line(w.signal, `${w.from} – ${w.to}`), item: w }, [w.signal, w.from, w.to, w.color, w.twist], [w.part])
  for (const c of doc.cables ?? []) add({ kind: 'cable', id: c.id, text: [c.type, c.maker, c.part].filter(Boolean).join(' '), item: c, wires: doc.wires.filter(w => w.cable === c.id).map(w => w.id) }, [c.type, c.maker], [c.part])
  for (const f of doc.finished_cables ?? []) {
    const on = (end: string) => f.ends.includes(placeOf(doc, end) ?? '')
    add({ kind: 'finished-cable', id: f.id, text: line([f.maker, f.part].filter(Boolean).join(' '), f.ends.join(' – ')), item: f, wires: doc.wires.filter(w => on(w.from) && on(w.to)).map(w => w.id) }, [f.ends.join(' – '), f.maker], [f.part])
  }
  // what the engine said of a wire or connector that is gone since is of no use, nor is a signal that is one net and has its name
  const there = new Set(doc.connectors.map(c => c.id))
  const joined = nets.map(n => ({ ...n, wires: n.wires.filter(w => wires.has(w)), pins: n.pins.filter(p => there.has(pinConnector(p) ?? '')) })).filter(n => n.wires.length || n.pins.length)
  for (const [id, on] of signals) if (!joined.some(n => n.name === id && same(n.wires, on))) add({ kind: 'signal', id, text: `on ${on.join(', ')}`, wires: on })
  for (const n of joined) add({ kind: 'net', id: n.name, text: n.pins.join(', '), item: n, wires: n.wires }, n.signals)

  for (const s of doc.topology.segments) add({ kind: 'segment', id: s.id, text: `${s.between.join(' – ')}${s.length_mm ? `, ${s.length_mm} mm` : ', no length'}`, item: s }, [s.between.join(' – '), s.covering], [s.covering_part])
  for (const s of doc.splices) add({ kind: 'splice', id: s.id, text: line(s.label, `at ${s.at}`), item: s }, [s.label])
  for (const d of doc.devices ?? []) {
    const own = new Set((d.interfaces ?? []).map(i => i.id)), refs = (d.interfaces ?? []).map(i => i.ref)
    add({ kind: 'board', id: d.id, text: line(d.name, ...refs), connectors: (doc.bindings ?? []).filter(b => own.has(b.interface)).map(b => b.connector) }, [d.name, ...refs])
  }
  for (const n of doc.topology.nodes) add({ kind: 'node', id: n.id, text: '', item: n })
  for (const e of doc.loose_ends ?? []) add({ kind: 'loose', id: e.id, text: line(e.goes_to, `at ${e.at}`), item: e }, [e.goes_to])
  for (const l of doc.labels ?? []) add({ kind: 'label', id: l.id, text: line(l.text, `on ${l.where}`), item: l }, [l.text, l.where], [l.part])
  // the parts last: where a part is comes before its number
  for (const s of doc.styles) {
    const on = doc.connectors.filter(c => c.style === s.id).map(c => c.id)
    part(s.part, s.maker, on, s.model)
    for (const [is, number] of along(s)) part(number, s.maker, on, `${is} of ${s.model ?? s.id}`)
  }
  for (const x of [...doc.wires, ...doc.cables ?? [], ...doc.finished_cables ?? [], ...doc.labels ?? []]) part(x.part, x.maker, [x.id])
  for (const s of doc.topology.segments) part(s.covering_part, s.covering_maker, [s.id], s.covering)
  for (const x of doc.parts ?? []) part(x.part, x.maker, [], x.item)
  for (const [id, p] of parts) add({ kind: 'part', id, text: line(p.maker, p.is), used_by: [...p.used] }, [p.maker, p.is], [id])
  return all
}

const LETTER = /[\p{L}\p{N}]/u
/** How a text has `want` in it: 3 as a word, 4 at the start of one, 5 inside one; 9 not at all. */
function within(text: string, want: string): number {
  let best = 9
  for (let at = text.indexOf(want); at >= 0 && best > 3; at = text.indexOf(want, at + 1)) {
    const start = !at || !LETTER.test(text[at - 1]), next = text[at + want.length]
    best = Math.min(best, !start ? 5 : next && LETTER.test(next) ? 4 : 3)
  }
  return best
}

/** What the text finds, the best first: what is called exactly that, what has exactly that written on it, an id that
 *  starts with it, then what has it as a word, at the start of a word, and inside one; last what has each of several
 *  words, or a part number written with other dashes. Of the same rank, in the order of the design. */
export function search(names: readonly Named[], text: string, kinds?: readonly Kind[]): Hit[] {
  const want = lower(text).trim(), words = want.split(/\s+/), plain = plainly(want), hits: Hit[] = []
  if (!want) return hits
  for (const { found, says, low, plain: numbers } of names) {
    if (kinds && !kinds.includes(found.kind)) continue
    let rank = low[0] === want ? 0 : low[0].startsWith(want) ? 2 : 9, at = 0
    for (let i = 0; i < low.length && rank; i++) {
      const r = i && low[i] === want ? 1 : within(low[i], want)
      if (r < rank) { rank = r; at = i }
    }
    if (rank === 9) {
      const all = words.length > 1 && words.every(w => low.some(t => t.includes(w)))
      if (!all) at = plain.length > 3 ? numbers.findIndex(n => n.includes(plain)) : -1
      if (at < 0) continue
      rank = 6
    }
    hits.push({ found, rank, ...(says[at] !== found.id && !found.text.includes(says[at]) && { by: says[at] }) })
  }
  return hits.sort((a, b) => a.rank - b.rank)
}

/** The hits under their kinds. The kind with the best one is first, so the best of all is the first of the first. */
export function byKind(hits: readonly Hit[]): { kind: Kind; hits: Hit[] }[] {
  const groups = new Map<Kind, Hit[]>()
  for (const h of hits) groups.set(h.found.kind, [...groups.get(h.found.kind) ?? [], h])
  return [...groups].map(([kind, hits]) => ({ kind, hits }))
}

/** Where on the canvas something found is: an item, or the way of several wires. Null for what is not drawn, as a
 *  cable without a wire, or a part that is only in the bill of materials. */
export function placeOfFound(doc: Doc, { kind, id, item, wires = [], connectors = [] }: Found): NonNullable<Sel> | { wires: string[] } | null {
  const way = (wires: string[], otherwise: Sel = null) => (wires.length > 1 ? { wires } : wires.length ? { kind: 'wire' as const, id: wires[0] } : otherwise)
  const end = (at: string | undefined): Sel => (at === undefined ? null : { kind: doc.connectors.some(c => c.id === at) ? 'connector' : 'node', id: at })
  switch (kind) {
    case 'connector': case 'wire': case 'segment': case 'splice': case 'node': case 'loose': return { kind, id }
    case 'cable': case 'signal': return way(wires)
    case 'net': { const [pin] = (item as Net).pins; return way(wires, pin ? { kind: 'pin', id: pin } : null) }
    case 'finished-cable': return way(wires, end((item as { ends: string[] }).ends[0]))
    case 'board': return way(doc.wires.filter(w => [w.from, w.to].some(e => connectors.includes(pinConnector(e) ?? ''))).map(w => w.id), end(connectors[0]))
    case 'label': {
      const where = (item as { where: string }).where, on = where.replace(/\.(from|to)$/, '')
      return doc.topology.segments.some(s => s.id === where) ? { kind: 'segment', id: where } : doc.wires.some(w => w.id === on) ? { kind: 'wire', id: on } : null
    }
    case 'part': return null
  }
}

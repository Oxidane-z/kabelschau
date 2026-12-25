// What a changed list of connections wants of a harness that is there, done to it: the edits that the engine worked out
// for the changes a person chose (src/kabelschau/remade.py), each with the function that the command for it has too. A
// wire keeps its id, its label, its colour and all else that nobody named. Nothing here talks to the engine.
import { type Edit, setFinished } from './bought'
import { retire } from './ids'
import { coloured, twisted } from './made'
import { ofType, toCoax } from './model/coax'
import { patchConnector, patchSegment, patchWire, remove, setEach } from './model/edit'
import { pinConnector, pinKey } from './model/geometry'
import type { LineEdit } from './model/operations.generated'
import { replaceConnector, replacement } from './model/replace'
import { type Moved, moveShields } from './model/rewire'
import { twistsOf, untwist } from './model/twist'
import type { Connector, Doc, ListedRow, Wire } from './model/types'

type Of<K extends LineEdit['do']> = Extract<LineEdit, { do: K }>
export interface Remade { ok: true; doc: Doc; /** what went with it, or could not come along, in sentences */ notes: string[] }

const rowOf = (doc: Doc, id: string): ListedRow | undefined => doc.connections?.rows?.find(r => String(r.id) === id)

/** Wires on other pins, all of them at once, so that two can change places. The end of a shield goes with its wire. */
function repinned(doc: Doc, edits: Of<'pins'>[]): Remade {
  const moved: Moved[] = edits.flatMap(e => {
    const w = doc.wires.find(x => x.id === e.wire)
    return w ? (['from', 'to'] as const).filter(end => pinKey(doc, w[end]) !== pinKey(doc, e[end])).map(end => ({ wire: w.id, end, was: w[end], now: e[end] })) : []
  })
  const next = moved.reduce((d, m) => patchWire(d, m.wire, { [m.end]: m.now }), doc)
  return [...new Set(moved.flatMap(m => pinConnector(m.was) ?? []))].reduce<Remade>((r, at) => {
    const s = moveShields(doc, r.doc, at, moved.filter(m => pinConnector(m.was) === at), [])
    return { ok: true, doc: s.doc, notes: [...r.notes, ...s.doubts] }
  }, { ok: true, doc: next, notes: [] })
}

/** A new wire of a line: of the coax or in the twist the others of it are in. */
function added(doc: Doc, { line, new: raw }: Of<'add'>, colours: boolean): Doc {
  const wire = raw as Wire, row = rowOf(doc, line), next = { ...doc, wires: [...doc.wires, wire] }
  if (!row?.made) return next
  if (row.kind === 'coax') return toCoax(next, wire.id, undefined, row.type ? String(row.type) : undefined)
  const mine = new Set(row.made.wires.map(w => w.id)), groups = [...twistsOf(doc)].filter(([, t]) => !t.said.pair && t.wires.every(w => mine.has(w.id)))
  const joined = row.kind === 'twisted' && groups.length === 1 ? patchWire(next, wire.id, { twist: groups[0][0] }) : next
  return colours && row.kind !== 'finished' ? coloured(joined, row, row.made, [wire.id]) : joined
}

/** Another connector model, at another connector of the board: what is on its pins goes by the map, and the rest by the rules. */
function replaced(doc: Doc, e: Of<'replace'>): Remade {
  const p = replacement(doc, e.connector, { style: e.style }, e.map), r = replaceConnector(doc, e.connector, { style: e.style }, p.map)
  const pins = Object.fromEntries(Object.entries(e.pins).map(([board, pin]) => [board, /^\d+$/.test(pin) ? Number(pin) : pin]))
  // that the board connector it leaves is met no more is what was asked for
  const named = e.label === undefined ? r.doc : patchConnector(r.doc, e.connector, { label: e.label || undefined })
  return { ok: true, notes: r.lost.filter(l => l.what !== 'board').map(l => l.says),
    doc: { ...named, bindings: (r.doc.bindings ?? []).map(b => (b.connector === e.connector ? { ...b, interface: e.interface, pins: pins as typeof b.pins } : b)) } }
}

function one(doc: Doc, e: Exclude<LineEdit, { do: 'pins' }>, colours: boolean): Remade | Extract<Edit, { ok: false }> {
  const to = (next: Doc): Remade => ({ ok: true, doc: next, notes: [] }), over = (next: Edit) => (next.ok ? to(next.doc) : next)
  switch (e.do) {
    case 'wire': { const set = Object.fromEntries(Object.entries(e.set).map(([k, v]) => [k, v ?? undefined])); return to(setEach(doc, new Map(e.wires.map(w => [w, set])))[0]) }
    case 'add': return to(added(doc, e, colours))
    case 'length': {
      const run = doc.topology.segments.find(s => s.id === e.run), whole = doc.finished_cables?.find(f => run?.between.every(x => f.ends.includes(x)))
      const next = patchSegment(doc, e.run, { length_mm: e.length_mm })
      return whole ? over(setFinished(next, whole.id, { length_mm: e.length_mm })) : to(next)
    }
    case 'twist': { const made = rowOf(doc, e.line)?.made; return to(!e.on || !made ? untwist(doc, e.wires) : twisted(doc, { ...made, wires: made.wires.filter(w => e.wires.includes(w.id)) })) }
    case 'type':
      return e.kind === 'coax' ? to({ ...doc, cables: doc.cables?.map(c => (e.cables.includes(c.id) ? ofType(c, e.type) : c)) })
        : e.cables.reduce<ReturnType<typeof over>>((r, id) => (r.ok ? over(setFinished(r.doc, id, { part: e.type })) : r), to(doc))
    case 'remove':
      return to([...e.wires.map(id => ({ kind: 'wire' as const, id })), ...e.runs.map(id => ({ kind: 'segment' as const, id })), ...e.connectors.map(id => ({ kind: 'connector' as const, id })),
        ...e.nodes.map(id => ({ kind: 'node' as const, id }))].reduce<Doc>(remove, doc))
    case 'replace': return replaced(doc, e)
    case 'lead': {
      const at = (x: string) => (x === e.from ? e.to : x), next = e.runs.reduce((d, id) => { const s = d.topology.segments.find(x => x.id === id); return s ? patchSegment(d, id, { between: [at(s.between[0]), at(s.between[1])] }) : d }, doc)
      const whole = next.finished_cables?.find(f => f.ends.includes(e.from))
      return whole ? over(setFinished(next, whole.id, { ends: whole.ends.map(at) })) : to(next)
    }
  }
}

/** `doc` with the edits done, in their order. A number that something had is given to nothing else on the way. */
export function carryOut(doc: Doc, edits: LineEdit[], colours = false): Remade | Extract<Edit, { ok: false }> {
  let out: Remade = { ok: true, doc, notes: [] }
  for (let i = 0; i < edits.length;) {
    const pins: Of<'pins'>[] = []
    for (let e = edits[i]; e?.do === 'pins'; e = edits[i]) { pins.push(e); i++ }
    const r = pins.length ? repinned(out.doc, pins) : one(out.doc, edits[i++] as Exclude<LineEdit, { do: 'pins' }>, colours)
    if (!r.ok) return r
    out = { ok: true, doc: retire(out.doc, r.doc), notes: [...out.notes, ...r.notes] }
  }
  return out
}

/** A connector that was made anew under the id it had stands where it stood. */
export function backInPlace(before: Doc, edited: Doc, doc: Doc): Doc {
  const there = new Set(edited.connectors.map(c => c.id)), was = new Map(before.connectors.filter(c => !there.has(c.id)).map(c => [c.id, c]))
  const place = ({ pos, exit, rot }: Connector) => ({ pos, ...(exit && { exit }), ...(rot && { rot }) })
  return doc.connectors.reduce((d, c) => { const old = was.get(c.id); return old?.pos ? patchConnector(d, c.id, place(old)) : d }, doc)
}

import type { Doc } from './doc'
import { legOf, nextId } from './ids'

// What a person gives for the harness calculations, and what the engine (src/kabelschau/calc.py) makes
// of it. Nothing is worked out here: the editor only keeps the inputs and shows the results.

/** A wire's or a cable's figures, from its datasheet or a measurement. `ohm_per_m` is of one conductor
 *  (of each core, on a cable); the others, on a cable, are of the whole cable. */
export interface Figures { ohm_per_m?: number; g_per_m?: number; od_mm?: number; /** least bend radius */ min_bend_mm?: number }
export const FIGURES = ['ohm_per_m', 'g_per_m', 'od_mm', 'min_bend_mm'] as const

/** A direct current through known pins: out from the source at `supply[0]` to the load at `supply[1]`,
 *  back from the load at `return[0]` to the source at `return[1]`. `contact_ohm` is that of one contact. */
export interface Load { id: string; name?: string; supply: string[]; return: string[]; amps?: number; contact_ohm?: number; [k: string]: unknown }

// What the engine makes of them (`report().calculations`). `Need` is something a result would need, in words, and the
// wires, pins, segments or loads it is about.
export type { Bundle, Calculations, Lacking as Need, LoadRow, LoadWire, Mass, MassRow } from './model/report.generated'

const withLoads = (doc: Doc, loads: Load[]): Doc => {
  const { loads: _l, ...rest } = doc
  return loads.length ? { ...rest, loads } : rest
}

export function addLoad(doc: Doc, load: Omit<Load, 'id'>): [Doc, string] {
  const id = nextId(doc, 'LD')
  const said = Object.fromEntries(Object.entries(load).filter(([, v]) => v !== undefined && v !== ''))
  return [withLoads(doc, [...(doc.loads ?? []), { id, ...said } as Load]), id]
}

/** A value of undefined or '' takes the field away. */
export const patchLoad = (doc: Doc, id: string, p: Partial<Load>): Doc => withLoads(doc, (doc.loads ?? []).map(l => {
  if (l.id !== id) return l
  return Object.fromEntries(Object.entries({ ...l, ...p }).filter(([, v]) => v !== undefined && v !== '')) as Load
}))
export const removeLoad = (doc: Doc, id: string): Doc => withLoads(doc, (doc.loads ?? []).filter(l => l.id !== id))

/** Without the loads at any of these ends. */
export function dropLoads(doc: Doc, ends: string[]): Doc {
  const at = (l: Load) => [...legOf(l, 'supply'), ...legOf(l, 'return')].some(p => ends.includes(p))
  return doc.loads?.some(at) ? withLoads(doc, doc.loads.filter(l => !at(l))) : doc
}

/** Without the loads on a pin of a connector of `before` that has gone. */
export function pruneLoads(before: Doc, doc: Doc): Doc {
  const here = new Set(doc.connectors.map(c => c.id)), left = new Set(before.connectors.map(c => c.id).filter(id => !here.has(id)))
  const gone = (l: Load) => [...legOf(l, 'supply'), ...legOf(l, 'return')].some(p => p.includes('.') && left.has(p.slice(0, p.lastIndexOf('.'))))
  return doc.loads?.some(gone) ? withLoads(doc, doc.loads.filter(l => !gone(l))) : doc
}

/** Whether a wire is a core of a cable the design describes, which then has its own mass, diameter and
 *  bend radius (as `calc._cable` in the engine). */
export const coreOf = (doc: Doc, wire: { cable?: string }) => doc.cables?.find(c => c.id === wire.cable)

/** A wire's size as text, as the engine's `wire_gauge` says it; '' for none. */
export const sizeOf = (w: { awg?: number; mm2?: number }) => w.awg != null ? `AWG ${w.awg}` : w.mm2 != null ? `${w.mm2} mm²` : ''

/** The figures of wire `id` given to every other loose wire of its size, where that wire has none of its
 *  own. Returns how many wires took one. */
export function shareFigures(doc: Doc, id: string): [Doc, number] {
  const from = doc.wires.find(w => w.id === id)
  if (!from || coreOf(doc, from)) return [doc, 0]
  let n = 0
  const wires = doc.wires.map(w => {
    if (w === from || coreOf(doc, w) || w.awg !== from.awg || w.mm2 !== from.mm2 || (w.type ?? '') !== (from.type ?? '')) return w
    const add = Object.fromEntries(FIGURES.filter(k => from[k] != null && w[k] == null).map(k => [k, from[k]]))
    if (!Object.keys(add).length) return w
    n++
    return { ...w, ...add }
  })
  return n ? [{ ...doc, wires }, n] : [doc, 0]
}

// What the engine made of the certain lines of a list of connections (src/kabelschau/making.py), as what the list calls
// it: a coax, a twist, a cable that is bought finished; and the colours of the wires. Nothing here talks to the engine.
import { baseName, harnessPins } from './boards'
import { declaredPairs } from './boardWires'
import { type Edit, addFinished } from './bought'
import { toCoax } from './model/coax'
import { wireCss } from './model/colors'
import { pinName } from './model/geometry'
import { twist } from './model/twist'
import type { Doc, LineMade, ListedRow, Style } from './model/types'
import { NO_LOOK, looksOf } from './requests'

/** The colour a connector model gives a pin, where its pinout is fixed (Qwiic, Grove). */
export const pinColour = (s: Style | undefined, pin: string | undefined) => (pin && /^\d+$/.test(pin) ? s?.colors?.[Number(pin) - 1] : undefined)

/** The wires a line was made into, as the design has them. */
const wiresOf = (doc: Doc, made: LineMade) => { const ids = made.wires.map(w => w.id); return doc.wires.filter(w => ids.includes(w.id)) }

/** Twisted, as the list says: each two wires that a board declares to be a differential pair, and the others together. */
export function twisted(doc: Doc, made: LineMade): Doc {
  const [a, b] = made.ends.map(e => harnessPins(doc, e.connector)), wires = wiresOf(doc, made)
  const pairs = declaredPairs(wires.map(w => [a.find(p => p.pin === pinName(w.from)), b.find(p => p.pin === pinName(w.to))])).map(two => two.map(i => wires[i].id))
  const others = wires.map(w => w.id).filter(id => !pairs.flat().includes(id))
  const next = pairs.reduce((d, two) => twist(d, two, { pair: true })[0], doc)
  return others.length > 1 ? twist(next, others)[0] : next
}

/** A colour for each wire of a line, as a harness between two boards gives them: the one its pin has already, by a wire
 *  that is there or by the pinout of its connector, else by the names of the nets. The record of the line has it too.
 *  With `only`, no more than these wires get one. */
export function coloured(doc: Doc, row: ListedRow, made: LineMade, only?: string[]): Doc {
  const [a, b] = made.ends.map(e => ({ pins: harnessPins(doc, e.connector), style: doc.styles.find(s => s.id === e.style) }))
  const to = Object.fromEntries(wiresOf(doc, made).map(w => [pinName(w.from), { id: w.id, pin: pinName(w.to) }]))
  const has = (on: string[]) => doc.wires.find(w => on.includes(w.id) && w.color && wireCss(w.color) !== wireCss())?.color
  const looks = looksOf({ ...NO_LOOK, colour: true }, a.pins.map(p => {
    const far = b.pins.find(q => q.pin === to[p.pin]?.pin)
    return { pin: p.pin, net: baseName(p.name || far?.name), color: has(p.wires) ?? has(far?.wires ?? []) ?? pinColour(a.style, p.pin) ?? pinColour(b.style, far?.pin) }
  }), Object.keys(to))
  const colour = Object.fromEntries(Object.entries(looks).flatMap(([pin, { color }]) => (color && (only?.includes(to[pin].id) ?? true) ? [[to[pin].id, color]] : [])))
  const give = <W extends { id: string }>(w: W): W => (colour[w.id] ? { ...w, color: colour[w.id] } : w)
  return { ...doc, wires: doc.wires.map(give), connections: { ...doc.connections, rows: doc.connections!.rows!.map(r => (r.id === row.id ? { ...r, made: { ...made, wires: made.wires.map(give) } } : r)) } }
}

/** `doc`, in which the engine made the lines `ids` of the list, with each as what it is. */
export function finishMade(doc: Doc, ids: string[], colours: boolean): Edit {
  let out = doc
  for (const row of doc.connections?.rows?.filter(r => r.made && ids.includes(String(r.id))) ?? []) {
    const made = row.made!, part = row.type ? String(row.type) : undefined
    if (row.kind === 'coax') out = made.wires.reduce((d, w) => toCoax(d, w.id, undefined, part), out)
    else if (row.kind === 'finished') {
      const r = addFinished(out, { ends: made.ends.map(e => e.connector), part, length_mm: Number(row.length_mm) || undefined })
      if (!r.ok) return r
      out = r.doc
    } else {
      if (row.kind === 'twisted') out = twisted(out, made)
      if (colours) out = coloured(out, row, made)
    }
  }
  return { ok: true, doc: out }
}

/** The connectors a made line ends at, as `fc-J1 to sensor-A-J1`, with its wires, for a person. */
export const madeText = ({ made }: ListedRow): string => (Array.isArray(made?.wires) && made.wires.length ? `${made.wires.length} wire${made.wires.length === 1 ? '' : 's'} (${
  made.wires.map(w => w.id).join(', ')}) on ${[made.runs ?? []].flat().join(', ')}` : '')

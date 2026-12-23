// What a selection lights up, and which wires are on which pin.
import { type Doc, type Report, type Sel, type Wire, pairMates, pinConnector, pinKey } from '../doc'

/** The wires on each pin, by the cavity each end is on, as the engine counts them: J1.01 and J1.1 are
 *  one pin, and so are J1.C and J1.3 on a model that names pin 3 C. */
export function wiresByPin(doc: Doc): Map<string, Wire[]> {
  const m = new Map<string, Wire[]>()
  for (const w of doc.wires) for (const end of [w.from, w.to]) { const k = pinKey(doc, end); m.set(k, [...(m.get(k) ?? []), w]) }
  return m
}

/** Everything electrically or physically tied to the selection lights up. */
export function litBy(doc: Doc, report: Report | null, wiresAt: Map<string, Wire[]>, sel: Sel, focus?: string[] | null, mates?: string[] | null) {
  const pins = new Set<string>(), segs = new Set<string>(), wires = new Set<string>(), met = new Set<string>(sel ? [] : mates ?? [])
  if (!sel && !focus?.length && !met.size) return { pins, segs, wires, met }
  let list: Wire[] = []
  if (!sel) list = doc.wires.filter(w => focus?.includes(w.id))       // exactly these wires: no partner, no net
  else if (sel.kind === 'wire') {
    list = doc.wires.filter(w => w.id === sel.id)          // one wire: its own run, and its partner's in a differential pair
    list = [...list, ...pairMates(doc, sel.id)]
  } else if (sel.kind === 'pin' || sel.kind === 'splice' || sel.kind === 'loose') {
    const seed = wiresAt.get(sel.id) ?? []
    const net = report?.nets.find(n => seed.some(w => n.wires.includes(w.id)))
    list = net ? doc.wires.filter(w => net.wires.includes(w.id)) : seed
    for (const m of report?.system?.nets.find(n => n.nodes.includes(sel.id))?.mates ?? []) met.add(m)       // the net goes on through them
    list = [...new Set([...list, ...seed.flatMap(w => pairMates(doc, w.id))])]
  } else if (sel.kind === 'segment') {
    const ids = report?.segment_load[sel.id] ?? []
    list = doc.wires.filter(w => ids.includes(w.id))
  } else if (sel.kind === 'connector') {
    list = doc.wires.filter(w => pinConnector(w.from) === sel.id || pinConnector(w.to) === sel.id)
  }
  for (const w of list) {
    wires.add(w.id); pins.add(pinKey(doc, w.from)); pins.add(pinKey(doc, w.to))
    for (const s of report?.routes[w.id] ?? []) segs.add(s)
  }
  for (const m of met) for (const pin of m.split('=')) pins.add(pin)
  return { pins, segs, wires, met }
}
export type Lit = ReturnType<typeof litBy>

/** Asks whether a thing is what is selected. */
export const isSel = (sel: Sel) => (kind: NonNullable<Sel>['kind'], id: string) => sel?.kind === kind && sel.id === id
/** The class of what a dragged wire or run would join if let go now. */
export const joins = (over: string | undefined) => (id: string) => (over === id ? ' target' : '')

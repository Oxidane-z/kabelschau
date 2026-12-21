// Requests to the engine from a dialog, and what may be done with a reply that comes after the
// person has moved on. Nothing here talks to the engine.
import type { Doc } from './doc'

/** Of several requests, only the one started last counts. `start` gives a check that stays true
 *  until another request starts, or `stop` is called because the dialog closed. */
export function latestOnly() {
  let n = 0
  return { start: () => { const mine = ++n; return () => mine === n }, stop: () => { n++ } }
}

/** Which board each recorded device is compared with, and which connector each recorded one is
 *  now (Update from KiCad). */
export interface Links { devices: Record<string, number | null>; interfaces: Record<string, string> }
export type Relink = { device: string; board: number | null } | { interface: string; ref: string }

/** The links with one choice changed. Choosing another board for a device forgets which connector
 *  each of its recorded ones was said to be: those were references on the other board. */
export function relink(doc: Doc, links: Links, change: Relink): Links {
  if ('interface' in change) return { ...links, interfaces: { ...links.interfaces, [change.interface]: change.ref } }
  const mine = new Set((doc.devices ?? []).filter(d => d.id === change.device).flatMap(d => (d.interfaces ?? []).map(i => i.id)))
  return { devices: { ...links.devices, [change.device]: change.board },
           interfaces: Object.fromEntries(Object.entries(links.interfaces).filter(([id]) => !mine.has(id))) }
}

/** Wires between two board connectors, by end 1 pin. */
export type Wires = Record<string, { to: string; basis: string }>

/** Wires proposed after the person chose some: each pin the person chose keeps their choice (no wire
 *  included), and a proposed wire is added only where neither of its pins is taken. */
export function mergeProposal(chosen: Wires, proposed: Wires): Wires {
  const taken = new Set(Object.values(chosen).map(w => w.to).filter(Boolean))
  const out: Wires = { ...chosen }
  for (const [pin, w] of Object.entries(proposed))
    if (!(pin in chosen) && !taken.has(w.to)) { out[pin] = w; taken.add(w.to) }
  return out
}

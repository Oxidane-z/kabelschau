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
 *  now (Update from boards). */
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

/** One end of a harness between boards, as the dialog holds it: its board's place in the list of
 *  boards read, and the reference of the board connector. */
export interface BoardEnd { board: number; ref: string; housing?: string }

/** The boards and ends of a harness between boards, as the engine takes them (`board_harness`): each
 *  board sent once, and each end naming its board by its place in that list and the physical board
 *  of that design it is on. Both ends are on one board only when they are two connectors of the same
 *  board and `oneBoard` says so; otherwise each is on a board of its own, which for one design is a
 *  second board of it. The engine names the devices; `devices` says what it will call them. */
export function harnessEnds<B extends { name?: string }>(boards: B[], ends: BoardEnd[], oneBoard: boolean) {
  const used = [...new Set(ends.map(e => e.board))]
  const one = oneBoard && used.length === 1 && ends.length === 2 && ends[0].ref !== ends[1].ref
  const sent = ends.map((e, i) => ({ board: used.indexOf(e.board), instance: one ? 0 : i, ref: e.ref,
                                     ...(e.housing ? { housing: e.housing } : {}) }))
  const devices: string[] = [], of = new Map<string, string>()
  sent.forEach((e, i) => {
    const key = `${ends[i].board}/${e.instance}`
    let dev = of.get(key)
    if (dev === undefined) {
      const base = (boards[ends[i].board]?.name ?? '').replace(/[^0-9A-Za-z_-]+/g, '_').replace(/^_+|_+$/g, '') || `BOARD${i + 1}`
      dev = base
      for (let n = 2; devices.includes(dev); n++) dev = `${base}-${n}`
      of.set(key, dev)
    }
    devices.push(dev)
  })
  return { boards: used.map(b => boards[b]), ends: sent, devices }
}

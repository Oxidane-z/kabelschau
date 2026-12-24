// What the new wires between board connectors are beyond a wire each: the centre conductor of a coax between two
// connectors for one, and twisted in twos where a board declares a differential pair. The engine makes the wires
// (board_harness and add_board in src/kabelschau/kicad.py); this makes them what they are. Nothing here talks to the engine.
import { nextId } from './ids'
import { onlyFor, rfEnds, toCoax } from './model/coax'
import { type Doc, type Style, formatOf } from './model/types'

/** What a pin says of a differential pair: which it is of, and which half. */
export interface Half { pair?: string; polarity?: string }
const nameOf = (h: Half | undefined) => String(h?.pair ?? '').trim()
const sideOf = (h: Half | undefined) => String(h?.polarity ?? '').trim().toUpperCase()

/** The wires that are the two halves of one differential pair, as the pins they end on declare it: by their places in
 *  `wires`, each given as what the pins at its two ends say. A pair that is not one P and one N, or that the other end
 *  contradicts, is none. */
export function declaredPairs(wires: [Half | undefined, Half | undefined][]): [number, number][] {
  const found = new Map<string, [number, number]>()
  for (const end of [0, 1]) {
    for (const pair of new Set(wires.map(w => nameOf(w[end])).filter(Boolean))) {
      const on = wires.flatMap((w, i) => (nameOf(w[end]) === pair ? [i] : [])), of = (side: string) => on.filter(i => sideOf(wires[i][end]) === side)
      if (on.length === 2 && of('P').length === 1 && of('N').length === 1) found.set(on.join(), on as [number, number])
    }
  }
  const apart = ([i, j]: [number, number]) => [0, 1].some(end => nameOf(wires[i][end]) && nameOf(wires[j][end]) && nameOf(wires[i][end]) !== nameOf(wires[j][end]))
  const all = [...found.values()], uses = (i: number) => all.filter(p => p.includes(i)).length
  return all.filter(p => !apart(p) && p.every(i => uses(i) === 1)).sort((a, b) => a[0] - b[0])
}

/** `doc`, in which the engine made `wires`, with those between two connectors for coaxial cable in a coax each, and each
 *  of `pairs` (places in `wires`) twisted together as a differential pair. */
export function settled(doc: Doc, wires: string[], pairs: [number, number][]): Doc {
  let out = wires.reduce((d, id) => { const w = d.wires.find(x => x.id === id); return w && !w.cable && rfEnds(d, w).length === 2 ? toCoax(d, id) : d }, doc)
  for (const two of pairs) {
    const ids = two.map(i => wires[i]), id = nextId(out, 'T')
    if (out.wires.some(w => ids.includes(w.id) && w.cable)) continue         // a coax is twisted with nothing
    const next: Doc = { ...out, wires: out.wires.map(w => (ids.includes(w.id) ? { ...w, twist: id } : w)), twists: [...out.twists ?? [], { id, pair: true }] }
    out = { ...next, kabelschau: formatOf(next) }
  }
  return out
}

/** What a wire between two connectors for coaxial cable is made as, in words; and what is still to be chosen of it. */
export function coaxWords(styles: (Style | undefined)[]): { text: string; missing: string[] } {
  const only = onlyFor(styles.flatMap(s => s ?? []))
  return { text: `Both connectors are for coaxial cable, so each wire is made as a coax of its own, with no gauge and no colour. ${only
    ? `Its type is ${only}, the only known one that fits both.` : 'Its type is still to be chosen: no one known type is the only one that fits both.'}`,
    missing: only ? [] : ['the type of the coax'] }
}

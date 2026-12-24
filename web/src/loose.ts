// Wire ends that go to no pin (`loose_ends`, src/kabelschau/loose.py): made by letting a dragged wire
// go over open canvas or a branch point, or by detaching a wire's end; joined again by dragging a pin
// onto one. A loose end is declared by its id, which its wire names as it names a splice, so that an
// end left out by mistake stays an error. Several may hang at one node, and are not joined there.
import { type Doc, type EndRow, type LooseEnd, type Pos, type Sel, addLooseEnd, addNode, addSegment, addWire, center, connectedGroups, pinConnector } from './doc'

export const FINISHES = ['cut', 'stripped', 'tinned', 'soldered', 'insulated'] as const
/** Finishes with no conductor bared, so no strip length. */
export const COVERED: readonly string[] = ['cut', 'insulated']

export const looseEnd = (doc: Pick<Doc, 'loose_ends'>, id: string): LooseEnd | undefined => doc.loose_ends?.find(e => e.id === id)

/** The selection that shows a wire end: its pin, splice or loose end. */
export const endSel = (doc: Pick<Doc, 'loose_ends'>, end: string): NonNullable<Sel> =>
  ({ kind: looseEnd(doc, end) ? 'loose' : end.includes('.') ? 'pin' : 'splice', id: end })

/** The node of the topology a wire end is at: its connector, or where its splice or loose end is. */
export const placeOf = (doc: Pick<Doc, 'splices' | 'loose_ends'>, end: string): string | null =>
  doc.splices.find(s => s.id === end)?.at ?? looseEnd(doc, end)?.at ?? pinConnector(end)

/** A wire from `from` left loose at `at`: a branch point there already, or a new one where it was let
 *  go on open canvas, with a run to it of no length yet. A branch point nothing runs to gets a run too;
 *  one that has some is left as it is, since a run more could change what other wires take. */
export function looseWire(doc: Doc, from: string, at: string | Pos): [Doc, { wire: string; loose: string; run: boolean }] {
  const here = placeOf(doc, from)
  let next = doc, node = at as string
  if (typeof at !== 'string') [next, node] = addNode(doc, [Math.round(at[0]), Math.round(at[1])])
  const run = !!here && here !== node && !next.topology.segments.some(s => s.between.includes(node))
    && !connectedGroups(next).some(g => g.includes(here) && g.includes(node))
  if (run) [next] = addSegment(next, here, node)
  const [ended, loose] = addLooseEnd(next, node)
  const [wired, wire] = addWire(ended, from, loose)
  return [wired, { wire, loose, run }]
}

/** One end of a wire taken off its pin or splice and left loose where it was, so its length stays. The
 *  terminal named for that end goes: nothing is crimped there now. */
export function detachEnd(doc: Doc, wire: string, end: 'from' | 'to'): [Doc, string] | null {
  const w = doc.wires.find(x => x.id === wire), at = w && !looseEnd(doc, w[end]) ? placeOf(doc, w[end]) : null
  if (!at) return null
  const [next, loose] = addLooseEnd(doc, at)
  return [{ ...next, wires: next.wires.map(x => {
    if (x.id !== wire) return x
    const { [`${end}_terminal`]: _, ...rest } = x
    return { ...rest, [end]: loose } as typeof x
  }) }, loose]
}

/** The wire that ends at a loose end taken to a pin or splice, with the loose end gone: null where
 *  the wire would then start and end at one place. A connector nothing runs to yet gets a run to
 *  where the loose end was, as one just wired does. */
export function joinEnd(doc: Doc, loose: string, to: string): [Doc, string] | null {
  const w = doc.wires.find(x => x.from === loose || x.to === loose)
  if (!w || w.from === to || w.to === to) return null
  const { loose_ends: ends, ...rest } = doc, left = ends!.filter(e => e.id !== loose)
  const wires = doc.wires.map(x => (x.id === w.id ? { ...x, [x.from === loose ? 'from' : 'to']: to } : x))
  // a load at the loose end goes with the wire: its current now comes and goes at that pin
  const moved = (leg: unknown) => Array.isArray(leg) ? leg.map(p => (p === loose ? to : p)) : leg as string[]
  const loads = doc.loads?.map(l => ({ ...l, supply: moved(l.supply), return: moved(l.return) }))
  const joined: Doc = { ...rest, wires, ...(left.length ? { loose_ends: left } : {}), ...(loads ? { loads } : {}) }
  const from = looseEnd(doc, loose)!.at, onto = pinConnector(to)
  const bare = onto && onto !== from && !doc.topology.segments.some(s => s.between.includes(onto))
  return [bare ? addSegment(joined, from, onto)[0] : joined, w.id]
}

/** Where a loose end is drawn, and its name: at the end of the one run that comes to its node the ends
 *  go on from it, side by side; elsewhere they sit in a row beside the node, across from its splices. */
export function loosePos(doc: Doc, id: string, base: Pos): { at: Pos; tag: Pos; anchor: 'start' | 'middle' | 'end' } {
  const end = looseEnd(doc, id)!, beside = doc.loose_ends!.filter(e => e.at === end.at), i = beside.findIndex(e => e.id === id)
  const runs = doc.topology.segments.filter(s => s.between.includes(end.at))
  if (runs.length !== 1 || !doc.topology.nodes.some(n => n.id === end.at)) {
    const y = base[1] + 22
    return { at: [base[0] + 22 + i * 22, y], tag: [base[0] + 34 + (beside.length - 1) * 22, y + 4 + 13 * i], anchor: 'start' }
  }
  const other = center(doc, runs[0].between.find(x => x !== end.at)!) ?? base
  const dx = base[0] - other[0], dy = base[1] - other[1], flat = Math.abs(dx) >= Math.abs(dy)
  // square to the canvas, so that the names line up; below the node's own name where they go down
  const off = (i - (beside.length - 1) / 2) * (flat ? 16 : 40)
  if (flat) {
    const s = dx < 0 ? -1 : 1, x = base[0] + s * 30, y = base[1] + off
    return { at: [x, y], tag: [x + s * 11, y + 4], anchor: s < 0 ? 'end' : 'start' }
  }
  const s = dy < 0 ? -1 : 1, x = base[0] + off, y = base[1] + (s < 0 ? -30 : 44)
  return { at: [x, y], tag: [x, y + (s < 0 ? -11 : 19)], anchor: 'middle' }
}

/** What is known of an end in no housing, in a few words: "tinned", "soldered to cell 1 +", "finish not given". */
export const looseWords = (e: { finish?: string; goes_to?: string }): string => {
  const finish = e.finish && e.finish !== 'not given' ? e.finish : 'finish not given'
  return e.goes_to ? (finish === 'soldered' ? `soldered to ${e.goes_to}` : `${finish}, goes to ${e.goes_to}`) : finish
}

/** The Terminal cell of a row of the wire ends table, and whether something is still to be said there. A pin
 *  that is a solder cup takes no terminal. */
export function terminalCell(r: EndRow): { text: string; open: boolean } {
  if (r.kind === 'loose') return { text: `no connector: ${looseWords(r)}`, open: r.finish === 'not given' }
  if (r.terminal || r.finish === 'soldered') return { text: r.terminal || r.finish, open: false }
  return r.at.includes('.') ? { text: 'none', open: true } : { text: 'splice', open: false }
}

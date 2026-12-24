import { nextId } from '../ids'
import { coaxOf } from './coax'
import { type Doc, type Twist, type Wire, formatOf } from './types'

// Wires twisted together (src/kabelschau/twist.py): each names its group in `twist`, and `twists` has what else is known
// of a group. A group that nothing else is known of has no entry there.

/** A group: what is said of it, and its wires in the order of the file. */
export interface Twisted { said: Twist; wires: Wire[] }
/** The group a wire names, '' for none. */
export const twistName = (w: Wire): string => String(w.twist ?? '').trim()

/** Every group of the design by its id. */
export function twistsOf(doc: Doc): Map<string, Twisted> {
  const all = new Map<string, Twisted>()
  for (const w of doc.wires) {
    const id = twistName(w)
    if (!id) continue
    const t = all.get(id) ?? { said: doc.twists?.find(x => x.id === id) ?? { id }, wires: [] }
    t.wires.push(w)
    all.set(id, t)
  }
  return all
}

/** The group a wire is twisted in. */
export function twistOf(doc: Doc, wire: string): Twisted | undefined {
  const w = doc.wires.find(x => x.id === wire)
  return w && twistName(w) ? twistsOf(doc).get(twistName(w)) : undefined
}
/** The one group all of these wires are in, if there is one. */
export function groupOfAll(doc: Doc, wires: readonly Wire[]): Twisted | undefined {
  const [id, ...more] = new Set(wires.map(twistName))
  return id && !more.length ? twistsOf(doc).get(id) : undefined
}

/** The cable a wire is a core of, '' for a loose one: only wires of one cable, or loose ones, can be twisted together. A
 *  `cable` that is no more than the name of a run holds loose wires, listed with it. */
export function bundleOf(doc: Doc, w: Wire): string {
  const name = String(w.cable ?? '')
  return !doc.cables?.some(c => c.id === name) && doc.topology.segments.some(s => s.id === name) ? '' : name
}
/** Whether a wire can be twisted with another at all: not a shield, nor what is inside a coax. */
export const twistable = (doc: Doc, w: Wire): boolean => String(w.core) !== 's' && !coaxOf(doc, w)
const together = (doc: Doc, wires: Wire[]) => new Set(wires.map(w => bundleOf(doc, w))).size < 2

const loose = (w: Wire): Wire => { const { twist: _, ...rest } = w; return rest as Wire }
/** With these entries, of which one that says nothing more than its id is none. */
function withSaid(doc: Doc, twists: readonly Twist[] = []): Doc {
  const { twists: _, ...rest } = doc, left = twists.filter(t => Object.keys(t).length > 1)
  const next: Doc = { ...rest, ...(left.length && { twists: left }) }
  return { ...next, kabelschau: formatOf(next) }
}

/** `doc`, an edit of `before`, without the groups that lost a wire and have fewer than two left: one wire is twisted with nothing. */
export function pruneTwists(before: Doc, doc: Doc): Doc {
  const has = twistsOf(doc), left = (id: string) => has.get(id)?.wires.length ?? 0
  const gone = new Set([...twistsOf(before)].filter(([id, t]) => left(id) < Math.min(2, t.wires.length)).map(([id]) => id))
  return gone.size ? withSaid({ ...doc, wires: doc.wires.map(w => (gone.has(twistName(w)) ? loose(w) : w)) }, doc.twists?.filter(t => !gone.has(t.id))) : doc
}

/** These wires twisted with nothing any more. */
export function untwist(doc: Doc, ids: Iterable<string>): Doc {
  const on = new Set(ids)
  return pruneTwists(doc, withSaid({ ...doc, wires: doc.wires.map(w => (on.has(w.id) && w.twist != null ? loose(w) : w)) }, doc.twists))
}

/** `doc`, an edit of `before`, with each wire out of its group that went into a cable, or out of one, without the others.
 *  A group that was not together before stays as it is: it is for the checks to say what is wrong with it. */
export function settleTwists(before: Doc, doc: Doc): Doc {
  const had = twistsOf(before), was = new Map(before.wires.map(w => [w.id, bundleOf(before, w)])), apart: string[] = []
  for (const [id, { wires }] of had.size ? twistsOf(doc) : [])
    if (!together(doc, wires) && had.has(id) && together(before, had.get(id)!.wires)) apart.push(...wires.filter(w => was.get(w.id) !== bundleOf(doc, w)).map(w => w.id))
  return apart.length ? untwist(doc, apart) : doc
}

/** What is said of a group changed. A value that is not given, and `pair: false`, are not written. */
export function patchTwist(doc: Doc, id: string, p: { pitch_mm?: number | null; pair?: boolean }): Doc {
  const all = doc.twists ?? [], change = (t: Twist) => Object.fromEntries(Object.entries({ ...t, ...p }).filter(([, v]) => v != null && v !== false)) as Twist
  return withSaid(doc, all.some(t => t.id === id) ? all.map(t => (t.id === id ? change(t) : t)) : [...all, change({ id })])
}

/** The group that is there already for these wires to be twisted in: the one they all are, or the one that some are in
 *  while the others are in none. A pair is of two wires and no more, so it takes no group of others. */
export function joins(doc: Doc, ids: readonly string[], pair = false): Twisted | undefined {
  const all = twistsOf(doc), named = doc.wires.filter(w => ids.includes(w.id)), [id, ...more] = new Set(named.map(twistName).filter(Boolean))
  const t = id && !more.length ? all.get(id) : undefined, whole = t?.wires.every(w => ids.includes(w.id))
  return t && (whole ? named.length === t.wires.length || !pair : !pair && named.some(w => !twistName(w))) ? t : undefined
}
/** These wires twisted together, in the group of `joins`, or else in a new one, whose id is none of `taken`: the design,
 *  and the id of the group. */
export function twist(doc: Doc, ids: readonly string[], said: { pitch_mm?: number | null; pair?: boolean } = {}, taken: Iterable<string> = []): [Doc, string] {
  const id = joins(doc, ids, said.pair)?.said.id ?? nextId(doc, 'T', taken)
  const next = pruneTwists(doc, { ...doc, wires: doc.wires.map(w => (ids.includes(w.id) && twistName(w) !== id ? { ...w, twist: id } : w)) })
  // one that was a pair, and has a third wire now, is none
  return [patchTwist(next, id, { ...(twistsOf(next).get(id)!.wires.length !== 2 && { pair: false }), ...said }), id]
}

/** What an edit took wires out of: each group with those that are in it no more, and whether it is gone. */
export const partedBy = (before: Doc, after: Doc): (Twisted & { id: string; left: string[]; gone: boolean })[] => {
  const now = new Map(after.wires.map(w => [w.id, twistName(w)])), has = twistsOf(after)
  return [...twistsOf(before)].map(([id, t]) => ({ id, ...t, left: t.wires.filter(w => now.get(w.id) !== id).map(w => w.id), gone: !has.has(id) })).filter(t => t.left.length)
}

import type { Doc, Twist, Wire } from './types'

// Wires twisted together (src/kabelschau/twist.py): each names its group in `twist`, and `twists` has what else is known
// of a group. A group that nothing else is known of has no entry there.

const groupOf = (w: Wire): string => String(w.twist ?? '').trim()

/** Every group of the design by its id, with its wires in the order of the file. */
export function twistsOf(doc: Doc): Map<string, { said: Twist; wires: Wire[] }> {
  const all = new Map<string, { said: Twist; wires: Wire[] }>()
  for (const w of doc.wires) {
    const id = groupOf(w)
    if (!id) continue
    const t = all.get(id) ?? { said: doc.twists?.find(x => x.id === id) ?? { id }, wires: [] }
    t.wires.push(w)
    all.set(id, t)
  }
  return all
}

/** The group a wire is twisted in. */
export function twistOf(doc: Doc, wire: string): { said: Twist; wires: Wire[] } | undefined {
  const w = doc.wires.find(x => x.id === wire)
  return w && groupOf(w) ? twistsOf(doc).get(groupOf(w)) : undefined
}

/** `doc`, an edit of `before`, without the groups that lost a wire and have fewer than two left: one wire is twisted with nothing. */
export function pruneTwists(before: Doc, doc: Doc): Doc {
  const had = twistsOf(before), has = twistsOf(doc)
  const gone = new Set([...had].filter(([id, t]) => t.wires.length > 1 && (has.get(id)?.wires.length ?? 0) < 2).map(([id]) => id))
  if (!gone.size) return doc
  const wires = doc.wires.map(w => { if (!gone.has(groupOf(w))) return w; const { twist: _, ...rest } = w; return rest as Wire })
  const { twists, ...rest } = doc, left = twists?.filter(t => !gone.has(t.id))
  return { ...rest, wires, ...(left?.length ? { twists: left } : {}) }
}

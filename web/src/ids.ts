// The ids new items get. A new one is higher than any the design has, or still names anywhere: a wire
// whose `via` names a segment that was deleted must not find itself on the next segment drawn. And
// higher than any the design had (`last`), so that a number on a printed label or an old drawing never
// comes to mean something else while the design stays in the editor.
import type { Doc } from './doc'
import { UNREAD } from './unread'

const owned = (doc: Doc): string[] => [doc.styles, doc.connectors, doc.topology.nodes, doc.topology.segments, doc.splices, doc.wires,
  doc.cables ?? [], doc.labels ?? [], doc.loose_ends ?? [], doc.loads ?? [], doc.finished_cables ?? [], doc.twists ?? []].flatMap(items => (items as { id: string }[]).map(x => x.id))
  .concat(doc.wires.flatMap(w => (w.twist ? [String(w.twist)] : [])))      // a twist that nothing else is said of is only named by its wires

const strings = (v: unknown): string[] => typeof v === 'string' ? [v]
  : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...strings(x)]) : []

/** The two pins a load (calc.ts) names for a leg, or none where a file has something else there. */
export const legOf = (l: { supply: unknown; return: unknown }, leg: 'supply' | 'return'): string[] => Array.isArray(l[leg]) ? l[leg].map(String) : []

/** What the design names by id, whether it is there or not: `J1.3` for the pin and `J1` for its connector. */
function named(doc: Doc): string[] {
  const at = [
    ...doc.connectors.map(c => c.style), ...doc.topology.segments.flatMap(s => s.between), ...doc.splices.map(s => s.at),
    ...doc.wires.flatMap(w => [w.from, w.to, w.cable, w.twist, ...w.via ?? []]),
    ...(doc.cables ?? []).flatMap(c => (c.shield_ends ?? []).flatMap(e => [e.to, e.at])),
    ...(doc.finished_cables ?? []).flatMap(f => f.ends), ...(doc.loose_ends ?? []).map(e => e.at), ...(doc.loads ?? []).flatMap(l => [...legOf(l, 'supply'), ...legOf(l, 'return')]),
    ...(doc.labels ?? []).map(l => l.where), ...(doc.bindings ?? []).map(b => b.connector), ...(doc.mates ?? []).flatMap(m => [m.from, m.to]),
    ...(doc.confirmations ?? []).flatMap(c => c.wires), ...Object.keys(doc.system_view?.connectors ?? {}),
    ...(Array.isArray(doc.connections?.rows) ? doc.connections.rows : []).flatMap(r => strings(r.made)),      // what was made of a line of the list
    ...strings(doc.unread), ...doc.wires.flatMap(w => strings(w[UNREAD])),        // what the editor cannot use may still name one
  ].filter(x => x != null).map(String)
  return at.flatMap(x => (x.includes('.') ? [x, x.slice(0, x.lastIndexOf('.'))] : [x]))
}

const NUMBERED = /^(\D+)(\d{1,9})$/

export function nextId(doc: Doc, prefix: string, taken: Iterable<string> = []): string {
  let top = doc.last?.[prefix] ?? 0
  for (const id of [...owned(doc), ...named(doc), ...taken]) {
    const m = id.startsWith(prefix) ? NUMBERED.exec(id) : null
    if (m?.[1] === prefix) top = Math.max(top, Number(m[2]))
  }
  return prefix + (top + 1)
}

/** `after`, an edit of `before`, with the highest number of each kind of id that is no longer in it. */
export function retire(before: Doc, after: Doc): Doc {
  const here = new Set(owned(after)), last = { ...before.last }
  for (const [k, n] of Object.entries(after.last ?? {})) last[k] = Math.max(last[k] ?? 0, n)
  for (const id of owned(before)) {
    const m = here.has(id) ? null : NUMBERED.exec(id)
    if (m) last[m[1]] = Math.max(last[m[1]] ?? 0, Number(m[2]))
  }
  const same = Object.keys(last).every(k => last[k] === after.last?.[k])
  return same ? after : { ...after, last }
}

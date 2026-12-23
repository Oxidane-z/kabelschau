// The names a model gives its cavities (`styles[].pins`, format 4), and what changing them takes:
// everything in the design that names a pin stays on the cavity it named before.
import { legOf } from './calc'
import { type Connector, type Doc, type Style, cavitiesOf, formatOf, pinConnector, pinName } from './doc'

const NUMBER = /^[0-9]+$/
/** A model's pin names as its file has them, "" where one is missing. */
export const namesOf = (s: Style | undefined): string[] => (Array.isArray(s?.pins) ? s.pins : []).map(p => String(p ?? '').trim())
/** How many cavities a model has, as Design.pincount counts them. */
export const styleCount = (s: Style | undefined): number => Math.max(1, Math.floor(Number(s?.pincount ?? (namesOf(s).length || 1))) || 1)

/** What is wrong with the names of a model's cavities, by the rules of Design._parse_pin_names
 *  (`bad-pins`): what would leave a pin naming two cavities (`ambiguous-pin`) or none. */
export function pinNameProblems(names: string[], count: number): { cavity: number; message: string }[] {
  const seen = new Map<string, number>(), out: { cavity: number; message: string }[] = []
  names.forEach((n, k) => {
    const i = k + 1, key = NUMBER.test(n) ? String(Number(n)) : n
    if (n === '' || n.includes('.') || /\s/.test(n)) out.push({ cavity: i, message: `Cavity ${i} is named “${n}”: a pin name is text without a dot or a space.` })
    else if (NUMBER.test(n) && Number(n) !== i) out.push({ cavity: i, message: `Cavity ${i} is named ${n}, which would be taken for cavity ${Number(n)}: a number names the cavity of that number.` })
    else if (seen.has(key)) out.push({ cavity: i, message: `The name ${n} is given to cavities ${seen.get(key)} and ${i}: a wire on ${n} could be on either.` })
    if (!seen.has(key)) seen.set(key, i)
  })
  if (names.length > count) out.push({ cavity: count + 1, message: `${names.length} pins are named, and the model has ${count}.` })
  return out
}

/** What a list of fields, one per cavity, says as `pins`: an empty field before the last name goes by
 *  its number, and those after it are left out. Nothing named is no list. */
export function asPins(fields: string[]): string[] {
  const own = (n: string, i: number) => n === '' || n === String(i + 1)
  let n = fields.length
  while (n && own(fields[n - 1], n - 1)) n--
  return fields.slice(0, n).map((f, i) => f || String(i + 1))
}

/** `after` with every reference to a pin on the cavity it was on in `before`: wire ends, bindings,
 *  shield ends, mates, loads and declared pins of each connector whose cavities are named otherwise now. A
 *  reference that still finds its cavity is left as it is written; the others take the cavity's name,
 *  or its number where it has none. One that named no cavity, or could be either of two, is left for
 *  the engine to say so. Labels name wires and segments, and are printed with the pin's name as it is. */
export function keepCavities(before: Doc, after: Doc): Doc {
  const changed = new Map<string, [Connector, Connector]>()
  for (const b of after.connectors) {
    const a = before.connectors.find(c => c.id === b.id)
    const said = (d: Doc, c: Connector) => namesOf(d.styles.find(s => s.id === c.style)).join('\n')
    if (a && said(before, a) !== said(after, b)) changed.set(b.id, [a, b])
  }
  if (!changed.size) return after
  const now = (id: string, pin: unknown): string | null => {          // how the pin is written now, or null for as it is
    const [a, b] = changed.get(id) ?? []
    if (!a || !b) return null
    const was = cavitiesOf(before, a, String(pin)), at = (t: string) => { const f = cavitiesOf(after, b, t); return f.length === 1 && f[0] === was[0] }
    if (was.length !== 1 || at(String(pin))) return null
    const name = namesOf(after.styles.find(s => s.id === b.style))[was[0] - 1]
    return [name, String(was[0])].find(t => t && at(t)) ?? null
  }
  const splices = new Set(after.splices.map(s => s.id))
  const end = (key: string): string => {
    const id = splices.has(key) ? null : pinConnector(key), pin = id == null ? null : now(id, pinName(key))
    return pin == null ? key : `${id}.${pin}`
  }
  const number = (t: string): string | number => (NUMBER.test(t) ? Number(t) : t)      // as a binding has it: board pin: 1
  const next: Doc = { ...after,
    wires: after.wires.map(w => { const from = end(w.from), to = end(w.to); return from === w.from && to === w.to ? w : { ...w, from, to } }),
    connectors: after.connectors.map(c => !changed.has(c.id) || !Array.isArray(c.electrical) ? c
      : { ...c, electrical: c.electrical.map(r => { const pin = now(c.id, r.pin); return pin == null ? r : { ...r, pin } }) }) }
  if (after.cables) next.cables = after.cables.map(c => !Array.isArray(c.shield_ends) ? c
    : { ...c, shield_ends: c.shield_ends.map(e => (e.to == null || e.to === '' ? e : { ...e, to: end(String(e.to)) })) })
  if (after.loads) next.loads = after.loads.map(l => ({ ...l, ...Object.fromEntries((['supply', 'return'] as const).filter(leg => Array.isArray(l[leg])).map(leg => [leg, legOf(l, leg).map(end)])) }))
  if (after.bindings) next.bindings = after.bindings.map(b => !b.pins || !changed.has(b.connector) ? b
    : { ...b, pins: Object.fromEntries(Object.entries(b.pins).map(([bp, hp]) => { const pin = now(b.connector, hp); return [bp, pin == null ? hp : number(pin)] })) as Record<string, number> })
  if (after.mates) next.mates = after.mates.map(m => {
    if (!m.pins || (!changed.has(m.from) && !changed.has(m.to))) return m
    const pairs = Object.entries(m.pins), keys = pairs.map(([a]) => now(m.from, a) ?? a)
    // a pin mated twice, as the engine says, stays so: neither pair is written over the other
    return { ...m, pins: Object.fromEntries(pairs.map(([a, b], i) => [keys.indexOf(keys[i]) === i ? keys[i] : a, now(m.to, b) ?? b])) }
  })
  return next
}

/** The design with the cavities of a model named as `pins` says, cavity 1 first ([] for by number
 *  alone), for every connector of the model, and all that is on their pins where it was. The model
 *  keeps its number of cavities, and the pins marked on its picture. */
export function setPinNames(doc: Doc, id: string, pins: string[]): Doc {
  const styles = doc.styles.map(s => {
    if (s.id !== id) return s
    const { pins: _, ...rest } = s, was = namesOf(s)
    const next: Style = rest.pincount == null && was.length && was.length !== pins.length ? { ...rest, pincount: styleCount(s) } : rest
    // a mark kept under a name is kept under the cavity's number, which no name changes
    if (s.pin_at) next.pin_at = Object.fromEntries(Object.entries(s.pin_at).map(([k, at]) => [was.indexOf(k) < 0 ? k : String(was.indexOf(k) + 1), at]))
    return pins.length ? { ...next, pins } : next
  })
  const next = keepCavities(doc, { ...doc, styles })
  return { ...next, kabelschau: formatOf(next) }
}

/** What names a pin the connectors of a model do not have, or have twice: `W3 on J1.B1`. */
export function strayPins(doc: Doc, id: string): string[] {
  const mine = new Map(doc.connectors.filter(c => c.style === id).map(c => [c.id, c])), out: string[] = []
  if (!namesOf(doc.styles.find(s => s.id === id)).length) return out
  const look = (what: string, cid: string | null, pin: unknown) => {
    const c = cid == null ? undefined : mine.get(cid)
    if (c && cavitiesOf(doc, c, String(pin)).length !== 1) out.push(`${what} on ${cid}.${String(pin)}`)
  }
  const splices = new Set(doc.splices.map(s => s.id))
  for (const w of doc.wires) for (const e of [w.from, w.to]) if (!splices.has(e)) look(w.id, pinConnector(e), pinName(e))
  for (const c of doc.cables ?? []) for (const e of Array.isArray(c.shield_ends) ? c.shield_ends : []) if (e.to && !splices.has(String(e.to))) look(`${c.id}.s`, pinConnector(String(e.to)), pinName(String(e.to)))
  for (const m of doc.mates ?? []) for (const [a, b] of Object.entries(m.pins ?? {})) { look(`mate ${m.from}-${m.to}`, m.from, a); look(`mate ${m.from}-${m.to}`, m.to, b) }
  for (const l of doc.loads ?? []) for (const e of [...legOf(l, 'supply'), ...legOf(l, 'return')]) if (!splices.has(e)) look(`load ${l.name || l.id}`, pinConnector(e), pinName(e))
  for (const b of doc.bindings ?? []) for (const p of Object.values(b.pins ?? {})) look(`the board pin of ${b.interface}`, b.connector, p)
  for (const c of mine.values()) for (const r of Array.isArray(c.electrical) ? c.electrical : []) look('declared data', c.id, r.pin)
  return [...new Set(out)]
}

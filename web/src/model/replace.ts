import { legOf } from '../ids'
import { joinShield, setShieldEnd } from '../shields'
import { isCoax, isRf } from './coax'
import { addLooseEnd, patchConnector, remove, turnTo } from './edit'
import { cavitiesOf, cavityNames, cavityOf, exitOf, pinConnector, pinCount, pinKey, pinName, pinsOf, styleOf, undecided } from './geometry'
import { type Cable, type Connector, type Doc, type PinRow, type Wire, formatOf, mateOf } from './types'

// Another model in place of the one a connector has. What is in its pins goes by a map from each old pin to a new one:
// wires, the ends of shields, the loads and what is declared of a pin. What the connector plugs into, a board connector
// or another connector, stays at the number of its pin, as nothing says that it moved. Nothing here is guessed, and what
// is taken away is answered as a list of losses, for who calls to accept or not. Neither function changes the design it gets.

/** What the connector becomes: one of a model of the design, or a plain one. */
export type Into = { style: string } | { pincount: number }
/** Where what is on each old pin goes: to a new pin, or null to leave it open. A pin that is not in it is not settled. */
export type PinMap = Record<string, string | null>
/** The shell of a connector for coaxial cable, as the map names it. It is no pin, and holds the shield of the coax. */
export const SHELL = 'shell'

/** Something the old model had and the new one does not take, or two things that come together, in a sentence. */
export interface Loss { what: 'open' | 'doubled' | 'terminal' | 'shield' | 'wire' | 'load' | 'declared' | 'mate' | 'board'; /** the old pins it is about */ pins: string[]; says: string }
/** A pin of the old model with something on it. */
export interface Row {
  pin: string; /** the signals of its wires, else what its model calls it */ signal: string; /** by id; the shield of a cable as C1.s */ wires: string[]
  /** the new pin, or null for left open; not there while nobody has said */ to?: string | null
  /** by the same name, by the same number, given by who asks, or not settled */ how: 'name' | 'number' | 'given' | 'none'
  /** what to know about it, in sentences */ says: string[]
}
/** The design with the new model, and what became of the old one's pins. */
export interface Replaced { doc: Doc; lost: Loss[]; /** what else is another now */ notes: string[]; /** why it cannot be done with this map */ wrong: string[]; /** the ends left open, by id */ loose: string[] }
export interface Preview extends Omit<Replaced, 'doc'> {
  rows: Row[]; /** the pins still to be settled */ unsettled: string[]; /** the pins that are, as connector.replace takes them */ map: PinMap
  from: { model: string; pins: number }; to: { model: string; pins: { pin: string; /** what the model calls it */ name?: string }[] }
  /** the board connector it plugs into */ board?: { ref: string; device: string; part: string; pins: number }
}

const NUMBER = /^\d+$/, SIDES = ['from', 'to'] as const
const fold = (s: unknown) => String(s ?? '').trim().toLowerCase()
const each = <T>(list: T[]): T[] => [...new Set(list)]
const and = (list: string[]) => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`)
const pinsText = (list: string[]) => `${list.length > 1 ? 'pins' : 'pin'} ${and(list)}`
const modelText = (doc: Doc, c: Connector) => { const s = styleOf(doc, c); return s ? s.model || s.id : 'plain' }

/** What the new connector is, in a design that has nothing else changed yet. The wires leave it the way they did. */
function retyped(doc: Doc, c: Connector, into: Into): Doc {
  const next = patchConnector(doc, c.id, 'style' in into ? { style: into.style, pincount: undefined, model: undefined } : { style: undefined, pincount: into.pincount })
  const way = exitOf(doc, c), same = undecided(doc, c) || exitOf(next, next.connectors.find(k => k.id === c.id)!) === way
  return same ? next : patchConnector(turnTo(next, c.id, way), c.id, { pos: c.pos })
}

/** Both models of a connector side by side, and how a pin of each is written. */
function sides(doc: Doc, id: string, into: Into) {
  const c = doc.connectors.find(k => k.id === id)!, base = retyped(doc, c, into), n = base.connectors.find(k => k.id === id)!
  const old = styleOf(doc, c), now = styleOf(base, n), pins = cavityNames(base, n), notPins = new Set([...doc.splices, ...doc.loose_ends ?? []].map(x => x.id))
  /** the old pin an end is on, or null for an end elsewhere */
  const at = (end: unknown): string | null => { const e = String(end ?? ''); return notPins.has(e) || pinConnector(e) !== id ? null : pinName(pinKey(doc, e)) }
  const own = (pin: unknown) => cavityOf(doc, c, String(pin)) || String(pin)
  /** how a new pin is written where `was` stood: as it was, if that still means it */
  const write = (was: unknown, to: string) => (cavityOf(base, n, String(was)) === to ? String(was) : to)
  /** the pin of the new model at the number an old one had, or null for none */
  const beside = (pin: unknown): string | null => { const k = cavitiesOf(doc, c, String(pin)); return k.length === 1 ? pins[k[0] - 1] ?? null : null }
  const coaxes = (doc.cables ?? []).filter(x => isCoax(x) && doc.wires.some(w => w.cable === x.id && String(w.core) !== 's' && SIDES.some(s => at(w[s]) != null)))
  return { c, n, base, old, now, pins, at, own, write, beside, coaxes, wasRf: isRf(old), rf: isRf(now) }
}
type Sides = ReturnType<typeof sides>

/** The wire is the shield of a coax, which a connector for such a cable takes on its shell and no pin. */
const onShellNow = (doc: Doc, s: Sides, w: Wire) => s.rf && String(w.core) === 's' && isCoax(doc.cables?.find(x => x.id === w.cable))
const shieldPin = (s: Sides, cable: Cable, to: unknown) => (s.rf && isCoax(cable) ? null : s.at(to))

/** What is on each old pin that has something on it, in the order of the pins. */
function used(doc: Doc, s: Sides): Map<string, { wires: string[]; signals: string[] }> {
  const on = new Map<string, { wires: string[]; signals: string[] }>()
  const put = (pin: string | null, wire?: string, signal?: string) => {
    if (pin == null) return
    const u = on.get(pin) ?? { wires: [], signals: [] }
    on.set(pin, { wires: each([...u.wires, ...(wire ? [wire] : [])]), signals: each([...u.signals, ...(signal ? [String(signal)] : [])]) })
  }
  for (const w of doc.wires) if (!onShellNow(doc, s, w)) for (const side of SIDES) put(s.at(w[side]), w.id, w.signal)
  for (const x of doc.cables ?? []) for (const e of x.shield_ends ?? []) put(shieldPin(s, x, e.to), `${x.id}.s`)
  for (const l of doc.loads ?? []) for (const end of [...legOf(l, 'supply'), ...legOf(l, 'return')]) put(s.at(end))
  for (const r of Array.isArray(s.c.electrical) ? s.c.electrical : []) put(s.own(r.pin))
  if (s.wasRf && !s.rf && s.coaxes.length) on.set(SHELL, { wires: s.coaxes.map(x => `${x.id}.s`), signals: [] })
  const order = pinsOf(doc, s.c), rank = (p: string) => (p === SHELL ? Infinity : order.includes(p) ? order.indexOf(p) : order.length)
  return new Map([...on].sort(([a], [b]) => rank(a) - rank(b)))
}

/** Where each pin goes by the rules that are certain: the same name, if it is there once on both; else the same number,
 *  if neither the names there nor another pin speak against it. The others are left to a person, and it is said why. */
function proposed(doc: Doc, s: Sides, on: ReturnType<typeof used>): Map<string, Pick<Row, 'to' | 'how' | 'says'>> {
  const names = (model: Sides['old'], pin: string, k: number, wires: string[] = []) => ({ own: NUMBER.test(pin) ? '' : pin, signals: each([...wires, model?.signals?.[k] ?? ''].map(String).filter(Boolean)) })
  const before = new Map(each([...cavityNames(doc, s.c), ...on.keys()]).filter(p => p !== SHELL).map((p, k) => [p, names(s.old, p, k, on.get(p)?.signals)]))
  const after = new Map(s.pins.map((p, k) => [p, names(s.now, p, k)]))
  const all = (x: { own: string; signals: string[] }) => each([x.own, ...x.signals].map(fold).filter(Boolean))
  const once = (of: typeof before) => {
    const by = new Map<string, string[]>()
    for (const [pin, x] of of) for (const name of all(x)) by.set(name, [...by.get(name) ?? [], pin])
    return (name: string) => { const at = by.get(name) ?? []; return at.length === 1 ? at[0] : undefined }
  }
  const mine = once(before), theirs = once(after), pins = [...on.keys()].filter(p => p !== SHELL)
  const named = new Map(pins.map(p => [p, each(all(before.get(p)!).flatMap(n => (mine(n) && theirs(n)) || []))]))
  const taken = new Map<string, string[]>()
  for (const [p, to] of named) if (to.length === 1) taken.set(to[0], [...taken.get(to[0]) ?? [], p])
  const none = (says: string) => ({ how: 'none' as const, says: [says] })
  const place = (p: string): Pick<Row, 'to' | 'how' | 'says'> => {
    const by = named.get(p)!, was = before.get(p)!, same = s.beside(p)
    if (by.length > 1) return none(`Its names are those of ${pinsText(by)} there.`)
    if (by.length) {
      const [to] = by, others = taken.get(to)!.filter(x => x !== p), called = [was.own, ...was.signals].find(n => theirs(fold(n)) === to)
      if (others.length) return none(`Pin ${to} there has its name, and that of ${pinsText(others)}.`)
      return { to, how: 'name', says: to === same || to === p ? [] : [`${called} is pin ${to} there, and was pin ${p}.`] }
    }
    if (same == null) return none(`The new model has no pin ${p}.`)
    const is = after.get(same)!, met = all(was).some(n => all(is).includes(n))
    if (!met && ((was.own && is.own) || (was.signals.length && is.signals.length))) {
      const both = was.signals.length && is.signals.length
      return none(`Pin ${same} is ${both ? and(is.signals) : is.own} there, and this is ${both ? and(was.signals) : was.own}.`)
    }
    return taken.has(same) ? none(`Pin ${same} there is taken: ${pinsText(taken.get(same)!)} goes to it by name.`) : { to: same, how: 'number', says: [] }
  }
  return new Map([...on.keys()].map(p => [p, p === SHELL ? none('The shield is on the shell, and the new model has none that takes it.') : place(p)]))
}

/** Another model in place of the one a connector has. `map` says for each pin with something on it where that goes; what
 *  is on a pin it does not name is left open too, so look at `unsettled` of the preview first. */
export function replaceConnector(doc: Doc, id: string, into: Into, map: PinMap): Replaced {
  const s = sides(doc, id, into), lost: Loss[] = [], notes: string[] = [], wrong: string[] = [], loose: string[] = []
  const lose = (what: Loss['what'], pins: (string | null)[], says: string) => { lost.push({ what, pins: each(pins.filter(p => p != null)), says }) }
  const fresh = s.old !== s.now, goes = (pin: string): string | null => map[pin] ?? null, end = (was: unknown, to: string) => `${id}.${write(was, to)}`, { write } = s
  let next = s.base

  // ---- the wires ----
  const opened = new Map<string, { wire: string; loose: string }[]>()        // by the old pin
  const terminal = (part: unknown, what: string, pin: string) => lose('terminal', [pin], `Terminal ${part}, named by hand for ${what} on pin ${pin}, ${fresh ? 'was for the old model' : 'has no pin any more'}.`)
  const wires = doc.wires.map(w => {
    if (onShellNow(doc, s, w) || !SIDES.some(side => s.at(w[side]) != null)) return w
    const now: Wire = { ...w }
    for (const side of SIDES) {
      const pin = s.at(w[side]), key = `${side}_terminal`
      if (pin == null) continue
      const to = goes(pin)
      if (now[key] && (fresh || to == null)) { terminal(now[key], w.id, pin); delete now[key] }
      if (to != null) { now[side] = end(pinName(w[side]), to); continue }
      const [more, made] = addLooseEnd(next, id)
      next = more; now[side] = made; loose.push(made)
      opened.set(pin, [...opened.get(pin) ?? [], { wire: w.id, loose: made }])
      lose('open', [pin], `${w.id}${w.signal ? ` (${w.signal})` : ''} has no pin there: its end is left open at ${id}.`)
    }
    const [a, b] = SIDES.map(side => s.at(w[side]))
    if (a != null && b != null && a !== b && goes(a) != null && goes(a) === goes(b)) wrong.push(`Both ends of ${w.id} would be on pin ${goes(a)}.`)
    return now
  })
  next = { ...next, wires }
  for (const [pin, ends] of opened) if (ends.length > 1) notes.push(`${and(each(ends.map(x => x.wire)))} were joined in pin ${pin}, and are apart now.`)

  // ---- the shields ----
  if (doc.cables) next = { ...next, cables: doc.cables.map(cable => {
    if (!Array.isArray(cable.shield_ends)) return cable
    const { shield_ends: ends, ...rest } = cable, coax = isCoax(cable) && s.rf
    const left = ends.flatMap(e => {
      const pin = s.at(e.to), to = pin == null ? null : goes(pin), named = pin != null && e.terminal && (fresh || to == null)
      if (coax && e.insulated && e.at === id) return lose('shield', [], `The shield of ${cable.id} was insulated at ${id}, and is on its shell now.`), []
      if (pin == null) return [e]
      if (named) terminal(e.terminal, `the shield of ${cable.id}`, pin)
      if (coax) return []
      const { terminal: _, ...bare } = e, kept = named ? bare : e
      if (to == null) return lose('shield', [pin], `The shield of ${cable.id} was on pin ${pin}: where it goes now is not given.`), []
      return [{ ...kept, to: end(pinName(String(e.to)), to) }]
    })
    return left.length ? { ...rest, shield_ends: left } : rest
  }) }
  if (s.rf) for (const cable of s.coaxes) {
    // joined at both ends it was a wire: with one of them on a shell only the other is still to be given
    const w = doc.wires.find(x => onShellNow(doc, s, x) && x.cable === cable.id && SIDES.some(side => s.at(x[side]) != null))
    if (w) {
      const far = SIDES.find(side => s.at(w[side]) == null), had = next.labels ?? [], where = far && (doc.splices.find(x => x.id === w[far])?.at ?? doc.loose_ends?.find(x => x.id === w[far])?.at ?? pinConnector(w[far]))
      if (far && where) next = setShieldEnd(next, cable.id, where, { on: w[far], ...(w[`${far}_terminal`] ? { terminal: String(w[`${far}_terminal`]) } : {}) })
      next = remove(next, { kind: 'wire', id: w.id })
      const labels = had.filter(l => !next.labels?.includes(l)).map(l => l.id)
      lose('wire', SIDES.map(side => s.at(w[side])), `${w.id}, the shield of ${cable.id}, is no wire any more${labels.length ? `, and ${labels.length > 1 ? 'labels' : 'label'} ${and(labels)} on it ${labels.length > 1 ? 'go' : 'goes'}` : ''}: it is on the shell of ${id} by itself.`)
    } else if (!s.wasRf) notes.push(`The shield of ${cable.id} is on the shell of ${id} by itself.`)
  }
  if (s.wasRf && !s.rf) for (const cable of s.coaxes) {
    const to = goes(SHELL)
    if (to == null) { lose('shield', [SHELL], `The shield of ${cable.id} was on the shell: where it goes now is not given.`); continue }
    const joined = joinShield(next, cable.id, id, `${id}.${to}`)
    next = joined ? joined[0] : setShieldEnd(next, cable.id, id, { on: `${id}.${to}` })
    if (joined) notes.push(`The shield of ${cable.id} is joined at both ends: it is wire ${joined[1]} of the cable now.`)
  }

  // ---- the loads, and what is declared of a pin ----
  const loads = doc.loads?.flatMap(l => {
    const legs = [...legOf(l, 'supply'), ...legOf(l, 'return')].map(s.at).filter(p => p != null)
    if (!legs.length) return [l]
    const over = legs.find(p => goes(p) == null && opened.get(p)?.length !== 1)
    if (over !== undefined) return lose('load', [over], `Load ${l.name || l.id} is taken away: ${opened.has(over) ? 'the wires' : 'nothing'} it had on pin ${over} ${opened.has(over) ? 'are apart now' : 'is left there'}.`), []
    const leg = (which: 'supply' | 'return') => legOf(l, which).map(e => { const pin = s.at(e), to = pin == null ? null : goes(pin); return pin == null ? e : to == null ? opened.get(pin)![0].loose : end(pinName(e), to) })
    return [{ ...l, supply: leg('supply'), return: leg('return') }]
  })
  const { loads: _l, ...unloaded } = next
  if (doc.loads) next = loads!.length ? { ...next, loads } : unloaded
  if (Array.isArray(s.c.electrical)) {
    const rows: PinRow[] = []
    for (const r of s.c.electrical) {
      const pin = s.own(r.pin), to = goes(pin), said = r.role ? ` (${r.role})` : ''
      if (to == null) lose('declared', [pin], `What is declared of pin ${pin}${said} has no pin there.`)
      else if (rows.some(x => cavityOf(s.base, s.n, x.pin) === to)) lose('declared', [pin], `What is declared of pin ${pin}${said} is dropped: pin ${to} has that of another pin already.`)
      else rows.push({ ...r, pin: write(r.pin, to) })
    }
    next = patchConnector(next, id, { electrical: rows.length ? rows : undefined })
  }

  // ---- what it plugs into, which stays at its number ----
  const stays = (pin: unknown): string | null => { const to = s.beside(pin); return to == null ? null : write(pin, to) }
  const met = mateOf(doc, id)
  if (doc.bindings) next = { ...next, bindings: doc.bindings.map(b => {
    if (b.connector !== id || !b.pins) return b
    return { ...b, pins: Object.fromEntries(Object.entries(b.pins).flatMap(([board, pin]) => {
      const to = stays(pin), net = met?.iface.pins?.find(p => String(p.pin) === board)?.net
      if (to == null) lose('board', [s.own(pin)], `Pin ${board}${net ? ` (${net})` : ''} of ${met?.iface.ref ?? b.interface}${met ? ` on ${met.device.name ?? met.device.id}` : ''} meets no pin of the new model.`)
      return to == null ? [] : [[board, to === String(pin) ? pin : NUMBER.test(to) ? Number(to) : to] as [string, number]]
    })) }
  }) }
  if (doc.mates?.some(m => m.pins && (m.from === id || m.to === id))) {
    const mates = doc.mates.flatMap(m => {
      if (!m.pins || (m.from !== id && m.to !== id)) return [m]
      const pairs: [string, string | number][] = []
      for (const [a, b] of Object.entries(m.pins)) {
        const x = m.from === id ? stays(a) : a, y = m.to === id ? stays(b) : b, had = pairs.find(([p]) => p === x)
        if (had) { lose('mate', [s.own(a)], `${m.to}.${b} was mated with pin ${s.own(a)} too, which has ${m.to}.${had[1]} already.`); continue }
        if (x != null && y != null) { pairs.push([x, y === String(b) ? b : y]); continue }
        lose('mate', [s.own(m.from === id ? a : b)], `${m.from === id ? `${m.to}.${b}` : `${m.from}.${a}`} meets no pin of the new model.`)
      }
      return pairs.length ? [{ ...m, pins: Object.fromEntries(pairs) }] : []
    })
    const { mates: _m, ...rest } = next
    next = mates.length ? { ...next, mates } : rest
  }
  for (const f of doc.finished_cables ?? []) if (f.ends.includes(id)) notes.push(`${id} is still an end of finished cable ${f.id}: look whether that comes with the new model.`)

  // ---- two on one ----
  const on = used(doc, s), to = new Map<string, string[]>()
  for (const [pin, { wires }] of on) if (wires.length && goes(pin) != null) to.set(goes(pin)!, [...to.get(goes(pin)!) ?? [], pin])
  const doubled = [...to].filter(([, from]) => from.length > 1).map(([pin, from]): Loss => ({ what: 'doubled', pins: from,
    says: `${pinsText(from).replace(/^p/, 'P')} ${from.length > 2 ? 'all' : 'both'} go to pin ${pin}: ${and(from.flatMap(p => on.get(p)!.wires))} are joined there.` }))
  return { doc: { ...next, kabelschau: formatOf(next) }, lost: [...doubled, ...lost], notes, wrong, loose }
}

/** What replacing the model would do, with nothing changed: each pin with something on it, where that goes, and what is lost.
 *  `given` is what a person said of some pins or all; the others go by the rules. */
export function replacement(doc: Doc, id: string, into: Into, given: PinMap = {}): Preview {
  const s = sides(doc, id, into), on = used(doc, s), by = proposed(doc, s, on), map: PinMap = {}, met = mateOf(doc, id)
  const what = (pin: string) => { const p = met?.iface.pins?.find(x => String(x.pin) === pin); return p?.net ? `${pin} (${p.net})` : pin }
  /** what a pin of the new or of the old model meets, by its number */
  const meets = (pin: string, old: boolean): string[] => [
    ...Object.entries(met?.binding.pins ?? {}).filter(([, p]) => (old ? s.own(p) : s.beside(p)) === pin).map(([b]) => `${what(b)} of ${met!.iface.ref ?? met!.iface.id}`),
    ...(doc.mates ?? []).flatMap(m => Object.entries(m.pins ?? {}).flatMap(([a, b]) => [...(m.from === id ? [[a, `${m.to}.${b}`]] : []), ...(m.to === id ? [[b, `${m.from}.${a}`]] : [])]))
      .filter(([p]) => (old ? s.own(p) : s.beside(p)) === pin).map(([, x]) => String(x))]
  const rows = [...on].map(([pin, { wires, signals }]): Row => {
    const rule = by.get(pin)!, said = Object.hasOwn(given, pin) && given[pin] !== rule.to, to = Object.hasOwn(given, pin) ? given[pin] : rule.to
    const k = cavitiesOf(doc, s.c, pin), says = said ? [] : [...rule.says]
    if (to !== undefined) map[pin] = to
    if (to != null && pin !== SHELL && wires.length) {
      const a = meets(pin, true), b = meets(to, false)
      if (a.join() !== b.join()) says.push(`It ${a.length ? `met ${and(a)}` : 'met nothing'}, and meets ${b.length ? and(b) : 'nothing'} there.`)
    }
    return { pin, signal: signals.join(', ') || String((k.length === 1 && s.old?.signals?.[k[0] - 1]) || ''), wires, ...(to !== undefined && { to }), how: said ? 'given' : rule.how, says }
  })
  const unsettled = rows.filter(r => r.to === undefined).map(r => r.pin), { doc: _, lost, loose, ...rest } = replaceConnector(doc, id, into, map)
  const settled = (l: Loss) => !l.pins.some(p => unsettled.includes(p)) || ['board', 'mate'].includes(l.what), open = unsettled.length > 0
  const pins = s.pins.map((pin, k) => { const name = s.now?.signals?.[k]; return { pin, ...(name && { name: String(name) }) } })
  return { rows, unsettled, map, ...rest, notes: open ? [] : rest.notes, loose: open ? [] : loose, lost: lost.filter(settled),
    from: { model: modelText(doc, s.c), pins: pinCount(doc, s.c) }, to: { model: modelText(s.base, s.n), pins },
    ...(met && { board: { ref: met.iface.ref ?? met.iface.id, device: met.device.name ?? met.device.id, part: String(met.iface.part ?? ''), pins: met.iface.pins?.length ?? 0 } }) }
}

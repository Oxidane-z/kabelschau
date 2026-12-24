import { nextId } from '../ids'
import { addSplice, addWire, withLabels } from './edit'
import { cavityNames, cavityNumber, pinConnector, pinCount, pinKey, pinName, shieldEnds } from './geometry'
import { twistable } from './coax'
import { bundleOf, partedBy, pruneTwists, settleTwists, twist, twistOf, twistsOf, untwist } from './twist'
import { type Doc, type Wire, formatOf } from './types'

/** How two connectors are joined pin by pin: `to(i, n)` is the pin of the second for pin i of the first. */
export interface Mapping { key: string; name: string; to: (i: number, n: number) => number | undefined
  /** A cable of shielded pairs: only the pairs run pin to pin, each as its own cable; the shield pins are joined at each end. */
  pairs?: number[][]; shield?: number[]; cable?: string }
export const STRAIGHT: Mapping = { key: 'straight', name: '1 to 1', to: i => i }
export const REVERSED: Mapping = { key: 'reversed', name: '1 to N', to: (i, n) => n + 1 - i }

/** The mappings on offer between two connectors: 1 to 1 and 1 to N, or, for the two ends of a
 *  finished cable, the ways its maker wires it. */
export function mappingsFor(doc: Doc, a: string, b: string): Mapping[] {
  const sa = doc.connectors.find(c => c.id === a)?.style, sb = doc.connectors.find(c => c.id === b)?.style
  const st = sa && sa === sb ? doc.styles.find(s => s.id === sa) : undefined
  return st?.wirings?.length
    ? st.wirings.map((w, k) => ({ key: `made${k}`, name: w.name, to: i => w.to[i - 1], pairs: st.pairs, shield: st.shield_pins, cable: st.cable_type }))
    : [STRAIGHT, REVERSED]
}

/** The wires that run straight from a pin of connector `a` to a pin of connector `b`. */
export const wiresBetween = (doc: Doc, a: string, b: string): Wire[] => doc.wires.filter(w =>
  (pinConnector(w.from) === a && pinConnector(w.to) === b) || (pinConnector(w.from) === b && pinConnector(w.to) === a))

/** How `a` is wired to `b` now: the key of a mapping on offer, 'other', or null for not at all. */
export function mappingOf(doc: Doc, a: string, b: string): string | null {
  const ws = wiresBetween(doc, a, b)
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ws.length || !ca || !cb) return null
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb))
  const pairs = new Set(ws.map(w => (pinConnector(w.from) === a ? [w.from, w.to] : [w.to, w.from]).map(e => cavityNumber(doc, e)).join('>')))
  for (const mode of mappingsFor(doc, a, b)) {
    const pins = mode.pairs?.flat() ?? Array.from({ length: n }, (_, k) => k + 1)
    if (pairs.size === pins.length && ws.length === pins.length && pins.every(i => pairs.has(`${i}>${mode.to(i, n)}`))) return mode.key
  }
  return 'other'
}

/** One end of a wire that rewiring moves to another pin of the same connector. */
export interface Moved { wire: string; end: 'from' | 'to'; was: string; now: string }
/** The end of a shield (`W1.s`) terminated on a pin a moved wire end leaves, moved with it. */
export interface MovedShield { shield: string; was: string; now: string }
/** What wiring `a` to `b` with a mapping does, worked out in full before it is made (see `rewire`). */
export interface Rewiring {
  /** `add`: nothing ran between the two; `remap`: only ends at `b` move; `regenerate`: anything more */
  kind: 'add' | 'remap' | 'regenerate'
  /** the design afterwards */
  doc: Doc
  moved: Moved[]
  /** shield ends that go with the wire ends moved off their pin */
  shields: MovedShield[]
  added: Wire[]
  removed: Wire[]
  /** a field of a kept wire that changes, other than the end that moves */
  changed: { wire: string; field: string; was: unknown; now: unknown }[]
  /** what goes with the wires taken away */
  gone: { splices: string[]; cables: string[]; labels: string[] }
  /** what is not certain, each as a sentence to read before applying */
  doubts: string[]
}

/** The ends of shields terminated on a pin of `b` that moved wire ends leave, moved with them: the
 *  drain shares the wire's terminal. A pin is matched by its cavity (`pinKey`), so `B.T` and `B.1` are
 *  one pin when the housing names pin 1 T. An end stays, with a doubt, when wires that do not move are
 *  on its pin too or the wires leaving it go to different pins. */
export function moveShields(before: Doc, next: Doc, b: string, moved: Moved[], removed: Wire[]): { doc: Doc; shields: MovedShield[]; doubts: string[] } {
  const none = { doc: next, shields: [] as MovedShield[], doubts: [] as string[] }
  if (!moved.length || !next.cables?.some(c => c.shield_ends?.length)) return none
  const goes = new Map<string, string[]>()          // the pin a moved end leaves -> where moved ends go
  for (const m of moved) { const k = pinKey(before, m.was); goes.set(k, [...new Set([...goes.get(k) ?? [], m.now])]) }
  const gone = new Set([...moved.map(m => m.wire), ...removed.map(w => w.id)])
  const shields: MovedShield[] = [], doubts: string[] = []
  const cables = next.cables.map(c => !c.shield_ends?.length ? c : { ...c, shield_ends: c.shield_ends.map(e => {
    const k = e.to == null || e.to === '' ? '' : pinKey(before, String(e.to)), to = goes.get(k)
    if (!to || pinConnector(k) !== b) return e
    const stay = before.wires.filter(w => !gone.has(w.id) && (pinKey(before, w.from) === k || pinKey(before, w.to) === k)).map(w => w.id)
    if (stay.length || to.length > 1) {
      doubts.push(`${c.id}.s is terminated on ${k} and stays there: ${stay.length ? `${listed(stay)} stay${stay.length > 1 ? '' : 's'} on it too` : `its wires go to ${listed(to)}`}.`)
      return e
    }
    shields.push({ shield: `${c.id}.s`, was: String(e.to), now: to[0] })
    return { ...e, to: to[0] }
  }) })
  return shields.length ? { doc: { ...next, cables }, shields, doubts } : { ...none, doubts }
}

/** The end of a wire at connector `a`, and its other end. */
const endAt = (w: Wire, a: string): 'from' | 'to' => (pinConnector(w.from) === a ? 'from' : 'to')
const otherEnd = (e: 'from' | 'to'): 'from' | 'to' => (e === 'from' ? 'to' : 'from')
export const listed = (ids: string[]) => ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}` : ids[0]

/** The pins of `a` a mapping wires, each with its pin of `b`, in order. */
function pinPairs(doc: Doc, a: string, b: string, mode: Mapping): [string, string][] {
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ca || !cb || a === b) return []
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb)), na = cavityNames(doc, ca), nb = cavityNames(doc, cb)
  return (mode.pairs?.flat() ?? Array.from({ length: n }, (_, k) => k + 1))
    .flatMap(i => { const far = mode.to(i, n); return far ? [[na[i - 1] ?? String(i), nb[far - 1] ?? String(far)] as [string, string]] : [] })
}

/** The shield joints of a cable of shielded pairs between `a` and `b`, as `rewire` makes them: a
 *  shield splice at each end, joined by a wire, each joined to shield pins of its connector. `own`
 *  if no other wire touches either joint; `pins` are the shield pins at `a` and at `b`. */
function shieldLinks(doc: Doc, a: string, b: string) {
  const at = (c: string) => doc.splices.filter(s => s.shield && s.at === c).map(s => s.id)
  const ja = at(a), jb = at(b)
  return ja.flatMap(x => jb.flatMap(y => {
    const link = doc.wires.filter(w => (w.from === x && w.to === y) || (w.from === y && w.to === x))
    if (!link.length) return []
    const touching = doc.wires.filter(w => [x, y].includes(w.from) || [x, y].includes(w.to))
    const pinsOf = (j: string, c: string) => touching.filter(w => (w.from === j || w.to === j) && pinConnector(w.from === j ? w.to : w.from) === c)
    const mine = [...link, ...pinsOf(x, a), ...pinsOf(y, b)]
    const pins = (j: string, c: string) => pinsOf(j, c).map(w => String(cavityNumber(doc, w.from === j ? w.to : w.from))).sort()
    return [{ a: x, b: y, own: touching.every(w => mine.includes(w)), others: touching.filter(w => !mine.includes(w)), pins: [pins(x, a), pins(y, b)] }]
  }))
}

/** Change only which pins of `b` the wires from `a` arrive at, as a mapping says: each wire between
 *  the two keeps its id and everything it carries (size, cable, core, route, extra length, terminals,
 *  labels), and only its end at `b` moves, whichever way the wire was recorded. Null when that is not
 *  all the mapping asks for: a pin it wires has no wire or more than one, a wire is on a pin it does
 *  not wire, or a cable of pairs or its shield would have to be made again. */
export function remapPins(doc: Doc, a: string, b: string, mode: Mapping): Rewiring | null {
  const pairs = pinPairs(doc, a, b, mode), ws = wiresBetween(doc, a, b)
  if (!ws.length || ws.length !== pairs.length) return null
  const byPin = new Map(ws.map(w => [pinName(pinKey(doc, w[endAt(w, a)])), w]))
  if (byPin.size !== ws.length || pairs.some(([p]) => !byPin.has(p))) return null
  const names = cavityNames(doc, doc.connectors.find(c => c.id === a)!), onPin = (i: number) => byPin.get(names[i - 1] ?? String(i))
  if (mode.pairs?.some(pair => {
    const cables = new Set(pair.map(i => onPin(i)?.cable))
    const [c] = cables
    return cables.size !== 1 || !c || doc.wires.some(w => w.cable === c && !pair.some(i => onPin(i) === w))
  })) return null
  if (mode.shield?.length) {
    const want = mode.shield.map(String).sort().join()
    if (!shieldLinks(doc, a, b).some(l => l.own && l.pins.every(p => p.join() === want))) return null
  }
  const target = new Map(pairs), moved: Moved[] = []
  const wires = doc.wires.map(w => {
    if (!ws.includes(w)) return w
    const end = otherEnd(endAt(w, a)), now = `${b}.${target.get(pinName(pinKey(doc, w[endAt(w, a)])))}`
    if (w[end] === now) return w
    moved.push({ wire: w.id, end, was: w[end], now })
    return { ...w, [end]: now }
  })
  const s = moveShields(doc, moved.length ? { ...doc, wires } : doc, b, moved, [])
  return { kind: 'remap', doc: s.doc, moved, shields: s.shields, added: [], removed: [], changed: [], gone: { splices: [], cables: [], labels: [] },
    doubts: [...s.doubts, ...shared(s.doc, moved.map(m => m.now), ws, s.shields)] }
}

/** For each of `pins`, a sentence if wires other than `mine`, or a shield's end other than those that
 *  moved with them, are on it too. */
function shared(doc: Doc, pins: string[], mine: Wire[], shields: MovedShield[] = []): string[] {
  return [...new Set(pins)].map(p => pinKey(doc, p)).filter(p => p.includes('.')).flatMap(p => {
    const others = [...doc.wires.filter(w => (pinKey(doc, w.from) === p || pinKey(doc, w.to) === p) && !mine.some(m => m.id === w.id)).map(w => w.id),
                    ...(shieldEnds(doc).get(p) ?? []).filter(x => !shields.some(s => s.shield === x))]
    return others.length ? [`${p} also has ${listed(others)}: the wires there would share a terminal.`] : []
  })
}

/** Wire connector `a` to connector `b` pin by pin with a mapping: straight (1-1, 2-2, ...), reversed
 *  (1-N, 2-(N-1), ...), over as many pins as the smaller one has, or a finished cable's own wiring.
 *  This is how the two are wired afterwards. Where only pins of `b` change, that is all it does (see
 *  `remapPins`). Otherwise the wiring is made again, and what it adds, takes away and changes is
 *  listed: each pin of `a` keeps the wire it had to `b` (the first, if it had several) with its end
 *  at `b` moved; a pin with none gets a new one; wires on pins the mapping does not wire go, with
 *  their labels and any cable left without wires. A cable of shielded pairs keeps its own shield
 *  joints if they still fit; only joints no other wire uses are taken away and made again. Shield
 *  splices of any other cable are never touched. */
export function rewire(doc: Doc, a: string, b: string, mode: Mapping): Rewiring {
  const nothing: Rewiring = { kind: 'add', doc, moved: [], shields: [], added: [], removed: [], changed: [], gone: { splices: [], cables: [], labels: [] }, doubts: [] }
  const pairs = pinPairs(doc, a, b, mode)
  if (!pairs.length) return nothing
  const only = remapPins(doc, a, b, mode)
  if (only) return only
  const ws = wiresBetween(doc, a, b), target = new Map(pairs), doubts: string[] = []
  const byPin = new Map<string, Wire[]>()
  for (const w of ws) { const p = pinName(pinKey(doc, w[endAt(w, a)])); byPin.set(p, [...byPin.get(p) ?? [], w]) }
  const kept = new Map<string, Wire>(), removed: Wire[] = []
  for (const [pin, list] of byPin) {
    if (!target.has(pin)) { removed.push(...list); continue }
    kept.set(pin, list[0])
    if (list.length > 1) {
      removed.push(...list.slice(1))
      doubts.push(`${a}.${pin} has ${list.length} wires to ${b}: ${list[0].id} stays and ${listed(list.slice(1).map(w => w.id))} ${list.length > 2 ? 'are' : 'is'} taken away.`)
    }
  }
  // shield joints: kept if they still fit, made again if only this cable used them, else left alone
  const links = mode.shield?.length ? shieldLinks(doc, a, b) : []
  const want = mode.shield?.map(String).sort().join()
  const fits = links.find(l => l.own && l.pins.every(p => p.join() === want))
  const sharedLinks = fits ? [] : links.filter(l => !l.own)
  const stale = fits || sharedLinks.length ? [] : links.filter(l => l.own)
  const staleJoints = stale.flatMap(l => [l.a, l.b])
  removed.push(...doc.wires.filter(w => staleJoints.includes(w.from) || staleJoints.includes(w.to)))
  for (const l of sharedLinks) doubts.push(`The shield joints ${l.a} at ${a} and ${l.b} at ${b} are also used by ${listed(l.others.map(w => w.id))}: they are kept as they are.`)

  const moved: Moved[] = [], changed: Rewiring['changed'] = [], added: string[] = []
  let next: Doc = { ...doc, splices: doc.splices.filter(s => !staleJoints.includes(s.id)),
    wires: doc.wires.filter(w => !removed.includes(w)).map(w => {
      const pin = ws.includes(w) ? pinName(pinKey(doc, w[endAt(w, a)])) : null
      if (pin == null || kept.get(pin) !== w) return w
      const end = otherEnd(endAt(w, a)), now = `${b}.${target.get(pin)}`
      if (w[end] === now) return w
      moved.push({ wire: w.id, end, was: w[end], now })
      return { ...w, [end]: now }
    }) }
  const gone = { splices: staleJoints, labels: (doc.labels ?? []).filter(l => removed.some(w => l.where === `${w.id}.from` || l.where === `${w.id}.to`)).map(l => l.id), cables: [] as string[] }
  if (gone.labels.length) next = withLabels(next, (next.labels ?? []).filter(l => !gone.labels.includes(l.id)))
  // new wires never take the id of one taken away, so that nothing still naming it finds them
  const taken = new Set(doc.wires.map(w => w.id))
  const join = (from: string, to: string, p: Partial<Wire> = {}): string => {
    const [d, id] = addWire(next, from, to)
    const fresh = taken.has(id) ? nextId(d, 'W', taken) : id
    next = { ...d, wires: d.wires.map(x => (x.id === id ? { ...x, ...p, id: fresh } : x)) }
    added.push(fresh)
    return fresh
  }
  const pinWire = new Map(pairs.map(([p, q]) => [p, kept.get(p)?.id ?? join(`${a}.${p}`, `${b}.${q}`)]))
  // each pair of a cable of pairs is a cable of its own: kept if its wires already are one, else a new one
  const names = cavityNames(doc, doc.connectors.find(c => c.id === a)!)
  for (const pair of mode.pairs ?? []) {
    const ids = pair.flatMap(i => pinWire.get(names[i - 1] ?? String(i)) ?? [])
    const mine = next.wires.filter(w => ids.includes(w.id)), cables = new Set(mine.map(w => w.cable)), [c] = cables
    if (cables.size === 1 && c && !next.wires.some(w => w.cable === c && !ids.includes(w.id))) continue
    const cable = nextId(next, 'C')
    next = { ...next, cables: [...(next.cables ?? []), { id: cable, type: mode.cable ?? 'shielded pair', shield: true, pair: true }],
      wires: next.wires.map(w => (ids.includes(w.id) ? { ...w, cable } : w)) }
    for (const w of mine) if (!added.includes(w.id)) changed.push({ wire: w.id, field: 'cable', was: w.cable, now: cable })
  }
  if (mode.shield?.length && !fits && !sharedLinks.length) {
    // the pairs' shields are one conductor from end to end: at each end every shield pin joins it
    const ends = [a, b].map(at => {
      const [d, id] = addSplice(next, at)
      next = { ...d, splices: d.splices.map(s => (s.id === id ? { ...s, shield: true, label: 'shield' } : s)) }
      for (const i of mode.shield!) join(`${at}.${i}`, id, { signal: 'GND' })
      return id
    })
    join(ends[0], ends[1], { signal: 'GND' })
  }
  if (doc.cables) {
    // a cable whose wires have all gone, or gone into a cable of their own, goes too
    gone.cables = doc.cables.filter(c => doc.wires.some(w => w.cable === c.id) && !next.wires.some(w => w.cable === c.id)).map(c => c.id)
    next = { ...next, cables: (next.cables ?? []).filter(c => !gone.cables.includes(c.id)) }
    next = { ...next, kabelschau: formatOf(next) }        // the ends of its shield go with it
  }
  const made = next.wires.filter(w => added.includes(w.id))
  next = settleTwists(doc, pruneTwists(doc, next))          // and a group of twisted wires that one of them was in
  for (const t of partedBy(doc, next)) doubts.push(t.gone ? `${listed(t.wires.map(w => w.id))} are twisted together no more: twist ${t.id} goes.` : `${listed(t.left)} will be in twist ${t.id} no more.`)
  const s = moveShields(doc, next, b, moved, removed)
  next = s.doc
  doubts.push(...s.doubts, ...shared(next, [...moved.map(m => m.now), ...made.flatMap(w => [w.from, w.to])], [...kept.values(), ...made], s.shields))
  return { kind: ws.length || removed.length ? 'regenerate' : 'add', doc: next, moved, shields: s.shields, added: made, removed, changed, gone, doubts }
}

/** What a rewiring has done, in a sentence; `name` is what the mapping is called. */
export function rewiredText(r: Rewiring, a: string, b: string, name: string): string {
  const many = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
  if (r.kind === 'add') return `Added ${many(r.added.length, 'wire')} to ${b}.`
  return `${a} to ${b} is now wired ${name}: ` + (r.kind === 'remap' ? `${many(r.moved.length, 'wire end')} moved at ${b}.`
    : `${[r.moved.length && `${many(r.moved.length, 'wire end')} moved`, r.added.length && `${many(r.added.length, 'wire')} added`,
        r.removed.length && `${many(r.removed.length, 'wire')} taken away`].filter(Boolean).join(', ')}.`)
}

/** `rewire`, as the new document, the number of wires added and the number taken away. */
export function mapPins(doc: Doc, a: string, b: string, mode: Mapping): [Doc, number, number] {
  const r = rewire(doc, a, b, mode)
  return [r.doc, r.added.length, r.removed.length]
}

/** The cable a wire is in, if that is marked as one pair. */
const pairCable = (doc: Doc, w: Wire | undefined) => (w?.cable ? doc.cables?.find(c => c.id === w.cable && c.pair) : undefined)
/** The wires that go with this one as a differential pair: those twisted with it, where that group is one, or the other
 *  cores of its cable, if the whole cable is marked a pair. */
export function pairMates(doc: Doc, id: string): Wire[] {
  const w = doc.wires.find(x => x.id === id), cable = pairCable(doc, w), t = twistOf(doc, id)
  return (cable ? doc.wires.filter(x => x.cable === cable.id) : t?.said.pair ? t.wires : []).filter(x => x.id !== id)
}
/** The wires that can be the other half of a pair with this one: those between the same two places, and
 *  the one it is paired with. */
export function pairable(doc: Doc, id: string): Wire[] {
  const places = (w: Wire) => [w.from, w.to].map(e => pinConnector(e) ?? e).sort().join('|')
  const w = doc.wires.find(x => x.id === id), mates = pairMates(doc, id)
  return w ? doc.wires.filter(x => x.id !== id && (mates.includes(x) || (twistable(doc, w) && twistable(doc, x) && places(x) === places(w)))) : []
}
/** Mark two wires as a differential pair, or with no `mate` take a wire out of its pair. A pair is twisted together:
 *  loose wires, which stay loose wire, or two cores within their cable. Two that are not in one cable leave theirs. A
 *  cable that is marked a pair as a whole, as designs had it before, is none any more once one of its wires is in another. */
export function setPair(doc: Doc, id: string, mate?: string): Doc {
  const both = mate && mate !== id ? [id, mate] : [id], mates = pairMates(doc, id)
  if (both.length > 1 && mates.length === 1 && mates[0].id === mate) return doc
  const old = new Set(both.map(x => pairCable(doc, doc.wires.find(w => w.id === x))?.id).filter(x => x !== undefined))
  const out = (d: Doc, leaves: (w: Wire) => boolean): Doc => {
    if (!d.wires.some(leaves)) return d
    const wires = d.wires.map(w => { if (!leaves(w)) return w; const { cable: _c, core: _n, ...rest } = w; return rest as Wire })
    const next = { ...d, wires, cables: (d.cables ?? []).filter(c => !old.has(c.id)) }      // of any other cable what is said stays
    return { ...next, kabelschau: formatOf(next) }
  }
  let next = out(doc, w => old.has(w.cable ?? ''))
  if (both.length < 2) { const t = twistOf(doc, id); return t?.said.pair ? untwist(next, t.wires.map(w => w.id)) : next }
  const [a, b] = both.map(x => bundleOf(next, next.wires.find(w => w.id === x)!))
  if (a !== b) next = out(next, w => both.includes(w.id) && !!bundleOf(next, w))
  return twist(settleTwists(doc, next), both, { pair: true }, twistsOf(doc).keys())[0]
}

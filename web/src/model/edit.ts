import { dropLoads, pruneLoads } from '../calc'
import { nextId } from '../ids'
import { rfEnds, toCoax } from './coax'
import { pruneTwists, settleTwists } from './twist'
import { sameWire, withFigures } from './wireTypes'
import { ORDER, bodyOf, cavityNumber, cavityOf, center, exitOf, facing, fixedModel, foldHeadings, housings, matedPins, pinConnector, pinKey, segCurve, segPath, turns, undecided } from './geometry'
import {
  type Cable, type Connector, type Doc, type Exit, type Label, type LooseEnd, type PinData, type PinPlace, type Pos, type Segment, type Sel, type ShieldEnd, type Splice, type Style, type Terminal, type Wire,
  PIN_DATA, formatOf,
} from './types'

// The pure edits the editor makes to a design. Every edit returns a new Doc; nothing here mutates its input.

/** Add a connector: of a library model (`style`), or a plain one with `pincount` pins. */
export function addConnector(doc: Doc, pos: Pos, spec: { style: string } | { pincount: number }): [Doc, string] {
  const id = nextId(doc, 'J')
  return [{ ...doc, connectors: [...doc.connectors, { id, ...spec, pos }] }, id]
}

export function addStyle(doc: Doc): [Doc, string] {
  const id = nextId(doc, 'cs')
  return [{ ...doc, styles: [...doc.styles, { id, model: 'New connector', pincount: 4 }] }, id]
}
export const patchStyle = (d: Doc, id: string, p: Partial<Style>): Doc =>
  ({ ...d, styles: d.styles.map(s => (s.id === id ? { ...s, ...p } : s)) })
/** A model changed as the library changes it: undefined takes a value away. A list of terminals takes the
 *  place of the one `terminal` for every gauge, and is not there when it is empty. A new picture has no
 *  pins marked on it yet. */
export function setStyle(d: Doc, id: string, p: Partial<Style>): Doc {
  const more: Partial<Style> = { ...('terminals' in p ? { terminal: undefined, strip_mm: undefined, terminals: p.terminals?.length ? p.terminals : undefined } : {}),
    ...('image' in p ? { pin_at: {} } : {}) }
  return { ...d, styles: d.styles.map(s => s.id !== id ? s
    : Object.fromEntries(Object.entries({ ...s, ...more, ...p, ...('terminals' in p ? { terminals: more.terminals } : {}) }).filter(([, v]) => v !== undefined)) as Style) }
}
/** The terminals a model takes. One written with one `terminal` for every gauge has that alone. */
export const terminalsOf = (s: Style): Terminal[] => s.terminals?.map(t => ({ ...t, part: String(t.part ?? '') }))
  ?? (s.terminal ? [{ part: String(s.terminal), ...(s.strip_mm != null && { strip_mm: s.strip_mm }), ...(s.seal != null && { seal: s.seal }) }] : [])
/** A terminal with its ranges in order: the thicker wire first, as one size where both ends are the same,
 *  and the thinner insulation first. */
export const inOrder = ({ awg, od_mm: od, ...t }: Terminal): Terminal => ({ ...t,
  ...(awg == null ? {} : { awg: !Array.isArray(awg) ? awg : awg[0] === awg[1] ? awg[0] : [Math.min(...awg), Math.max(...awg)] as [number, number] }),
  ...(od ? { od_mm: [Math.min(...od), Math.max(...od)] as [number, number] } : {}) })
/** Where the pins of a model are on its picture, as shares of its width and height: a place for each cavity
 *  given, by its number, or null to take its mark away. A mark a file has under the pin's name goes with it. */
export function markPins(d: Doc, id: string, marks: Record<string, Pos | null>): Doc {
  const s = d.styles.find(x => x.id === id), pin_at = { ...s?.pin_at }
  for (const [n, at] of Object.entries(marks)) {
    const name = s?.pins?.[Number(n) - 1]
    if (name) delete pin_at[name]
    if (at) pin_at[n] = at.map(v => Math.round(v * 1000) / 1000) as Pos; else delete pin_at[n]
  }
  return patchStyle(d, id, { pin_at })
}
export const removeStyle = (d: Doc, id: string): Doc => {
  const next = { ...d, styles: d.styles.filter(s => s.id !== id) }
  return { ...next, kabelschau: formatOf(next) }              // the names of its pins go with it
}

export function addNode(doc: Doc, pos: Pos): [Doc, string] {
  const id = nextId(doc, 'B')
  return [{ ...doc, topology: { ...doc.topology, nodes: [...doc.topology.nodes, { id, pos }] } }, id]
}

export function addSegment(doc: Doc, a: string, b: string): [Doc, string] {
  const id = nextId(doc, 'S')
  const seg: Segment = { id, between: [a, b], length_mm: null }
  // a connector's first run decides which way its wires leave, unless that was already chosen
  const connectors = doc.connectors.map(c => {
    if ((c.id !== a && c.id !== b) || c.exit || c.rot != null || doc.topology.segments.some(s => s.between.includes(c.id))) return c
    const exit = facing(doc, c.id, c.id === a ? b : a)
    if (undecided(doc, c)) return { ...c, exit }
    const rot = (ORDER.indexOf(exit) - ORDER.indexOf(exitOf(doc, c)) + 4) % 4
    let next = doc
    for (let i = 0; i < rot; i++) next = rotate(next, c.id)
    return next.connectors.find(item => item.id === c.id)!
  })
  return [{ ...doc, connectors, topology: { ...doc.topology, segments: [...doc.topology.segments, seg] } }, id]
}

/** A single pin gesture can connect two loose parts. Leave a routed harness alone:
 *  adding a shortcut to an existing network could change every wire's cut length. */
export function joinLooseParts(doc: Doc, a: string, b: string): Doc {
  if (!a || !b || a === b || ![a, b].every(id => doc.connectors.some(c => c.id === id))) return doc
  if (doc.topology.segments.some(s => s.between.includes(a) || s.between.includes(b))) return doc
  return addSegment(doc, a, b)[0]
}

export function addSplice(doc: Doc, at: string): [Doc, string] {
  const id = nextId(doc, 'SP')
  return [{ ...doc, splices: [...doc.splices, { id, at }] }, id]
}

export function addLooseEnd(doc: Doc, at: string): [Doc, string] {
  const id = nextId(doc, 'LE')
  return [{ ...doc, loose_ends: [...doc.loose_ends ?? [], { id, at }] }, id]
}

/** Add a wire. One to a connector for coaxial cable is a coax from the start, in a cable of its own (coax.ts), unless it
 *  is `plain`: one that goes into another cable, or is a shield. */
export function addWire(doc: Doc, from: string, to: string, plain = false): [Doc, string] {
  const id = nextId(doc, 'W')
  // a new wire continues whatever net it joins: signal, colour and what wire it is are those of a wire already there
  const here = [pinKey(doc, from), pinKey(doc, to)]
  const peer = doc.wires.find(w => [w.from, w.to].some(e => here.includes(pinKey(doc, e))))
  const wire: Wire = { id, from, to }
  // ... or, on a connector with a fixed pinout, starts with that pin's signal and colour
  const fixed = [from, to].map(end => {
    const k = doc.connectors.find(c => end.startsWith(c.id + '.'))
    const style = k && doc.styles.find(s => s.id === k.style)
    const i = k ? cavityNumber(doc, end) - 1 : -1
    return { signal: style?.signals?.[i], color: style?.colors?.[i] }
  })
  const signal = peer?.signal ?? fixed[0].signal ?? fixed[1].signal
  const color = peer?.color ?? fixed[0].color ?? fixed[1].color
  if (signal) wire.signal = signal
  if (color) wire.color = color
  Object.assign(wire, sameWire(doc, peer))
  const next = { ...doc, wires: [...doc.wires, wire] }
  return [!plain && rfEnds(doc, wire).length ? toCoax(next, id) : next, id]
}

/** Turn a connector a quarter turn (clockwise unless `back`), about the middle of its body. */
export function rotate(doc: Doc, id: string, back = false): Doc {
  const c = doc.connectors.find(c => c.id === id)
  if (!c) return doc
  const step = back ? 3 : 1
  const { exit: _, ...rest } = c
  const next: Connector = fixedModel(doc, c)
    ? { ...rest, rot: ((turns(doc, c) + step) % 4) * 90 }
    : { ...c, exit: ORDER[(ORDER.indexOf(exitOf(doc, c)) + step) % 4] }
  const was = bodyOf(doc, c), now = bodyOf(doc, next), [x, y] = c.pos ?? [0, 0]
  // Keep the centre fixed, including odd-sized CAD images. Rounding each turn
  // makes a connector creep across the canvas when rotated repeatedly.
  next.pos = [x + (was.w - now.w) / 2, y + (was.h - now.h) / 2]
  return { ...doc, connectors: doc.connectors.map(k => (k.id === id ? next : k)) }
}

/** A connector turned until its wires leave towards `exit`, about the middle of its body. That it was
 *  chosen is kept, also where it faces that way already: its first run then does not turn it. */
export function turnTo(doc: Doc, id: string, exit: Exit): Doc {
  const c = doc.connectors.find(k => k.id === id)
  if (!c) return doc
  const quarters = (ORDER.indexOf(exit) - ORDER.indexOf(exitOf(doc, c)) + 4) % 4
  if (!quarters) return fixedModel(doc, c) ? (c.rot == null ? patchConnector(doc, id, { rot: 0 }) : doc) : patchConnector(doc, id, { exit })
  let next = doc
  for (let i = 0; i < quarters; i++) next = rotate(next, id)
  return next
}

export function move(doc: Doc, id: string, pos: Pos): Doc {
  return {
    ...doc,
    connectors: doc.connectors.map(c => (c.id === id ? { ...c, pos } : c)),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => (n.id === id ? { ...n, pos } : n)) },
  }
}

/** Move several connectors and branch nodes together by the same amount. */
export function moveBy(doc: Doc, ids: string[], dx: number, dy: number): Doc {
  const set = new Set(ids)
  const shift = <T extends { id: string; pos?: Pos }>(x: T): T =>
    set.has(x.id) ? { ...x, pos: [Math.round((x.pos?.[0] ?? 0) + dx), Math.round((x.pos?.[1] ?? 0) + dy)] } : x
  const segments = doc.topology.segments.map(s => s.fold && s.between.every(id => set.has(id))
    ? { ...s, fold: [s.fold[0] + Math.round(dx), s.fold[1] + Math.round(dy)] as Pos } : s)
  return { ...doc, connectors: doc.connectors.map(shift), topology: { ...doc.topology, nodes: doc.topology.nodes.map(shift), segments } }
}

/** Copy connectors and branch nodes, with the segments that run between two of them, shifted by
 *  (dx, dy). Wires are not copied: they belong to the pins they were drawn between. Returns the new
 *  document and the ids of the copies. */
export function duplicate(doc: Doc, ids: string[], dx = 40, dy = 40): [Doc, string[]] {
  let next = doc
  const twin = new Map<string, string>()
  for (const id of ids) {
    const c = doc.connectors.find(x => x.id === id), n = doc.topology.nodes.find(x => x.id === id)
    const pos: Pos = [((c ?? n)?.pos?.[0] ?? 0) + dx, ((c ?? n)?.pos?.[1] ?? 0) + dy]
    if (c) {
      const nid = nextId(next, 'J')
      next = { ...next, connectors: [...next.connectors, { ...c, id: nid, pos }] }
      twin.set(id, nid)
    } else if (n) {
      const [d, nid] = addNode(next, pos)
      next = d
      twin.set(id, nid)
    }
  }
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    if (!twin.has(a) || !twin.has(b)) continue
    const sid = nextId(next, 'S')
    const fold = s.fold ? { fold: [s.fold[0] + dx, s.fold[1] + dy] as Pos } : {}
    const { status: _, ...run } = s                       // the copy is another run, and nobody has built it
    next = { ...next, topology: { ...next.topology, segments: [...next.topology.segments, { ...run, ...fold, id: sid, between: [twin.get(a)!, twin.get(b)!] }] } }
  }
  return [next, [...twin.values()]]
}

export type Align = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down'

/** Line up connectors and branch nodes by their middles ('left' ... 'bottom'), or space them evenly
 *  between the outermost two ('across', 'down'). */
export function align(doc: Doc, ids: string[], how: Align): Doc {
  const at = ids.map(id => ({ id, c: center(doc, id) })).filter((x): x is { id: string; c: Pos } => !!x.c)
  if (at.length < 2) return doc
  const axis = how === 'left' || how === 'center' || how === 'right' || how === 'across' ? 0 : 1
  const vals = at.map(x => x.c[axis]), lo = Math.min(...vals), hi = Math.max(...vals)
  let next = doc
  const sorted = [...at].sort((a, b) => a.c[axis] - b.c[axis])
  sorted.forEach((x, i) => {
    const target = how === 'left' || how === 'top' ? lo : how === 'right' || how === 'bottom' ? hi
      : how === 'center' || how === 'middle' ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (sorted.length - 1)
    const d = target - x.c[axis]
    next = moveBy(next, [x.id], axis === 0 ? d : 0, axis === 1 ? d : 0)
  })
  return next
}

/** Delete several connectors and branch nodes, with everything that hangs on them. */
export const removeMany = (doc: Doc, ids: string[]): Doc =>
  ids.reduce((d, id) => (d.connectors.some(c => c.id === id) ? remove(d, { kind: 'connector', id })
    : d.topology.nodes.some(n => n.id === id) ? remove(d, { kind: 'node', id }) : d), doc)

type Patch<T> = Partial<T> & Record<string, unknown>
const patched = <T>(x: T, p: Patch<T>): T => {
  const next: Record<string, unknown> = { ...x, ...p }
  for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') delete next[k]   // blank clears
  return next as T
}
const patchIn = <T extends { id: string }>(list: T[], id: string, p: Patch<T>): T[] => list.map(x => (x.id === id ? patched(x, p) : x))

export const patchConnector = (d: Doc, id: string, p: Patch<Connector>): Doc => ({ ...d, connectors: patchIn(d.connectors, id, p) })
export const patchSplice = (d: Doc, id: string, p: Patch<Splice>): Doc => ({ ...d, splices: patchIn(d.splices, id, p) })
export const patchLoose = (d: Doc, id: string, p: Patch<LooseEnd>): Doc => ({ ...d, loose_ends: patchIn(d.loose_ends ?? [], id, p) })
export const patchWire = (d: Doc, id: string, p: Patch<Wire>): Doc => ({ ...d, wires: patchIn(d.wires, id, p) })
/** The same put into several wires, into each what is given for it. A wire has one size: one given as AWG takes a size in
 *  mm² away, and the other way round. Another type or size brings its figures (wireTypes.ts). One that goes into a cable
 *  leaves those it was twisted with outside. Returns the wires that lost a size so, unless that was asked for. */
export function setEach(d: Doc, given: ReadonlyMap<string, Patch<Wire>>): [Doc, string[]] {
  const resized: string[] = []
  const wires = d.wires.map(w => {
    const p = given.get(w.id), other = p?.awg != null ? 'mm2' : p?.mm2 != null ? 'awg' : null
    if (!p) return w
    if (other && w[other] != null && !(other in p)) resized.push(w.id)
    return patched(w, withFigures(d, w, other ? { ...p, [other]: undefined } : p))
  })
  return [settleTwists(d, { ...d, wires }), resized]
}
export const setWires = (d: Doc, ids: Iterable<string>, p: Patch<Wire>): [Doc, string[]] => setEach(d, new Map([...ids].map(id => [id, p])))
export const patchSegment = (d: Doc, id: string, p: Patch<Segment>): Doc =>
  ({ ...d, topology: { ...d.topology, segments: d.topology.segments.map(s => {
    if (s.id !== id) return s
    const next: Record<string, unknown> = { ...s, ...p }
    for (const k of ['covering', 'covering_maker', 'covering_part', 'bend_radius_mm']) if (k in p && (p[k] === '' || p[k] === undefined)) delete next[k]
    return next as Segment
  }) } })

/** Set (or, with every field blank, drop) the description of a cable. */
export function patchCable(d: Doc, id: string, p: Partial<Cable>): Doc {
  const cur = d.cables?.find(c => c.id === id) ?? { id }
  const next: Record<string, unknown> = { ...cur, ...p }
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] === false || next[k] === undefined) delete next[k]
  const all = d.cables ?? [], left = Object.keys(next).length > 1 ? [next as Cable] : []
  return { ...d, cables: all.includes(cur) ? all.flatMap(c => (c === cur ? left : [c])) : [...all, ...left] }      // it stays where it was in the list
}

/** Set (or, left blank, drop) an extra length added to every cut. */
export function patchAllowance(d: Doc, p: NonNullable<Doc['allowance']>): Doc {
  const { allowance, ...rest } = d
  const next = Object.fromEntries(Object.entries({ ...allowance, ...p }).filter(([, v]) => v != null))
  return Object.keys(next).length ? { ...d, allowance: next } : rest
}

/** Set (or, left blank, drop) what the title block says. */
export function setMeta(d: Doc, p: Partial<NonNullable<Doc['meta']>>): Doc {
  const { meta: was, ...bare } = d
  const meta = Object.fromEntries([...Object.entries(was ?? {}).filter(([k]) => !(k in p)), ...Object.entries(p).filter(([, v]) => v != null && v !== '')])
  return Object.keys(meta).length ? { ...d, meta } : bare
}

/** What a label is on: a segment, or one end of a wire. Null if that is no longer in the design. */
export function labelTarget(doc: Doc, l: Label): { segment: Segment } | { wire: Wire; end: 'from' | 'to' } | null {
  const segment = doc.topology.segments.find(s => s.id === l.where)
  if (segment) return { segment }
  const dot = l.where.lastIndexOf('.'), end = l.where.slice(dot + 1)
  const wire = dot > 0 && (end === 'from' || end === 'to') ? doc.wires.find(w => w.id === l.where.slice(0, dot)) : undefined
  return wire ? { wire, end: end as 'from' | 'to' } : null
}
export const labelsOn = (doc: Doc, id: string): Label[] =>
  (doc.labels ?? []).filter(l => l.where === id || l.where === id + '.from' || l.where === id + '.to')

export const withLabels = (doc: Doc, labels: Label[]): Doc => {
  const { labels: _, ...rest } = doc
  return labels.length ? { ...rest, labels } : rest
}
/** A new label on a segment or a wire end. On a wire end its text names the wire and the pin. */
export function addLabel(doc: Doc, where: string, p: Partial<Label> = {}): [Doc, string] {
  const id = nextId(doc, 'L')
  const onWire = !doc.topology.segments.some(s => s.id === where)
  return [withLabels(doc, [...(doc.labels ?? []), { id, text: onWire ? '{wire} {here}' : '{part_number}', where, ...p }]), id]
}
export const patchLabel = (d: Doc, id: string, p: Patch<Label>): Doc => withLabels(d, patchIn(d.labels ?? [], id, p))
export const removeLabel = (d: Doc, id: string): Doc => withLabels(d, (d.labels ?? []).filter(l => l.id !== id))
/** A label on both ends of every wire (or of these) that has none there yet. Returns how many were added. */
export function labelWireEnds(doc: Doc, only?: string[]): [Doc, number] {
  const have = new Set((doc.labels ?? []).map(l => l.where)), first = Number(nextId(doc, 'L').slice(1))
  const labels = doc.wires.filter(w => !only || only.includes(w.id)).flatMap(w => [`${w.id}.from`, `${w.id}.to`]).filter(where => !have.has(where))
    .map((where, i): Label => ({ id: `L${first + i}`, text: '{wire} {here}', where }))
  return [withLabels(doc, [...(doc.labels ?? []), ...labels]), labels.length]
}
/** The connectors, nodes, splices and loose ends of `before` that `doc` no longer has. */
const gonePlaces = (before: Doc, doc: Doc): Set<string> => {
  const here = new Set(placeIds(doc))
  return new Set(placeIds(before).filter(id => !here.has(id)))
}
const placeIds = (d: Doc) => [...d.connectors, ...d.topology.nodes, ...d.splices, ...d.loose_ends ?? []].map(x => x.id)

// What each of these takes out is what the removal from `before` left without its place. What named
// nothing there before is not theirs to drop: the checks report it, and a person decides.

/** Without the labels whose segment or wire has gone. */
const pruneLabels = (before: Doc, doc: Doc): Doc => {
  const gone = (l: Label) => !labelTarget(doc, l) && !!labelTarget(before, l)
  return doc.labels?.some(gone) ? withLabels(doc, doc.labels.filter(l => !gone(l))) : doc
}

/** Without the bindings of connectors that have gone, nor the board connectors only they mated: unless the design keeps
 *  a list of connections, which has its boards recorded with every connector, used or not. */
function pruneBindings(before: Doc, doc: Doc): Doc {
  const gone = gonePlaces(before, doc)
  if (!doc.bindings?.some(b => gone.has(b.connector))) return doc
  const bindings = doc.bindings.filter(b => !gone.has(b.connector))
  const loose = new Set(doc.connections ? [] : doc.bindings.filter(b => gone.has(b.connector)).map(b => b.interface))
  for (const b of bindings) loose.delete(b.interface)
  const devices = (doc.devices ?? []).flatMap(d => {
    const left = (d.interfaces ?? []).filter(i => !loose.has(i.id))
    return left.length === (d.interfaces ?? []).length ? [d] : left.length ? [{ ...d, interfaces: left }] : []
  })
  const { bindings: _b, devices: _d, ...rest } = doc
  const next: Doc = { ...rest, ...(devices.length ? { devices } : {}), ...(bindings.length ? { bindings } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the loose ends of the wires (and shields) that have just gone from `was`, nor the loads at
 *  them: one says how that wire ends, and nothing without it. One no wire was on is not touched. */
export function pruneLoose(was: Doc, doc: Doc): Doc {
  if (!was.loose_ends || !doc.loose_ends) return doc
  const used = (d: Doc) => new Set([...d.wires.flatMap(w => [w.from, w.to]), ...(d.cables ?? []).flatMap(c => (c.shield_ends ?? []).map(e => String(e.to ?? '')))])
  const before = used(was), after = used(doc), left = doc.loose_ends.filter(e => after.has(e.id) || !before.has(e.id))
  if (left.length === was.loose_ends.length) return doc
  const gone = was.loose_ends.map(e => e.id).filter(id => !left.some(e => e.id === id))
  const { loose_ends: _, ...rest } = dropLoads(doc, gone)
  return left.length ? { ...rest, loose_ends: left } : rest
}

/** Without the places the System view gives connectors and boards that have gone. */
function pruneView(before: Doc, doc: Doc): Doc {
  if (!doc.system_view) return doc
  const boards = new Set((doc.devices ?? []).map(d => d.id))
  const gone = { connectors: gonePlaces(before, doc), devices: new Set((before.devices ?? []).map(d => d.id).filter(id => !boards.has(id))) }
  const system_view = { ...doc.system_view }
  for (const k of ['connectors', 'devices'] as const) {
    const at = Object.entries(system_view[k] ?? {}), left = at.filter(([id]) => !gone[k].has(id))
    if (left.length === at.length) continue
    if (left.length) system_view[k] = Object.fromEntries(left); else delete system_view[k]
  }
  const { system_view: _v, ...rest } = doc
  return Object.keys(system_view).length ? { ...doc, system_view } : rest
}

/** Without the cables whose last wire and shield end have gone: nothing shows them, nor can change them. */
function pruneCables(before: Doc, doc: Doc): Doc {
  if (!doc.cables) return doc
  const used = (d: Doc) => new Set(d.wires.map(w => w.cable)), was = used(before), now = used(doc)
  const cables = doc.cables.filter(c => now.has(c.id) || !was.has(c.id) || c.shield_ends?.length)
  if (cables.length === doc.cables.length) return doc
  const { cables: _c, ...rest } = doc
  const next: Doc = { ...rest, ...(cables.length ? { cables } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the ends of shields on pins, splices or nodes that have gone, nor those on `pin`. */
function pruneShields(before: Doc, doc: Doc, pin?: string): Doc {
  if (!doc.cables?.some(c => c.shield_ends?.length)) return doc
  const gone = gonePlaces(before, doc)
  const keep = (e: ShieldEnd) => {
    const to = String(e.to ?? '')
    return (pin == null || pinKey(doc, to) !== pin) && !gone.has(pinConnector(to) ?? to) && !gone.has(String(e.at ?? ''))
  }
  if (doc.cables.every(c => (c.shield_ends ?? []).every(keep))) return doc
  const cables = doc.cables.map(c => {
    if ((c.shield_ends ?? []).every(keep)) return c
    const { shield_ends: ends, ...rest } = c, left = ends!.filter(keep)
    return left.length ? { ...rest, shield_ends: left } : rest
  })
  const next = { ...doc, cables }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the mates of connectors that have gone, nor the pins of mates on `pin`; a mate pin to pin
 *  with no pin left goes too, rather than become a mate as a whole, which says something else. */
function pruneMates(before: Doc, doc: Doc, pin?: string): Doc {
  if (!doc.mates?.length) return doc
  const gone = gonePlaces(before, doc)
  const mates = doc.mates.flatMap(m => {
    if (gone.has(m.from) || gone.has(m.to)) return []
    if (!m.pins || pin == null) return [m]
    const pins = Object.fromEntries(Object.entries(m.pins).filter(([a, b]) =>
      pinKey(doc, `${m.from}.${a}`) !== pin && pinKey(doc, `${m.to}.${b}`) !== pin))
    const n = Object.keys(pins).length
    return n === Object.keys(m.pins).length ? [m] : n ? [{ ...m, pins }] : []
  })
  if (mates.length === doc.mates.length && mates.every((m, i) => m === doc.mates![i])) return doc
  const { mates: _m, ...rest } = doc
  const next: Doc = { ...rest, ...(mates.length ? { mates } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the ends of finished cables that have gone, nor a finished cable with one end left. */
function pruneFinished(before: Doc, doc: Doc): Doc {
  const gone = gonePlaces(before, doc)
  if (!doc.finished_cables?.some(f => f.ends.some(e => gone.has(e)))) return doc
  const left = doc.finished_cables.flatMap(f => {
    const ends = f.ends.filter(e => !gone.has(e))
    return ends.length === f.ends.length ? [f] : ends.length > 1 ? [{ ...f, ends }] : []
  })
  const { finished_cables: _, ...rest } = doc, next: Doc = left.length ? { ...rest, finished_cables: left } : rest
  return { ...next, kabelschau: formatOf(next) }
}

/** Delete the selected item and everything that cannot exist without it: its wires, labels, binding, mates,
 *  shield ends, loads, loose ends, its end of a finished cable, a twist with one wire left, and a cable none of whose wires is left. Two things that name it stay, for the checks to
 *  report, because dropping them would hide what a person decided: the `via` of a wire (without it the
 *  wire would quietly take another way, and be cut to another length; `bad-via` says so instead), and a
 *  confirmation (`confirmation-void`). */
export function remove(doc: Doc, sel: NonNullable<Sel>): Doc {
  const pin = sel.kind === 'pin' ? sel.id : undefined, left = removeOnly(doc, sel)
  return pruneTwists(doc, pruneFinished(doc, pruneLoose(doc, pruneMates(doc, pruneCables(doc, pruneShields(doc, pruneView(doc, pruneBindings(doc, pruneLoads(doc, pruneLabels(doc, left)))), pin)), pin))))
}
function removeOnly(doc: Doc, sel: NonNullable<Sel>): Doc {
  switch (sel.kind) {
    case 'wire': return { ...doc, wires: doc.wires.filter(w => w.id !== sel.id) }
    case 'pin': return { ...doc, wires: doc.wires.filter(w => pinKey(doc, w.from) !== sel.id && pinKey(doc, w.to) !== sel.id) }
    case 'segment':
      return { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.filter(s => s.id !== sel.id) } }
    case 'splice':
      return { ...doc, splices: doc.splices.filter(s => s.id !== sel.id), wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'loose':                                      // with the wire it ends, which would otherwise end nowhere
      return { ...doc, loose_ends: doc.loose_ends?.filter(e => e.id !== sel.id), wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'connector':
    case 'node': {
      const gone = new Set([...doc.splices, ...doc.loose_ends ?? []].filter(s => s.at === sel.id).map(s => s.id))
      const dead = (end: string) => gone.has(end) || pinConnector(end) === sel.id
      return {
        ...doc,
        connectors: doc.connectors.filter(c => c.id !== sel.id),
        topology: {
          ...doc.topology,
          nodes: doc.topology.nodes.filter(n => n.id !== sel.id),
          segments: doc.topology.segments.filter(s => !s.between.includes(sel.id)),
        },
        splices: doc.splices.filter(s => !gone.has(s.id)),
        ...(doc.loose_ends ? { loose_ends: doc.loose_ends.filter(e => !gone.has(e.id)) } : {}),
        wires: doc.wires.filter(w => !dead(w.from) && !dead(w.to)),
      }
    }
  }
}

/** Where a current can come in or go out, each with a signal there: the pins with a wire, or mated pin to
 *  pin, and the loose ends, as of a wire soldered to a cell. */
export function wiredPins(doc: Doc): { key: string; signal: string }[] {
  const found = new Map<string, string>()
  for (const w of doc.wires) for (const end of [w.from, w.to]) {
    if (!end.includes('.') && !doc.loose_ends?.some(e => e.id === end)) continue
    const k = pinKey(doc, end)
    found.set(k, found.get(k) || w.signal || '')
  }
  for (const k of matedPins(doc).keys()) if (!found.has(k)) found.set(k, '')
  return [...found].map(([key, signal]) => ({ key, signal })).sort((a, b) => a.key.localeCompare(b.key, undefined, { numeric: true }))
}

// ---- folds ----
export type FoldHint = 'auto' | 'up' | 'down'

/** Place a fold at a point or near a right angle on the requested side. Pass null to remove it. */
export function setFold(doc: Doc, id: string, at: Pos | FoldHint | null = 'auto'): Doc {
  const seg = doc.topology.segments.find(s => s.id === id)
  if (!seg) return doc
  let fold: Pos | undefined
  if (Array.isArray(at)) fold = [Math.round(at[0]), Math.round(at[1])]
  else if (at !== null) {
    // where the fold is at rest: a corner from which the two ends are seen at a right angle,
    // square to the page when they are not in line, and on the side the run sets off towards
    const c = segCurve(doc, seg)
    if (!c) return doc
    const [a, a1, , b] = c, dx = b[0] - a[0], dy = b[1] - a[1], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    const corners: Pos[] = Math.min(Math.abs(dx), Math.abs(dy)) > 40
      ? [[b[0], a[1]], [a[0], b[1]]]
      : [[mx - dy / 2, my + dx / 2], [mx + dy / 2, my - dx / 2]]
    const side = at === 'up' ? -1 : at === 'down' ? 1 : 0
    const towards = (q: Pos) => side ? side * (q[1] - my) : (q[0] - a[0]) * (a1[0] - a[0]) + (q[1] - a[1]) * (a1[1] - a[1])
    let point = towards(corners[0]) >= towards(corners[1]) ? corners[0] : corners[1]
    // from there, to the nearest place where the legs ask for a right angle exactly
    const l1 = Math.hypot(a1[0] - a[0], a1[1] - a[1]) || 1, l2 = Math.hypot(c[2][0] - b[0], c[2][1] - b[1]) || 1
    const ta: Pos = [(a1[0] - a[0]) / l1, (a1[1] - a[1]) / l1], tb: Pos = [(c[2][0] - b[0]) / l2, (c[2][1] - b[1]) / l2]
    const off = (q: Pos) => side && towards(q) < 0 ? Infinity : Math.abs(foldHeadings(a, ta, q, b, tb).asked - Math.PI / 2)
    for (let step = 64; step >= 0.5; step /= 2) for (let again = 0; again < 8; again++) {
      const next = ([[step, 0], [-step, 0], [0, step], [0, -step]] as Pos[]).map(([x, y]) => [point[0] + x, point[1] + y] as Pos)
        .reduce((best, q) => (off(q) < off(best) ? q : best), point)
      if (next === point) break
      point = next
    }
    fold = [Math.round(point[0]), Math.round(point[1])]
    if (at === 'auto') {
      // Score both sides against neighbouring runs. Never move a user-placed crease.
      const boxes = housings(doc)
      const neighbours = doc.topology.segments.filter(s => s.id !== id && s.between.some(k => seg.between.includes(k)))
        .flatMap(s => segPath(doc, s, 0, boxes) ?? [])
      const cost = (pos: Pos) => {
        const path = segPath(doc, { ...seg, fold: pos }, 0, boxes) ?? []
        let score = 0
        for (const [x, y] of path) {
          if (boxes.some(([l, t, r, b]) => x > l - 8 && x < r + 8 && y > t - 8 && y < b + 8)) score += 100
          if (neighbours.some(([u, v]) => Math.abs(x - u) < 18 && Math.abs(y - v) < 18)) score++
        }
        return score
      }
      const score = cost(fold)
      if (score) {
        const other = setFold(doc, id, fold[1] < my ? 'down' : 'up')
        const alt = other.topology.segments.find(s => s.id === id)?.fold
        if (alt && cost(alt) < score) return other
      }
    }
  }
  const segments = doc.topology.segments.map(s => {
    if (s.id !== id) return s
    const { fold: _, ...rest } = s
    return (fold ? { ...rest, fold } : rest) as Segment
  })
  return { ...doc, topology: { ...doc.topology, segments } }
}

// ---- what is declared about a pin ----
/** Whether two texts name one pin of a connector: `01` and `1` do, and so do `T` and `1` where its model names pin 1 T. */
const samePin = (doc: Doc, c: Connector, a: unknown, b: string) => String(a) === b || (cavityOf(doc, c, String(a)) || a) === cavityOf(doc, c, b)
const declaredOf = (rec: Record<string, unknown> | undefined): PinData =>
  Object.fromEntries(PIN_DATA.filter(k => rec?.[k] != null && rec[k] !== '').map(k => [k, rec![k]])) as PinData

/** What is declared about a pin, as the design keeps it. */
export function pinData(doc: Doc, at: PinPlace): PinData {
  if ('interface' in at) {
    for (const d of doc.devices ?? []) for (const i of d.interfaces ?? []) if (i.id === at.interface) return declaredOf(i.pins?.find(p => p.pin === at.pin))
    return {}
  }
  const c = doc.connectors.find(c => c.id === at.connector)
  return declaredOf(c?.electrical?.find(r => samePin(doc, c, r.pin, at.pin)))
}

/** `rec` with what is declared in `patch` changed (undefined or '' takes a value away), the declared
 *  values after the others in their documented order, so that a file says them the same way each time. */
function declared<T extends Record<string, unknown>>(rec: T, patch: Partial<PinData>): T {
  const next: Record<string, unknown> = { ...rec, ...patch }
  const rest = Object.fromEntries(Object.entries(next).filter(([k]) => !(PIN_DATA as readonly string[]).includes(k)))
  const said = PIN_DATA.filter(k => next[k] != null && next[k] !== '').map(k => [k, next[k]])
  return { ...rest, ...Object.fromEntries(said) } as T
}

/** The design with what is declared about one pin changed. A connector's row for a pin goes when
 *  nothing is declared in it, and `electrical` when no row is left. */
export function declarePin(doc: Doc, at: PinPlace, patch: Partial<PinData>): Doc {
  if ('interface' in at) {
    return { ...doc, devices: (doc.devices ?? []).map(d => !d.interfaces?.some(i => i.id === at.interface) ? d : {
      ...d, interfaces: d.interfaces.map(i => i.id !== at.interface ? i : { ...i, pins: (i.pins ?? []).map(p => p.pin === at.pin ? declared(p, patch) : p) }) }) }
  }
  return { ...doc, connectors: doc.connectors.map(c => {
    if (c.id !== at.connector) return c
    const rows = c.electrical ?? []
    const row = declared(rows.find(r => samePin(doc, c, r.pin, at.pin)) ?? { pin: at.pin }, patch)
    const kept = rows.some(r => samePin(doc, c, r.pin, at.pin)) ? rows.map(r => (samePin(doc, c, r.pin, at.pin) ? row : r)) : [...rows, row]
    const electrical = kept.filter(r => Object.keys(r).some(k => k !== 'pin'))
    const { electrical: _e, ...rest } = c
    return electrical.length ? { ...rest, electrical } : rest
  }) }
}

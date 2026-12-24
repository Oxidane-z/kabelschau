// The canvas by keyboard, worked out and nothing else: in which order one goes from thing to thing, what a key
// does, what a thing is called, and what is said of a change. useWalk.ts has the state, Ring.tsx draws it.
//
// The canvas is one stop of Tab. The connectors and branch nodes come first, as a page is read; the runs, wires,
// pins, splices and loose ends of each are one step in. Arrow keys move what is selected, as they always did. So
// they go from thing to thing only while nothing that can be moved is selected; with Ctrl they always do.
import { type Doc, type Pos, type Report, type Sel, bodyOf, center, matedPins, pinConnector, pinKey, pinsOf, shieldEnds } from '../doc'
import { causesOf } from '../causes'
import { looseEnd, looseWords, placeOf } from '../loose'
import { COLOR_NAMES } from '../model/colors'
import type { View } from '../model/types'
import { coaxOf } from '../model/coax'
import { windingWords, windingsOf } from '../winding'
import { locate } from '../session/locate'

export type Thing = NonNullable<Sel>
/** Where the keyboard is: a thing, and the connector or node it was come to from; null for one of those itself. */
export interface Spot { thing: Thing; of: string | null }

// ---- the order ----------------------------------------------------------------------------------------------
const same = (a: Thing, b: Thing) => a.kind === b.kind && a.id === b.id
const place = (doc: Doc, id: string): Thing => ({ kind: doc.connectors.some(c => c.id === id) ? 'connector' : 'node', id })

/** The connectors and branch nodes, as a page is read: a row from left to right, then the row below it. One is in
 *  a row if its middle is above the lower edge of the first of that row. */
export function placesOf(doc: Doc): Thing[] {
  const at = ({ pos }: { pos?: Pos }) => pos ?? [0, 0]
  const all = [
    ...doc.connectors.map(c => { const [x, y] = at(c), { h } = bodyOf(doc, c); return { id: c.id, x, top: y, middle: y + h / 2, bottom: y + h } }),
    ...doc.topology.nodes.map(n => { const [x, y] = at(n); return { id: n.id, x, top: y - 10, middle: y, bottom: y + 10 } }),
  ].sort((a, b) => a.top - b.top || a.x - b.x)
  const rows: (typeof all)[] = []
  for (const p of all) {
    const row = rows.at(-1)
    if (row && p.middle < row[0].bottom) row.push(p); else rows.push([p])
  }
  return rows.flatMap(row => row.sort((a, b) => a.x - b.x)).map(p => place(doc, p.id))
}

/** What is at a connector or node: its runs, its wires in the order of their pins, its pins, splices and loose ends. */
export function thingsAt(doc: Doc, id: string): Thing[] {
  const c = doc.connectors.find(x => x.id === id), pins = c ? pinsOf(doc, c).map(p => `${id}.${p}`) : []
  const splices = doc.splices.filter(s => s.at === id).map(s => s.id), loose = (doc.loose_ends ?? []).filter(e => e.at === id).map(e => e.id)
  const ends = new Map([...pins, ...splices, ...loose].map((end, i) => [end, i]))
  const first = (w: Doc['wires'][number]) => Math.min(...[w.from, w.to].map(end => ends.get(pinKey(doc, end)) ?? Infinity))
  const all = (kind: Thing['kind'], ids: string[]) => ids.map((id): Thing => ({ kind, id }))
  return [
    ...all('segment', doc.topology.segments.filter(s => s.between.includes(id)).map(s => s.id)),
    ...all('wire', doc.wires.map(w => ({ id: w.id, at: first(w) })).filter(w => w.at < Infinity).sort((a, b) => a.at - b.at).map(w => w.id)),
    ...all('pin', pins), ...all('splice', splices), ...all('loose', loose),
  ]
}

const LISTS: Record<Exclude<Thing['kind'], 'pin'>, (d: Doc) => readonly { id: string }[]> = {
  connector: d => d.connectors, node: d => d.topology.nodes, segment: d => d.topology.segments, wire: d => d.wires, splice: d => d.splices, loose: d => d.loose_ends ?? [],
}
const isThere = (doc: Doc, { kind, id }: Thing) => {
  if (kind !== 'pin') return LISTS[kind](doc).some(x => x.id === id)
  const c = doc.connectors.find(x => x.id === pinConnector(id))
  return !!c && pinsOf(doc, c).includes(id.slice(c.id.length + 1))
}
/** The two ends of a wire or run, as things. */
function endsOf(doc: Doc, { kind, id }: Thing): Spot[] {
  if (kind === 'segment') return doc.topology.segments.find(s => s.id === id)?.between.map(n => ({ thing: place(doc, n), of: null })) ?? []
  const w = kind === 'wire' && doc.wires.find(x => x.id === id)
  return w ? [w.from, w.to].map(end => {
    const loose = looseEnd(doc, end), key = pinKey(doc, end)
    return { thing: { kind: loose ? 'loose' : pinConnector(key) ? 'pin' : 'splice', id: key }, of: placeOf(doc, end) }
  }) : []
}
/** A thing by itself, as when it was selected: with the first place it is at. Null if it is not there. */
export function spotOf(doc: Doc, thing: Thing): Spot | null {
  const { kind, id } = thing
  if (kind === 'connector' || kind === 'node') return isThere(doc, thing) ? { thing, of: null } : null
  const homes = kind === 'segment' ? endsOf(doc, thing).map(e => e.thing.id) : kind === 'wire' ? endsOf(doc, thing).map(e => e.of) : [placeOf(doc, id)]
  const of = homes.find(h => h !== null && thingsAt(doc, h).some(t => same(t, thing)))
  return of ? { thing, of } : null
}

/** Where a spot is among those beside it, from 0; and how many they are. */
export function among(doc: Doc, { thing, of }: Spot): { list: Thing[]; nth: number } {
  const list = of === null ? placesOf(doc) : thingsAt(doc, of)
  return { list, nth: list.findIndex(t => same(t, thing)) }
}

/** Where the keyboard is once the design has changed: on the same thing if it is there, else on what has come to
 *  its place, so that what is left can be gone through after one was deleted. */
export function settled(doc: Doc, at: Spot | null, nth: number): Spot | null {
  if (at && among(doc, at).nth >= 0) return at
  const near = (list: Thing[]) => list[Math.min(Math.max(nth, 0), list.length - 1)]
  const moved = at && spotOf(doc, at.thing)
  if (moved) return moved                                       // it is at another connector now
  if (at?.of && spotOf(doc, place(doc, at.of))) return { thing: near(thingsAt(doc, at.of)) ?? place(doc, at.of), of: thingsAt(doc, at.of).length ? at.of : null }
  const first = near(placesOf(doc))
  return first ? { thing: first, of: null } : null
}

// ---- the keys -----------------------------------------------------------------------------------------------
export type Way = 'next' | 'before' | 'in' | 'out' | 'first' | 'last' | 'on' | 'back'
export type Does = Way | 'open' | 'length' | 'select' | 'add' | 'menu'
const WAYS: Record<string, Way> = { ArrowDown: 'next', ArrowUp: 'before', ArrowRight: 'in', ArrowLeft: 'out' }
const JUMPS: Record<string, Way> = { Home: 'first', End: 'last', PageDown: 'on', PageUp: 'back' }

export interface Press { key: string; ctrlKey?: boolean; metaKey?: boolean; shiftKey?: boolean; altKey?: boolean }
/** What a key does while the canvas has the keyboard: null leaves it to the keys of the page (session/keys.ts).
 *  `moves`: something is selected that the arrow keys move. */
export function keyOn(e: Press, moves: boolean): Does | null {
  const mod = !!(e.ctrlKey || e.metaKey)
  if (e.altKey) return null
  if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey && !mod)) return 'menu'
  if (e.key.toLowerCase() === 's' && !mod) return e.shiftKey ? 'add' : 'select'
  if (e.shiftKey) return null                                   // Shift with an arrow moves what is selected by ten
  if (e.key in WAYS) return mod || !moves ? WAYS[e.key] : null
  if (mod) return null
  return JUMPS[e.key] ?? (e.key === 'Enter' ? 'open' : e.key === 'F2' ? 'length' : null)
}

const PAGE = 10
/** Where a way leads from a spot; the spot itself where it goes no further. */
export function walk(doc: Doc, at: Spot, way: Way): Spot {
  const { thing, of } = at, { list, nth } = among(doc, at)
  const to = (n: number): Spot => (list[n] ? { thing: list[n], of } : at)
  switch (way) {
    case 'next': return to(nth + 1)
    case 'before': return to(nth - 1)
    case 'first': return to(0)
    case 'last': return to(list.length - 1)
    case 'out': return of === null ? at : { thing: place(doc, of), of: null }
    case 'in': {
      if (of === null) { const inside = thingsAt(doc, thing.id)[0]; return inside ? { thing: inside, of: thing.id } : at }
      if (thing.kind === 'segment' || thing.kind === 'wire') {   // along it, to its other end
        const ends = endsOf(doc, thing), here = (e: Spot) => (e.of ?? e.thing.id) === of
        const far = ends.find(e => !here(e)) ?? ends[1]
        return far && among(doc, far).nth >= 0 ? far : at
      }
      const wire = doc.wires.find(w => [w.from, w.to].some(end => pinKey(doc, end) === thing.id))
      return wire ? { thing: { kind: 'wire', id: wire.id }, of } : at
    }
    // among the connectors ten at a time; at one of them to the first of the next kind, or of this one or the one before
    case 'on': return of === null ? to(Math.min(nth + PAGE, list.length - 1)) : to(list.findIndex((t, i) => i > nth && t.kind !== thing.kind))
    case 'back': {
      if (of === null) return to(Math.max(nth - PAGE, 0))
      const start = (n: number) => list.findIndex(t => t.kind === list[n].kind)
      return to(start(nth) < nth ? start(nth) : nth > 0 ? start(nth - 1) : 0)
    }
  }
}

/** The next run without a length after this one, or before it, on the way through the drawing, and from its end round
 *  to its start; undefined where every other one has a length. */
export function nextToMeasure(doc: Doc, id: string, back: boolean): string | undefined {
  const runs = [...new Set(placesOf(doc).flatMap(p => doc.topology.segments.filter(s => s.between.includes(p.id))))]
  const all = runs.filter(s => s.id === id || s.length_mm == null).map(s => s.id)
  const to = all[(all.indexOf(id) + (back ? all.length - 1 : 1)) % all.length]
  return to === id ? undefined : to
}

// ---- the names ----------------------------------------------------------------------------------------------
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`
const KINDS: Record<Thing['kind'], string> = { connector: 'Connector', node: 'Branch node', segment: 'Segment', wire: 'Wire', pin: 'Pin', splice: 'Splice', loose: 'Loose end' }
/** "Wire W3", as the inspector heads it. */
export const shortName = ({ kind, id }: Thing) => `${KINDS[kind]} ${id}`

/** How many problems are about a thing, counted by their cause as the dock does: those that go to it, and those that name it among others. */
export function problemsOf(doc: Doc, report: Report | null, thing: Thing): number {
  return causesOf((report?.issues ?? []).filter(i => i.code !== 'format-version').filter(i => {
    if (thing.kind === 'wire' && i.wires?.includes(thing.id)) return true
    const at = [i.where, ...i.refs ?? []].map(where => where && locate(doc, where))
    return at.some(t => t && same(t, thing))
  })).length
}

/** What a thing is, in a line to be heard: what it is called, what it joins, and what is not given of it. */
export function nameOf(doc: Doc, report: Report | null, thing: Thing): string {
  const { kind, id } = thing, says: (string | undefined | false)[] = [shortName(thing)]
  const end = (e: string) => looseEnd(doc, e) ? `loose end ${e}` : doc.splices.some(s => s.id === e) ? `splice ${e}` : e
  const wiresOn = (key: string) => doc.wires.filter(w => [w.from, w.to].some(e => pinKey(doc, e) === key))
  const toWhere = (key: string) => {
    const on = wiresOn(key), far = (w: typeof on[number]) => (pinKey(doc, w.from) === key ? w.to : w.from)
    return on.length === 1 ? `wire ${on[0].id} to ${end(far(on[0]))}` : on.length > 1 && count(on.length, 'wire')
  }
  if (kind === 'connector') {
    const c = doc.connectors.find(x => x.id === id)
    if (c) says.push(c.label, count(pinsOf(doc, c).length, 'pin'))
  } else if (kind === 'node') says.push(count(doc.topology.segments.filter(s => s.between.includes(id)).length, 'segment'))
  else if (kind === 'segment') {
    const s = doc.topology.segments.find(x => x.id === id), carries = report?.segment_load[id]?.length
    if (s) says.push(`from ${s.between[0]} to ${s.between[1]}`, s.length_mm == null ? 'no length' : `${s.length_mm} mm`, carries !== undefined && count(carries, 'wire'))
  } else if (kind === 'wire') {
    const w = doc.wires.find(x => x.id === id)
    if (w) says.push(w.signal, `from ${end(w.from)} to ${end(w.to)}`, w.awg != null ? `${w.awg} AWG` : w.mm2 != null ? `${w.mm2} mm²` : !coaxOf(doc, w) && 'no gauge',
      w.color && (COLOR_NAMES[w.color.toUpperCase()] ?? w.color), windingWords(doc, w, windingsOf(doc)))
  } else if (kind === 'pin') {
    const on = wiresOn(id), mate = matedPins(doc).get(id), shield = shieldEnds(doc).get(id)
    says.push([...new Set(on.map(w => w.signal).filter(Boolean))].join(' and '), toWhere(id), shield && `shield ${shield.join(' and ')}`, mate && `mated with ${mate}`,
      !on.length && !shield && !mate && 'free')
  } else if (kind === 'splice') says.push(doc.splices.find(s => s.id === id)?.label, count(wiresOn(id).length, 'wire'))
  else says.push(looseWords(looseEnd(doc, id) ?? {}), toWhere(id))
  const wrong = problemsOf(doc, report, thing)
  return [...says, wrong > 0 && count(wrong, 'problem')].filter(Boolean).join(', ')
}

/** What the whole drawing is called. */
export const drawingName = (doc: Doc) => `Harness: ${count(doc.connectors.length, 'connector')}, ${count(doc.wires.length, 'wire')}`

/** What the keys do now, in a line under the drawing, which is also what is heard with it. `run`: one is at a run whose length can be typed. */
export const keyHint = (moves: string, run = false) => (moves
  ? `Arrow keys move ${moves}, Shift by 10 · Esc to go on to the next · Enter opens it in the inspector`
  : '↓ ↑ next and previous · → into it or along a wire · ← back · Enter opens it in the inspector · S selects it, to move or delete')
  + (run ? ' · F2 types its length' : '')

// ---- what is said of a change that leaves the keyboard where it is ----------------------------------------------
export interface Shown { doc: Doc; sel: Sel; multi: string[]; /** wires among several things */ wires?: string[] }
const some = (ids: string[]) => (ids.length > 3 ? `${ids.length} items` : ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids.at(-1)}` : ids[0])

/** What was selected, moved, turned or removed, in a few words; '' for nothing that is worth a word. */
export function changeSaid(was: Shown, now: Shown): string {
  const picked = ({ doc, sel, multi, wires = [] }: Shown): Thing[] => (sel ? [sel] : [...multi.map(id => place(doc, id)), ...wires.map((id): Thing => ({ kind: 'wire', id }))])
  const a = picked(was), b = picked(now), gone = a.filter(t => !isThere(now.doc, t))
  if (gone.length) return `${gone.length === 1 ? shortName(gone[0]) : some(gone.map(t => t.id))} removed.`
  if (a.length !== b.length || a.some((t, i) => !same(t, b[i])))
    return !b.length ? 'Nothing selected.' : b.length > 1 ? `${some(b.map(t => t.id))} selected.` : `${shortName(b[0])} selected.`
  if (was.doc === now.doc) return ''
  const before = b.filter(t => t.kind !== 'wire' && center(was.doc, t.id))      // a wire may be called as a connector is
  // turned first: turning one about its middle puts its corner elsewhere too
  const exit = (d: Doc, id: string) => d.connectors.find(c => c.id === id)?.exit, turned = before.filter(t => exit(was.doc, t.id) !== exit(now.doc, t.id))
  if (turned.length) return `${some(turned.map(t => t.id))} turned, wires leave ${exit(now.doc, turned[0].id) ?? 'as the model says'}.`
  const at = (d: Doc, id: string) => [...d.connectors, ...d.topology.nodes].find(x => x.id === id)?.pos ?? [0, 0]
  const moved = before.filter(t => String(at(was.doc, t.id)) !== String(at(now.doc, t.id)))
  return !moved.length ? '' : moved.length > 1 ? `${some(moved.map(t => t.id))} moved.` : `${moved[0].id} moved to ${at(now.doc, moved[0].id).map(Math.round).join(', ')}.`
}

// ---- whether it is in view --------------------------------------------------------------------------------------
/** Whether one of the parts a thing is known by (session/view.ts) is on a canvas of this size, however small. */
export const inSight = ({ tx, ty, k }: View, [w, h]: readonly [number, number], marks: readonly (readonly [number, number, number, number])[]) =>
  marks.some(([l, t, r, b]) => l * k + tx >= 0 && t * k + ty >= 0 && r * k + tx <= w && b * k + ty <= h)

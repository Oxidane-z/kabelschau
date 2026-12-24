import { detachEnd, joinEnd, looseEnd, placeOf } from '../loose'
import { isCoax } from '../model/coax'
import { setEach } from '../model/edit'
import { pinConnector, pinKey } from '../model/geometry'
import { type Moved, moveShields } from '../model/rewire'
import type { Doc, Wire } from '../model/types'
import { flag, id, text, values } from './args'
import { notCoax, ofCoax } from './coax'
import { already, count, done, endOf, has, some } from './done'
import { stranded } from './items'
import { notFound, refuse } from './refuse'
import { cableParted } from './twist'
import type { Edit, Refusal } from './types'
import { FIELDS, type WireFields, doubts, ends, noRun, shielded, twoSizes, undone, wire } from './wire'

// Several wires, each with values of its own, as the rows of a table: what a paste into the table of wires is.

export interface Row extends WireFields { id?: string; from?: string | null; to?: string | null }
/** A cell that cannot be taken: its row, counted from 0, the wire there is there already, and the argument. */
export interface WrongCell { row: number; wire?: string; field: string; code: string; message: string }
type Side = 'from' | 'to'
const SIDES: Side[] = ['from', 'to']
/** An end of a wire that goes to another place, or to none (null). */
interface Move { row: number; wire: string; side: Side; was: string; now: string | null }

/** The connector whose pin an end is, if it is one. */
const onPin = (doc: Doc, end: string) => (has(doc, 'splice', end) || looseEnd(doc, end) ? null : pinConnector(end))

/** Where the ends of the wires are to go, and what is wrong with that once all of them are there. */
function movesOf(doc: Doc, rows: Row[], bad: (row: number, field: string, r: Refusal) => void): Move[] {
  const moves: Move[] = [], astray = new Set<string>(), byId = new Map(doc.wires.map(w => [w.id, w]))
  for (const [row, r] of rows.entries()) for (const side of SIDES) {
    const w = byId.get(r.id ?? ''), given = r[side]
    if (!w || given === undefined) continue
    const to = given ? endOf(doc, given) : null, was = w[side]
    if (to && !to.ok) { bad(row, side, to); astray.add(w.id) }
    else if (to ? to.end !== pinKey(doc, was) : !looseEnd(doc, was)) moves.push({ row, wire: w.id, side, was, now: to && to.end })
  }
  const goes = new Map(moves.map(m => [`${m.wire}.${m.side}`, m])), at = (w: Wire, side: Side) => { const m = goes.get(`${w.id}.${side}`); return m ? m.now : pinKey(doc, w[side]) }
  const between = (w: Wire) => { const [a, b] = SIDES.map(s => at(w, s)); return a && b ? [a, b].sort().join(' ') : null }
  const moved = new Set(moves.map(m => m.wire)), taken = new Map<string, string>(), loose = new Map<string, string>()
  for (const w of doc.wires) {
    const k = moved.has(w.id) || astray.has(w.id) ? null : between(w)
    if (k) taken.set(k, w.id)
    for (const s of SIDES) if (looseEnd(doc, w[s])) loose.set(w[s], w.id)
  }
  return moves.filter(m => {
    const w = byId.get(m.wire)!, other = m.now && loose.get(m.now), no = (code: string, says: string) => { bad(m.row, m.side, refuse(code, says)); return false }
    if (!placeOf(doc, m.was)) return no('no-place', `${m.was} is at no connector or node.`)
    if (!m.now || astray.has(w.id)) return true
    if (other) return no('loose', `Wire ${other} ends loose at ${m.now}. Two wires are joined at a splice.`)
    if (looseEnd(doc, m.now)) loose.set(m.now, w.id)
    if (m.side === 'from' && goes.has(`${w.id}.to`)) return true                  // what is wrong with the two of them is said once
    if (at(w, 'from') === at(w, 'to')) return no('same-place', 'A wire cannot start and end at one place.')
    const k = between(w), there = k && taken.get(k)
    if (there && there !== w.id) return no('already-joined', `Those two ends are already joined, by wire ${there}.`)
    if (k) taken.set(k, w.id)
    return true
  })
}

/** The design with these ends moved. On another pin of its connector an end keeps its terminal, and takes a shield with it that
 *  shares it, as when a connector is wired otherwise. Anywhere else it is taken off and put on, as a person does it. */
function moveEnds(doc: Doc, moves: Move[]): [Doc, string[]] {
  const notes: string[] = [], within = moves.filter(m => m.now && onPin(doc, m.was) && onPin(doc, m.was) === onPin(doc, m.now))
  const away = moves.filter(m => !within.includes(m)), off = new Map<Move, string>(), had = doc.topology.segments.length
  let next = doc
  for (const m of away) {
    const terminal = doc.wires.find(w => w.id === m.wire)![`${m.side}_terminal`], made = looseEnd(doc, m.was) ? null : detachEnd(next, m.wire, m.side)
    if (made) next = made[0]
    off.set(m, made ? made[1] : m.was)
    if (!m.now) notes.push(`${m.wire} ends loose at ${placeOf(next, made![1])} now, as ${made![1]}.`)
    if (terminal) notes.push(`The terminal ${String(terminal)} named for ${m.wire}.${m.side} is gone.`)
  }
  if (within.length) {
    const goes = new Map(within.map(m => [`${m.wire}.${m.side}`, m.now!]))
    next = { ...next, wires: next.wires.map(w => { const [from, to] = SIDES.map(s => goes.get(`${w.id}.${s}`)); return from || to ? { ...w, ...(from && { from }), ...(to && { to }) } : w }) }
    const gone = doc.wires.filter(w => away.some(m => m.wire === w.id))
    for (const c of new Set(within.map(m => onPin(doc, m.was)!))) {
      const moved = within.filter(m => onPin(doc, m.was) === c).map((m): Moved => ({ wire: m.wire, end: m.side, was: m.was, now: m.now! })), s = moveShields(doc, next, c, moved, gone)
      next = s.doc
      notes.push(...s.shields.map(x => `The shield of ${x.shield.slice(0, -2)} went with its wire from ${x.was} to ${x.now}.`), ...s.doubts)
    }
  }
  for (const m of away) if (m.now) next = joinEnd(next, off.get(m)!, m.now)![0]
  notes.push(...next.topology.segments.slice(had).map(s => `Added segment ${s.id}: set its length.`))
  return [next, notes]
}

const { via, ...OWN } = FIELDS
const setRows: Edit<{ rows: Row[]; dry_run?: boolean }, { wires: string[]; added: string[]; changed: string[] }> = {
  id: 'wires.set-rows', title: 'Change wires row by row', kind: 'edit',
  args: {
    type: 'object', required: ['rows'], additionalProperties: false,
    description: 'Changes several wires, each in its own way, and adds wires, in one step. A row with an id changes that wire, and leaves what it does not name. A row without one is a new wire, for which wire.add says what holds. All of it is done or nothing: if anything is wrong it is refused with the code bad-rows, and details.cells lists every wrong cell with its row (counted from 0), field, code and message. value.wires is the wire of each row, in order, value.added those that are new and value.changed those that are different now.',
    properties: {
      rows: { type: 'array', minItems: 1, description: 'the wires, each by a row of its own', items: { type: 'object', additionalProperties: false, properties: {
        id: id('the wire, as W1. If not given, the row is a new one'),
        from: text('its first end: a pin (J1.3), a splice (SP1) or a loose end (LE1). On another pin of the same connector it keeps the terminal named for it; a label stays wherever it goes. null, or an empty text, leaves the end loose where it was'),
        to: text('its other end, in the same way. A new wire needs both'), ...OWN, via,
      } } },
      dry_run: flag('true to change nothing, and only answer what it would do, or what is wrong'),
    },
  },
  run: ({ doc }, { rows, dry_run }) => {
    const wrong: WrongCell[] = [], bad = (row: number, field: string, r: Refusal) => { const { id } = rows[row]; wrong.push({ row, ...(id !== undefined && has(doc, 'wire', id) && { wire: id }), field, code: r.code, message: r.message }) }
    const seen = new Set<string>(), was = new Map(doc.wires.map(w => [w.id, w])), patches = new Map<string, Record<string, unknown>>()
    for (const [i, { id: named, from, to, ...given }] of rows.entries()) {
      const w = was.get(named ?? ''), two = twoSizes(given)
      if (two) bad(i, 'mm2', two)
      if (named === undefined) {
        for (const [side, end] of [['from', from], ['to', to]] as const) { const at = end ? endOf(doc, end) : refuse('bad-arguments', 'A new wire needs both its ends.'); if (!at.ok) bad(i, side, at) }
        continue
      }
      if (!w || seen.has(named)) { bad(i, 'id', w ? refuse('bad-arguments', `Wire ${named} is in these rows twice.`) : notFound('wire', named)); continue }
      seen.add(named)
      // each value by itself, so that each cell that is wrong is named
      for (const [k, v] of Object.entries(given)) { const no = shielded(doc, [w], { [k]: v }); if (no) bad(i, k, no) }
      // two that go into one coax together
      const beside = given.cable && isCoax(doc.cables?.find(c => c.id === given.cable)) ? rows.slice(0, i).filter(r => r.cable === given.cable).flatMap(r => was.get(r.id ?? '') ?? []) : []
      if (beside.length && !wrong.some(c => c.row === i && c.field === 'cable')) { const no = ofCoax(doc, [...beside, w], { cable: given.cable }); if (no) bad(i, 'cable', no) }
      patches.set(named, values(given))
    }
    const moves = movesOf(doc, rows, bad), [filled, resized] = setEach(doc, patches), [there, notes] = moveEnds(filled, moves.filter(m => !wrong.some(c => c.row === m.row))), made: string[] = [], added: string[] = []
    let next = there
    for (const [i, { id: named, from, to, ...given }] of rows.entries()) {
      if (named !== undefined || wrong.some(c => c.row === i)) { made.push(named ?? ''); continue }
      const r = wire['wire.add'].run({ doc: next }, { from: from!, to: to!, ...given })
      if (r.ok) { next = r.doc!; made.push(r.value!.wire); if (!r.value!.joined) added.push(r.value!.wire); notes.push(...r.notes ?? []) }
      else if (!wrong.some(c => c.wire && c.wire === r.where)) bad(i, r.where && r.where in rows[i] ? r.where : 'to', r)       // the wire in its way may be one that could not leave
    }
    if (wrong.length) {
      wrong.sort((a, b) => a.row - b.row)
      const [c] = wrong
      return refuse('bad-rows', wrong.length > 1 ? `${wrong.length} cells are wrong, so nothing is changed. The first: ${c.message}` : c.message, `rows[${c.row}].${c.field}`, { cells: wrong })
    }
    const differs = (a: Wire, b: Wire) => a !== b && [...new Set([...Object.keys(a), ...Object.keys(b)])].some(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]))
    const now = new Map(next.wires.map(w => [w.id, w])), changed = [...new Set(made)].filter(x => was.has(x) && differs(was.get(x)!, now.get(x)!)), value = { wires: made, added, changed }
    if (!changed.length && !added.length) return already('Every wire is like that already.', value)
    if (dry_run) return { ok: true, value }
    const gone = new Set(stranded(next)), went = [...new Set(moves.map(m => m.wire))], own = new Set(rows.filter(r => r.od_mm !== undefined).map(r => r.id))
    return done(doc, next, { value, notes: [...new Set([
      rows.length > 1 && [changed.length > 0 && `Changed ${count(changed.length, 'wire')}: ${some(changed)}.`, added.length > 0 && `Added ${count(added.length, 'wire')}: ${some(added)}.`].filter(Boolean).join(' '),
      resized.length > 0 && `The size ${some(resized)} had before is gone, since a wire has one size.`, ...notes,
      ...went.flatMap(w => [gone.has(w) && noRun(next, [w], ...ends(now.get(w)!)), notCoax(next, w)]),
      undone({ ...doc, wires: doc.wires.filter(w => !own.has(w.id)) }, next, {}), ...rows.flatMap(({ id: named, from: _f, to: _t, ...given }) => (named === undefined ? [] : doubts(doc, given, next, [named]))), ...cableParted(doc, filled)])] })
  },
}

export const rows = { 'wires.set-rows': setRows }

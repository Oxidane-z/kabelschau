import { joinLooseParts, patchConnector, rotate, turnTo } from '../model/edit'
import { ORDER, cavityNames, pinConnector, pinCount, pinKey, pinName } from '../model/geometry'
import { type Place, middle, placeConnector } from '../model/layout'
import { type Mapping, type Moved, type MovedShield, type Rewiring, mappingOf, mappingsFor, rewire, rewiredText } from '../model/rewire'
import { SHELL, replaceConnector, replacement } from '../model/replace'
import type { Doc, Exit } from '../model/types'
import { ACCEPT, type Point, flag, id, oneOf, point, posOf, text } from './args'
import { coaxMade } from './coax'
import { already, count, done, has, missing, some } from './done'
import { deletes } from './items'
import { notFound, refuse } from './refuse'
import type { Edit } from './types'
import { noRun } from './wire'

const MOST_PINS = 200
const EXIT = 'the side its wires leave from on the canvas'
const noModel = (style: string) => refuse('not-found', `The design has no model ${style}. Take it from the catalogue first, with style.take.`, style)
const tooMany = (pins: number | undefined) => pins !== undefined && pins > MOST_PINS ? refuse('bad-arguments', `pins has to be ${MOST_PINS} or less, not ${pins}.`, 'pins') : null

const add: Edit<{ style?: string; pins?: number; label?: string; exit?: Exit; at?: Point; near?: Point }, { connector: string; far?: string; segment?: string; wires?: string[] }> = {
  id: 'connector.add', title: 'Add a connector', kind: 'edit',
  args: {
    type: 'object', additionalProperties: false,
    description: 'Adds a connector: of a model of the design (style), or a plain one (pins). A model that is bought as a finished cable comes with both its ends, the segment between them and the wires its maker puts in it. value.connector is its id, value.far that of the other end.',
    properties: {
      style: id('the id of a model in the design; style.take puts one there'),
      pins: { type: 'integer', minimum: 1, description: `the number of pins of a plain connector, up to ${MOST_PINS}` },
      label: { type: 'string', description: 'what it is, as Power board J3' },
      exit: oneOf(ORDER, `${EXIT}; the editor turns it towards its first run if not given`),
      at: point('where its middle goes, whatever is there'), near: point('it goes to the free place nearest to this; to the middle of the drawing if neither is given'),
    },
  },
  run: ({ doc }, a) => {
    if ((a.style === undefined) === (a.pins === undefined)) return refuse('bad-arguments', 'Give either style or pins.', a.style === undefined ? 'style' : 'pins')
    if (a.at && a.near) return refuse('bad-arguments', 'Give either at or near.', 'near')
    const wrong = a.style !== undefined && !has(doc, 'model', a.style) ? noModel(a.style) : tooMany(a.pins)
    if (wrong) return wrong
    const to: Place = a.at ? { at: posOf(a.at) } : { near: a.near ? posOf(a.near) : middle(doc) }
    const made = placeConnector(doc, a.style !== undefined ? { style: a.style } : { pincount: a.pins! }, to), had = new Set(doc.wires.map(w => w.id))
    let next = a.label?.trim() ? patchConnector(made.doc, made.id, { label: a.label.trim() }) : made.doc
    if (a.exit) next = turnTo(next, made.id, a.exit)
    const wires = next.wires.map(w => w.id).filter(w => !had.has(w))
    return done(doc, next, { select: { kind: 'connector', id: made.id },
      value: { connector: made.id, ...(made.far && { far: made.far, segment: made.segment, wires }) },
      notes: [made.far && `${made.id} and ${made.far} are the two ends of a finished cable.`, ...coaxMade(doc, next)] })
  },
}

/** The wires on pins a connector had and has no more. */
export const offPins = (before: Doc, after: Doc, id: string): string[] => {
  const on = (doc: Doc) => { const c = doc.connectors.find(k => k.id === id)!, names = cavityNames(doc, c)
    return doc.wires.filter(w => [w.from, w.to].some(e => pinConnector(e) === id && !names.includes(pinName(pinKey(doc, e))))).map(w => w.id) }
  const were = on(before)
  return on(after).filter(w => !were.includes(w))
}

const set: Edit<{ id: string; label?: string | null; style?: string | null; pins?: number; exit?: Exit }> = {
  id: 'connector.set', title: 'Change a connector', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Changes what is given of one connector and leaves the rest. Another model is taken here only where every pin stays at its number and nothing is lost: each wire is then in the cavity it was in, whatever the model calls it. Otherwise it is refused with needs-replace: connector.replace does it, with a map of the pins.',
    properties: {
      id: id('the connector, as J1'), label: text('what it is, as Power board J3; null for none'),
      style: text('the id of a model in the design; null for a plain connector with as many pins as it has now'),
      pins: { type: 'integer', minimum: 1, description: `the number of pins, up to ${MOST_PINS}; only of a plain connector, since a model has its own` },
      exit: oneOf(ORDER, EXIT),
    },
  },
  run: ({ doc }, a) => {
    const c = doc.connectors.find(k => k.id === a.id)
    if (!c) return notFound('connector', a.id)
    if (a.style && !has(doc, 'model', a.style)) return noModel(a.style)
    const many = tooMany(a.pins), plain = a.style === undefined ? !c.style : !a.style
    if (many) return many
    if (a.pins !== undefined && !plain) return refuse('has-model', `${a.id} has the number of pins of its model. Change the model with style.set, or give style: null too.`, 'pins')
    let next = a.label === undefined ? doc : patchConnector(doc, a.id, { label: a.label?.trim() || undefined })
    if (a.style !== undefined && (a.style || undefined) !== c.style) {
      const into = a.style ? { style: a.style } : { pincount: pinCount(next, c) }, p = replacement(next, a.id, into), to = p.to.pins.map(x => x.pin), was = cavityNames(next, c)
      const moved = p.rows.filter(r => r.to == null || to.indexOf(r.to) !== was.indexOf(r.pin)).map(r => (r.pin === SHELL ? 'the shell' : `pin ${r.pin}`))
      if (moved.length || p.lost.length || p.wrong.length)
        return refuse('needs-replace', `${moved.length ? `${p.to.model} has no certain place at the same number for what is on ${some(moved)} of ${a.id}.` : p.lost.map(l => l.says).join(' ')} See with connector.replacement what goes where, and do it with connector.replace.`, 'style')
      next = replaceConnector(next, a.id, into, p.map).doc
    }
    if (a.pins !== undefined) next = patchConnector(next, a.id, { pincount: a.pins })
    if (a.exit) next = turnTo(next, a.id, a.exit)
    const off = offPins(doc, next, a.id)
    return done(doc, next, { notes: [off.length > 0 && `${some(off)} ${off.length > 1 ? 'are' : 'is'} on a pin ${a.id} no longer has.`] })
  },
}

const turn: Edit<{ id: string; back?: boolean }> = {
  id: 'connector.rotate', title: 'Rotate', kind: 'edit',
  args: {
    type: 'object', required: ['id'], additionalProperties: false,
    description: 'Turns a connector a quarter turn clockwise on the canvas, about its middle.',
    properties: { id: id('the connector, as J1'), back: flag('anticlockwise') },
  },
  run: ({ doc }, a) => missing(doc, 'connector', a.id) ?? done(doc, rotate(doc, a.id, a.back)),
}

interface Connected { mapping: string; kind: Rewiring['kind'] | 'none'; added: string[]; moved: Moved[]; shields: MovedShield[]; removed: string[]; changed: Rewiring['changed']; gone: Rewiring['gone']; doubts: string[]; segment?: string }
/** What of a rewiring takes something away, in words. */
const losses = (r: Rewiring): string => [
  r.removed.length && `${count(r.removed.length, 'wire')} (${some(r.removed.map(w => w.id))})`,
  ...(['splices', 'cables', 'labels'] as const).map(k => r.gone[k].length && `${count(r.gone[k].length, k.slice(0, -1))} (${some(r.gone[k])})`),
].filter(Boolean).join(', ')
/** What wiring two connectors by a mapping does, worked out in full: connector.connect makes it, and the inspector shows it first. */
export function wiring(doc: Doc, from: string, to: string, mode: Mapping): Rewiring & { /** what it takes away, in words */ lost: string; /** the segment made for it */ segment?: string } {
  const base = joinLooseParts(doc, from, to), r = rewire(base, from, to, mode)
  return { ...r, lost: losses(r), ...(base !== doc && { segment: base.topology.segments.at(-1)!.id }) }
}

const connect: Edit<{ from: string; to: string; mapping?: string; dry_run?: boolean; accept_loss?: boolean }, Connected> = {
  id: 'connector.connect', title: 'Wire to another connector', kind: 'edit',
  args: {
    type: 'object', required: ['from', 'to'], additionalProperties: false,
    description: 'Wires two connectors pin by pin, by a mapping, over the pins the smaller one has. Where they are wired otherwise, it is wired anew: a wire that only moves to another pin of `to` keeps its id and all it has. value says what is added, moved, removed and changed. A segment is made between them only if neither has one yet (value.segment). If either has one, none is made, even where nothing leads from one to the other: a note then says which wires have no way, and segment.add makes them one.',
    properties: {
      from: id('the first connector, as J1'), to: id('the second, as J2; only wire ends at this one are moved'),
      mapping: id('straight (1 to 1, 2 to 2), reversed (1 to N, 2 to N-1), or for the two ends of a finished cable the name of one of the ways its maker wires it. If not given: as they are wired now, else the first on offer'),
      dry_run: flag('true to change nothing, and only answer what it would do'), accept_loss: ACCEPT,
    },
  },
  run: ({ doc }, a) => {
    const none = missing(doc, 'connector', a.from, a.to)
    if (none) return none
    if (a.from === a.to) return refuse('same-place', `${a.from} cannot be wired to itself this way.`, a.to)
    const modes = mappingsFor(doc, a.from, a.to), now = mappingOf(doc, a.from, a.to)
    const mode = a.mapping === undefined ? modes.find(m => m.key === now) ?? modes[0] : modes.find(m => m.key === a.mapping || m.name === a.mapping)
    if (!mode) return refuse('unknown-mapping', `${a.from} to ${a.to} can be wired: ${modes.map(m => (m.key.startsWith('made') ? m.name : m.key)).join('; ')}.`, 'mapping')
    const empty: Connected = { mapping: mode.name, kind: 'none', added: [], moved: [], shields: [], removed: [], changed: [], gone: { splices: [], cables: [], labels: [] }, doubts: [] }
    if (now === mode.key) return already(`${a.from} and ${a.to} are wired ${mode.name} already.`, empty)
    const r = wiring(doc, a.from, a.to, mode), { lost } = r
    const value: Connected = { ...empty, kind: r.kind, added: r.added.map(w => w.id), moved: r.moved, shields: r.shields, removed: r.removed.map(w => w.id), changed: r.changed, gone: r.gone, doubts: r.doubts,
      ...(r.segment && { segment: r.segment }) }
    if (a.dry_run) return { ok: true, value }
    if ((lost || r.doubts.length) && !a.accept_loss)
      return refuse('would-lose', `${lost ? `This takes away ${lost}. ` : ''}${r.doubts.length ? `${r.doubts.join(' ')} ` : ''}Look at it with dry_run, and call it with accept_loss: true to do it.`, 'accept_loss')
    return done(doc, r.doc, { value, notes: [rewiredText(r, a.from, a.to, mode.name), value.segment && `Added segment ${value.segment} between them: set its length.`,
      noRun(r.doc, value.added, a.from, a.to), ...coaxMade(doc, r.doc)] })
  },
}

export const connector = { 'connector.add': add, 'connector.set': set, 'connector.rotate': turn, 'connector.connect': connect,
  'connector.delete': deletes('connector', 'connector.delete', 'Delete connector', 'the connector, as J1', 'Deletes a connector, with its wires, runs, labels, mates and loads.') }

import { placeOf } from '../loose'
import { setWires } from '../model/edit'
import { pinConnector, pinKey } from '../model/geometry'
import { connectedGroups } from '../model/layout'
import type { Report } from '../model/report'
import { twistName } from '../model/twist'
import type { Doc, Wire } from '../model/types'
import { type Said, WIRE_TYPES, type WireType, sameType, usedIn } from '../model/wireTypes'
import { id, ids, values } from './args'
import { bare } from './bridge'
import { already, count, done, endOf, missing, some } from './done'
import { refuse } from './refuse'
import { cableParted } from './twist'
import type { Command, Edit, Read, Refusal, Schema } from './types'
import { FIELDS, type WireFields, doubts, shielded, twoSizes, undone } from './wire'

// The same said of many wires at once, and the ways to say which.

const NONE = ['size', 'awg', 'mm2', 'od_mm', 'color', 'signal', 'cable', 'via', 'extra_mm', 'part'] as const
export type Lack = typeof NONE[number]
export interface Where { all?: true; cable?: string; twist?: string; connector?: string; pin?: string; segment?: string; signal?: string; type?: string; net?: string; has_none?: Lack[] }
const WHERE: Schema = {
  type: 'object', minProperties: 1, additionalProperties: false, description: 'which wires: those that all of these are true of',
  properties: {
    all: { enum: [true], description: 'true for every wire of the design' },
    cable: id('the wires in this cable, as C1'), twist: id('the wires twisted together in this group, as T1'), connector: id('those with an end on this connector, as J1'), pin: id('those on this pin, as J1.3'),
    segment: id('those that run through this segment, as S1'), signal: id('those with exactly this signal'), type: id('those of this type, as UL1061'),
    net: id('those on this net, which is all that is electrically joined: its name, as GND, or a pin on it, as J1.3. Only wires.find works that out: ask it, and give the ids to the other'),
    has_none: { type: 'array', minItems: 1, items: { enum: [...NONE] }, description: 'those where none of these is given; size is awg and mm2 together' },
  },
}

/** The wires that run through a segment, as far as the design alone tells: null where there is a way round it,
 *  so that the lengths decide, which the engine works out. */
function through(doc: Doc, segment: string): Set<string> | null {
  const s = doc.topology.segments.find(x => x.id === segment)!, bare = { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.filter(x => x !== s) } }
  const groups = connectedGroups(bare), [a, b] = s.between.map(end => groups.find(g => g.includes(end)))
  if (!a || !b || a === b) return null
  const side = (at: string | null) => (at == null ? 0 : a.includes(at) ? 1 : b.includes(at) ? 2 : 0)
  // over there and back is through it too: a node of the other side in via, or a segment that ends there
  const by = (v: string) => (v === segment ? [1, 2] : bare.topology.segments.find(x => x.id === v)?.between.map(side) ?? [side(v)])
  return new Set(doc.wires.filter(w => {
    const at = [side(placeOf(doc, w.from)), side(placeOf(doc, w.to))]
    if (at.includes(0)) return false                                      // no way between its ends
    const sides = new Set([...at, ...(w.via ?? []).flatMap(by)])
    return sides.has(1) && sides.has(2)
  }).map(w => w.id))
}

/** Whether this is not given of a wire: what `has_none` picks by, and what the inspector says is missing. */
export const lacks = (w: Wire, k: Lack): boolean => k === 'size' ? w.awg == null && w.mm2 == null : w[k] == null || w[k] === '' || (Array.isArray(w[k]) && !w[k].length)

/** The wires on a net, by its name or by something on it. */
function onNet(doc: Doc, net: string, nets: Report['nets']): Set<string> | Refusal {
  const named = nets.find(n => n.name === net), end = named ? undefined : endOf(doc, net)
  if (end && !end.ok) return refuse('not-found', `There is no net ${net}, and no pin of that name. A net is named by the signal of its wires, or by a pin on it, as J1.3.`, 'where.net')
  return new Set((named ?? nets.find(n => [...n.pins, ...n.splices, ...n.loose].includes(end!.end)))?.wires)
}

/** The wires `where` means, in the order of the design. `load` is what runs through each segment and `nets` are the nets,
 *  where the engine has said. */
export function pick(doc: Doc, where: Where, load?: Report['segment_load'], nets?: Report['nets']): { ok: true; wires: Wire[] } | Refusal {
  const { connector, segment, cable, twist, signal } = where, pin = where.pin === undefined ? undefined : endOf(doc, where.pin)
  const none = (connector !== undefined && missing(doc, 'connector', connector)) || (segment !== undefined && missing(doc, 'segment', segment))
  if (none) return none
  if (pin && !pin.ok) return pin
  const on = segment === undefined ? undefined : load ? new Set(load[segment] ?? []) : through(doc, segment)
  if (on === null) return refuse('needs-route', `There is a way round ${segment}, so which wires take it depends on the lengths. Ask wires.find for them, and give their ids.`, 'where.segment')
  if (where.net !== undefined && !nets) return refuse('needs-route', 'Which wires are on one net is worked out from all that joins them. Ask wires.find for them, and give their ids.', 'where.net')
  const net = where.net === undefined ? undefined : onNet(doc, where.net, nets!)
  if (net && 'ok' in net) return net
  const wires = doc.wires.filter(w => (!net || net.has(w.id)) && (cable === undefined || w.cable === cable) && (twist === undefined || twistName(w) === twist) && (signal === undefined || w.signal === signal) && (where.type === undefined || sameType(w.type, where.type)) && (!on || on.has(w.id))
    && (connector === undefined || pinConnector(w.from) === connector || pinConnector(w.to) === connector)
    && (!pin || pinKey(doc, w.from) === pin.end || pinKey(doc, w.to) === pin.end) && (where.has_none ?? []).every(k => lacks(w, k)))
  return wires.length ? { ok: true, wires } : refuse('no-match', doc.wires.length ? `None of the ${count(doc.wires.length, 'wire')} is like that.` : 'The design has no wires yet.', 'where')
}

const set: Edit<{ ids?: string[]; where?: Where } & WireFields, { wires: string[]; changed: string[] }> = {
  id: 'wires.set', title: 'Change several wires', kind: 'edit',
  args: {
    type: 'object', minProperties: 2, additionalProperties: false,
    description: 'Changes the same thing of several wires, in one step, and leaves the rest of each. Say which by ids, or by where. null, or an empty text, takes a value away. value.wires are the wires meant, value.changed those that were not like that already. If no wire is meant it is refused.',
    properties: { ids: ids('the wires, as W1'), where: WHERE, ...FIELDS },
  },
  run: ({ doc }, { ids: named, where, ...given }) => {
    if (!named === !where) return refuse('bad-arguments', 'Say which wires, either by ids or by where.', named ? 'where' : 'ids')
    if (!Object.keys(given).length) return refuse('bad-arguments', `Say what to change: ${Object.keys(FIELDS).join(', ')}.`)
    const wrong = twoSizes(given) ?? (named ? missing(doc, 'wire', ...named) : null), found = where && pick(doc, where)
    if (wrong) return wrong
    if (found && !found.ok) return found
    const meant = found ? found.wires.map(w => w.id) : [...new Set(named)], [next, resized] = setWires(doc, meant, values(given))
    const shield = shielded(doc, doc.wires.filter(w => meant.includes(w.id)), given)
    if (shield) return shield
    const was = new Map(doc.wires.map(w => [w.id, w])), differs = (w: Wire) => { const old = was.get(w.id)!; return w !== old && [...new Set([...Object.keys(w), ...Object.keys(old)])].some(k => JSON.stringify(w[k]) !== JSON.stringify(old[k])) }
    const changed = next.wires.filter(w => meant.includes(w.id) && differs(w)).map(w => w.id), value = { wires: meant, changed }
    if (!changed.length) return already(`${count(meant.length, 'wire')} ${meant.length === 1 ? 'is' : 'are'} like that already.`, value)
    return done(doc, next, { value, notes: [`Changed ${count(changed.length, 'wire')}: ${some(changed)}.`, resized.length > 0 && `The size ${some(resized)} had before is gone, since a wire has one size.`, undone(doc, next, given), ...doubts(doc, given, next, meant), ...cableParted(doc, next)] })
  },
}

const find: Command<{ where: Where }, { wires: string[] }> = {
  id: 'wires.find', title: 'Find wires', kind: 'engine',
  args: { type: 'object', required: ['where'], additionalProperties: false, description: 'Lists the wires that something is true of, by their ids in value.wires, for wires.set and other commands that take ids. It knows the way of every wire, by its length, and the nets. Changes nothing.', properties: { where: WHERE } },
  run: async ({ doc, engine }, { where }) => {
    const says = where.segment === undefined && where.net === undefined ? undefined : await engine!.task<Report>('report', bare(engine!, doc))
    const found = pick(doc, where, says?.segment_load, says?.nets)
    return found.ok ? { ok: true, value: { wires: found.wires.map(w => w.id) } } : found
  },
}

const types: Read<Record<string, never>, { types: WireType[]; used: Said[] }> = {
  id: 'wire.types', title: 'Types of wire', kind: 'read',
  args: { type: 'object', additionalProperties: false, properties: {},
    description: 'Lists the types of wire whose figures are known here, each with its sizes: od_mm is the diameter over the insulation, which with the size decides the terminal, ohm_per_m the resistance, g_per_m the weight, and source the data sheet they are from. A figure that is left out is not known here. "used" are the wires this design has already. A design may use any other type too.' },
  run: ({ doc }) => ({ ok: true, value: { types: WIRE_TYPES, used: usedIn(doc) } }),
}

export const wires = { 'wires.set': set, 'wires.find': find, 'wire.types': types }

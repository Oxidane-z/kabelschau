import { type Figures, type Load, addLoad, coreOf, patchLoad, removeLoad, shareFigures, sizeOf } from '../calc'
import { patchCable, patchWire, wiredPins } from '../model/edit'
import { pinKey } from '../model/geometry'
import { legOf } from '../ids'
import type { Doc } from '../model/types'
import { id, number, text, values } from './args'
import { count, done, endOf, has, missing } from './done'
import { notFound, refuse } from './refuse'
import type { Edit, Refusal, Schema } from './types'

// What the calculations start from: the figures of wires and cables, and the currents.

type Given = { [K in keyof Figures]?: number | null }
const above = { exclusiveMinimum: 0 }
const FIELDS = (of: string, core: string): { [K in keyof Given]-?: Schema } => ({
  ohm_per_m: number(`resistance of ${core}, in ohm per metre`, above), g_per_m: number(`mass of ${of}, in grams per metre`, above),
  od_mm: number(`outer diameter of ${of} over its insulation, in mm`, above), min_bend_mm: number(`the least radius ${of} may be bent to, in mm`, above),
})
const SOURCE = 'From its datasheet or a measurement: what is not known is left out, and shown as unknown or estimated. null takes a value away.'

const wire: Edit<{ id: string } & Given> = {
  id: 'wire.figures', title: 'Give the figures of a wire', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: `Gives what the calculations need of one wire. ${SOURCE} Of a core of a cable only its resistance and diameter are its own.`, properties: { id: id('the wire, as W1'), ...FIELDS('the wire', 'its conductor') } },
  run: ({ doc }, { id: w, ...given }) => {
    const it = doc.wires.find(x => x.id === w), cable = it && coreOf(doc, it)
    if (!it) return notFound('wire', w)
    // a value a file has on a core all the same can be taken away
    const not = cable && (Object.keys(given) as (keyof Given)[]).find(k => given[k] != null && k !== 'ohm_per_m' && !(k === 'od_mm' && it.core !== 's'))
    return not ? refuse('is-core', `${w} is ${it.core === 's' ? 'the shield' : 'a core'} of cable ${cable.id}: ${not} is that of the cable. Give it with cable.figures.`, not) : done(doc, patchWire(doc, w, values(given)))
  },
}
const cable: Edit<{ id: string } & Given> = {
  id: 'cable.figures', title: 'Give the figures of a cable', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: `Gives what the calculations need of one cable. ${SOURCE}`, properties: { id: id('the cable, as C1'), ...FIELDS('the whole cable', 'each core (not the shield)') } },
  run: ({ doc }, { id: c, ...given }) => has(doc, 'cable', c) || doc.wires.some(w => w.cable === c) ? done(doc, patchCable(doc, c, values(given))) : notFound('cable', c),
}
const share: Edit<{ id: string }, { wires: string[] }> = {
  id: 'wire.share-figures', title: 'Give the other wires of this size its figures', kind: 'edit',
  args: { type: 'object', required: ['id'], additionalProperties: false, description: 'Copies the figures of a wire to every other single wire of the same size, where it has none. value.wires are those that got some.', properties: { id: id('the wire they are taken from, as W1') } },
  run: ({ doc }, a) => {
    const from = doc.wires.find(w => w.id === a.id), core = from && coreOf(doc, from)
    if (!from) return notFound('wire', a.id)
    if (core) return refuse('is-core', `${a.id} is a core of cable ${core.id}, and shares nothing with single wires.`, a.id)
    const [next, n] = shareFigures(doc, a.id), size = sizeOf(from) || 'unsized'
    return n ? done(doc, next, { value: { wires: next.wires.filter((w, i) => w !== doc.wires[i]).map(w => w.id) }, notes: [`Gave ${n} more ${size} wire${n > 1 ? 's' : ''} these figures, where they had none.`] })
      : refuse('no-match', `No other single ${size} wire lacks a figure that ${a.id} has.`, a.id)
  },
}

// ---- currents ----
interface Current { name?: string | null; amps?: number | null; contact_ohm?: number | null }
const LEG = (what: string): Schema => ({ type: 'array', items: { type: 'string' }, minItems: 2, description: `${what}: two pins with a wire on them, or loose ends, as ["J1.1", "J2.1"]` })
const CURRENT: { [K in keyof Current]-?: Schema } = {
  name: text('what draws the current, as Fan'), amps: number('the direct current, in amperes', { minimum: 0 }), contact_ohm: number('the resistance of one contact, in ohm; left out of the sum if not given', { minimum: 0 }),
}
const SUPPLY = LEG('the way out, from the source to the load'), RETURN = LEG('the way back, from the load to the source')
/** The two pins of a leg as the design has them, or why a current cannot run between them. An end that is as it `was` is
 *  not judged again: both ends can have lost their wire, and are then mended one after the other. */
function leg(doc: Doc, ends: string[], where: 'supply' | 'return', was: string[] = []): { ok: true; ends: string[] } | Refusal {
  if (ends.length !== 2) return refuse('bad-arguments', `${where} is two pins, not ${ends.length}.`, where)
  const may = wiredPins(doc), out: string[] = []
  for (const [i, given] of ends.entries()) {
    if (given === was[i]) { out.push(given); continue }
    const r = endOf(doc, given)
    if (!r.ok) return r
    if (!may.some(p => p.key === r.end)) return refuse('not-wired', `No current can come in or go out at ${r.end}: it has no wire, or is no pin.`, where)
    out.push(r.end)
  }
  const [from, to] = out.map(e => pinKey(doc, e))
  return from === to ? refuse('same-place', `${where} runs from one pin to another, not back to ${from}.`, where) : { ok: true, ends: out }
}
const addOne: Edit<{ supply: string[]; return: string[] } & Current, { load: string }> = {
  id: 'load.add', title: 'Add load', kind: 'edit',
  args: { type: 'object', required: ['supply', 'return'], additionalProperties: false, description: 'Adds a direct current through known pins, for the voltage drop and the loss in the wires. value.load is its id.', properties: { supply: SUPPLY, return: RETURN, ...CURRENT } },
  run: ({ doc }, { supply, return: back, ...given }) => {
    const out = leg(doc, supply, 'supply'), home = leg(doc, back, 'return')
    if (!out.ok) return out
    if (!home.ok) return home
    const [next, load] = addLoad(doc, { supply: out.ends, return: home.ends, ...values(given) })
    return done(doc, next, { value: { load } })
  },
}
const set: Edit<{ id: string; supply?: string[]; return?: string[] } & Current> = {
  id: 'load.set', title: 'Change a load', kind: 'edit',
  args: { type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Changes what is given of one load and leaves the rest. null takes a value away. supply and return are given whole; an end that is given as it is now may be one without a wire.', properties: { id: id('the load, as LD1'), supply: SUPPLY, return: RETURN, ...CURRENT } },
  run: ({ doc }, { id: load, supply, return: back, ...given }) => {
    const it = doc.loads?.find(l => l.id === load)
    if (!it) return notFound('load', load)
    const out = supply && leg(doc, supply, 'supply', legOf(it, 'supply')), home = back && leg(doc, back, 'return', legOf(it, 'return'))
    if (out && !out.ok) return out
    if (home && !home.ok) return home
    return done(doc, patchLoad(doc, load, { ...values(given), ...(out && { supply: out.ends }), ...(home && { return: home.ends }) } as Partial<Load>))
  },
}
const del: Edit<{ id: string }> = {
  id: 'load.delete', title: 'Remove load', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: id('the load, as LD1') } },
  run: ({ doc }, a) => missing(doc, 'load', a.id) ?? done(doc, removeLoad(doc, a.id)),
}

export const calculation = { 'wire.figures': wire, 'cable.figures': cable, 'wire.share-figures': share, 'load.add': addOne, 'load.set': set, 'load.delete': del }

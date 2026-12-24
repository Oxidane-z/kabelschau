import { COAX_TYPES, type CoaxType, NOT_OF_COAX, NOT_OF_CORE, cablesOf, coaxOf, fitsAll, fitting, isCoax, knownCoax, ofType, onlyType, ownFigures, rfEnds, toCoax, toLoose } from '../model/coax'
import { addWire } from '../model/edit'
import type { Cable, Doc, Wire } from '../model/types'
import { FIELDS as NEEDED } from '../needs'
import { shieldWire } from '../shields'
import { ACCEPT, id, text } from './args'
import { args } from './check'
import { already, done, has, some } from './done'
import { notFound, refuse } from './refuse'
import type { Edit, Read, Refusal, Result } from './types'

// A coaxial cable: one centre conductor, which is a wire of the design, in a shield that is part of the line. What is known of
// the common types is in coax.json. Whether a coax is right for its connectors the engine judges: this side only offers.

const NAMES: Record<string, string> = { ...Object.fromEntries(Object.entries({ ...NEEDED.wire, ...NEEDED.cable }).map(([k, v]) => [k, typeof v === 'string' ? v : v[0]])),
  maker: 'maker', part: 'part number', twist: 'twist', twisted: 'that it is twisted', pair: 'that it is a pair', cores: 'number of cores', core: 'core number' }
const UNITS: Record<string, string> = { mm2: ' mm²', od_mm: ' mm', min_bend_mm: ' mm', impedance_ohm: ' Ω', ohm_per_m: ' Ω per m', g_per_m: ' g per m' }
/** A value with what it is: `AWG 24`, `colour RD`. */
const value = (k: string, v: unknown): string => k === 'awg' ? `AWG ${v}` : v === true ? NAMES[k] : `${NAMES[k] ?? k} ${v}${UNITS[k] ?? ''}`
/** What is given of these fields, in words. A core 1 is what the one wire of a cable is anyway. */
const given = (x: object, keys: readonly string[]): string[] => Object.entries(x).filter(([k, v]) => keys.includes(k) && v != null && v !== '' && v !== false && !(/^cores?$/.test(k) && Number(v) === 1)).map(([k, v]) => value(k, v))
const figures = (c: Cable) => ownFigures(c).map(k => value(k, c[k]))

/** What making a wire a coax takes from it and from its cable, as a sentence; '' for nothing. The interface says it first,
 *  and then calls with accept_loss. */
export function coaxLoses(doc: Doc, wire: string): string {
  const w = doc.wires.find(x => x.id === wire), c = doc.cables?.find(x => x.id === w?.cable)
  const own = w ? given(w, NOT_OF_CORE) : [], cable = c ? given(c, NOT_OF_COAX.filter(k => k !== 'shield')) : []
  return [own.length && `${wire} would lose ${some(own)}: a centre conductor is bought, bent and weighed with its cable, and has no gauge or colour of its own.`,
    cable.length && `Cable ${c!.id} would lose ${some(cable)}: a coax has one conductor.`].filter(Boolean).join(' ')
}
/** The same for making the centre conductor of a coax a wire of its own: what is said of the cable goes, but for a type
 *  that its connectors leave no choice about, and the figures that came with the type. */
export function looseLoses(doc: Doc, wire: string): string {
  const w = doc.wires.find(x => x.id === wire), c = coaxOf(doc, w), ends = c?.shield_ends?.length ? ['ends of the shield'] : []
  if (!c) return ''
  const lost = [...given(c, ['maker', 'part', 'ohm_per_m', ...(c.type === onlyType(doc, w!) ? [] : ['type'])]), ...figures(c), ...ends]
  return lost.length ? `Cable ${c.id} would go, and with it what is said of it: ${some(lost)}.` : ''
}
const wouldLose = (lost: string) => refuse('would-lose', `${lost} Call it with accept_loss: true to do it.`, 'accept_loss')

/** What to say of the type of a coax that has just come: which it is and why, or that it is still to be chosen. */
function typeSaid(doc: Doc, w: Wire, c: Cable): string {
  const at = rfEnds(doc, w).map(e => e.id), may = fitting(doc, w), made = at.length > 1 ? 'are made for' : 'is made for'
  if (c.type) return c.type === onlyType(doc, w) ? `It is ${c.type}, the one type known here that ${some(at)} ${made}.` : `It is ${c.type}.`
  return `Its type is not given${may.length ? `: ${some(at)} ${made} ${some(may)}` : ''}. Choose one, or give its part number.`
}
/** A wire drawn from one end to the other: to a connector for coaxial cable it is a coax, in a cable of its own, which has the
 *  name given if no cable has it yet. One that is to be in a cable there is stays a core of that. */
export function drawWire(doc: Doc, from: string, to: string, cable?: string | null): [Doc, string] {
  const [next, wire] = addWire(doc, from, to, !!cable), fresh = !!cable && !has(doc, 'cable', cable) && !doc.wires.some(w => w.cable === cable)
  return [fresh && rfEnds(next, { from, to }).length ? toCoax(next, wire, cable) : next, wire]
}
/** What to say of the coaxes an edit has made by itself, where a wire was drawn to a connector for one. */
export const coaxMade = (before: Doc, after: Doc): string[] => after.wires.flatMap(w => {
  const c = coaxOf(after, w)
  return c && !before.cables?.some(x => x.id === c.id) ? [`${w.id} is a coax, in cable ${c.id} of its own. ${typeSaid(after, w, c)}`] : []
})
/** What to say where a wire that was there now ends at a connector for a coax, and is none. */
export const notCoax = (doc: Doc, wire: string): string | false => {
  const w = doc.wires.find(x => x.id === wire)!, at = rfEnds(doc, w).map(e => e.id)
  return at.length > 0 && !coaxOf(doc, w) && `${some(at)} ${at.length > 1 ? 'are connectors' : 'is a connector'} for coaxial cable, and ${wire} is not given as a coax.`
}

/** A refusal where wires are given what a centre conductor does not have, or are put in or out of the cable of a coax. */
export function ofCoax(doc: Doc, wires: Wire[], a: { type?: unknown; awg?: unknown; mm2?: unknown; color?: unknown; od_mm?: unknown; cable?: string | null }): Refusal | null {
  const coax = wires.filter(w => coaxOf(doc, w)), ids = coax.map(w => w.id), many = ids.length > 1, key = (['type', 'awg', 'mm2', 'color', 'od_mm'] as const).find(k => a[k] != null && a[k] !== '')
  const those = many ? 'them' : 'it', who = `${some(ids)} ${many ? 'are the centre conductors of coaxes' : `is the centre conductor of coax ${coax[0]?.cable}`}`
  if (coax.length && key) return refuse('is-coax', `${who}, with no ${NAMES[key]} of ${many ? 'their' : 'its'} own: the type or the part number of the cable says what it is. Leave ${wires.length > ids.length ? those : key} out, or make ${those} loose first, with wire.uncoax.`, key, { coax: ids })
  if (a.cable === undefined) return null
  const out = coax.filter(w => w.cable !== a.cable), into = doc.cables?.find(c => c.id === a.cable), other = isCoax(into) ? doc.wires.filter(w => w.cable === into!.id && w.core !== 's') : []
  if (out.length) return refuse('is-coax', `${who}. Make ${those} loose first, with wire.uncoax.`, 'cable', { coax: out.map(w => w.id) })
  return isCoax(into) && new Set([...other, ...wires.filter(w => w.core !== 's')]).size > 1
    ? refuse('is-coax', `${into!.id} is a coax${other.length ? `, and ${other[0].id} is its centre conductor` : ''}: it has one.`, 'cable') : null
}

/** A cable of the design made a coax, or a coax given another type: how wire.coax and cable.set answer. */
function answer(doc: Doc, next: Doc, wire: string): Result<{ cable: string; type?: string }> {
  const w = next.wires.find(x => x.id === wire)!, c = coaxOf(next, w)!, was = doc.cables?.find(x => x.id === c.id)
  return done(doc, next, { value: { cable: c.id, ...(c.type && { type: c.type }) }, notes: [`${wire} is the centre conductor of coax ${c.id}. ${typeSaid(next, w, c)}`, ...kept(was, c)] })
}
/** What of a coax a person gave and a change of its type leaves, where the table says otherwise or the number may be of the old type. */
export function kept(was: Cable | undefined, now: Cable): string[] {
  const row = knownCoax(now.type), differs = ownFigures(now).filter(k => row?.[k] != null)
  return [...(differs.length ? [`Kept as it was given: ${some(differs.map(k => `${value(k, now[k])} (${row!.type} has ${row![k]}${UNITS[k]})`))}.`] : []),
    ...(was?.type && was.type !== now.type && now.part ? [`Its part number ${now.part} was given for ${was.type}, and stays: look whether it is right.`] : [])]
}

const TYPE = text('the type of the cable, as RG316. One that coax.types lists brings its impedance, diameter and least bend radius with it; any other is kept as it is written, and has no figures. If not given, it is filled in only where one type alone is made for all the connectors it ends at')
const coax: Edit<{ id: string; type?: string | null; cable?: string; accept_loss?: boolean }, { cable: string; type?: string }> = {
  id: 'wire.coax', title: 'Make a wire a coax', kind: 'edit',
  args: args('Makes a wire the centre conductor of a coaxial cable, which is one conductor in a shield that is part of the line. A wire in no cable gets one of its own; one that is alone in its cable makes that a coax. The wire then has no gauge, colour, diameter, maker or part number: what is bought is the cable, by its type or part number (cable.set). A wire drawn to a connector for coaxial cable is one from the start. value.cable is the cable.', {
    id: id('the wire, as W1'), type: TYPE, cable: id('the name of its cable, as C1; the next free one if not given. Only for a wire in no cable'), accept_loss: ACCEPT }, ['id']),
  run: ({ doc }, a) => {
    const w = doc.wires.find(x => x.id === a.id), type = a.type?.trim() || undefined, name = a.cable?.trim() || undefined
    if (!w) return notFound('wire', a.id)
    if (w.core === 's') return refuse('is-core', `${a.id} is the shield of cable ${w.cable}, and no centre conductor.`, a.id)
    const others = doc.wires.filter(x => w.cable && x.cable === w.cable && x !== w && x.core !== 's').map(x => x.id)
    if (others.length) return refuse('not-alone', `${a.id} shares cable ${w.cable} with ${some(others)}, and a coax has one centre conductor. Take it out of the cable first, with wire.set and cable: null.`, a.id)
    if (name && w.cable && name !== w.cable) return refuse('bad-arguments', `${a.id} is in cable ${w.cable} already: leave cable out.`, 'cable')
    if (name && !w.cable && doc.wires.some(x => x.cable === name)) return refuse('not-alone', `Cable ${name} has wires in it already, and a coax has one centre conductor.`, 'cable')
    const now = coaxOf(doc, w)
    if (now && (!type || type === now.type)) return already(`${a.id} is the centre conductor of coax ${now.id} already.`, { cable: now.id, ...(now.type && { type: now.type }) })
    const lost = now ? '' : coaxLoses(doc, a.id)
    return lost && !a.accept_loss ? wouldLose(lost) : answer(doc, toCoax(doc, a.id, w.cable || name, type), a.id)
  },
}
const uncoax: Edit<{ id: string; accept_loss?: boolean }> = {
  id: 'wire.uncoax', title: 'Make a coax a loose wire', kind: 'edit',
  args: args('Makes the centre conductor of a coaxial cable a single wire again. The cable goes, with its type and figures. The wire keeps its ends, its signal and its way, and needs a gauge and a colour then.', { id: id('the wire, as W1'), accept_loss: ACCEPT }, ['id']),
  run: ({ doc }, a) => {
    const w = doc.wires.find(x => x.id === a.id), c = coaxOf(doc, w), shield = c && shieldWire(doc, c.id)
    if (!w) return notFound('wire', a.id)
    if (!c) return already(`${a.id} is no coax.`)
    if (shield) return refuse('is-wire', `The shield of ${c.id} is wire ${shield.id}, from ${shield.from} to ${shield.to}. Delete that wire first.`, shield.id)
    const lost = looseLoses(doc, a.id)
    return lost && !a.accept_loss ? wouldLose(lost) : done(doc, toLoose(doc, a.id), { notes: [`${a.id} is a loose wire now: give it a gauge and a colour.`] })
  },
}

/** What cable.set can say of a coax, besides what it says of every cable. */
export interface CoaxGiven { kind?: 'coax' | null; type?: string | null; impedance_ohm?: number | null; twisted?: boolean; pair?: boolean; accept_loss?: boolean }
/** The first part of cable.set: the design with the kind and the type of a cable changed, and what is to be said of it, or why
 *  that cannot be. What else is given is put in after it, so that a figure given with a type is the one that counts. */
export function coaxSet(doc: Doc, cable: string, a: CoaxGiven): { ok: true; doc: Doc; notes: string[] } | Refusal {
  const c = doc.cables?.find(x => x.id === cable) ?? { id: cable }, cores = doc.wires.filter(w => w.cable === cable && w.core !== 's'), will = a.kind === undefined ? isCoax(c) : a.kind === 'coax'
  const type = a.type === undefined ? undefined : a.type?.trim() || undefined
  if (!will && a.impedance_ohm != null) return refuse('no-coax', `${cable} is no coax, and only that has an impedance. Say that it is one first, with kind: coax.`, 'impedance_ohm')
  const twice = will && (['twisted', 'pair'] as const).find(k => a[k])
  if (twice) return refuse('is-coax', `${cable} is a coax, with one conductor: ${twice === 'pair' ? 'it is no pair' : 'there is nothing to twist in it'}.`, twice)
  if (isCoax(c) && !will) {
    // the shield it had without saying so is said now, so that its ends stay what they are
    const { kind: _, impedance_ohm, ...rest } = c, own = ownFigures(c).includes('impedance_ohm')
    if (own && !a.accept_loss) return wouldLose(`${cable} would lose ${value('impedance_ohm', impedance_ohm)}: only a coax has one.`)
    return { ok: true, doc: { ...doc, cables: doc.cables!.map(x => (x === c ? { ...rest, shield: true } : x)) }, notes: [`${cable} is no coax any more, but a shielded cable with one core.`] }
  }
  if (!will) return { ok: true, doc, notes: type && knownCoax(type) ? [`${type} is a coaxial cable. Say that ${cable} is one, with its kind, to have it checked as one.`] : [] }
  if (!isCoax(c)) {
    if (cores.length !== 1) return refuse('not-alone', `${cable} has ${cores.length ? `the wires ${some(cores.map(w => w.id))}` : 'no core'}, and a coax has one centre conductor.`, 'kind')
    const lost = coaxLoses(doc, cores[0].id)
    if (lost && !a.accept_loss) return wouldLose(lost)
    const next = toCoax(doc, cores[0].id, cable, type), r = answer(doc, next, cores[0].id)
    return r.ok ? { ok: true, doc: next, notes: r.notes ?? [] } : r
  }
  if (a.type === undefined || type === c.type) return { ok: true, doc, notes: [] }
  const now = ofType(c, type)
  return { ok: true, doc: { ...doc, cables: doc.cables!.map(x => (x === c ? now : x)) }, notes: [...kept(c, now), ...(type && !knownCoax(type) ? [`${type} is no type known here: give its impedance and figures from its data sheet.`] : [])] }
}
/** Why the shield of a cable cannot be switched, or said to be somewhere, as a coax has it. */
export function coaxShield(doc: Doc, cable: string): Refusal | null {
  return isCoax(doc.cables?.find(c => c.id === cable)) ? refuse('is-coax', `${cable} is a coax: its shield is part of the line, and it is none without. wire.uncoax makes it a loose wire.`, cable) : null
}

interface Offered extends CoaxType { /** whether the connectors asked about are made for it, null where one does not say */ fits?: boolean | null }
interface Made { connector: string; model: string; made_for: string[]; impedance_ohm: number | null }
const types: Read<{ connector?: string; wire?: string }, { types: Offered[]; connectors?: Made[] }> = {
  id: 'coax.types', title: 'Types of coaxial cable', kind: 'read',
  args: args(`Lists the types of coaxial cable whose figures are known here: type is the name that wire.coax and cable.set take, "also" has other names of the same cable, impedance_ohm its impedance, od_mm its diameter, min_bend_mm the least radius it may be bent to, and source the data sheet they are from. A figure that is left out is not known here. With a connector or a wire, "fits" says of each type whether the connectors for coaxial cable there are made for it: true, false, or null where a connector model does not say. value.connectors are those, with what each model is made for as its maker writes it. A design may use any other type too.`, {
    connector: id('only this connector is asked about, as J1'), wire: id('the connectors at both ends of this wire are asked about, as W1') }),
  run: ({ doc }, a) => {
    const w = a.wire === undefined ? undefined : doc.wires.find(x => x.id === a.wire), k = a.connector === undefined ? undefined : doc.connectors.find(c => c.id === a.connector)
    if (a.wire !== undefined && a.connector !== undefined) return refuse('bad-arguments', 'Give either connector or wire.', 'wire')
    if (a.wire !== undefined && !w) return notFound('wire', a.wire)
    if (a.connector !== undefined && !k) return notFound('connector', a.connector)
    if (!w && !k) return { ok: true, value: { types: COAX_TYPES } }
    const at = rfEnds(doc, w ?? { from: `${k!.id}.1`, to: `${k!.id}.1` }), styles = at.map(e => e.style)
    return { ok: true, value: { types: COAX_TYPES.map(t => ({ ...t, fits: fitsAll(styles, t.type) ?? null })),
      connectors: at.map(({ id, style: s }) => ({ connector: id, model: s.model ?? s.id, made_for: cablesOf(s), impedance_ohm: s.impedance_ohm ?? null })) },
      ...(!at.length && { notes: [`${w ? `${w.id} ends at no connector` : `${k!.id} is no connector`} for coaxial cable, so none is ruled out.`] }) }
  },
}

export const coaxial = { 'wire.coax': coax, 'wire.uncoax': uncoax, 'coax.types': types }

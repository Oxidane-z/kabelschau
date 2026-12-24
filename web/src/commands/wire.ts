import { finishedAt } from '../bought'
import { coreOf } from '../calc'
import { detachEnd, joinEnd, looseEnd } from '../loose'
import { coaxOf } from '../model/coax'
import { joinLooseParts, setWires } from '../model/edit'
import { COLOR_NAMES, knownColor } from '../model/colors'
import { pinConnector, pinKey, shieldEnds } from '../model/geometry'
import { pairMates, pairable, setPair } from '../model/rewire'
import { twistOf } from '../model/twist'
import type { Doc, Terminal, Wire } from '../model/types'
import { FIELDS as NEEDED } from '../needs'
import { ACCEPT, id, number, oneOf, text, values } from './args'
import { coaxMade, drawWire, notCoax, ofCoax } from './coax'
import { already, done, endOf, has, missing, some } from './done'
import { deletes, stranded } from './items'
import { notFound, refuse } from './refuse'
import { cableParted, notTwistable, partedText } from './twist'
import type { Edit, Refusal, Schema } from './types'

/** What can be given of one wire or of many, and is the same thing for each. */
export interface WireFields {
  signal?: string | null; color?: string | null; type?: string | null; awg?: number | null; mm2?: number | null; od_mm?: number | null; cable?: string | null; via?: string[] | null; extra_mm?: number | null
}
export const FIELDS: { [K in keyof WireFields]-?: Schema } = {
  signal: text('the name of its signal'),
  color: text(`its colour as a code: ${Object.entries(COLOR_NAMES).map(([c, name]) => `${c} ${name}`).join(', ')}. Two with a stroke between them where it has a stripe, as GN/YE. A hex colour, as #ff8000, is taken too`),
  type: text('what kind of wire it is, as UL1061. With its size it brings the figures that are known of it, the diameter over the insulation first: as other wires of the design have them, or from the data sheet of a type that wire.types lists. What came with the type or size it had goes'),
  awg: number('its size as AWG, from 0 to 50. A wire has one size: this takes mm2 away'),
  mm2: number('its size as a cross-section in mm², in place of awg, which this takes away'),
  od_mm: number('its diameter over the insulation in mm, measured or from its data sheet. With the size it decides which terminal fits', { exclusiveMinimum: 0 }),
  cable: text('the id of the cable it is a core of, as C1. A name no cable has yet makes one: say what it is with cable.set'),
  via: { type: ['array', 'null'], items: { type: 'string' }, description: 'ids of the nodes and segments it has to pass, in order; none for the shortest way' },
  extra_mm: number('length added to the way it takes, in mm'),
}
interface Terminals { from_terminal?: string | null; to_terminal?: string | null }
const TERMINALS: { [K in keyof Terminals]-?: Schema } = {
  from_terminal: text('part number of the terminal at its first end, in place of the one chosen by size'), to_terminal: text('the same at its other end'),
}

/** A refusal if a diameter is given to a shield: it lies in its cable and has none of its own. Nor has the centre conductor
 *  of a coax, and no gauge or colour either (coax.ts). */
export function shielded(doc: Doc, wires: Wire[], a: WireFields): Refusal | null {
  const coax = ofCoax(doc, wires, a)
  if (coax) return coax
  const key = (['od_mm', 'type'] as const).find(k => a[k]), all = key ? wires.filter(w => w.core === 's' && coreOf(doc, w)) : []
  return all.length ? refuse('is-core', `${some(all.map(w => w.id))} ${all.length > 1 ? 'are shields' : 'is the shield'} of a cable, with no ${key === 'type' ? 'type' : 'diameter'} of ${all.length > 1 ? 'their' : 'its'} own. Leave ${all.length > 1 ? 'them' : 'it'} out.`, key, { shields: all.map(w => w.id) }) : null
}
export const twoSizes = (a: WireFields): Refusal | null =>
  a.awg != null && a.mm2 != null ? refuse('bad-gauge', "Give the wire's size as awg or as mm2, not both.", 'mm2') : null
/** What the terminals offered at the ends of these wires say they take, where it is not the diameter just given. The engine
 *  chooses the terminal and judges the fit: this is said only where none that could be chosen takes it. */
function tight(doc: Doc, wires: Wire[], od: number): string[] {
  const says = new Map<string, Set<string>>(), shields = shieldEnds(doc)
  const range = ([lo, hi]: [number, number]) => (lo === hi ? `${hi} mm` : lo ? `${lo} to ${hi} mm` : `at most ${hi} mm`)
  for (const w of wires) for (const side of ['from', 'to'] as const) {
    const c = doc.connectors.find(k => k.id === pinConnector(w[side])), style = doc.styles.find(s => s.id === c?.style), named = w[`${side}_terminal`]
    if (!c || !style || style.prebuilt || finishedAt(doc, c.id).length) continue                 // on a finished cable none is crimped
    const pin = pinKey(doc, w[side]), alone = doc.wires.filter(x => [x.from, x.to].some(e => pinKey(doc, e) === pin)).length + (shields.get(pin)?.length ?? 0) === 1
    const sized = (t: Terminal) => { const awg = [t.awg ?? []].flat(); return w.awg == null || !awg.length || (w.awg >= Math.min(...awg) && w.awg <= Math.max(...awg)) }
    const could = (style.terminals ?? []).filter(t => (named ? t.part.trim() === String(named).trim() : sized(t)))
    const takes = ({ od_mm: r }: Terminal) => !r || (od <= r[1] + 0.001 && (!alone || od >= r[0] - 0.001))
    if (!could.length || could.some(takes)) continue
    const what = [...new Set(could.map(t => range(t.od_mm!)))].join(' or ')
    says.set(what, (says.get(what) ?? new Set()).add(c.id))
  }
  return [...says].map(([what, at]) => `The terminals of ${some([...at])} take insulation of ${what}, not ${od} mm.`)
}
/** What to say of these wires where nothing leads yet from one end to the other. */
export const noRun = (doc: Doc, wires: string[], from: string, to: string): string | false => {
  const cut = stranded(doc).filter(w => wires.includes(w))
  return cut.length > 0 && `No segments lead from ${from} to ${to} yet, so ${some(cut)} ${cut.length > 1 ? 'have' : 'has'} no way to go: add a segment.`
}
/** What to say of the values just given to these wires, if anything: a place or a cable the design does not have (yet), a
 *  colour nobody knows, a diameter the terminals there do not take. `doc` is the design before, `after` with them. */
export const doubts = (doc: Doc, a: WireFields, after: Doc, wires: string[]): (string | false)[] => {
  const away = (a.via ?? []).filter(v => !has(doc, 'connector', v) && !has(doc, 'node', v) && !has(doc, 'segment', v))
  const fresh = !!a.cable && !has(doc, 'cable', a.cable) && !has(doc, 'segment', a.cable) && !doc.wires.some(w => w.cable === a.cable)
  return [away.length > 0 && `via names ${some(away)}, which the design does not have.`, fresh && `Cable ${a.cable} is new: say what it is by its type or part number.`,
    !!a.color?.trim() && !knownColor(a.color) && `${a.color} is no colour code that is known. Known are ${Object.keys(COLOR_NAMES).join(', ')}, two with a stroke between them as GN/YE, and a hex colour as #ff8000.`,
    ...(a.od_mm == null ? [] : tight(after, after.wires.filter(w => wires.includes(w.id)), a.od_mm))]
}
/** What to say of wires that have no diameter any more, because it was that of another type or size. */
export const undone = (doc: Doc, after: Doc, a: WireFields): string | false => {
  const had = new Set(doc.wires.filter(w => w.od_mm != null).map(w => w.id)), bare = a.od_mm !== undefined ? [] : after.wires.filter(w => had.has(w.id) && w.od_mm == null).map(w => w.id)
  return bare.length > 0 && `${some(bare)} ${bare.length > 1 ? 'have' : 'has'} no insulation diameter now: the one ${bare.length > 1 ? 'they' : 'it'} had was that of ${bare.length > 1 ? 'their' : 'its'} type and size before.`
}
/** Where a terminal is named for an end that is on no pin. */
const noPin = (w: Pick<Wire, 'from' | 'to'>, a: Terminals): Refusal | null => {
  const side = (['from', 'to'] as const).find(s => a[`${s}_terminal`] && !pinConnector(w[s]))
  return side ? refuse('no-pin', `${w[side]} is no pin: a terminal is crimped on a wire only where it goes into a connector.`, `${side}_terminal`) : null
}

/** Where a wire leads from and to: a connector, or else a splice or a loose end. */
export const ends = (w: Wire): [string, string] => [pinConnector(w.from) ?? w.from, pinConnector(w.to) ?? w.to]

const add: Edit<{ from: string; to: string } & WireFields & Terminals, { wire: string; segment?: string; joined?: string }> = {
  id: 'wire.add', title: 'Add a wire', kind: 'edit',
  args: {
    type: 'object', required: ['from', 'to'], additionalProperties: false,
    description: 'Joins two ends by a wire. What is not given it takes from a wire on the same pin, or from the pinout of the connector\'s model. One to a connector for coaxial cable is a coax from the start, in a cable of its own: a note says so, and which type it is, or that the type is still to be given (cable.set). Such a wire takes no gauge and no colour. A segment is made between two connectors only if neither of them has one yet (value.segment). If either has one, none is made, even where nothing leads from one to the other: a note then says that the wire has no way, and segment.add makes it one. An end that is a loose end is joined instead: the wire that ended there goes on to the other end, and value.joined names the loose end that is gone; a connector there with no segment yet gets one to where the loose end was.',
    properties: { from: id('a pin (J1.3), a splice (SP1) or a loose end (LE1)'), to: id('the other end, written the same way'), ...FIELDS, ...TERMINALS },
  },
  run: ({ doc }, { from: a, to: b, ...given }) => {
    const from = endOf(doc, a), to = endOf(doc, b), two = twoSizes(given)
    if (!from.ok) return from
    if (!to.ok) return to
    if (two) return two
    if (from.end === to.end) return refuse('same-place', 'A wire cannot start and end at one place.', b)
    const wired = (end: string) => !!looseEnd(doc, end) && doc.wires.some(w => w.from === end || w.to === end)
    const same = doc.wires.find(w => { const ends = [pinKey(doc, w.from), pinKey(doc, w.to)]; return ends.includes(from.end) && ends.includes(to.end) })
    if (same) return refuse('already-joined', `Those two ends are already joined, by wire ${same.id}.`, same.id)
    const loose = [to.end, from.end].find(wired), other = loose === to.end ? from.end : to.end
    if (loose && looseEnd(doc, other)) return refuse('loose', `${from.end} and ${to.end} are both loose ends. Two wires are joined at a splice.`, b)
    const base = loose ? doc : joinLooseParts(doc, pinConnector(from.end) ?? '', pinConnector(to.end) ?? '')
    const [made, wire] = loose ? joinEnd(doc, loose, other)! : drawWire(base, from.end, to.end, given.cable), w = made.wires.find(x => x.id === wire)!
    const bad = noPin(loose ? w : { from: from.end, to: to.end }, given) ?? ofCoax(made, [w], given)
    if (bad) return bad
    const segment = made.topology.segments.length > doc.topology.segments.length ? made.topology.segments.at(-1)!.id : undefined
    const [next] = setWires(made, [wire], values(given))
    return done(doc, next, { value: { wire, ...(segment && { segment }), ...(loose && { joined: loose }) }, select: { kind: 'wire', id: wire },
      notes: [loose && `${wire} now ends at ${other}, and is loose there no more.`, segment && `Added segment ${segment}: set its length.`, 
        noRun(next, [wire], ...ends(next.wires.find(x => x.id === wire)!)), ...coaxMade(doc, next), notCoax(next, wire), ...doubts(doc, coaxOf(next, w) ? { ...given, cable: undefined } : given, next, [wire]), ...cableParted(doc, next)] })
  },
}

const set: Edit<{ id: string } & WireFields & Terminals> = {
  id: 'wire.set', title: 'Change a wire', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Changes what is given of one wire and leaves the rest. null, or an empty text, takes a value away.',
    properties: { id: { type: 'string', description: 'the wire, as W1' }, ...FIELDS, ...TERMINALS },
  },
  run: ({ doc }, { id, ...given }) => {
    const w = doc.wires.find(x => x.id === id)
    if (!w) return notFound('wire', id)
    const bad = twoSizes(given) ?? noPin(w, given) ?? shielded(doc, [w], given)
    if (bad) return bad
    const [next, resized] = setWires(doc, [id], values(given))
    return done(doc, next, { notes: [resized.length > 0 && `${id} was ${given.awg != null ? `${w.mm2} mm²` : `AWG ${w.awg}`}: that is gone, since a wire has one size.`, undone(doc, next, given), ...doubts(doc, given, next, [id]), ...cableParted(doc, next)] })
  },
}

const detach: Edit<{ id: string; end: 'from' | 'to' }, { loose: string }> = {
  id: 'wire.detach', title: 'Detach an end of a wire', kind: 'edit',
  args: {
    type: 'object', required: ['id', 'end'], additionalProperties: false,
    description: 'Takes one end of a wire off its pin or splice and leaves it loose where it was, so that the wire keeps its length. A terminal named for that end goes. value.loose is the loose end.',
    properties: { id: id('the wire, as W1'), end: oneOf(['from', 'to'], 'which end of it') },
  },
  run: ({ doc }, a) => {
    const w = doc.wires.find(x => x.id === a.id)
    if (!w) return notFound('wire', a.id)
    if (looseEnd(doc, w[a.end])) return already(`${a.id} ends loose there already, as ${w[a.end]}.`, { loose: w[a.end] })
    const made = detachEnd(doc, a.id, a.end), terminal = w[`${a.end}_terminal`]
    if (!made) return refuse('no-place', `${w[a.end]} is at no connector or node.`, a.id)
    return done(doc, made[0], { value: { loose: made[1] }, select: { kind: 'loose', id: made[1] }, notes: [!!terminal && `The terminal ${String(terminal)} named for that end is gone.`] })
  },
}

const SAID: Record<string, unknown> = { ...NEEDED.cable, type: 'type', twisted: 'twist', maker: 'maker', part: 'part number' }
/** What pairing a wire with another takes from cables that say more than that they are a pair, as a sentence, or taking
 *  it out of its pair with no `mate`: the description of a pair that is no more, and the place of these wires in a
 *  cable of more cores. '' for nothing. The interface says it first, and then calls with accept_loss. */
export function pairingLoses(before: Doc, id: string, mate?: string): string {
  const after = setPair(before, id, mate), left = before.wires.filter(w => w.cable && after.wires.find(x => x.id === w.id)?.cable !== w.cable)
  const lost = [...new Set(left.map(w => w.cable!))].flatMap(id => {
    const c = before.cables?.find(x => x.id === id)
    if (!c?.pair) return [`${some(left.filter(w => w.cable === id).map(w => w.id))} would leave cable ${id}`]
    const says = Object.keys(c).filter(k => k !== 'id' && k !== 'pair' && !(k === 'type' && c.type === 'differential pair'))
    return says.length ? [`what is said of cable ${id} (${some(says.map(k => String(SAID[k] ?? k)))}) would go`] : []
  })
  return lost.length ? `${mate ? 'To pair them' : 'With the pair'}, ${lost.join(', and ')}.` : ''
}
/** What a wire is paired in: a group of twisted wires, or, as designs had it before, a cable that is one pair. */
const pairedIn = (doc: Doc, id: string): { twist?: string; cable?: string } => {
  const cable = doc.wires.find(w => w.id === id)!.cable, t = twistOf(doc, id)
  return doc.cables?.some(c => c.id === cable && c.pair) ? { cable } : t?.said.pair ? { twist: t.said.id } : {}
}
const pair: Edit<{ id: string; with: string; accept_loss?: boolean }, { twist?: string; cable?: string }> = {
  id: 'wire.pair', title: 'Pair two wires', kind: 'edit',
  args: {
    type: 'object', required: ['id', 'with'], additionalProperties: false,
    description: 'Makes two wires a differential pair: twisted together, as a group of the two whose id is value.twist (twist.set changes it). Loose wires stay loose wire in the parts list, and two cores stay in their cable, which may so hold several pairs. A core and a loose wire, or cores of two cables, leave their cables for it, with accept_loss. A pair either was in is no longer one. They have to run between the same two places. value.cable is there in its place for two that are a pair already as a whole cable marked so.',
    properties: { id: id('one wire, as W1'), with: id('the wire that carries the other half of the signal, as W2'), accept_loss: ACCEPT },
  },
  run: ({ doc }, a) => {
    const none = missing(doc, 'wire', a.id, a.with)
    if (none) return none
    if (a.id === a.with) return refuse('same-place', 'A wire cannot be paired with itself.', a.with)
    const mates = pairMates(doc, a.id)
    if (mates.length === 1 && mates[0].id === a.with) return already(`${a.id} and ${a.with} are a pair already.`, pairedIn(doc, a.id))
    const bad = notTwistable(doc, [a.id, a.with].map(x => doc.wires.find(w => w.id === x)!))
    if (bad) return bad
    const may = pairable(doc, a.id).map(w => w.id)
    if (!may.includes(a.with)) return refuse('not-beside', `${a.with} does not run between the same two places as ${a.id}. ${may.length ? `These do: ${some(may)}.` : 'No wire does.'}`, a.with)
    const next = setPair(doc, a.id, a.with), lost = pairingLoses(doc, a.id, a.with)
    if (lost && !a.accept_loss) return refuse('would-lose', `${lost} Call it with accept_loss: true to do it.`, 'accept_loss')
    const single = [...mates, ...pairMates(doc, a.with)].map(w => w.id).filter(x => x !== a.id && x !== a.with), had = [a.id, a.with].filter(x => pairMates(doc, x).length)
    return done(doc, next, { value: pairedIn(next, a.id), notes: [single.length > 0 && `${some(single)} ${single.length > 1 ? 'are' : 'is'} no longer paired.`, ...partedText(doc, next, '', [...single, ...had])] })
  },
}
const unpair: Edit<{ id: string; accept_loss?: boolean }> = {
  id: 'wire.unpair', title: 'Take a wire out of its pair', kind: 'edit',
  args: { type: 'object', required: ['id'], additionalProperties: false, description: 'Makes the two wires of a pair single wires again: they are not twisted together any more, and cores stay in their cable. Where a whole cable is marked as the pair, that cable goes. To leave them twisted and say only that they are no differential pair, call twist.set with pair: false.', properties: { id: id('either wire of the pair, as W1'), accept_loss: ACCEPT } },
  run: ({ doc }, a) => {
    const w = doc.wires.find(x => x.id === a.id)
    if (!w) return notFound('wire', a.id)
    if (!Object.keys(pairedIn(doc, a.id)).length) return already(`${a.id} is in no pair.`)
    const lost = pairingLoses(doc, a.id)
    if (lost && !a.accept_loss) return refuse('would-lose', `${lost} Call it with accept_loss: true to do it.`, 'accept_loss')
    const next = setPair(doc, a.id)
    return done(doc, next, { notes: partedText(doc, next, '', doc.wires.map(x => x.id)) })
  },
}

export const wire = { 'wire.add': add, 'wire.set': set, 'wire.detach': detach, 'wire.pair': pair, 'wire.unpair': unpair,
  'wire.delete': deletes('wire', 'wire.delete', 'Delete wire', 'the wire, as W1', 'Deletes a wire, with its labels, its loose ends, and a cable no other wire is in.') }

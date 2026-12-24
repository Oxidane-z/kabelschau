import { twistable } from '../model/coax'
import { type Twisted, bundleOf, joins, partedBy, patchTwist, twist, twistsOf, untwist } from '../model/twist'
import type { Doc, Wire } from '../model/types'
import { flag, id, ids, number } from './args'
import { already, count, done, missing, some } from './done'
import { notFound, refuse } from './refuse'
import type { Edit, Refusal, Schema } from './types'

// Wires twisted together: a group that each of its wires names, and what is said of the group.

const PITCH: Schema = number('the length of one full turn in mm, as made or as a drawing asks for it', { exclusiveMinimum: 0 })
const PAIR: Schema = flag('whether its two wires are a differential pair, which only two wires can be')
const idsOf = (wires: Wire[]) => wires.map(w => w.id)

/** A refusal if one of these is a shield or in a coax: those are twisted with nothing. */
export function notTwistable(doc: Doc, wires: Wire[]): Refusal | null {
  const w = wires.find(x => !twistable(doc, x))
  return !w ? null : String(w.core) === 's' ? refuse('is-shield', `${w.id} is the shield of cable ${w.cable}: it lies round its cores and is twisted with none.`, w.id)
    : refuse('is-coax', `${w.id} is the centre conductor of coax ${w.cable}: it runs straight inside its shield and is twisted with nothing.`, w.id)
}
const notTwo = (wires: string[]) => refuse('not-two', `A differential pair has two wires. ${wires.length ? `Here ${wires.length > 1 ? 'are' : 'is'} ${count(wires.length, 'wire')}: ${some(wires)}` : 'Here is none'}.`, 'pair')

/** What an edit did to groups of twisted wires besides what was asked for, in sentences. `why` comes before the first. */
export function partedText(before: Doc, after: Doc, why = '', asked: readonly string[] = []): string[] {
  const said = partedBy(before, after).filter(t => t.said.pitch_mm != null && t.gone || t.left.some(w => !asked.includes(w)))
    .map(t => (t.gone ? `Twist ${t.id} of ${some(idsOf(t.wires))} is gone${t.said.pitch_mm != null ? `, with its turn of ${t.said.pitch_mm} mm` : ''}.`
      : `${some(t.left)} ${t.left.length > 1 ? 'are' : 'is'} in twist ${t.id} no more.`))
  return said.map((s, i) => (i || !why ? s : `${why} ${s}`))
}
/** The same where wires were given another cable, or none. */
export const cableParted = (before: Doc, after: Doc) => partedText(before, after, 'Only loose wires, or cores of one cable, can be twisted together.')

const together: Edit<{ ids: string[]; pitch_mm?: number | null; pair?: boolean }, { twist: string; wires: string[] }> = {
  id: 'wires.twist', title: 'Twist together', kind: 'edit',
  args: {
    type: 'object', required: ['ids'], additionalProperties: false,
    description: 'Twists two or more wires together, as a group with a name of its own (T1): loose wires, or cores of one cable, which may so hold several pairs. Loose wires stay loose wire in the parts list. If some of them are in one group already and the others in none, the others join that group. In any other case, and with pair: true, they are a new group of just these, and leave the ones they were in; a group with one wire left is gone, and the notes say so. value.twist is the group, value.wires all that are in it now.',
    properties: { ids: ids('the wires, as W1'), pitch_mm: PITCH, pair: PAIR },
  },
  run: ({ doc }, { ids: given, ...said }) => {
    const named = [...new Set(given)], none = missing(doc, 'wire', ...named)
    if (none) return none
    if (named.length < 2) return refuse('too-few', `Twisting takes two wires or more. ${named[0]} is one.`, 'ids')
    if (said.pair && named.length !== 2) return notTwo(named)
    const into = joins(doc, named, said.pair), all = doc.wires.filter(w => named.includes(w.id) || into?.wires.includes(w)), bad = notTwistable(doc, all)
    if (bad) return bad
    const first = doc.wires.find(w => w.id === named[0])!, home = bundleOf(doc, first), away = all.find(w => bundleOf(doc, w) !== home)
    const inIt = (w: Wire) => (bundleOf(doc, w) ? `${w.id} is a core of cable ${bundleOf(doc, w)}` : `${w.id} is a loose wire`)
    if (away) return refuse('not-one-cable', `${inIt(first)}, and ${inIt(away)}. Only loose wires, or cores of one cable, can be twisted together.`, away.id)
    const [next, id] = twist(doc, named, said), now = twistsOf(next).get(id)!, value = { twist: id, wires: idsOf(now.wires) }
    if (into && into.wires.length === now.wires.length && JSON.stringify(into.said) === JSON.stringify(now.said)) return already(`${some(value.wires)} are twisted together already, as ${id}.`, value)
    const came = into ? value.wires.filter(w => !into.wires.some(x => x.id === w)) : []
    return done(doc, next, { value, notes: [came.length > 0 && `${some(came)} ${came.length > 1 ? 'are' : 'is'} twisted with ${some(idsOf(into!.wires))} now, in ${id}.`,
      !!into?.said.pair && !now.said.pair && said.pair === undefined && `${id} is no differential pair any more: it has ${count(now.wires.length, 'wire')}.`, ...partedText(doc, next)] })
  },
}

const apart: Edit<{ ids: string[] }, { wires: string[]; gone: string[] }> = {
  id: 'wires.untwist', title: 'Untwist', kind: 'edit',
  args: {
    type: 'object', required: ['ids'], additionalProperties: false,
    description: 'Takes wires out of the groups they are twisted in. A group with one wire left is gone, with what was said of it. value.wires are those that were twisted with something, value.gone the groups that are no more.',
    properties: { ids: ids('the wires, as W1; all of a group to undo it') },
  },
  run: ({ doc }, { ids: given }) => {
    const none = missing(doc, 'wire', ...given), next = untwist(doc, given), parted = partedBy(doc, next)
    if (none) return none
    const value = { wires: doc.wires.filter(w => given.includes(w.id) && parted.some(t => t.wires.includes(w))).map(w => w.id), gone: parted.filter(t => t.gone).map(t => t.id) }
    return value.wires.length ? done(doc, next, { value, notes: partedText(doc, next, '', given) })
      : already(`${some([...new Set(given)])} ${new Set(given).size > 1 ? 'are' : 'is'} twisted with nothing.`, value)
  },
}

const set: Edit<{ id: string; pitch_mm?: number | null; pair?: boolean }> = {
  id: 'twist.set', title: 'Change a twist', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false,
    description: 'Says more of a group of wires twisted together, and leaves the rest. Which wires are in it is changed by wires.twist and wires.untwist.',
    properties: { id: id('the group, as T1'), pitch_mm: { ...PITCH, description: `${PITCH.description}; null where it is not given` }, pair: PAIR },
  },
  run: ({ doc }, { id, ...said }) => {
    const t: Twisted | undefined = twistsOf(doc).get(id)
    if (!t && !doc.twists?.some(x => x.id === id)) return notFound('twist', id)
    if (said.pair && t?.wires.length !== 2) return notTwo(idsOf(t?.wires ?? []))
    const next = patchTwist(doc, id, said)
    return JSON.stringify(next.twists) === JSON.stringify(doc.twists) ? already(`${id} is like that already.`) : done(doc, next)
  },
}

export const twists = { 'wires.twist': together, 'wires.untwist': apart, 'twist.set': set }

import { type Candidate, type Soldered, middles } from '../bought'
import { COVERED, FINISHES, joinEnd, looseEnd, looseWire } from '../loose'
import { addSplice, patchLoose, patchSplice } from '../model/edit'
import { asFile, normalize } from '../model/normalize'
import type { LooseEnd } from '../model/types'
import { ACCEPT, type Point, id, ids, number, oneOf, point, posOf, text, values } from './args'
import { bare } from './bridge'
import { coaxMade, notCoax } from './coax'
import { count, done, endOf, missing, noPlace } from './done'
import { deletes } from './items'
import { notFound, refuse } from './refuse'
import type { Command, Edit } from './types'

// Where wires are joined in no connector, and where one ends in none.

const add: Edit<{ at: string; label?: string }, { splice: string }> = {
  id: 'splice.add', title: 'Add splice here', kind: 'edit',
  args: {
    type: 'object', required: ['at'], additionalProperties: false,
    description: 'Adds a splice: a joint of several wires. It joins nothing until wires end on it: wire.add takes its id as an end. value.splice is its id.',
    properties: { at: id('the connector or node it sits at, as J1 or B1'), label: { type: 'string', description: 'what it is, as GND star' } },
  },
  run: ({ doc }, a) => {
    const none = noPlace(doc, a.at)
    if (none) return none
    const [next, splice] = addSplice(doc, a.at)
    return done(doc, a.label?.trim() ? patchSplice(next, splice, { label: a.label.trim() }) : next, { value: { splice }, select: { kind: 'splice', id: splice } })
  },
}
const set: Edit<{ id: string; label: string | null }> = {
  id: 'splice.set', title: 'Change a splice', kind: 'edit',
  args: { type: 'object', required: ['id', 'label'], additionalProperties: false, properties: { id: id('the splice, as SP1'), label: text('what it is; null for none') } },
  run: ({ doc }, a) => missing(doc, 'splice', a.id) ?? done(doc, patchSplice(doc, a.id, { label: a.label?.trim() || undefined })),
}

const leave: Edit<{ from: string; at: string | Point }, { wire: string; loose: string; node: string; segment?: string }> = {
  id: 'loose.add', title: 'Add a wire with a loose end', kind: 'edit',
  args: {
    type: 'object', required: ['from', 'at'], additionalProperties: false,
    description: 'Adds a wire from a pin or splice that ends in no connector: left free, or soldered to something outside the harness. value has the ids of the wire, of its loose end, of the node it hangs at, and of the segment to that node if one was added.',
    properties: { from: id('the pin or splice it starts at, as J1.3 or SP1'), at: { anyOf: [id('a node or connector it ends at, as B1'), point('a new node is put here for it to end at')], description: 'the id of the node it ends at, or a point {x, y} for a new node there' } },
  },
  run: ({ doc }, a) => {
    const from = endOf(doc, a.from), none = typeof a.at === 'string' ? noPlace(doc, a.at) : null
    if (!from.ok) return from
    if (none) return none
    if (looseEnd(doc, from.end)) return refuse('loose', `${from.end} is a loose end itself. A wire has one pin or splice at least.`, a.from)
    const had = new Set(doc.topology.segments.map(s => s.id)), [next, made] = looseWire(doc, from.end, typeof a.at === 'string' ? a.at : posOf(a.at))
    const node = looseEnd(next, made.loose)!.at, segment = next.topology.segments.find(s => !had.has(s.id))?.id
    return done(doc, next, { value: { wire: made.wire, loose: made.loose, node, ...(segment && { segment }) }, select: { kind: 'loose', id: made.loose },
      notes: [`${made.wire} ends loose at ${node}, as ${made.loose}. Say how it is finished${segment ? `, and set the length of ${segment}` : ''}.`, ...coaxMade(doc, next)] })
  },
}

const finish: Edit<{ id: string; finish?: string | null; strip_mm?: number | null; goes_to?: string | null }> = {
  id: 'loose.set', title: 'Change a loose end', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Says how a wire end in no connector is finished, and leaves the rest. null takes a value away: it is then shown as not given.',
    properties: {
      id: id('the loose end, as LE1'), finish: oneOf([...FINISHES, null], `what is done to it. ${COVERED.join(' and ')} bare no conductor, so its strip length goes`),
      strip_mm: number(`how much of the conductor is bared, in mm; not for one that is ${COVERED.join(' or ')}`, { minimum: 0 }), goes_to: text('what it is joined to outside the harness, as cell 1 +'),
    },
  },
  run: ({ doc }, { id: end, ...given }) => {
    const e = looseEnd(doc, end)
    if (!e) return notFound('loose end', end)
    const now = given.finish === undefined ? e.finish : given.finish, covered = COVERED.includes(now ?? '')
    if (covered && given.strip_mm) return refuse('no-strip', `${end} is ${now}: no conductor is bared, so it has no strip length.`, 'strip_mm')
    return done(doc, patchLoose(doc, end, { ...values(given), ...(covered && { strip_mm: undefined }) } as Partial<LooseEnd>),
      { notes: [covered && !!e.strip_mm && `Its strip length of ${e.strip_mm} mm is gone: no conductor is bared.`] })
  },
}

const join: Edit<{ id: string; to: string }, { wire: string; segment?: string }> = {
  id: 'loose.join', title: 'Put a loose end in a connector', kind: 'edit',
  args: {
    type: 'object', required: ['id', 'to'], additionalProperties: false,
    description: 'Takes the wire that ends at a loose end to a pin or splice. The loose end is gone then; the wire keeps its id and all it has. value.wire is that wire, value.segment a segment added for it.',
    properties: { id: id('the loose end, as LE1'), to: id('the pin or splice, as J2.1 or SP1') },
  },
  run: ({ doc }, a) => {
    const none = missing(doc, 'loose end', a.id), to = endOf(doc, a.to)
    if (none) return none
    if (!to.ok) return to
    if (looseEnd(doc, to.end)) return refuse('loose', `${to.end} is a loose end too. Two wires are joined at a splice.`, a.to)
    if (!doc.wires.some(w => w.from === a.id || w.to === a.id)) return refuse('no-match', `No wire ends at ${a.id}.`, a.id)
    const joined = joinEnd(doc, a.id, to.end), had = doc.topology.segments.length
    if (!joined) return refuse('same-place', `${to.end} is the other end of the same wire.`, a.to)
    const [next, wire] = joined, segment = next.topology.segments.length > had ? next.topology.segments.at(-1)!.id : undefined
    return done(doc, next, { value: { wire, ...(segment && { segment }) }, select: { kind: 'wire', id: wire },
      notes: [`${wire} now ends at ${to.end}, and is loose there no more.`, segment && `Added segment ${segment}: set its length.`, notCoax(next, wire)] })
  },
}

const list: Command<Record<string, never>, { connectors: Candidate[] }> = {
  id: 'loose.candidates', title: 'Find connectors that are soldered ends', kind: 'engine',
  args: { type: 'object', additionalProperties: false, properties: {},
    description: 'Lists the connectors with one pin, any of which may stand for a wire soldered to something: with its label, model and wires, says_solder if its text says so, and in blocked why it cannot be made a loose end. Nothing in a file tells a solder pad from a ring terminal: a person knows. Changes nothing.' },
  run: async ({ doc, engine }) => ({ ok: true, value: { connectors: await engine!.task<Candidate[]>('soldered', { action: 'list', doc: bare(engine!, doc) }) } }),
}
const solder: Command<{ connectors: string[]; accept_loss?: boolean }, { converted: Soldered['converted'] }> = {
  id: 'loose.from-connectors', title: 'Make connectors soldered wire ends', kind: 'engine',
  args: {
    type: 'object', required: ['connectors'], additionalProperties: false,
    description: 'Makes connectors with one pin into what they stand for: each becomes a node of the same id, and each wire on it a loose end that is soldered there. They are no longer bought. Runs, routes and lengths stay. value.converted has the loose ends of each.',
    properties: { connectors: ids('connectors that loose.candidates lists, and does not say are blocked'), accept_loss: ACCEPT },
  },
  run: async ({ doc, engine }, a) => {
    const none = missing(doc, 'connector', ...a.connectors)
    if (none) return none
    const chosen = [...new Set(a.connectors)]
    const r = await engine!.task<Soldered>('soldered', { action: 'convert', doc: asFile(doc), connectors: chosen, at: middles(doc, chosen), accept_loss: a.accept_loss === true })
    const says = r.issues.map(i => i.message), wrong = r.issues.find(i => i.level === 'error')
    if (r.document) {
      return done(doc, normalize(r.document), { value: { converted: r.converted }, select: null,
        notes: [`${chosen.length === 1 ? `${chosen[0]} is a soldered wire end now` : `${count(chosen.length, 'connector')} are soldered wire ends now`}, and no longer in the bill of materials.`, ...says] })
    }
    return wrong ? refuse(wrong.code, says.join(' '), wrong.where) : refuse('would-lose', `${says.join(' ')} Call it with accept_loss: true to do it.`, 'accept_loss', { lapses: says })
  },
}

export const splice = {
  'splice.add': add, 'splice.set': set, 'splice.delete': deletes('splice', 'splice.delete', 'Delete splice', 'the splice, as SP1', 'Deletes a splice with the wires on it.'),
  'loose.add': leave, 'loose.set': finish, 'loose.join': join,
  'loose.delete': deletes('loose', 'loose.delete', 'Delete with its wire', 'the loose end, as LE1', 'Deletes a loose end with the wire that ends there, which would otherwise end nowhere.'),
  'loose.candidates': list, 'loose.from-connectors': solder,
}

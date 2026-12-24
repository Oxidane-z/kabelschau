import { looseEnd } from '../loose'
import { shielded } from '../model/coax'
import { patchCable, patchWire } from '../model/edit'
import { pinConnector } from '../model/geometry'
import type { Doc } from '../model/types'
import { dropShield, endsText, joinShield, onShell, setShieldEnd, shieldEndsOf, shieldWire } from '../shields'
import { ACCEPT, flag, id, number, oneOf, text, values } from './args'
import { type CoaxGiven, coaxSet, coaxShield } from './coax'
import { already, count, done, endOf, has, some } from './done'
import { refuse } from './refuse'
import type { Edit } from './types'

// A cable is what several wires are the cores of: they name it, each in its `cable`.

const CABLE = id('the cable, as C1')
const noCable = (doc: Doc, cable: string) => has(doc, 'cable', cable) || doc.wires.some(w => w.cable === cable) ? null
  : refuse('not-found', `There is no cable ${cable}. Wires make it: give several the cable ${cable} with wires.set.`, cable)

const set: Edit<{ id: string; maker?: string | null; part?: string | null } & CoaxGiven> = {
  id: 'cable.set', title: 'Change a cable', kind: 'edit',
  args: {
    type: 'object', required: ['id'], minProperties: 2, additionalProperties: false, description: 'Says what a cable is, and leaves the rest. null, or an empty text, takes a value away. Its shield has commands of its own, and its diameter, bend radius and mass are given with cable.figures.',
    properties: { id: CABLE, kind: oneOf(['coax', null], 'coax for a coaxial cable: one centre conductor, in a shield that is part of the line. It has to have one wire, which then has no gauge or colour (wire.coax says more). null for any other cable'),
      type: text('what it is, as 2-core shielded. For a coax, its type, as RG316: one that coax.types lists brings its impedance, diameter and least bend radius with it, in place of those of the type before. What was given otherwise stays, and a note says so'),
      impedance_ohm: number('of a coax: its nominal impedance, in ohm', { exclusiveMinimum: 0 }),
      twisted: flag('whether its cores are twisted'), pair: flag('whether its two cores are a differential pair'), maker: text('who makes it'), part: text('its part number, to order it by'), accept_loss: ACCEPT },
  },
  run: ({ doc }, { id: cable, ...given }) => {
    const none = noCable(doc, cable), n = doc.wires.filter(w => w.cable === cable && w.core !== 's').length
    if (none) return none
    const { kind: _, accept_loss: __, ...rest } = given, r = coaxSet(doc, cable, given)
    if (!r.ok) return r
    const said = Object.fromEntries(Object.entries(values(rest)).map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v]))
    const next = Object.keys(said).length ? patchCable(r.doc, cable, said) : r.doc
    if (next === doc) return already(`${cable} is like that already.`)
    return done(doc, next, { notes: [...r.notes, given.pair === true && n !== 2 && `${cable} is marked as a pair, and has ${count(n, 'wire')}.`] })
  },
}

const shield: Edit<{ id: string; on: boolean; accept_loss?: boolean }> = {
  id: 'cable.shield', title: 'Say whether a cable is shielded', kind: 'edit',
  args: { type: 'object', required: ['id', 'on'], additionalProperties: false, description: 'Says that a cable has a shield, or has none. What the shield does at each end goes with it. A coax always has one, which cannot be taken away.', properties: { id: CABLE, on: flag('whether it has one'), accept_loss: ACCEPT } },
  run: ({ doc }, a) => {
    const none = noCable(doc, a.id)
    if (none) return none
    const coax = coaxShield(doc, a.id)
    if (coax) return a.on ? already(`${a.id} is a coax, which always has a shield.`) : coax
    if (a.on) return done(doc, patchCable(doc, a.id, { shield: true }))
    const ends = shieldEndsOf(doc, a.id), core = shieldWire(doc, a.id)
    if (ends.some(e => e.how !== 'none') && !a.accept_loss)
      return refuse('would-lose', `The shield of ${a.id} is ${endsText(ends)}: that would go with it. Call it with accept_loss: true to do it.`, 'accept_loss')
    return done(doc, dropShield(doc, a.id), { notes: [core && `Wire ${core.id} is still the shield of ${a.id} (core s): delete it if there is none.`] })
  },
}

const end: Edit<{ id: string; at: string; on?: string; insulated?: true; not_given?: true; terminal?: string | null }, { wire: string }> = {
  id: 'cable.shield-end', title: 'Say what a shield does at one end', kind: 'edit',
  args: {
    type: 'object', required: ['id', 'at'], minProperties: 3, additionalProperties: false,
    description: 'Says what the shield of a cable does where the cable ends: on a pin or splice, insulated and left floating, or not given. A shield that is on a pin at both ends is a wire of the cable (core s): with the second end that wire is made, and value.wire is its id. At a connector for coaxial cable the shield of a coax is on the shell by itself, and nothing is said of that end.',
    properties: {
      id: CABLE, at: { type: 'string', description: 'the end of the cable: the connector or node its wires end at, as J1. An empty text for an end that a file gives no place' }, on: id('the pin or splice it is on, as J1.3 or SP1'),
      insulated: { enum: [true], description: 'true if it is cut back and insulated there' }, not_given: { enum: [true], description: 'true to take away what is said of this end' },
      terminal: text('part number of the terminal crimped on it, where it is on a pin'),
    },
  },
  run: ({ doc }, a) => {
    const none = noCable(doc, a.id)
    if (none) return none
    const given = [a.on, a.insulated, a.not_given].filter(x => x !== undefined).length, spec = doc.cables?.find(c => c.id === a.id)
    const ends = shieldEndsOf(doc, a.id), here = ends.find(e => e.at === a.at), core = shieldWire(doc, a.id), said = ends.some(e => e.how !== 'none')
    if (given > 1) return refuse('bad-arguments', 'Give one of on, insulated and not_given.', 'on')
    if (!shielded(spec) && !said) return refuse('no-shield', `${a.id} is not marked as shielded. Say so first, with cable.shield.`, a.id)
    if (!here) return refuse('not-found', `${a.at ? `${a.id} does not end at ${a.at}` : `Every end of ${a.id} has a place`}. It ends at ${some(ends.map(e => e.at))}.`, a.at)
    if (onShell(doc, a.id, a.at) && !a.not_given) return refuse('on-shell', `The shield of ${a.id} is on the shell of ${a.at} by itself, as that of every coax at such a connector: nothing is said of that end.`, a.at)
    if (core && !said) return refuse('is-wire', `The shield of ${a.id} is wire ${core.id}, from ${core.from} to ${core.to}: joined at both ends. Delete that wire to connect one end only.`, core.id)
    if (a.insulated && !a.at) return refuse('bad-arguments', 'An end with no place cannot be insulated. Say what it is on, or take it away with not_given.', 'at')
    if (a.insulated || a.not_given) {
      if (a.terminal) return refuse('no-pin', 'A terminal is crimped on a shield only where it is on a pin.', 'terminal')
      return done(doc, setShieldEnd(doc, a.id, a.at, a.insulated ? 'insulated' : null))
    }
    const to = endOf(doc, a.on ?? (here.how === 'pin' ? here.on! : ''))
    if (a.on === undefined && here.how !== 'pin') return refuse('no-pin', `The shield of ${a.id} is on no pin at ${a.at}: give on too.`, 'terminal')
    if (!to.ok) return to
    const place = pinConnector(to.end), bought = (c: string) => !!doc.styles.find(s => s.id === doc.connectors.find(k => k.id === c)?.style)?.prebuilt
    if (looseEnd(doc, to.end)) return refuse('no-pin', `${to.end} is a loose end. A shield is on a pin or a splice, or insulated.`, a.on)
    if (!place && doc.splices.find(s => s.id === to.end)!.at !== a.at) return refuse('not-beside', `${to.end} is not at ${a.at}.`, a.on)
    if (place && place !== a.at && ends.some(e => e.at === place)) return refuse('not-beside', `${a.id} ends at ${place} too: say it for that end.`, a.on)
    if (place && place !== a.at && bought(place)) return refuse('not-beside', `${place} is on a finished cable, which takes no crimp here.`, a.on)
    if (a.terminal && !place) return refuse('no-pin', `${to.end} is no pin: a terminal is crimped on a shield only where it is on one.`, 'terminal')
    const joined = here.how === 'pin' ? null : joinShield(doc, a.id, a.at, to.end)
    if (joined) {
      const [next, wire] = joined, side = next.wires.find(w => w.id === wire)!.from === to.end ? 'from' : 'to'
      return done(doc, a.terminal ? patchWire(next, wire, { [`${side}_terminal`]: a.terminal }) : next, { value: { wire },
        notes: [`The shield of ${a.id} is joined at both ends: it is wire ${wire} of the cable now, core s.`] })
    }
    const terminal = !place ? undefined : a.terminal === undefined ? here.terminal : a.terminal || undefined
    return done(doc, setShieldEnd(doc, a.id, a.at, { on: to.end, terminal }), { notes: [!place && !!here.terminal && `The terminal ${here.terminal} named for that end is gone.`] })
  },
}

export const cable = { 'cable.set': set, 'cable.shield': shield, 'cable.shield-end': end }

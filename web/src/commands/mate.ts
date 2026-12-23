import { directPins, mateProblems, setMate, withPins } from '../mates'
import { declarePin } from '../model/edit'
import { cavityOf, pinConnector, pinKey, pinName } from '../model/geometry'
import { type Doc, type PinData, type PinPlace, PIN_DRIVES, PIN_ROLES, mateOf } from '../model/types'
import { id, number, oneOf, text, values } from './args'
import { already, count, done, endOf, missing } from './done'
import { refuse } from './refuse'
import type { Edit, Refusal, Schema } from './types'

// Connectors that are plugged together with no wire between them, and what is declared about a pin.

const FROM = id('one connector, as J1'), TO = id('the other, as J2')
const NTH: Schema = { type: 'integer', minimum: 1, description: 'which of their mates, from 1 in the order of the design, where a file has several between the same two' }
/** Which mate of the design is between two connectors, whichever way round it is written: -1 for none. Of several
 *  one is not taken for another. */
function between(doc: Doc, { from: a, to: b, nth }: { from: string; to: string; nth?: number }): number | Refusal {
  const all = (doc.mates ?? []).flatMap((m, i) => ((m.from === a && m.to === b) || (m.from === b && m.to === a) ? [i] : []))
  if (nth === undefined && all.length > 1) return refuse('which-one', `${a} and ${b} are mated ${all.length} times in this design: say which with nth.`, 'nth')
  return nth !== undefined && nth > all.length ? refuse('no-match', `${a} and ${b} have ${count(all.length, 'mate')}, and none number ${nth}.`, 'nth') : all[(nth ?? 1) - 1] ?? -1
}

const set: Edit<{ from: string; to: string; nth?: number; pins?: 'direct' | null | Record<string, string | number> }> = {
  id: 'mate.set', title: 'Mate two connectors', kind: 'edit',
  args: {
    type: 'object', required: ['from', 'to'], additionalProperties: false,
    description: 'Says that two connectors of the harness are plugged together, with no wire between them, and which pin meets which; or changes that. Pins that meet conduct, and nothing is cut or crimped for it.',
    properties: { from: FROM, to: TO, pins: {
      anyOf: [{ enum: ['direct', null] }, { type: 'object', minProperties: 1, additionalProperties: { type: ['string', 'number'] } }],
      description: 'direct: 1 on 1, 2 on 2, over the pins the smaller one has (so if not given, for two that are not mated yet); an object, as {"1": "3"}: the pin of from with the pin of to it meets, in place of all said before; null: they are mated, and which pin meets which is not known' }, nth: NTH },
  },
  run: ({ doc }, a) => {
    const none = missing(doc, 'connector', a.from, a.to), at = between(doc, a)
    if (none) return none
    if (a.from === a.to) return refuse('same-place', 'A connector cannot be mated to itself.', a.to)
    if (typeof at !== 'number') return at
    if (at >= 0 && a.pins === undefined) return already(`${a.from} and ${a.to} are mated already.`)
    let pins: Record<string, string> | null = a.pins === null ? null : directPins(doc, a.from, a.to)
    if (a.pins && a.pins !== 'direct') {
      pins = {}
      for (const [p, q] of Object.entries(a.pins)) {
        const x = endOf(doc, `${a.from}.${p}`), y = endOf(doc, `${a.to}.${q}`)
        if (!x.ok) return x
        if (!y.ok) return y
        if (pinName(x.end) in pins) return refuse('bad-mate', `${x.end} is given twice.`, 'pins')
        pins[pinName(x.end)] = pinName(y.end)
      }
    }
    // what is written of it already, such as the way its arrow points, stays, and which of the two is first
    const m = withPins(doc.mates?.[at] ?? { from: a.from, to: a.to }, a.from, pins), wrong = mateProblems(doc, m, at)
    return wrong.length ? refuse('bad-mate', wrong.join(' '), 'pins')
      : done(doc, setMate(doc, at < 0 ? null : at, m), { notes: [at < 0 && `${a.from} is mated with ${a.to}, with no wire.`] })
  },
}
const del: Edit<{ from: string; to: string; nth?: number }> = {
  id: 'mate.delete', title: 'Remove the mate', kind: 'edit', destructive: true,
  args: { type: 'object', required: ['from', 'to'], additionalProperties: false, description: 'Says that two connectors are not plugged together after all. Both stay.', properties: { from: FROM, to: TO, nth: NTH } },
  run: ({ doc }, a) => {
    const at = between(doc, a)
    if (typeof at !== 'number') return at
    // one with a connector that is not there is what is wrong with a file, and can go
    return at >= 0 ? done(doc, setMate(doc, at, null)) : missing(doc, 'connector', a.from, a.to) ?? refuse('no-match', `${a.from} and ${a.to} are not mated.`)
  },
}

// ---- what is declared about a pin ----
type Volts = number | [number, number] | null
interface Declared { role?: PinData['role'] | null; volts?: Volts; domain?: string | null; drive?: PinData['drive'] | null; pair?: string | null; polarity?: 'P' | 'N' | null
  pull_up?: boolean | null | { volts?: Volts; domain?: string | null }; voh?: number | null; vol?: number | null; vih?: number | null; vil?: number | null }
const volts = (description: string): Schema => ({ anyOf: [{ type: ['number', 'null'] }, { type: 'array', items: { type: 'number' }, minItems: 2 }], description })
const wrongVolts = (v: Volts | undefined, where: string): Refusal | null => !Array.isArray(v) ? null
  : v.length > 2 ? refuse('bad-arguments', `${where} is one number, or the lowest and the highest.`, where)
  : v[0] > v[1] ? refuse('bad-range', `The lowest volts, ${v[0]}, are above the highest, ${v[1]}.`, where) : null

/** The pin of a board that a pin meets. What is said of it is kept there, or else with the connector. */
function onBoard(doc: Doc, key: string): PinPlace | undefined {
  const cid = pinConnector(key), c = doc.connectors.find(k => k.id === cid), met = c && mateOf(doc, c.id)
  const board = c && met && Object.entries(met.binding.pins ?? {}).find(([bp, hp]) => cavityOf(doc, c, String(hp)) === cavityOf(doc, c, pinName(key)) && met.iface.pins?.some(p => String(p.pin) === bp))
  return board && met ? { interface: met.iface.id, pin: board[0] } : undefined
}
const declare: Edit<{ pin: string } & Declared, PinPlace> = {
  id: 'pin.declare', title: 'Declare what a pin carries', kind: 'edit',
  args: {
    type: 'object', required: ['pin'], minProperties: 2, additionalProperties: false,
    description: 'Says what a pin is, for the electrical rules, and leaves the rest; null takes a value away. It is a statement about the part or the board, from its datasheet or schematic: what is not known is left out, never guessed. What the rules still need is then in report.get with sections ["system"]: nets[].erc.missing lists each pin and what it needs. value says where it is kept: with the pin of the board this one plugs into, or with the connector.',
    properties: {
      pin: id('the pin, as J1.3'), role: oneOf([...PIN_ROLES, null], 'what it is, as seen from the board or part: supply-out feeds the harness, supply-in is fed by it'),
      volts: volts('the voltage it puts on its net, or is rated for: a number, or [lowest, highest]'), domain: text('the supply it belongs to, as 3V3_MCU: pins of one domain are powered together'),
      drive: oneOf([...PIN_DRIVES, null], 'how it drives; open-drain is open collector too'), pair: text('the name of the differential pair it is half of, the same at both halves'), polarity: oneOf(['P', 'N', null], 'which half of the pair'),
      pull_up: { anyOf: [{ type: ['boolean', 'null'] }, { type: 'object', additionalProperties: false, properties: { volts: volts('the voltage it pulls up to'), domain: text('the supply it pulls up to') } }],
        description: 'the pull-up on the board: true where there is one and no more is known, or {volts, domain}, in place of all said of it before; false or null for none' },
      voh: number('the lowest high it drives, in volts'), vol: number('the highest low it drives, in volts'), vih: number('the level it reads as a high from, in volts'), vil: number('the level it reads as a low up to, in volts'),
    },
  },
  run: ({ doc }, { pin, ...given }) => {
    // one that only its board names is a pin too: of a connector whose number of pins is not given
    const board = onBoard(doc, pinKey(doc, pin)), to = board ? { ok: true as const, end: pinKey(doc, pin) } : endOf(doc, pin), up = given.pull_up
    if (!to.ok) return to
    if (!pinConnector(to.end)) return refuse('no-pin', `${pin} is no pin. A pin is written with its connector, as J1.3.`, pin)
    const wrong = wrongVolts(given.volts, 'volts') ?? (up && typeof up === 'object' ? wrongVolts(up.volts, 'pull_up.volts') : null)
    if (wrong) return wrong
    const said = values(given), at = board ?? { connector: pinConnector(to.end)!, pin: pinName(to.end) }
    if (typeof said.volts === 'number') said.volts = [said.volts, said.volts]            // as the editor writes it, whichever way it was given
    if (up !== undefined) {
      const known = up && typeof up === 'object' ? Object.fromEntries(Object.entries(values(up)).filter(([, v]) => v !== undefined)) : {}
      said.pull_up = !up ? undefined : Object.keys(known).length ? known : true
    }
    return done(doc, declarePin(doc, at, said), { value: at })
  },
}

export const mate = { 'mate.set': set, 'mate.delete': del, 'pin.declare': declare }

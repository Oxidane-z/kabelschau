// Coaxial cables by the commands: a wire is made one and made loose again, one drawn to a connector for coaxial cable is one
// from the start, and nothing a person gave goes without being said.
import { beforeAll, describe, expect, it } from 'vitest'
import { FROM_TABLE, cablesOf, fitsAll, knownCoax, ofType, toCoax } from '../../src/model/coax'
import { addWire, patchCable, patchWire, remove } from '../../src/model/edit'
import type { Cable, Doc } from '../../src/model/types'
import { commandEngine } from './engine'
import { did, freeze, harness, refuses, wireOf } from './help'

const RF = { pincount: 1, category: 'RF coaxial' }
/** The harness of help.ts, with four connectors for coaxial cable in two groups: R1 and R2 leave one type, R3 leaves two, R4 says none. */
const doc: Doc = harness({
  styles: [{ id: 'one', model: 'MMCX for RG316', ...RF, cables: ['RG316'], impedance_ohm: 50 }, { id: 'two', model: 'MCX for two', ...RF, cables: 'RG178/RG316' }, { id: 'any', model: 'UMRF', ...RF }],
  connectors: [...harness().connectors, ...(['one', 'one', 'two', 'any'] as const).map((style, i) => ({ id: `R${i + 1}`, style, pos: [900 * (i % 2), 800 + 200 * i] }))],
})
/** What the table has of a type: whatever that is by now, it is what the cable gets. */
const table = (type: string) => { const row = knownCoax(type)!; return Object.fromEntries(FROM_TABLE.filter(k => row[k] != null).map(k => [k, row[k]])) }
const cableOf = (d: Doc, id = 'C1') => d.cables?.find(c => c.id === id)
const loose = harness({ wires: [...harness().wires.filter(w => w.id !== 'W3'), { id: 'W3', from: 'J1.3', to: 'J3.1', signal: 'RF' }] })
const coax: Doc = toCoax(loose, 'W3', 'C1', 'RG316')

describe('the table', () => {
  it('has the types these tests are about, with an impedance', () => expect(['RG316', 'RG178', 'rg 316'].map(t => knownCoax(t)?.impedance_ohm)).toEqual([50, 50, 50]))
  it('is read against a model whether that has a list or one text', () => {
    expect([cablesOf({ id: 'x', cables: 'RG178/RG196' as never }), cablesOf({ id: 'x', cables: ['RG316', ' '] }), cablesOf({ id: 'x' }), cablesOf(undefined)]).toEqual([['RG178/RG196'], ['RG316'], [], []])
    const [one, two, any] = doc.styles
    expect([fitsAll([one, two], 'RG316'), fitsAll([one, two], 'RG178'), fitsAll([one, any], 'RG316'), fitsAll([one], 'X-1'), fitsAll([], 'RG316')]).toEqual([true, false, undefined, undefined, undefined])
  })
  it('gives its figures to a type, takes those of the old one back, and leaves what a person gave', () => {
    const was: Cable = { id: 'C1', kind: 'coax', type: 'RG316', ...table('RG316') }
    expect(ofType({ id: 'C1', kind: 'coax' }, 'RG316')).toEqual(was)
    expect(ofType(was, 'RG178')).toEqual({ id: 'C1', kind: 'coax', type: 'RG178', ...table('RG178') })
    expect(ofType(was, undefined)).toEqual({ id: 'C1', kind: 'coax' })
    expect(ofType({ ...was, od_mm: 9 }, 'X-1')).toEqual({ id: 'C1', kind: 'coax', type: 'X-1', od_mm: 9 })
  })
})

describe('wire.coax', () => {
  it('makes a wire a coax in a cable of its own, with the figures of its type', async () => {
    const r = await did(loose, 'wire.coax', { id: 'W3', type: 'RG316' })
    expect(cableOf(r.doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG316', ...table('RG316') })
    expect(wireOf(r.doc, 'W3')).toEqual({ id: 'W3', from: 'J1.3', to: 'J3.1', signal: 'RF', cable: 'C1' })
    expect([r.value, r.notes, r.doc.kabelschau]).toEqual([{ cable: 'C1', type: 'RG316' }, ['W3 is the centre conductor of coax C1. It is RG316.'], 5])
  })
  it('keeps another type as it is written, with no figures, and says where none is given', async () => {
    expect(cableOf((await did(loose, 'wire.coax', { id: 'W3', type: ' X-1 ', cable: 'RF1' })).doc, 'RF1')).toEqual({ id: 'RF1', kind: 'coax', type: 'X-1' })
    const r = await did(loose, 'wire.coax', { id: 'W3' })
    expect([cableOf(r.doc), r.notes]).toEqual([{ id: 'C1', kind: 'coax' }, ['W3 is the centre conductor of coax C1. Its type is not given. Choose one, or give its part number.']])
  })
  it('makes the cable a wire is alone in a coax, and keeps what that says', async () => {
    const own = freeze({ ...patchWire(loose, 'W3', { cable: 'K7' }), cables: [{ id: 'K7', type: 'RG316', shield: true, od_mm: 2.6, part: 'P-1', shield_ends: [{ to: 'J1.4' }] }, { id: 'C9', type: 'x' }] })
    const r = await did(own, 'wire.coax', { id: 'W3' })
    expect(r.doc.cables).toEqual([{ id: 'K7', kind: 'coax', type: 'RG316', ...table('RG316'), od_mm: 2.6, part: 'P-1', shield_ends: [{ to: 'J1.4' }] }, { id: 'C9', type: 'x' }])
  })
  it('takes what means nothing for a centre conductor only once that is accepted', async () => {
    const r = await did(harness(), 'wire.coax', { id: 'W1', accept_loss: true })
    expect(wireOf(r.doc, 'W1')).toEqual({ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VCC', cable: 'C1' })
  })
  it('changes the type of one that is a coax already, and else says that it is', async () => {
    expect(await did(coax, 'wire.coax', { id: 'W3' })).toMatchObject({ same: true, value: { cable: 'C1', type: 'RG316' }, notes: ['W3 is the centre conductor of coax C1 already.'] })
    expect(cableOf((await did(coax, 'wire.coax', { id: 'W3', type: 'RG178' })).doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG178', ...table('RG178') })
  })
  const shared: Doc = freeze(['W1', 'W2'].reduce((d, w) => patchWire(d, w, { cable: 'C1' }), harness()))
  const twisted: Doc = freeze({ ...['W3', 'W4'].reduce((d, w) => patchWire(d, w, { twist: 'T1' }), harness()), twists: [{ id: 'T1', pitch_mm: 20 }] })
  refuses('wire.coax', harness(), [['a wire that is not there', { id: 'W9' }, 'not-found', 'W9'], ['to lose a gauge and a colour unasked', { id: 'W1' }, 'would-lose', 'accept_loss'], ['a size in mm² too', { id: 'W2' }, 'would-lose', 'accept_loss']])
  refuses('wire.coax', shared, [['one that shares its cable', { id: 'W1' }, 'not-alone', 'W1'], ['the cable of others', { id: 'W3', cable: 'C1' }, 'not-alone', 'cable']])
  refuses('wire.coax', patchWire(shared, 'W2', { core: 's' }), [['a shield', { id: 'W2' }, 'is-core', 'W2'], ['another cable for one that is in one', { id: 'W1', cable: 'C2', accept_loss: true }, 'bad-arguments', 'cable']])
  refuses('wire.coax', twisted, [['to leave its twist unasked', { id: 'W3' }, 'would-lose', 'accept_loss']])
  it('leaves its twist, which goes when one wire is left in it', async () => {
    const r = await did(twisted, 'wire.coax', { id: 'W3', accept_loss: true })
    expect([r.doc.twists, r.doc.wires.map(w => w.twist)]).toEqual([undefined, [undefined, undefined, undefined, undefined, undefined]])
  })
  it('says what would be lost', async () => {
    const { execute } = await import('../../src/commands')
    expect(await execute({ doc: harness() }, 'wire.coax', { id: 'W1' })).toMatchObject({ message: 'W1 would lose colour RD and AWG 22: a centre conductor is bought, bent and weighed with its cable, and has no gauge or colour of its own. Call it with accept_loss: true to do it.' })
    const cored = { ...patchWire(loose, 'W3', { cable: 'C1' }), cables: [{ id: 'C1', twisted: true, cores: 4 }] }
    expect(await execute({ doc: cored }, 'wire.coax', { id: 'W3' })).toMatchObject({ code: 'would-lose', message: expect.stringMatching(/^Cable C1 would lose that it is twisted and number of cores 4: a coax has one conductor\./) })
  })
})

describe('wire.uncoax', () => {
  it('makes it a loose wire again, and says what is needed then', async () => {
    const r = await did(coax, 'wire.uncoax', { id: 'W3', accept_loss: true })
    expect([wireOf(r.doc, 'W3'), r.doc.cables, r.doc.kabelschau, r.notes]).toEqual([wireOf(loose, 'W3'), undefined, loose.kabelschau, ['W3 is a loose wire now: give it a gauge and a colour.']])
    expect((await did(r.doc, 'wire.uncoax', { id: 'W3' })).notes).toEqual(['W3 is no coax.'])
  })
  it('does not ask where nothing a person said goes: no type, or the only one there is', async () => {
    const [d, w] = addWire(doc, 'R1.1', 'R2.1')
    expect((await did(d, 'wire.uncoax', { id: w })).doc.cables).toBeUndefined()
    expect((await did(patchCable(d, 'C1', { type: undefined, impedance_ohm: undefined, od_mm: undefined, min_bend_mm: undefined, g_per_m: undefined }), 'wire.uncoax', { id: w })).doc.cables).toBeUndefined()
  })
  const withShield: Doc = freeze({ ...coax, wires: [...coax.wires, { id: 'W6', from: 'J1.4', to: 'J3.2', cable: 'C1', core: 's' }] })
  refuses('wire.uncoax', coax, [['a wire that is not there', { id: 'W9' }, 'not-found', 'W9'], ['to lose its type unasked', { id: 'W3' }, 'would-lose', 'accept_loss']])
  refuses('wire.uncoax', withShield, [['one whose shield is a wire', { id: 'W3', accept_loss: true }, 'is-wire', 'W6']])
})

describe('cable.set of a coax', () => {
  it('takes another type with its figures, and keeps what a person changed, which it says', async () => {
    expect(cableOf((await did(coax, 'cable.set', { id: 'C1', type: 'RG178' })).doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG178', ...table('RG178') })
    const own = freeze(patchCable(coax, 'C1', { impedance_ohm: 75, part: 'P-316' })), r = await did(own, 'cable.set', { id: 'C1', type: 'RG178' })
    expect(cableOf(r.doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG178', ...table('RG178'), impedance_ohm: 75, part: 'P-316' })
    expect(r.notes).toEqual(['Kept as it was given: impedance 75 Ω (RG178 has 50 Ω).', 'Its part number P-316 was given for RG316, and stays: look whether it is right.'])
  })
  it('takes the figures away with the type, and an unknown type has none', async () => {
    expect(cableOf((await did(coax, 'cable.set', { id: 'C1', type: null })).doc)).toEqual({ id: 'C1', kind: 'coax' })
    const r = await did(coax, 'cable.set', { id: 'C1', type: 'X-1' })
    expect([cableOf(r.doc), r.notes]).toEqual([{ id: 'C1', kind: 'coax', type: 'X-1' }, ['X-1 is no type known here: give its impedance and figures from its data sheet.']])
  })
  it('takes an impedance, one given with a type before that of the type', async () => {
    expect(cableOf((await did(coax, 'cable.set', { id: 'C1', type: 'RG178', impedance_ohm: 48 })).doc)?.impedance_ohm).toBe(48)
    expect(cableOf((await did(coax, 'cable.set', { id: 'C1', impedance_ohm: null })).doc)).not.toHaveProperty('impedance_ohm')
  })
  it('makes a cable of one wire a coax by its kind, and a plain shielded cable again', async () => {
    const plain = freeze({ ...patchWire(loose, 'W3', { cable: 'C1' }), cables: [{ id: 'C1', maker: 'M' }] }), r = await did(plain, 'cable.set', { id: 'C1', kind: 'coax', type: 'RG316' })
    expect(cableOf(r.doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG316', ...table('RG316'), maker: 'M' })
    const back = await did(r.doc, 'cable.set', { id: 'C1', kind: null })
    expect(cableOf(back.doc)).toMatchObject({ id: 'C1', type: 'RG316', maker: 'M', shield: true })
    expect(cableOf(back.doc)).not.toHaveProperty('kind')
    expect(cableOf(back.doc)).not.toHaveProperty('impedance_ohm')
    expect((await did(coax, 'cable.set', { id: 'C1', kind: 'coax' })).same).toBe(true)
  })
  it('says of a plain cable whose type is a coaxial one that it is not checked as one', async () => {
    const plain = freeze({ ...patchWire(loose, 'W3', { cable: 'C1' }), cables: [{ id: 'C1' }] })
    expect((await did(plain, 'cable.set', { id: 'C1', type: 'RG316' })).notes).toEqual(['RG316 is a coaxial cable. Say that C1 is one, with its kind, to have it checked as one.'])
    expect((await did(plain, 'cable.set', { id: 'C1', type: '2-core' })).notes).toEqual([])                  // the control
  })
  const two = freeze({ ...['W1', 'W2'].reduce((d, w) => patchWire(d, w, { cable: 'C1' }), harness()), cables: [{ id: 'C1' }] }), gauged = freeze({ ...patchWire(harness(), 'W1', { cable: 'C1' }), cables: [{ id: 'C1' }] })
  refuses('cable.set', two, [['two wires as one coax', { id: 'C1', kind: 'coax' }, 'not-alone', 'kind'], ['an impedance of what is no coax', { id: 'C1', impedance_ohm: 50 }, 'not-coax', 'impedance_ohm']])
  refuses('cable.set', gauged, [['to lose the gauge of its wire unasked', { id: 'C1', kind: 'coax' }, 'would-lose', 'accept_loss']])
  refuses('cable.set', coax, [['to twist one conductor', { id: 'C1', twisted: true }, 'is-coax', 'twisted'], ['a pair of one', { id: 'C1', pair: true }, 'is-coax', 'pair']])
  refuses('cable.set', patchCable(coax, 'C1', { impedance_ohm: 75 }), [['to lose an impedance a person gave', { id: 'C1', kind: null }, 'would-lose', 'accept_loss']])
})

describe('the shield of a coax', () => {
  refuses('cable.shield', coax, [['to switch it off', { id: 'C1', on: false }, 'is-coax', 'C1'], ['that with loss accepted too', { id: 'C1', on: false, accept_loss: true }, 'is-coax', 'C1']])
  it('is there without being said, and goes to a pin like any other', async () => {
    expect(await did(coax, 'cable.shield', { id: 'C1', on: true })).toMatchObject({ same: true, notes: ['C1 is a coax, which always has a shield.'] })
    expect(cableOf((await did(coax, 'cable.shield-end', { id: 'C1', at: 'J1', on: 'J1.4' })).doc)?.shield_ends).toEqual([{ to: 'J1.4' }])
  })
  const [half] = addWire(doc, 'R1.1', 'J2.4'), said = freeze({ ...half, cables: half.cables!.map(c => ({ ...c, shield_ends: [{ at: 'R1', insulated: true }] })) })
  refuses('cable.shield-end', half, [['to say it is on something at a connector made for it', { id: 'C1', at: 'R1', on: 'J1.4' }, 'on-shell', 'R1'], ['to insulate it there', { id: 'C1', at: 'R1', insulated: true }, 'on-shell', 'R1']])
  it('at such a connector what a file says of it can be taken away, and the other end be said', async () => {
    expect(cableOf((await did(said, 'cable.shield-end', { id: 'C1', at: 'R1', not_given: true })).doc)).not.toHaveProperty('shield_ends')
    expect(cableOf((await did(half, 'cable.shield-end', { id: 'C1', at: 'J2', on: 'J2.3' })).doc)?.shield_ends).toEqual([{ to: 'J2.3' }])
  })
  it('joined at both ends is a wire of the cable, and makes no other coax', async () => {
    const one = (await did(half, 'cable.shield-end', { id: 'C1', at: 'J2', on: 'J2.3' })).doc
    expect(one.cables).toHaveLength(1)
    const plain = freeze({ ...patchWire(doc, 'W3', { cable: 'C1' }), cables: [{ id: 'C1', shield: true, shield_ends: [{ to: 'R1.1', at: 'J1' }] }] })
    const r = await did(plain, 'cable.shield-end', { id: 'C1', at: 'J3', on: 'J3.2' })
    expect([r.doc.cables, wireOf(r.doc, 'W6')]).toEqual([[{ id: 'C1', shield: true }], { id: 'W6', from: 'R1.1', to: 'J3.2', cable: 'C1', core: 's', signal: 'GND' }])
  })
})

describe('a wire drawn to a connector for coaxial cable', () => {
  it('is a coax of the one type both are made for, and the answer says so', async () => {
    const r = await did(doc, 'wire.add', { from: 'R1.1', to: 'R3.1', signal: 'RF_IN' })
    expect(cableOf(r.doc)).toEqual({ id: 'C1', kind: 'coax', type: 'RG316', ...table('RG316') })
    expect(wireOf(r.doc, 'W6')).toEqual({ id: 'W6', from: 'R1.1', to: 'R3.1', signal: 'RF_IN', cable: 'C1' })
    expect(r.notes).toContain('W6 is a coax, in cable C1 of its own. It is RG316, the one type known here that R1 and R3 are made for.')
    expect(r.value).toMatchObject({ wire: 'W6' })
  })
  it('has no type where there is one to choose, or where a model does not say', async () => {
    const two = await did(doc, 'wire.add', { from: 'R3.1', to: 'J1.4' }), none = await did(doc, 'wire.add', { from: 'R1.1', to: 'R4.1' })
    expect([cableOf(two.doc), cableOf(none.doc)]).toEqual([{ id: 'C1', kind: 'coax' }, { id: 'C1', kind: 'coax' }])
    expect(two.notes).toContain('W6 is a coax, in cable C1 of its own. Its type is not given: R3 is made for RG178 and RG316. Choose one, or give its part number.')
    expect(none.notes).toContain('W6 is a coax, in cable C1 of its own. Its type is not given. Choose one, or give its part number.')
  })
  it('has the type of its one connector where the other end is anything else, and no gauge or colour of the net it joins', async () => {
    const [d, w] = addWire(doc, 'J1.1', 'R1.1')
    expect([wireOf(d, w), cableOf(d)?.type]).toEqual([{ id: 'W6', from: 'J1.1', to: 'R1.1', signal: 'VCC', cable: 'C1' }, 'RG316'])
    const r = await did(doc, 'loose.add', { from: 'R1.1', at: 'B1' })
    expect([wireOf(r.doc, 'W6').cable, cableOf(r.doc)?.type, r.notes[1]]).toEqual(['C1', 'RG316', expect.stringMatching(/^W6 is a coax, in cable C1/)])
  })
  it('is made so by the mapping of two connectors too', async () => {
    const r = await did(doc, 'connector.connect', { from: 'R1', to: 'R2' })
    expect([cableOf(r.doc)?.type, r.notes.at(-1)]).toEqual(['RG316', expect.stringMatching(/^W6 is a coax/)])
  })
  it('takes the name given for its cable, and is a core of a cable that is there', async () => {
    const r = await did(doc, 'wire.add', { from: 'R1.1', to: 'R2.1', cable: 'RF1' })
    expect(r.doc.cables).toEqual([{ id: 'RF1', kind: 'coax', type: 'RG316', ...table('RG316') }])
    expect(r.notes.join(' ')).not.toMatch(/say what it is/)
    const there = freeze({ ...patchWire(doc, 'W1', { cable: 'C1' }), cables: [{ id: 'C1', type: '4-core' }] }), core = await did(there, 'wire.add', { from: 'R1.1', to: 'J2.4', cable: 'C1' })
    expect([core.doc.cables, wireOf(core.doc, 'W6').cable]).toEqual([there.cables, 'C1'])
    expect(core.notes).toContain('R1 is a connector for coaxial cable, and W6 is not given as a coax.')
  })
  it('is none between other connectors: the control', async () => {
    const r = await did(doc, 'wire.add', { from: 'J1.4', to: 'J3.2', awg: 24 })
    expect([r.doc.cables, wireOf(r.doc, 'W6').awg, r.notes.join(' ')]).toEqual([undefined, 24, expect.not.stringMatching(/coax/)])
  })
  it('stays what it was where a wire that ended loose goes on to one, and that is said', async () => {
    const r = await did(doc, 'loose.join', { id: 'LE1', to: 'R1.1' })
    expect([r.doc.cables, r.notes.at(-1)]).toEqual([undefined, 'R1 is a connector for coaxial cable, and W4 is not given as a coax.'])
  })
  it('goes with its cable when it is deleted', async () => {
    const [d, w] = addWire(doc, 'R1.1', 'R2.1')
    expect(remove(d, { kind: 'wire', id: w })).toMatchObject({ wires: doc.wires, kabelschau: 2 })
    expect((await did(d, 'wire.delete', { id: w })).doc.cables).toBeUndefined()
  })
  refuses('wire.add', doc, [['a gauge', { from: 'R1.1', to: 'R2.1', awg: 26 }, 'is-coax', 'awg'], ['a colour', { from: 'R1.1', to: 'J1.4', color: 'RD' }, 'is-coax', 'color']])
  refuses('wire.add', coax, [['a second core of a coax', { from: 'J1.4', to: 'J2.4', cable: 'C1' }, 'is-coax', 'cable']])
})

describe('what a centre conductor does not have', () => {
  refuses('wire.set', coax, [['a gauge', { id: 'W3', awg: 26 }, 'is-coax', 'awg'], ['a colour', { id: 'W3', color: 'RD' }, 'is-coax', 'color'], ['to leave its cable', { id: 'W3', cable: null }, 'is-coax', 'cable'], ['another wire in its cable', { id: 'W1', cable: 'C1' }, 'is-coax', 'cable']])
  refuses('wires.set', coax, [['it for all, one of them a coax', { where: { all: true }, awg: 26 }, 'is-coax', 'awg']])
  refuses('wire.pair', coax, [['a coax in a pair', { id: 'W3', with: 'W5' }, 'is-coax', 'cable']])
  it('can be taken away where a file gives it, and its signal and way are its own', async () => {
    const r = await did(patchWire(coax, 'W3', { awg: 26, color: 'RD' }), 'wire.set', { id: 'W3', awg: null, color: null, signal: 'LO', extra_mm: 5, cable: 'C1' })
    expect(wireOf(r.doc, 'W3')).toEqual({ ...wireOf(coax, 'W3'), signal: 'LO', extra_mm: 5 })
    expect((await did(coax, 'wires.set', { ids: ['W1', 'W2'], awg: 26 })).value.changed).toEqual(['W1', 'W2'])         // the control
  })
})

describe('coax.types', () => {
  const fits = async (args: object) => { const { value, notes } = await did(doc, 'coax.types', args); return { fits: Object.fromEntries(value.types.map((t: { type: string; fits?: unknown }) => [t.type, t.fits])), at: value.connectors, notes } }
  it('lists the types with their figures', async () => {
    const { value } = await did(doc, 'coax.types', {})
    expect(value.types.find((t: { type: string }) => t.type === 'RG316')).toEqual(knownCoax('RG316'))
    expect(value).not.toHaveProperty('connectors')
  })
  it('says which of them the connectors at a place are made for', async () => {
    const r = await fits({ connector: 'R1' })
    expect([r.fits.RG316, r.fits.RG178]).toEqual([true, false])
    expect(r.at).toEqual([{ connector: 'R1', model: 'MMCX for RG316', made_for: ['RG316'], impedance_ohm: 50 }])
    expect((await fits({ connector: 'R4' })).fits.RG316).toBe(null)
    const j = await fits({ connector: 'J1' })
    expect([j.fits.RG316, j.at, j.notes]).toEqual([null, [], ['J1 is no connector for coaxial cable, so none is ruled out.']])
  })
  it('and at both ends of a wire', async () => {
    const d = addWire(doc, 'R1.1', 'R3.1')[0], { value } = await did(d, 'coax.types', { wire: 'W6' })
    expect([value.types.filter((t: { fits: boolean }) => t.fits).map((t: { type: string }) => t.type), value.connectors.map((c: { connector: string }) => c.connector)]).toEqual([['RG316'], ['R1', 'R3']])
  })
  refuses('coax.types', doc, [['a wire that is not there', { wire: 'W9' }, 'not-found', 'W9'], ['a connector that is not there', { connector: 'X9' }, 'not-found', 'X9'], ['both', { wire: 'W1', connector: 'J1' }, 'bad-arguments', 'wire']])
})

describe('a model for coaxial cable', () => {
  it('is made by its category, and says its cables and impedance', async () => {
    const made = await did(harness(), 'style.add', { model: 'My SMA', pins: 1, category: 'RF coaxial', cables: [' RG316 ', ''], impedance_ohm: 50 }), id = made.value.style
    expect(made.doc.styles.at(-1)).toEqual({ id, model: 'My SMA', pincount: 1, category: 'RF coaxial', cables: ['RG316'], impedance_ohm: 50 })
    const none = await did(made.doc, 'style.set', { id, category: null, cables: [], impedance_ohm: null })
    expect(none.doc.styles.at(-1)).toEqual({ id, model: 'My SMA', pincount: 1 })
  })
})

describe('the engine', () => {
  let engine: Awaited<ReturnType<typeof commandEngine>>
  beforeAll(async () => { engine = await commandEngine() }, 60_000)
  it('reads what the editor writes: the cable by its kind and impedance, and asks for no gauge of a coax that is drawn', async () => {
    const d = (await did(doc, 'wire.add', { from: 'R1.1', to: 'R2.1' })).doc, report = engine.python.report(d)
    expect(report.cables).toEqual([expect.objectContaining({ cable: 'C1', kind: 'coax', type: 'RG316', impedance_ohm: 50, wires: ['W6'] })])
  })
}, 60_000)

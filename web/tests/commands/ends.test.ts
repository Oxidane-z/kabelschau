// Splices and loose ends, cables and their shields, labels, and mates.
import { beforeAll, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { patchConnector, patchLoose, patchWire } from '../../src/model/edit'
import { joinShield, setShieldEnd } from '../../src/shields'
import type { Doc } from '../../src/model/types'
import { type TestEngine, startEngine } from '../engine'
import { did, harness, refuses, wireOf } from './help'

const doc = harness()

describe('a splice', () => {
  it('is added, named and deleted with its wires', async () => {
    const r = await did(doc, 'splice.add', { at: 'J2', label: 'GND star' })
    expect([r.value, r.select, r.doc.splices[1]]).toEqual([{ splice: 'SP2' }, { kind: 'splice', id: 'SP2' }, { id: 'SP2', at: 'J2', label: 'GND star' }])
    expect((await did(r.doc, 'splice.set', { id: 'SP2', label: null })).doc.splices[1]).toEqual({ id: 'SP2', at: 'J2' })
    expect((await did(doc, 'splice.delete', { id: 'SP1' })).value.gone).toEqual({ splices: ['SP1'], wires: ['W5'] })
  })
  refuses('splice.add', doc, [['a place that is not there', { at: 'S1' }, 'not-found', 'S1']])
  refuses('splice.set', doc, [['one that is not there', { id: 'SP9', label: 'x' }, 'not-found', 'SP9']])
  refuses('splice.delete', doc, [['one that is not there', { id: 'SP9' }, 'not-found', 'SP9']])
})

describe('a loose end', () => {
  it('is made with its wire, at a node there or a new one', async () => {
    const r = await did(doc, 'loose.add', { from: 'J3.2', at: 'B1' })
    expect(r.value).toEqual({ wire: 'W6', loose: 'LE2', node: 'B1' })
    expect(r.select).toEqual({ kind: 'loose', id: 'LE2' })
    const open = await did(doc, 'loose.add', { from: 'J3.2', at: { x: 900, y: 400 } })
    expect(open.value).toEqual({ wire: 'W6', loose: 'LE2', node: 'B2', segment: 'S4' })
    expect(wireOf(open.doc, 'W6')).toMatchObject({ from: 'J3.2', to: 'LE2' })
    expect(open.notes[0]).toContain('set the length of S4')
  })
  it('loses its strip length when no conductor is bared', async () => {
    const r = await did(doc, 'loose.set', { id: 'LE1', finish: 'tinned', strip_mm: 6, goes_to: 'cell 1 +' })
    expect(r.doc.loose_ends).toEqual([{ id: 'LE1', at: 'B1', finish: 'tinned', strip_mm: 6, goes_to: 'cell 1 +' }])
    const cut = await did(r.doc, 'loose.set', { id: 'LE1', finish: 'cut' })
    expect(cut.doc.loose_ends).toEqual([{ id: 'LE1', at: 'B1', finish: 'cut', goes_to: 'cell 1 +' }])
    expect(cut.notes).toEqual(['Its strip length of 6 mm is gone: no conductor is bared.'])
    expect((await did(cut.doc, 'loose.set', { id: 'LE1', finish: null, goes_to: null })).doc.loose_ends).toEqual([{ id: 'LE1', at: 'B1' }])
  })
  it('goes into a connector with its wire, or away with it', async () => {
    const r = await did(doc, 'loose.join', { id: 'LE1', to: 'J2.3' })
    expect([r.value, r.select, wireOf(r.doc, 'W4').to]).toEqual([{ wire: 'W4' }, { kind: 'wire', id: 'W4' }, 'J2.3'])
    expect((await did(doc, 'loose.delete', { id: 'LE1' })).value.gone).toEqual({ loose_ends: ['LE1'], wires: ['W4'] })
    const far = await did({ ...doc, connectors: [...doc.connectors, { id: 'J4', pincount: 1, pos: [900, 0] }] }, 'loose.join', { id: 'LE1', to: 'J4.1' })
    expect(far.value).toEqual({ wire: 'W4', segment: 'S4' })
  })
  refuses('loose.add', doc, [['a pin that is not there', { from: 'J3.9', at: 'B1' }, 'not-found', 'J3.9'], ['a place that is not there', { from: 'J3.1', at: 'B9' }, 'not-found', 'B9'], ['a loose end to start at', { from: 'LE1', at: 'B1' }, 'loose', 'LE1']])
  refuses('loose.set', patchLoose(doc, 'LE1', { finish: 'cut' }), [['one that is not there', { id: 'LE9', finish: 'cut' }, 'not-found', 'LE9'], ['a finish there is not', { id: 'LE1', finish: 'glued' }, 'bad-arguments', 'finish'],
    ['a strip length on one that is cut', { id: 'LE1', strip_mm: 5 }, 'no-strip', 'strip_mm'], ['the same with the finish just given', { id: 'LE1', finish: 'insulated', strip_mm: 5 }, 'no-strip', 'strip_mm']])
  refuses('loose.join', { ...doc, loose_ends: [...doc.loose_ends!, { id: 'LE2', at: 'B1' }] }, [['one that is not there', { id: 'LE9', to: 'J2.3' }, 'not-found', 'LE9'], ['a pin that is not there', { id: 'LE1', to: 'J2.9' }, 'not-found', 'J2.9'],
    ['another loose end', { id: 'LE1', to: 'LE2' }, 'loose', 'LE2'], ['one no wire ends at', { id: 'LE2', to: 'J2.3' }, 'no-match', 'LE2'], ['the other end of its wire', { id: 'LE1', to: 'J1.4' }, 'same-place', 'J1.4']])
  refuses('loose.delete', doc, [['one that is not there', { id: 'LE9' }, 'not-found', 'LE9']])
})

describe('connectors that are soldered ends', () => {
  let real: TestEngine
  beforeAll(async () => { real = await startEngine() }, 60_000)
  const engine = { task: async (op: string, d: unknown) => real.ask(op as 'soldered', d) as never }
  const one = harness({ connectors: [...doc.connectors, { id: 'CELL', pincount: 1, label: 'cell 1 +', pos: [900, 0] }], wires: [...doc.wires, { id: 'W9', from: 'J1.1', to: 'CELL.1' }] })
  it('are listed, and made so', async () => {
    expect((await did(one, 'loose.candidates', {}, { engine })).value.connectors).toMatchObject([{ connector: 'CELL', wires: ['W9'], blocked: '' }])
    const r = await did({ ...one, last: { W: 40 } }, 'loose.from-connectors', { connectors: ['CELL'] }, { engine })
    expect(r.value).toEqual({ converted: [{ connector: 'CELL', loose_ends: ['CELL-1'] }] })
    expect(r.doc.connectors.map(c => c.id)).toEqual(['J1', 'J2', 'J3'])
    expect(r.doc.loose_ends).toContainEqual({ id: 'CELL-1', at: 'CELL', finish: 'soldered', goes_to: 'cell 1 +' })
    expect(r.doc.last).toEqual({ W: 40 })                        // the numbers that are not given again are not in a file
  })
  refuses('loose.candidates', one, [['without the engine', {}, 'no-engine']])
  const doubtful = { task: async () => ({ document: null, converted: [], issues: [{ level: 'warning', code: 'confirmation-void', where: 'W9', message: 'The confirmation of W9 no longer holds.' }] }) as never }
  refuses('loose.from-connectors', one, [['one that has more pins', { connectors: ['J1'] }, 'not-soldered', 'J1'], ['one that is not there', { connectors: ['J9'] }, 'not-found', 'J9']], () => ({ engine }))
  refuses('loose.from-connectors', one, [['to let a confirmation lapse unasked', { connectors: ['CELL'] }, 'would-lose', 'accept_loss']], () => ({ engine: doubtful }))
})

describe('a cable', () => {
  const cabled: Doc = patchWire(patchWire(doc, 'W1', { cable: 'C1' }), 'W2', { cable: 'C1' })
  const shielded: Doc = { ...cabled, cables: [{ id: 'C1', type: '2-core', shield: true }] }
  it('is described by the name its wires have', async () => {
    const r = await did(cabled, 'cable.set', { id: 'C1', type: ' 2-core ', twisted: true, pair: true, part: 'X' })
    expect(r.doc.cables).toEqual([{ id: 'C1', type: '2-core', twisted: true, pair: true, part: 'X' }])
    expect(r.notes).toEqual([])
    expect((await did(r.doc, 'cable.set', { id: 'C1', twisted: false, pair: false, part: null })).doc.cables).toEqual([{ id: 'C1', type: '2-core' }])
    expect((await did(patchWire(cabled, 'W3', { cable: 'C1' }), 'cable.set', { id: 'C1', pair: true })).notes).toEqual(['C1 is marked as a pair, and has 3 wires.'])
  })
  it('has a shield that is on a pin, insulated or not given at each end', async () => {
    expect((await did(cabled, 'cable.shield', { id: 'C1', on: true })).doc.cables).toEqual([{ id: 'C1', shield: true }])
    const on = await did(shielded, 'cable.shield-end', { id: 'C1', at: 'J1', on: 'J1.04', terminal: 'T-1' })
    expect(on.doc).toEqual(setShieldEnd(shielded, 'C1', 'J1', { on: 'J1.4', terminal: 'T-1' }))
    expect((await did(on.doc, 'cable.shield-end', { id: 'C1', at: 'J1', on: 'J1.3' })).doc.cables![0].shield_ends).toEqual([{ to: 'J1.3', terminal: 'T-1' }])      // the terminal stays with the end
    expect((await did(on.doc, 'cable.shield-end', { id: 'C1', at: 'J1', terminal: null })).doc.cables![0].shield_ends).toEqual([{ to: 'J1.4' }])
    const cut = await did(on.doc, 'cable.shield-end', { id: 'C1', at: 'J2', insulated: true })
    expect(cut.doc.cables![0].shield_ends).toEqual([{ to: 'J1.4', terminal: 'T-1' }, { at: 'J2', insulated: true }])
    expect((await did(cut.doc, 'cable.shield-end', { id: 'C1', at: 'J1', not_given: true })).doc.cables![0].shield_ends).toEqual([{ at: 'J2', insulated: true }])
  })
  const oneEnd = setShieldEnd(shielded, 'C1', 'J1', { on: 'J1.4' })
  it('has a wire for a shield that is on a pin at both ends', async () => {
    const r = await did(oneEnd, 'cable.shield-end', { id: 'C1', at: 'J2', on: 'J2.4', terminal: 'T-2' })
    expect(r.value).toEqual({ wire: 'W6' })
    expect(r.doc).toEqual(patchWire(joinShield(oneEnd, 'C1', 'J2', 'J2.4')![0], 'W6', { to_terminal: 'T-2' }))
    expect(wireOf(r.doc, 'W6')).toMatchObject({ from: 'J1.4', to: 'J2.4', cable: 'C1', core: 's' })
    expect((await did(r.doc, 'cable.shield', { id: 'C1', on: false })).notes).toEqual([expect.stringContaining('Wire W6 is still the shield')])
  })
  it('says that a terminal goes where the shield is put on a splice', async () => {
    const r = await did(setShieldEnd({ ...shielded, splices: [...doc.splices, { id: 'SP2', at: 'J1' }] }, 'C1', 'J1', { on: 'J1.4', terminal: 'T-1' }), 'cable.shield-end', { id: 'C1', at: 'J1', on: 'SP2' })
    expect([r.doc.cables![0].shield_ends, r.notes]).toEqual([[{ to: 'SP2' }], ['The terminal T-1 named for that end is gone.']])
  })
  const nowhere: Doc = { ...shielded, cables: [{ ...shielded.cables![0], shield_ends: [{ insulated: true }] }] }
  it('has an end the file gives no place: it can be put on a pin, or taken away', async () => {
    expect((await did(nowhere, 'cable.shield-end', { id: 'C1', at: '', not_given: true })).doc.cables).toEqual(shielded.cables)
    expect((await did(nowhere, 'cable.shield-end', { id: 'C1', at: '', on: 'J3.1' })).doc.cables![0].shield_ends).toEqual([{ to: 'J3.1', at: '' }])
  })
  refuses('cable.shield-end', nowhere, [['to insulate what is nowhere', { id: 'C1', at: '', insulated: true }, 'bad-arguments', 'at']])
  refuses('cable.shield-end', shielded, [['an end without a place, if there is none', { id: 'C1', at: '', not_given: true }, 'not-found']])
  it('loses what its shield does only if told to', async () =>
    expect((await did(oneEnd, 'cable.shield', { id: 'C1', on: false, accept_loss: true })).doc.cables).toEqual([{ id: 'C1', type: '2-core' }]))
  const joined = joinShield(oneEnd, 'C1', 'J2', 'J2.4')![0]
  const bought: Doc = { ...shielded, styles: [...doc.styles, { id: 'fc', prebuilt: true, pincount: 2 }], connectors: [...doc.connectors, { id: 'J4', style: 'fc' }], splices: [...doc.splices, { id: 'SP2', at: 'J2' }], loose_ends: [{ id: 'LE1', at: 'B1' }] }
  refuses('cable.set', doc, [['one no wire is in', { id: 'C9', type: 'x' }, 'not-found', 'C9']])
  refuses('cable.shield', oneEnd, [['one no wire is in', { id: 'C9', on: true }, 'not-found', 'C9'], ['to lose its ends unasked', { id: 'C1', on: false }, 'would-lose', 'accept_loss']])
  refuses('cable.shield-end', cabled, [['a cable that has none', { id: 'C1', at: 'J1', on: 'J1.4' }, 'no-shield', 'C1']])
  refuses('cable.shield-end', joined, [['one that is a wire', { id: 'C1', at: 'J1', insulated: true }, 'is-wire', 'W6']])
  refuses('cable.shield-end', bought, [
    ['a cable that is not there', { id: 'C9', at: 'J1', on: 'J1.4' }, 'not-found', 'C9'], ['an end it does not have', { id: 'C1', at: 'J3', on: 'J3.1' }, 'not-found', 'J3'], ['two things at once', { id: 'C1', at: 'J1', on: 'J1.4', insulated: true }, 'bad-arguments', 'on'],
    ['a terminal where it is insulated', { id: 'C1', at: 'J1', insulated: true, terminal: 'T' }, 'no-pin', 'terminal'], ['a terminal where it is on nothing', { id: 'C1', at: 'J1', terminal: 'T' }, 'no-pin', 'terminal'],
    ['a pin that is not there', { id: 'C1', at: 'J1', on: 'J1.9' }, 'not-found', 'J1.9'], ['a loose end', { id: 'C1', at: 'J1', on: 'LE1' }, 'no-pin', 'LE1'], ['a splice elsewhere', { id: 'C1', at: 'J1', on: 'SP2' }, 'not-beside', 'SP2'],
    ['a pin at its other end', { id: 'C1', at: 'J1', on: 'J2.4' }, 'not-beside', 'J2.4'], ['a pin on a finished cable', { id: 'C1', at: 'J1', on: 'J4.1' }, 'not-beside', 'J4.1'], ['a terminal on a splice', { id: 'C1', at: 'J2', on: 'SP2', terminal: 'T' }, 'no-pin', 'terminal'],
  ])
})

describe('a label', () => {
  it('is added, changed and removed', async () => {
    const r = await did(doc, 'label.add', { where: 'W2.to', kind: 'sleeve', at_mm: 30 })
    expect([r.value, r.doc.labels![2]]).toEqual([{ label: 'L3' }, { id: 'L3', text: '{wire} {here}', where: 'W2.to', kind: 'sleeve', at_mm: 30 }])
    expect((await did(r.doc, 'label.set', { id: 'L3', text: 'x', kind: 'flag', at_mm: null, part: 'P' })).doc.labels![2]).toEqual({ id: 'L3', text: 'x', where: 'W2.to', part: 'P' })
    expect((await did(doc, 'label.add', { where: 'S1', kind: 'flag' })).doc.labels![2]).toEqual({ id: 'L3', text: '{part_number}', where: 'S1' })
    expect((await did(doc, 'label.delete', { id: 'L1' })).doc.labels!.map(l => l.id)).toEqual(['L2'])
  })
  it('is put on each wire end that has none', async () => {
    const r = await did(doc, 'label.wire-ends', { wires: ['W1', 'W2'] })
    expect(r.value).toEqual({ labels: ['L3', 'L4', 'L5'] })
    expect(r.doc.labels!.slice(2).map(l => l.where)).toEqual(['W1.to', 'W2.from', 'W2.to'])
    expect((await did(doc, 'label.wire-ends', {})).value.labels).toHaveLength(9)
    expect(await did(r.doc, 'label.wire-ends', { wires: ['W1'] })).toMatchObject({ same: true, value: { labels: [] } })
  })
  refuses('label.add', doc, [['a place that is not there', { where: 'W1' }, 'not-found', 'W1'], ['an empty text', { where: 'S1', text: '' }, 'bad-arguments', 'text'], ['a place before the start', { where: 'S1', at_mm: -1 }, 'bad-arguments', 'at_mm']])
  refuses('label.set', doc, [['one that is not there', { id: 'L9', text: 'x' }, 'not-found', 'L9'], ['an empty text', { id: 'L1', text: '' }, 'bad-arguments', 'text']])
  refuses('label.delete', doc, [['one that is not there', { id: 'L9' }, 'not-found', 'L9']])
  refuses('label.wire-ends', doc, [['a wire that is not there', { wires: ['W9'] }, 'not-found', 'W9']])
  refuses('label.wire-ends', { ...doc, wires: [] }, [['a design without wires', {}, 'no-match']])
})

describe('a mate', () => {
  it('is made pin on pin, changed from either side, and removed', async () => {
    const r = await did(doc, 'mate.set', { from: 'J1', to: 'J3' })
    expect(r.doc.mates).toEqual([{ from: 'J1', to: 'J3', pins: { 1: '1', 2: '2' } }])
    expect(r.doc.kabelschau).toBe(4)
    const pointed = { ...r.doc, mates: [{ ...r.doc.mates![0], direction: 'both' as const }] }
    const turned = await did(pointed, 'mate.set', { from: 'J3', to: 'J1', pins: { 1: 4, 2: '03' } })
    expect(turned.doc.mates).toEqual([{ from: 'J1', to: 'J3', direction: 'both', pins: { 4: '1', 3: '2' } }])      // one mate, as it was written
    expect((await did(turned.doc, 'mate.set', { from: 'J1', to: 'J3', pins: null })).doc.mates).toEqual([{ from: 'J1', to: 'J3', direction: 'both' }])
    expect(await did(r.doc, 'mate.set', { from: 'J3', to: 'J1' })).toMatchObject({ same: true })
    const none = await did(r.doc, 'mate.delete', { from: 'J3', to: 'J1' })
    expect(none.doc).not.toHaveProperty('mates')
    expect(none.doc.kabelschau).toBe(2)
  })
  const mated: Doc = { ...doc, mates: [{ from: 'J1', to: 'J3', pins: { 1: '1' } }] }
  refuses('mate.set', mated, [['one that is not there', { from: 'J1', to: 'J9' }, 'not-found', 'J9'], ['a connector with itself', { from: 'J1', to: 'J1' }, 'same-place'], ['a pin that is not there', { from: 'J1', to: 'J3', pins: { 1: 7 } }, 'not-found', 'J3.7'], ['a pin of the first that is not there', { from: 'J1', to: 'J3', pins: { 7: 1 } }, 'not-found', 'J1.7'],
    ['a pin given twice', { from: 'J1', to: 'J3', pins: { 1: 1, '01': 2 } }, 'bad-mate', 'pins'], ['a pin that meets two', { from: 'J2', to: 'J1', pins: { 2: 1 } }, 'bad-mate', 'pins'], ['no pins', { from: 'J1', to: 'J3', pins: {} }, 'bad-arguments', 'pins']])
  // a file may have two between the same connectors, each with pins of its own
  const twice: Doc = { ...doc, mates: [{ from: 'J1', to: 'J3', pins: { 1: '1' } }, { from: 'J3', to: 'J1', pins: { 2: '2' } }] }
  it('is the one that is meant, where there are two between the same connectors', async () => {
    expect((await did(twice, 'mate.set', { from: 'J1', to: 'J3', nth: 2, pins: { 3: 2 } })).doc.mates).toEqual([twice.mates![0], { from: 'J3', to: 'J1', pins: { 2: '3' } }])
    expect((await did(twice, 'mate.delete', { from: 'J1', to: 'J3', nth: 1 })).doc.mates).toEqual([twice.mates![1]])
  })
  it('with a connector that is not there can be removed', async () =>
    expect((await did({ ...doc, mates: [{ from: 'J1', to: 'J9' }] }, 'mate.delete', { from: 'J1', to: 'J9' })).doc).not.toHaveProperty('mates'))
  refuses('mate.set', twice, [['to guess which of two', { from: 'J1', to: 'J3', pins: { 1: 2 } }, 'which-one', 'nth'], ['a third of two', { from: 'J1', to: 'J3', nth: 3, pins: null }, 'no-match', 'nth']])
  refuses('mate.delete', twice, [['to guess which of two', { from: 'J3', to: 'J1' }, 'which-one', 'nth']])
  refuses('mate.delete', mated, [['two that are not mated', { from: 'J1', to: 'J2' }, 'no-match'], ['one that is not there', { from: 'J1', to: 'J9' }, 'not-found', 'J9']])
})

describe('what a pin carries', () => {
  it('is kept with the connector, volts always as a range', async () => {
    const r = await did(doc, 'pin.declare', { pin: 'J1.01', role: 'supply-out', volts: 3.3, domain: '3V3', pull_up: true })
    expect(r.value).toEqual({ connector: 'J1', pin: '1' })
    expect(r.doc.connectors[0].electrical).toEqual([{ pin: '1', role: 'supply-out', volts: [3.3, 3.3], domain: '3V3', pull_up: true }])
    const up = await did(r.doc, 'pin.declare', { pin: 'J1.1', role: null, volts: [3, 5], domain: '', pull_up: { volts: 5 } })
    expect(up.doc.connectors[0].electrical).toEqual([{ pin: '1', volts: [3, 5], pull_up: { volts: 5 } }])
    expect((await did(up.doc, 'pin.declare', { pin: 'J1.1', volts: null, pull_up: false })).doc.connectors[0]).not.toHaveProperty('electrical')
    expect((await did(doc, 'pin.declare', { pin: 'J1.1', pull_up: {} })).doc.connectors[0].electrical).toEqual([{ pin: '1', pull_up: true }])
  })
  it('is kept with the pin of the board it plugs into', async () => {
    const board = harness({ devices: [{ id: 'main', interfaces: [{ id: 'main:P1', pins: [{ pin: 'A1', net: 'VCC' }, { pin: 'A2' }] }] }], bindings: [{ interface: 'main:P1', connector: 'J1', pins: { A1: 1 } }] })
    const r = await did(board, 'pin.declare', { pin: 'J1.1', role: 'supply-out' })
    expect(r.value).toEqual({ interface: 'main:P1', pin: 'A1' })
    expect(r.doc.devices![0].interfaces![0].pins![0]).toEqual({ pin: 'A1', net: 'VCC', role: 'supply-out' })
    expect((await did(board, 'pin.declare', { pin: 'J1.2', role: 'ground' })).value).toEqual({ connector: 'J1', pin: '2' })       // it meets none
  })
  it('is kept with the board for a pin that nothing but the board names', async () => {
    const bare = harness({ connectors: [{ id: 'J1' }, ...doc.connectors.slice(1)], wires: [], devices: [{ id: 'main', interfaces: [{ id: 'main:P1', pins: [{ pin: 'A1' }] }] }], bindings: [{ interface: 'main:P1', connector: 'J1', pins: { A1: 9 } }] })
    expect((await did(bare, 'pin.declare', { pin: 'J1.09', role: 'ground' })).value).toEqual({ interface: 'main:P1', pin: 'A1' })
    expect(await execute({ doc: bare }, 'pin.declare', { pin: 'J1.8', role: 'ground' })).toMatchObject({ ok: false, code: 'not-found' })
  })
  refuses('pin.declare', patchConnector(doc, 'J1', {}), [['a pin that is not there', { pin: 'J1.9', role: 'ground' }, 'not-found', 'J1.9'], ['a splice', { pin: 'SP1', role: 'ground' }, 'no-pin', 'SP1'], ['a role there is not', { pin: 'J1.1', role: 'power' }, 'bad-arguments', 'role'],
    ['volts the wrong way round', { pin: 'J1.1', volts: [5, 3] }, 'bad-range', 'volts'], ['three volts', { pin: 'J1.1', volts: [1, 2, 3] }, 'bad-arguments', 'volts'], ['the same of its pull-up', { pin: 'J1.1', pull_up: { volts: [5, 3] } }, 'bad-range', 'pull_up.volts']])
})

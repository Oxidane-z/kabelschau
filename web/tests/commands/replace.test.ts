// Another connector model in place of one: where what was on each pin goes, and that nothing goes in silence.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Loss, Preview } from '../../src/model/replace'
import { exitOf } from '../../src/model/geometry'
import { normalize } from '../../src/model/normalize'
import type { Report } from '../../src/model/report'
import type { Doc } from '../../src/model/types'
import * as P from '../../src/project'
import { execute } from '../../src/commands'
import { type commandEngine as Engine, commandEngine } from './engine'
import { did, freeze, refuses, wireOf } from './help'

let e: Awaited<ReturnType<typeof Engine>>
beforeAll(async () => { e = await commandEngine() }, 60_000)

const T = (part: string, awg: [number, number], more = {}) => ({ part, awg, ...more })
/** J1 (Four) by B1 to J2 and J3, a splice at the branch, a label on J1's end of W4, and a load through pins 1 and 2. */
const loom = (more: Record<string, unknown> = {}): Doc => freeze(normalize({
  kabelschau: 2, name: 'Loom',
  styles: [{ id: 'four', model: 'Four', pincount: 4, terminals: [T('F-1', [22, 26])] }, { id: 'three', model: 'Three', pincount: 3, terminals: [T('T-1', [20, 24])] },
    { id: 'five', model: 'Five', pincount: 5 }, { id: 'turned', model: 'Turned', pincount: 4, signals: ['SIG', 'SDA', 'GND', 'VCC'] }],
  connectors: [{ id: 'J1', label: 'Main', style: 'four', pos: [40, 60], exit: 'right' }, { id: 'J2', pincount: 4, pos: [600, 0], exit: 'left' }, { id: 'J3', pincount: 2, pos: [600, 400], exit: 'left' }],
  topology: { nodes: [{ id: 'B1', pos: [300, 200] }],
    segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 200 }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['B1', 'J3'], length_mm: 150 }] },
  splices: [{ id: 'SP1', at: 'B1' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VCC', color: 'RD', awg: 22 }, { id: 'W2', from: 'SP1', to: 'J1.2', signal: 'GND', color: 'BK', awg: 22 }, { id: 'W3', from: 'J1.3', to: 'J2.3', signal: 'SDA', awg: 26 },
    { id: 'W4', from: 'J1.4', to: 'J3.1', signal: 'SIG', color: 'GN', awg: 24, via: ['S1', 'S3'] }, { id: 'W5', from: 'SP1', to: 'J2.2', signal: 'GND', awg: 22 }, { id: 'W6', from: 'SP1', to: 'J3.2', signal: 'GND', awg: 22 }],
  labels: [{ id: 'L1', text: '{wire} {here}', where: 'W4.from' }],
  loads: [{ id: 'LD1', name: 'Fan', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 1 }],
  ...more,
}))
const doc = loom(), J1 = (d: Doc) => d.connectors.find(c => c.id === 'J1')!
const look = async (d: Doc, args: object): Promise<Preview> => (await did(d, 'connector.replacement', { id: 'J1', ...args })).value
const change = (d: Doc, args: object) => did(d, 'connector.replace', { id: 'J1', ...args })
const tos = (p: Preview) => Object.fromEntries(p.rows.map(r => [r.pin, r.to === undefined ? 'open question' : r.to]))
const says = (lost: Loss[]) => lost.map(l => l.what)
const report = (d: Doc): Report => e.python.report(d)
/** What the engine cannot follow: an end, a pin or an item that is named and not there. Whether a wire fits a terminal is another thing. */
const errors = (d: Doc) => report(d).issues.filter(i => i.level === 'error' && !i.severity && !i.code.startsWith('no-terminal-for')).map(i => `${i.code} ${i.where}`)

describe('four pins to three', () => {
  it('shows where each goes, and has no place for pin 4 of its own', async () => {
    const p = await look(doc, { style: 'three' })
    expect(tos(p)).toEqual({ 1: '1', 2: '2', 3: '3', 4: 'open question' })
    expect(p.rows.map(r => [r.pin, r.signal, r.wires, r.how])).toEqual([['1', 'VCC', ['W1'], 'number'], ['2', 'GND', ['W2'], 'number'], ['3', 'SDA', ['W3'], 'number'], ['4', 'SIG', ['W4'], 'none']])
    expect(p.rows[3].says).toEqual(['The new model has no pin 4.'])
    expect([p.unsettled, p.lost, p.map]).toEqual([['4'], [], { 1: '1', 2: '2', 3: '3' }])
    expect([p.from, p.to.model, p.to.pins.map(x => x.pin)]).toEqual([{ model: 'Four', pins: 4 }, 'Three', ['1', '2', '3']])
  })
  it('is refused until every pin with something on it is settled, by name, and leaves the design alone', async () => {
    for (const pins of [undefined, { 1: '1', 2: '2', 3: '3' }]) {
      const r = await execute({ doc }, 'connector.replace', { id: 'J1', style: 'three', ...(pins && { pins }) })
      expect(r).toMatchObject({ ok: false, code: 'unsettled-pins', where: 'pins', details: { pins: ['4'] }, message: expect.stringContaining('pin 4 (W4)') })
      expect(r).not.toHaveProperty('doc')
    }
    expect(doc).toEqual(loom())
  })
  it('leaves the end of its wire open where a person says so, and says what that is', async () => {
    const args = { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null } }, no = await execute({ doc }, 'connector.replace', { id: 'J1', ...args })
    expect(no).toMatchObject({ ok: false, code: 'would-lose', where: 'accept_loss', message: expect.stringContaining('W4') })
    expect((no as any).details.lost).toEqual([{ what: 'open', pins: ['4'], says: 'W4 (SIG) has no pin there: its end is left open at J1.' }])
    const r = await change(doc, { ...args, accept_loss: true })
    expect(wireOf(r.doc, 'W4')).toEqual({ ...wireOf(doc, 'W4'), from: 'LE1' })
    expect(r.doc.loose_ends).toEqual([{ id: 'LE1', at: 'J1' }])
    expect([r.doc.labels, r.doc.topology, r.doc.splices, r.doc.loads]).toEqual([doc.labels, doc.topology, doc.splices, doc.loads])
    expect(r.doc.wires.map(w => w.id)).toEqual(doc.wires.map(w => w.id))
    expect(J1(r.doc)).toEqual({ id: 'J1', label: 'Main', style: 'three', pos: [40, 60], exit: 'right' })
    expect(r.value).toMatchObject({ connector: 'J1', style: 'three', loose_ends: ['LE1'] })
    expect(r.select).toEqual({ kind: 'connector', id: 'J1' })
  })
  it('the engine lists the open end with its finish not given, and finds nothing that is named and not there', async () => {
    const r = await change(doc, { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null }, accept_loss: true })
    expect(errors(doc)).toEqual([])
    expect(errors(r.doc)).toEqual([])
    const after = report(r.doc)
    expect(after.ends.find(x => x.wire === 'W4' && x.end === 'from')).toMatchObject({ at: 'LE1', kind: 'loose', finish: 'not given' })
    expect(after.cut_list.map(c => [c.wire, c.length_mm])).toEqual(report(doc).cut_list.map(c => [c.wire, c.length_mm]))
    // it would find it: the same model put on in silence, as it was done before
    expect(errors({ ...doc, connectors: doc.connectors.map(c => (c.id === 'J1' ? { ...c, style: 'three' } : c)) })).toEqual(['pin-out-of-range W4', 'bad-label L1'])
  })
  it('gives each wire of a pin an end of its own, and says that they part', async () => {
    const two = loom({ wires: [...doc.wires, { id: 'W7', from: 'J2.4', to: 'J1.4' }] })
    const r = await change(two, { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null }, accept_loss: true })
    expect([wireOf(r.doc, 'W4').from, wireOf(r.doc, 'W7').to]).toEqual(['LE1', 'LE2'])
    expect(r.notes.join(' ')).toContain('W4 and W7 were joined in pin 4, and are apart now.')
    expect(errors(r.doc)).toEqual([])
  })
  it('puts it on another pin, and then the two that meet there have to be wanted', async () => {
    const args = { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: '1' } }, p = await look(doc, args)
    expect([p.unsettled, says(p.lost), p.lost[0].pins]).toEqual([[], ['doubled'], ['1', '4']])
    expect(p.lost[0].says).toBe('Pins 1 and 4 both go to pin 1: W1 and W4 are joined there.')
    expect(await execute({ doc }, 'connector.replace', { id: 'J1', ...args })).toMatchObject({ ok: false, code: 'would-lose' })
    const r = await change(doc, { ...args, accept_loss: true })
    expect([wireOf(r.doc, 'W1').from, wireOf(r.doc, 'W4').from]).toEqual(['J1.1', 'J1.1'])
    expect(errors(r.doc)).toEqual([])
    expect(report(r.doc).nets.find(n => n.wires.includes('W4'))!.wires).toContain('W1')
  })
  it('refuses to join both ends of one wire in a pin', async () => {
    const jumper = loom({ wires: [{ id: 'W1', from: 'J1.1', to: 'J1.4' }], labels: [], loads: [] })
    expect((await look(jumper, { style: 'three', pins: { 1: '1', 4: '1' } })).wrong).toEqual(['Both ends of W1 would be on pin 1.'])
    expect(await execute({ doc: jumper }, 'connector.replace', { id: 'J1', style: 'three', pins: { 1: '1', 4: '1' }, accept_loss: true })).toMatchObject({ ok: false, code: 'same-place' })
  })
  it('takes the load of a pin along to the end of its wire, and says of one that cannot stay', async () => {
    const pins = { 1: null, 2: '2', 3: '3', 4: '1' }, r = await change(doc, { style: 'three', pins, accept_loss: true })
    expect(r.doc.loads![0]).toMatchObject({ supply: [wireOf(r.doc, 'W1').from, 'J2.1'], return: ['J2.2', 'J1.2'] })
    const two = loom({ wires: [...doc.wires, { id: 'W7', from: 'J2.4', to: 'J1.1' }] }), p = await look(two, { style: 'three', pins })
    expect(says(p.lost)).toEqual(['open', 'open', 'load'])
    expect((await change(two, { style: 'three', pins, accept_loss: true })).doc).not.toHaveProperty('loads')
  })
})

describe('which pin goes where', () => {
  it('by its name, where that is there once on both, also in another order', async () => {
    const p = await look(doc, { style: 'turned' })
    expect(tos(p)).toEqual({ 1: '4', 2: '3', 3: '2', 4: '1' })
    expect(p.rows.map(r => r.how)).toEqual(['name', 'name', 'name', 'name'])
    expect(p.rows[0].says).toEqual(['VCC is pin 4 there, and was pin 1.'])
    expect([p.unsettled, p.lost]).toEqual([[], []])
    const r = await change(doc, { style: 'turned' })
    expect(r.doc.wires.slice(0, 4).map(w => [w.id, w.from, w.to])).toEqual([['W1', 'J1.4', 'J2.1'], ['W2', 'SP1', 'J1.3'], ['W3', 'J1.2', 'J2.3'], ['W4', 'J1.1', 'J3.1']])
    expect(r.doc.loads![0]).toMatchObject({ supply: ['J1.4', 'J2.1'], return: ['J2.2', 'J1.3'] })
    expect(errors(r.doc)).toEqual([])
    const net = (d: Doc, wire: string) => report(d).nets.find(n => n.wires.includes(wire))!.wires
    for (const w of doc.wires) expect(net(r.doc, w.id)).toEqual(net(doc, w.id))
  })
  it('by the name of its cavity too, and is written by that', async () => {
    const jack = loom({ styles: [{ id: 'four', pincount: 4, pins: ['T', 'R', 'S', 'G'] }, { id: 'other', pincount: 4, pins: ['G', 'S', 'T', 'R'] }], loads: [],
      wires: [{ id: 'W1', from: 'J1.T', to: 'J2.1' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }] , labels: [] })
    expect(tos(await look(jack, { style: 'other' }))).toEqual({ T: 'T', R: 'R' })
    const r = await change(jack, { style: 'other' })
    expect(r.doc.wires.map(w => w.from)).toEqual(['J1.T', 'J1.R'])
    expect(errors(r.doc)).toEqual([])
  })
  it('leaves a person to say where a name and a number contradict each other', async () => {
    const fixed = (signals: string[]) => loom({ styles: [doc.styles[0], { id: 'x', model: 'X', pincount: 4, signals }] })
    const p = await look(fixed(['VCC', 'RST', 'SCL', 'SIG']), { style: 'x' })
    expect(tos(p)).toEqual({ 1: '1', 2: 'open question', 3: 'open question', 4: '4' })
    expect(p.rows[1].says).toEqual(['Pin 2 is RST there, and this is GND.'])
    // GND goes to pin 3 by its name, which pin 3 then cannot have by its number
    const q = await look(fixed(['VCC', '', 'GND', '']), { style: 'x' })
    expect(tos(q)).toEqual({ 1: '1', 2: '3', 3: 'open question', 4: '4' })
    expect(q.unsettled).toEqual(['3'])
  })
  it('asks where a name is there twice, or two names say different pins', async () => {
    const at = (style: object, wires: object[]) => loom({ styles: [doc.styles[0], { id: 'x', model: 'X', pincount: 4, ...style }], wires, labels: [], loads: [] })
    const twice = [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'GND' }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'GND' }]
    expect((await look(at({ signals: ['VCC', 'GND', 'GND', 'GND'] }, twice), { style: 'x' })).rows.map(r => [r.to, r.how])).toEqual([[undefined, 'none'], ['2', 'number']])
    const two = [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'TX' }, { id: 'W2', from: 'J1.1', to: 'J2.2', signal: 'RX' }]
    expect((await look(at({ signals: ['VCC', 'TX', 'RX'] }, two), { style: 'x' })).rows[0]).toMatchObject({ how: 'none', says: ['Its names are those of pins 2 and 3 there.'] })
  })
  it('is what a person gives, for all of them', async () => {
    const p = await look(doc, { style: 'turned', pins: { 1: '1', 2: '3', 3: '2', 4: '4' } })
    expect(p.rows.map(r => [r.to, r.how])).toEqual([['1', 'given'], ['3', 'name'], ['2', 'name'], ['4', 'given']])
  })
  it('works with fifty pins', async () => {
    const pins = Array.from({ length: 50 }, (_, i) => i + 1)
    const wide = loom({ styles: [{ id: 'four', pincount: 50 }, { id: 'w', pincount: 50 }], labels: [], loads: [], connectors: [{ id: 'J1', style: 'four', pos: [0, 0] }, { id: 'J2', pincount: 50, pos: [600, 0] }],
      wires: pins.map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}` })), topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }] }, splices: [] })
    const turned = Object.fromEntries(pins.map(n => [n, String(51 - n)])), r = await change(wide, { style: 'w', pins: turned })
    expect(r.doc.wires.map(w => w.from)).toEqual(pins.map(n => `J1.${51 - n}`))
  })
})

describe('terminals', () => {
  const picked = loom({ wires: doc.wires.map(w => (w.id === 'W1' ? { ...w, from_terminal: 'F-1', to_terminal: 'X-9' } : w)) })
  it('goes along where the model stays and only the pins are changed', async () => {
    const r = await change(picked, { style: 'four', pins: { 1: '2', 2: '1', 3: '3', 4: '4' } })
    expect([wireOf(r.doc, 'W1'), wireOf(r.doc, 'W2').to, r.value.lost]).toEqual([{ ...wireOf(picked, 'W1'), from: 'J1.2' }, 'J1.1', []])
  })
  it('a terminal named by hand for the old model is not taken along in silence', async () => {
    const p = await look(picked, { style: 'five' })
    expect(p.lost).toEqual([{ what: 'terminal', pins: ['1'], says: 'Terminal F-1, named by hand for W1 on pin 1, was for the old model.' }])
    expect(await execute({ doc: picked }, 'connector.replace', { id: 'J1', style: 'five' })).toMatchObject({ ok: false, code: 'would-lose' })
    const r = await change(picked, { style: 'five', accept_loss: true })
    expect(wireOf(r.doc, 'W1')).toEqual({ ...wireOf(doc, 'W1'), to_terminal: 'X-9' })
  })
  it('of the new model are what the engine takes for each wire', async () => {
    const ask = (args: object) => did(doc, 'connector.replacement-check', { id: 'J1', style: 'three', ...args }, { engine: e.engine })
    const r = await ask({ pins: { 1: '1', 2: '2', 3: '3', 4: null } })
    expect(r.same).toBe(true)
    expect(r.value.pins).toMatchObject({ 1: { terminal: 'T-1', says: [] }, 2: { terminal: 'T-1' }, 3: { terminal: '', says: [expect.stringContaining('none of the connector\'s terminals takes AWG 26')] } })
    expect(r.value.pins).not.toHaveProperty('4')
    // a pin that nobody settled yet is left out, and the others are answered
    expect(Object.keys((await ask({})).value.pins)).toEqual(['1', '2', '3'])
  })
})

describe('a coax', () => {
  const rf = { id: 'rf', model: 'SMA plug', pincount: 1, category: 'RF coaxial', cables: ['RG316'] }, two = { id: 'two', model: 'Two', pincount: 2 }
  const line = loom({ styles: [rf, two], connectors: [{ id: 'J1', style: 'rf', pos: [0, 0] }, { id: 'J2', style: 'rf', pos: [600, 0] }], splices: [], labels: [], loads: [],
    topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 300 }] }, wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'ANT', cable: 'C1' }], cables: [{ id: 'C1', kind: 'coax', type: 'RG316' }] })
  it('has a shield on the shell, which a plain model does not take: a person says where it goes', async () => {
    const p = await look(line, { style: 'two' })
    expect(p.rows.map(r => [r.pin, r.wires, r.to, r.how])).toEqual([['1', ['W1'], '1', 'number'], ['shell', ['C1.s'], undefined, 'none']])
    expect(p.unsettled).toEqual(['shell'])
    const r = await change(line, { style: 'two', pins: { 1: '1', shell: '2' } })
    expect(r.doc.cables).toEqual([{ id: 'C1', kind: 'coax', type: 'RG316', shield_ends: [{ to: 'J1.2' }] }])
    expect([r.doc.wires, r.doc.kabelschau, errors(r.doc)]).toEqual([line.wires, 5, []])
    expect(report(r.doc).issues.map(i => i.code)).not.toContain('coax-shield')
  })
  it('left open there, the engine says so', async () => {
    const args = { style: 'two', pins: { 1: '1', shell: null } }
    expect(says((await look(line, args)).lost)).toEqual(['shield'])
    const r = await change(line, { ...args, accept_loss: true })
    expect(r.doc.cables).toEqual(line.cables)
    expect(report(r.doc).issues.map(i => i.code)).toContain('coax-shield')
    expect(report(line).issues.map(i => i.code)).not.toContain('coax-shield')
  })
  it('and back: it is on the shell again, and the design is as it was', async () => {
    const there = (await change(line, { style: 'two', pins: { 1: '1', shell: '2' } })).doc, p = await look(there, { style: 'rf' })
    expect([tos(p), p.lost, p.notes]).toEqual([{ 1: '1' }, [], ['The shield of C1 is on the shell of J1 by itself.']])
    const { last: _, ...back } = (await change(there, { style: 'rf' })).doc
    expect(back).toEqual(line)
  })
  it('with both ends plain has a shield that is a wire, which it no longer is with one on a shell', async () => {
    const one = (await change(line, { style: 'two', pins: { 1: '1', shell: '2' } })).doc
    const both = await did(one, 'connector.replace', { id: 'J2', style: 'two', pins: { 1: '1', shell: '2' } })
    expect(both.doc.wires[1]).toMatchObject({ id: 'W2', cable: 'C1', core: 's', from: 'J1.2', to: 'J2.2' })
    expect(both.notes.join(' ')).toContain('The shield of C1 is joined at both ends: it is wire W2 of the cable now.')
    expect(errors(both.doc)).toEqual([])
    const p = await look(both.doc, { style: 'rf' })
    expect(says(p.lost)).toEqual(['wire'])
    const r = await change(both.doc, { style: 'rf', accept_loss: true })
    expect([r.doc.wires.map(w => w.id), r.doc.cables![0].shield_ends, errors(r.doc)]).toEqual([['W1'], [{ to: 'J2.2' }], []])
  })
})

it('the end of a shield goes with its pin, or is said to be lost', async () => {
  const d = loom({ wires: doc.wires.map(w => (w.id === 'W1' || w.id === 'W3' ? { ...w, cable: 'C1' } : w)), cables: [{ id: 'C1', shield: true, shield_ends: [{ to: 'J1.4', terminal: 'F-1' }] }] })
  const pins = { 1: '1', 2: '2', 3: '3' }, moved = await change(d, { style: 'five', pins: { ...pins, 4: '5' }, accept_loss: true })
  expect(moved.doc.cables![0].shield_ends).toEqual([{ to: 'J1.5' }])
  expect((await look(d, { style: 'five' })).rows[3].wires).toEqual(['W4', 'C1.s'])
  const open = await change(d, { style: 'three', pins: { ...pins, 4: null }, accept_loss: true })
  expect(open.doc.cables).toEqual([{ id: 'C1', shield: true }])
  expect(says((await look(d, { style: 'three', pins: { ...pins, 4: null } })).lost)).toEqual(['open', 'terminal', 'shield'])
  expect(errors(open.doc)).toEqual([])
})

describe('what a connector plugs into', () => {
  const pin = (n: number, net: string) => ({ pin: String(n), net })
  const board = loom({ devices: [{ id: 'main', name: 'Main board', interfaces: [{ id: 'main.J5', ref: 'J5', part: 'HDR-4', pins: [pin(1, 'VCC'), pin(2, 'GND'), pin(3, 'SDA'), pin(4, 'SIG')] }] }],
    bindings: [{ interface: 'main.J5', connector: 'J1', pins: { 1: 1, 2: 2, 3: 3, 4: 4 } }] })
  it('stays at its number, and what is no longer there is said', async () => {
    const args = { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null } }, p = await look(board, args)
    expect(p.board).toEqual({ ref: 'J5', device: 'Main board', part: 'HDR-4', pins: 4 })
    expect(p.lost.filter(l => l.what === 'board')).toEqual([{ what: 'board', pins: ['4'], says: 'Pin 4 (SIG) of J5 on Main board meets no pin of the new model.' }])
    const r = await change(board, { ...args, accept_loss: true })
    expect(r.doc.bindings).toEqual([{ interface: 'main.J5', connector: 'J1', pins: { 1: 1, 2: 2, 3: 3 } }])
    expect(r.doc.devices).toEqual(board.devices)
    expect(errors(r.doc)).toEqual([])
    expect(report(r.doc).issues.map(i => i.code)).toContain('mating-unverified')
  })
  it('a wire that moves to another pin meets another one there, which is shown and judged by the engine', async () => {
    const p = await look(board, { style: 'turned' })
    expect(p.rows[0].says).toEqual(['VCC is pin 4 there, and was pin 1.', 'It met 1 (VCC) of J5, and meets 4 (SIG) of J5 there.'])
    const r = await change(board, { style: 'turned' })
    expect(r.doc.bindings).toEqual(board.bindings)
    expect(errors(r.doc)).toEqual([])
    const found = (d: Doc) => report(d).issues.filter(i => i.severity).map(i => i.code)
    expect(found(board)).not.toContain('net-mismatch')
    expect(found(r.doc).length).toBeGreaterThan(found(board).length)
  })
  it('so does what it is mated with, and a mate with no pin left goes', async () => {
    const mated = loom({ connectors: [...doc.connectors, { id: 'J4', pincount: 4, pos: [0, 500] }], mates: [{ from: 'J4', to: 'J1', pins: { 1: 1, 4: 4 } }] })
    const args = { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null }, accept_loss: true }, r = await change(mated, args)
    expect(r.doc.mates).toEqual([{ from: 'J4', to: 'J1', pins: { 1: 1 } }])
    expect(r.notes.join(' ')).toContain('J4.4 meets no pin of the new model.')
    const last = await change(loom({ connectors: mated.connectors, mates: [{ from: 'J1', to: 'J4', pins: { 4: 4 } }] }), args)
    expect(last.doc).not.toHaveProperty('mates')
    expect([errors(r.doc), errors(last.doc)]).toEqual([[], []])
  })
  it('a pin that is mated twice, by its number and by its name, is not made one in silence', async () => {
    const styles = doc.styles.map(s => (s.id === 'four' ? { ...s, pins: ['A', 'B', 'C', 'D'] } : s))
    const twice = loom({ styles, connectors: [...doc.connectors, { id: 'J4', pincount: 4, pos: [0, 500] }], mates: [{ from: 'J1', to: 'J4', pins: { 1: 1, A: 2 } }] })
    const p = await look(twice, { style: 'five' })
    expect(p.lost).toEqual([{ what: 'mate', pins: ['A'], says: 'J4.2 was mated with pin A too, which has J4.1 already.' }])
    expect((await change(twice, { style: 'five', accept_loss: true })).doc.mates).toEqual([{ from: 'J1', to: 'J4', pins: { 1: 1 } }])
  })
  it('what is declared of a pin goes with what is on it', async () => {
    const said = loom({ connectors: doc.connectors.map(c => (c.id === 'J1' ? { ...c, electrical: [{ pin: '1', role: 'supply-out', volts: 5 }, { pin: '4', role: 'input' }] } : c)) })
    expect(J1((await change(said, { style: 'turned' })).doc).electrical).toEqual([{ pin: '4', role: 'supply-out', volts: 5 }, { pin: '1', role: 'input' }])
    const args = { style: 'three', pins: { 1: '1', 2: '2', 3: '3', 4: null } }
    expect(says((await look(said, args)).lost)).toEqual(['open', 'declared'])
    expect(J1((await change(said, { ...args, accept_loss: true })).doc).electrical).toEqual([{ pin: '1', role: 'supply-out', volts: 5 }])
  })
})

describe('connector.replace', () => {
  it('takes a model of the catalogue in the same step, and one undo gives back the very design', async () => {
    const r = await change(doc, { catalogue: '503764-0401' }), own = r.value.style
    expect(J1(r.doc).style).toBe(own)
    expect(r.doc.styles.map(s => s.id)).toEqual([...doc.styles.map(s => s.id), own])
    let p = P.projectOf([['a', doc]])
    p = P.commitDoc(p, r.doc, 'a')
    expect(p.hists.a.past).toHaveLength(1)
    expect(P.undoDoc(p).hists.a.doc).toBe(doc)
  })
  it('takes one that is given whole, and never in place of another of the design', async () => {
    const model = { id: 'own', model: 'Own', pincount: 4 }
    expect((await change(doc, { model })).doc.styles.at(-1)).toEqual(model)
    expect(await execute({ doc }, 'connector.replace', { id: 'J1', model: { ...model, id: 'three' }, accept_loss: true })).toMatchObject({ ok: false, code: 'in-design', where: 'three' })
  })
  it('leaves the wires as they face, and the housing where it is', async () => {
    const drawn = { id: 'pic', pincount: 4, image: 'data:image/png;base64,', image_size: [200, 100], exit: 'up' }
    const r = await change(loom({ styles: [doc.styles[0], drawn] }), { style: 'pic' })
    expect([exitOf(r.doc, J1(r.doc)), J1(r.doc).pos]).toEqual(['right', [40, 60]])
  })
  it('makes it a plain one with as many pins, and says so where it is that already', async () => {
    const r = await change(doc, { style: null })
    expect(J1(r.doc)).toEqual({ id: 'J1', label: 'Main', pincount: 4, pos: [40, 60], exit: 'right' })
    expect((await did(doc, 'connector.replace', { id: 'J1', style: 'four' })).notes).toEqual(['J1 has the model Four already.'])
  })
  const both: [string, object, string, string?][] = [
    ['a connector that is not there', { id: 'J9', style: 'three' }, 'not-found', 'J9'], ['a model that is not there', { id: 'J1', style: 'none' }, 'not-found', 'none'], ['no model', { id: 'J1' }, 'bad-arguments', 'style'],
    ['two models', { id: 'J1', style: 'three', catalogue: '503764-0401' }, 'bad-arguments', 'catalogue'], ['a pin it does not have', { id: 'J1', style: 'five', pins: { 9: '1' } }, 'not-found', 'pins.9'],
    ['a pin the new model does not have', { id: 'J1', style: 'three', pins: { 1: '7' } }, 'not-found', 'pins.1'], ['a shell where there is none', { id: 'J1', style: 'three', pins: { shell: '1' } }, 'not-found', 'pins.shell'],
  ]
  refuses('connector.replace', doc, both)
  refuses('connector.replacement', doc, both)
})

describe('connector.set with another model', () => {
  it('does it where every pin stays at its number and nothing is lost', async () => {
    const r = await did(doc, 'connector.set', { id: 'J1', style: 'five' })
    expect([J1(r.doc).style, r.doc.wires, r.notes]).toEqual(['five', doc.wires, []])
  })
  it.each([['a pin that is not there', doc, 'three', 'pin 4'], ['names in another order', doc, 'turned', 'pin 1']])('leaves %s to connector.replace', async (_what, d, style, pin) => {
    const r = await execute({ doc: d }, 'connector.set', { id: 'J1', style })
    expect(r).toMatchObject({ ok: false, code: 'needs-replace', where: 'style', message: expect.stringMatching(new RegExp(`${pin}.*connector\\.replace`, 's')) })
  })
})

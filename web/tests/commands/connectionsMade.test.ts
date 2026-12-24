// The certain lines of a list made into cables by connections.take: what each kind of cable is in the design, where it
// is drawn, and what a person settles of a line that waits. What is certain is tested in tests/test_connections.py, and
// what the engine makes of it in tests/test_making.py.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Engine } from '../../src/commands/types'
import { footprint } from '../../src/model/geometry'
import { type Doc, emptyDoc } from '../../src/model/types'
import { commitDoc, projectOf, undoDoc } from '../../src/project'
import { toYaml } from '../../src/store'
import { commandEngine, text } from './engine'
import { did, freeze, harness, refuses } from './help'

const AT = 'tests/fixtures/connections/', LIST = text(`${AT}cables.csv`), HEAD = LIST.split('\n')[0]
const boards = ['fc.kicad_pcb', 'sensor.kicad_pcb'].map(name => ({ name, text: text(AT + name) }))
const all = { fc: 'fc.kicad_pcb', 'sensor-A': 'sensor.kicad_pcb', 'sensor-B': 'sensor.kicad_pcb', receiver: null }
const empty = freeze(emptyDoc())
let engine: Engine
beforeAll(async () => { ({ engine } = await commandEngine()) }, 60_000)

/** The list with these rows, or the whole one, taken with the ties its boards need. */
const take = (doc: Doc, rows: string[] | null, more: Record<string, unknown> = {}) => {
  const list = rows ? [HEAD, ...rows].join('\n') : LIST, ties = Object.fromEntries(Object.entries(all).filter(([name]) => list.includes(`;${name};`)))
  return did(doc, 'connections.take', { text: list, boards, ties, ...more }, { engine })
}
const row = (doc: Doc, id: string) => doc.connections!.rows!.find(r => r.id === id)!
const overlap = (a: number[], b: number[]) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]
const clear = (doc: Doc) => { const boxes = doc.connectors.map(c => footprint(doc, c)); return boxes.every((a, i) => boxes.slice(i + 1).every(b => !overlap(a, b))) }

describe('connections.take with make', () => {
  it('makes the certain lines, says what of which, and is one step', async () => {
    const before = harness(), r = await take(before, null, { make: true })
    expect(r.value.made).toEqual([
      { id: 'K01', connectors: ['fc-J1', 'sensor-A-J1'], runs: ['S4'], wires: ['W6', 'W7', 'W8', 'W9'] },
      { id: 'K02', connectors: ['fc-J2', 'sensor-B-J1'], runs: ['S5'], wires: ['W10', 'W11', 'W12', 'W13'] },
      { id: 'K03', connectors: ['fc-J3', 'sensor-A-J2'], runs: ['S6'], wires: ['W14', 'W15'] }])
    expect([r.value.certain, r.value.waits.length]).toEqual([[], 7])
    expect(r.notes.slice(0, 2)).toEqual(['10 lines: 0 certain, 7 wait, 3 made.', 'Made K01, K02 and K03: 3 cables with 10 wires.'])
    const p = undoDoc(commitDoc(projectOf([['h', before]]), r.doc))
    expect(toYaml(p.hists.h.doc)).toBe(toYaml(before))
  })
  it('makes only what is named, and the others in a later call without the list', async () => {
    const first = await take(empty, null, { make: ['K02'] })
    expect([first.value.made.map((m: any) => m.id), first.value.certain]).toEqual([['K02'], ['K01', 'K03']])
    const next = await did(first.doc, 'connections.take', { make: true }, { engine })
    expect(next.value.made.map((m: any) => m.id)).toEqual(['K01', 'K03'])
    const none = await did(next.doc, 'connections.take', { make: true }, { engine })
    expect([none.same, none.value.made]).toEqual([true, []])
  })
  it('gives no wire a number that another one had', async () => {
    const { doc } = await take(empty, null, { make: ['K03'] }), less = await did(doc, 'items.delete', { ids: ['W2'] })
    const r = await did(less.doc, 'connections.take', { make: ['K01'] }, { engine })
    expect(r.value.made[0].wires).toEqual(['W3', 'W4', 'W5', 'W6'])
  })
  it('twists what the list calls twisted: declared pairs by themselves, and the others together', async () => {
    const whole = (await take(empty, null, { make: ['K01', 'K02'] })).doc
    expect(whole.wires.map(w => w.twist)).toEqual(['T1', 'T1', 'T1', 'T1', undefined, undefined, undefined, undefined])
    expect(whole.twists).toBeUndefined()
    const { doc } = await take(empty, null)
    const can = freeze({ ...doc, devices: doc.devices!.map(d => ({ ...d, interfaces: d.interfaces!.map(i => (i.id !== 'fc-J1' ? i : { ...i, pins: i.pins!.map(p => ({ ...p, ...({ 2: { pair: 'CAN', polarity: 'P' }, 3: { pair: 'CAN', polarity: 'N' } } as Record<string, object>)[p.pin] })) })) })) }) as Doc
    const r = await did(can, 'connections.take', { make: ['K01'] }, { engine })
    expect([r.doc.wires.map(w => w.twist), r.doc.twists]).toEqual([['T2', 'T1', 'T1', 'T2'], [{ id: 'T1', pair: true }]])
  })
  it('colours the wires only when it is asked to, by what is known of their pins', async () => {
    expect((await take(empty, null, { make: true })).doc.wires.some(w => w.color)).toBe(false)
    const { doc } = await take(empty, null, { make: ['K02', 'K03'], colours: true })
    expect(doc.wires.map(w => [w.signal, w.color])).toEqual([['+5V', 'RD'], ['CANH', 'BU'], ['CANL', 'YE'], ['GND', 'BK'], ['VBAT', 'RD'], ['GND', 'BK']])
    expect(row(doc, 'K03').made!.wires.map(w => w.color)).toEqual(['RD', 'BK'])                     // as it was made, to compare with later
  })
  it('a finished cable is one item with its plugs, and shares neither', async () => {
    const r = await take(empty, ['K1;fc;J1;sensor-A;J1;finished;;150;;ABC-1;;', 'K2;fc;J1;sensor-B;J1;loose;28;100;0.95;;;'], { make: ['K1'] })
    expect(r.doc.finished_cables).toEqual([expect.objectContaining({ ends: ['fc-J1', 'sensor-A-J1'], part: 'ABC-1', length_mm: 150 })])
    expect([r.value.certain, r.value.waits]).toEqual([[], ['K2']])
    expect((await did(r.doc, 'connections.read', {}, { engine })).value.lines[1].reasons[0]).toMatchObject({ code: 'pin-taken' })
  })
  it('a coax is a conductor in a shield, of the type in the list', async () => {
    const style = 'we-66036011210420', r = await take(empty, ['K6;fc;J6;sensor-A;J5;coax;;300;;RG178;;'], { settle: { K6: { from: style, to: style } }, make: true })
    expect(r.value.made).toEqual([{ id: 'K6', connectors: ['fc-J6', 'sensor-A-J5'], runs: ['S1'], wires: ['W1'] }])
    expect(r.doc.wires).toHaveLength(1)
    expect(r.doc.cables).toEqual([expect.objectContaining({ id: r.doc.wires[0].cable, kind: 'coax', type: 'RG178' })])
    for (const k of ['awg', 'mm2', 'color', 'od_mm']) expect(r.doc.wires[0]).not.toHaveProperty(k)
  })
})

describe('where the cables are drawn', () => {
  it('beside what is there, which stays where it is', async () => {
    const before = harness(), { doc } = await take(before, null, { make: true })
    for (const c of before.connectors) expect(doc.connectors.find(x => x.id === c.id)).toEqual(c)
    expect(doc.topology.nodes).toEqual(before.topology.nodes)
    expect(doc.connectors.every(c => c.pos)).toBe(true)
    expect(clear(doc)).toBe(true)
  })
  it('a cable from a connector that is drawn starts there', async () => {
    const rows = ['K1;fc;J3;sensor-A;J2;loose;26;200;1.0;;1-1;', 'K2;fc;J3;sensor-B;J2;loose;26;200;1.0;;2-2;'], first = (await take(empty, rows, { make: ['K1'] })).doc
    const { doc } = await did(first, 'connections.take', { make: ['K2'] }, { engine })
    expect(doc.connectors.slice(0, 2)).toEqual(first.connectors)
    const [near, , far] = doc.connectors
    expect([near.id, far.id]).toEqual(['fc-J3', 'sensor-B-J2'])
    expect(Math.hypot(far.pos![0] - near.pos![0], far.pos![1] - near.pos![1])).toBeLessThan(1000)
    expect(clear(doc)).toBe(true)
  })
  it('sixty cables into a harness that is there do not lie on each other', async () => {
    const pins = '(pad "1" smd rect (net "A")) (pad "2" smd rect (net "GND"))', part = (n: number) => `(footprint "Connector_JST:JST_ZH_B2B-ZR_1x02_P1.50mm_Vertical" (layer "F.Cu") (path "/${n}") (attr smd) (property "Reference" "J${n}") (property "Value" "x") ${pins})`
    const file = (name: string) => ({ name: `${name}.kicad_pcb`, text: `(kicad_pcb (version 20260206) (generator "pcbnew") (generator_version "10.0") (title_block (title "${name}")) ${Array.from({ length: 60 }, (_, i) => part(i + 1)).join('\n')})` })
    const list = [HEAD, ...Array.from({ length: 60 }, (_, i) => `K${i + 1};a;J${i + 1};b;J${i + 1};loose;26;200;1.0;;;`)].join('\n')
    const { doc, value } = await did(harness(), 'connections.take', { text: list, boards: [file('a'), file('b')], ties: { a: 'a.kicad_pcb', b: 'b.kicad_pcb' }, make: true }, { engine })
    expect(value.made).toHaveLength(60)
    expect(clear(doc)).toBe(true)
  }, 30_000)
})

describe('what a person settles', () => {
  it('goes before the names, is kept with the line, and can be taken back', async () => {
    const pins = '1-1, 2-2, 3-3', settle = { K08: { pins } }, insulation = { '28 AWG': 0.95 }
    const read = await did(empty, 'connections.read', { text: LIST, boards, ties: all, settle, insulation }, { engine })
    expect(read.value.lines.find((l: any) => l.id === 'K08')).toMatchObject({ state: 'certain', settled: { pins } })
    const { doc } = await take(empty, null, { settle, insulation })
    expect(row(doc, 'K08').settled).toEqual({ pins })
    const made = await did(doc, 'connections.take', { make: ['K08'] }, { engine })
    expect(made.doc.wires.map(w => [w.from, w.to])).toEqual([['fc-J8.1', 'sensor-A-J4.1'], ['fc-J8.2', 'sensor-A-J4.2'], ['fc-J8.3', 'sensor-A-J4.3']])
    const back = await did(doc, 'connections.take', { settle: { K08: null } }, { engine })
    expect([row(back.doc, 'K08').settled, back.value.waits.includes('K08')]).toEqual([undefined, true])
  })
  refuses('connections.take', empty, [
    ['to make a line that waits', { text: LIST, boards, ties: all, make: ['K04'] }, 'line-waits'],
    ['to make a line that is not there', { text: LIST, boards, ties: all, make: ['K77'] }, 'bad-choice'],
    ['to settle something else of a line', { text: LIST, settle: { K08: { colour: 'red' } } }, 'bad-arguments'],
    ['pins that are none', { text: LIST, settle: { K08: { pins: '1-1-1' } } }, 'bad-choice'],
  ], () => ({ engine }))
})

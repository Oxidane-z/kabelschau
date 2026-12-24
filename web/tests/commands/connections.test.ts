// A list of connections and its boards into the design, as commands: what the dialog calls, and a program that has
// no editor. The boards and the list are the made-up ones of the engine's tests (tests/listed.py).
import { beforeAll, describe, expect, it } from 'vitest'
import { TABLE } from '../../src/commands/table'
import { EXAMPLE, ROLES } from '../../src/connections'
import type { Engine } from '../../src/commands/types'
import { emptyDoc } from '../../src/model/types'
import { commitDoc, projectOf, undoDoc } from '../../src/project'
import { toYaml } from '../../src/store'
import type { TestEngine } from '../engine'
import { base64, commandEngine, text } from './engine'
import { did, freeze, harness, refuses } from './help'

const AT = 'tests/fixtures/connections/', LIST = text(`${AT}cables.csv`)
const boards = ['fc.kicad_pcb', 'sensor.kicad_pcb'].map(name => ({ name, text: text(AT + name) }))
const ties = { fc: 'fc.kicad_pcb', 'sensor-A': 'sensor.kicad_pcb', 'sensor-B': 'sensor.kicad_pcb', receiver: null }
const empty = freeze(emptyDoc())
let engine: Engine, python: TestEngine
beforeAll(async () => { ({ engine, python } = await commandEngine()) }, 60_000)

describe('connections.read', () => {
  it('says of each line whether it is certain, and all that is open on the others, and changes nothing', async () => {
    const r = await did(empty, 'connections.read', { text: LIST, name: 'cables.csv', boards, ties }, { engine })
    expect(r.same).toBe(true)
    expect(r.value).not.toHaveProperty('document')
    expect(r.value.count).toEqual({ lines: 10, certain: 3, waits: 7, made: 0 })
    expect(Object.fromEntries(r.value.lines.map((l: any) => [l.id, l.reasons.map((x: any) => x.code)]))).toMatchObject({ K01: [], K02: [], K03: [], K04: ['several-housings', 'several-housings'], K05: ['not-fitted'] })
    expect(r.value.lines[0]).toMatchObject({ from: 'fc.J1', to: 'sensor-A.J1', state: 'certain', change: 'new', wires: [{ from: '1', to: '1', net: '+5V' }, {}, {}, {}] })
    expect(r.value.boards.map((b: any) => [b.name, b.state, b.connectors])).toEqual([['fc', 'new', 9], ['receiver', 'no-file', 1], ['sensor-A', 'new', 6], ['sensor-B', 'new', 6]])
    expect(r.value.list.columns.map((c: any) => c.role)).toEqual(['id', 'from_board', 'from_connector', 'to_board', 'to_connector', 'kind', 'gauge', 'length', 'insulation', 'type', 'pins', 'note'])
    expect(r.value.sizes).toEqual([{ size: '28 AWG', od_mm: null }])
  })
  it('asks which file a board is, and proposes one only where the names are the same', async () => {
    const r = await did(empty, 'connections.read', { base64: base64(`${AT}cables.csv`), boards }, { engine })
    expect(r.value.boards.map((b: any) => [b.name, b.proposed, b.state])).toEqual([['fc', 'fc.kicad_pcb', 'no-file'], ['receiver', '', 'no-file'], ['sensor-A', '', 'no-file'], ['sensor-B', '', 'no-file']])
    expect(r.value.issues.map((i: any) => i.code)).toEqual(['board-not-used', 'board-not-used'])
    expect(r.value.count).toMatchObject({ certain: 0, waits: 10 })
  })
  it('takes a board as file.read answers it, and one of the design', async () => {
    const read = await Promise.all(boards.map(b => did(empty, 'file.read', b, { engine })))
    const as = await did(empty, 'connections.read', { text: LIST, boards: read.map(r => ({ board: r.value.board })), ties }, { engine })
    expect(as.value.count.certain).toBe(3)
    const { doc } = await did(empty, 'connections.take', { text: LIST, boards, ties }, { engine })
    const other = await did(doc, 'connections.read', { text: LIST.replaceAll('sensor-A', 'imu'), ties: { imu: { device: 'sensor-A' } } }, { engine })
    expect(other.value.boards.find((b: any) => b.name === 'imu')).toMatchObject({ device: 'sensor-A', state: 'known' })
  })
  it('is read as it is said to be, and says which columns there are where it finds none', async () => {
    const own = LIST.replace(/^.*\n/, 'a;b;c;d;e;f;g;h;i;j;k;l\n')
    const { id, message, code, details } = { id: 'connections.read', ...await TABLE['connections.read'].run({ doc: empty, engine }, { text: own }) } as any
    expect([id, code]).toEqual(['connections.read', 'no-columns'])
    expect(message).toMatch(/\w/)
    expect([details.list.columns.length, details.list.top.length, details.list.top[1]]).toEqual([12, 10, { line: 2, cells: ['K01', 'fc', 'J1', 'sensor-A', 'J1', 'twisted', '28', '350', '0.95', '', '', ''] }])
    const columns = { id: 0, from_board: 1, from_connector: 2, to_board: 3, to_connector: 4 }
    expect((await did(empty, 'connections.read', { text: own, heading: 1, delimiter: ';', columns, boards, ties }, { engine })).value.count).toEqual({ lines: 10, certain: 0, waits: 10, made: 0 })
  })
})

describe('connections.take', () => {
  it('puts the list and all connectors of its boards into the design, as one step that can be undone', async () => {
    const before = harness(), r = await did(before, 'connections.take', { text: LIST, name: 'cables.csv', boards, ties, insulation: { '28 AWG': 0.95 } }, { engine })
    expect(r.doc).toMatchObject({ connections: { source: { file: 'cables.csv' }, insulation: { '28 AWG': 0.95 }, rows: { length: 10 } } })
    expect(r.doc.devices!.map(d => [d.id, d.interfaces!.length])).toEqual([['fc', 9], ['receiver', 1], ['sensor-A', 6], ['sensor-B', 6]])
    for (const what of ['connectors', 'wires', 'topology', 'styles', 'labels'] as const) expect(r.doc[what], what).toEqual(before[what])      // nothing is made of it
    expect(r.value).toMatchObject({ certain: ['K01', 'K02', 'K03'], waits: ['K04', 'K05', 'K06', 'K07', 'K08', 'K09', 'K10'], gone: [] })
    expect(r.notes).toEqual(['10 lines: 3 certain, 7 wait. No cable is made of them yet.'])
    const p = undoDoc(commitDoc(projectOf([['h', before]]), r.doc))
    expect(toYaml(p.hists.h.doc)).toBe(toYaml(before))
  })
  it('again changes nothing, brings a line up to date, and takes one away only when it is asked to', async () => {
    const { doc } = await did(empty, 'connections.take', { text: LIST, boards, ties }, { engine })
    const same = await did(doc, 'connections.take', { text: LIST }, { engine })
    expect([same.same, same.notes]).toEqual([true, ['The list changes nothing. 10 lines: 3 certain, 7 wait. No cable is made of them yet.']])
    const later = LIST.replace('K04;fc;J4;', 'K04;fc;J3;').replace(/^K10.*\n/m, '')
    const r = await did(doc, 'connections.take', { text: later }, { engine }), rows = r.doc.connections!.rows!
    expect([rows.length, rows.find(x => x.id === 'K04')!.from, r.value.gone]).toEqual([10, 'fc.J3', ['K10']])
    expect(r.notes[1]).toBe('1 line is no longer in the list and stays until it is taken out: K10.')
    const without = await did(r.doc, 'connections.take', { remove: ['K10'] }, { engine })             // the list the design has
    expect([without.doc.connections!.rows!.map(x => x.id).includes('K10'), without.value.gone]).toEqual([false, []])
  })
  it('leaves a line alone that something was made of', async () => {
    const { doc } = await did(empty, 'connections.take', { text: LIST, boards, ties }, { engine }), made = { runs: ['S1'], wires: [{ id: 'W1', from: '1', to: '1' }] }
    const has = freeze({ ...doc, connections: { ...doc.connections, rows: doc.connections!.rows!.map(r => (r.id === 'K01' ? { ...r, made } : r)) } })
    const r = await did(has, 'connections.take', { text: LIST.replace('K01;fc;J1;', 'K01;fc;J2;') }, { engine })
    expect(r.same).toBe(true)
    expect(has.connections.rows[0]).toMatchObject({ from: 'fc.J1', made })
  })
  refuses('connections.take', empty, [
    ['no list, where the design has none', {}, 'no-list'],
    ['a list with nothing in it', { text: '' }, 'empty-file'],
    ['two lists', { text: LIST, base64: '' }, 'bad-arguments', 'text'],
    ['a file that is no board', { text: LIST, boards: [{ name: 'a.yaml', text: 'kabelschau: 2\nname: a\n' }] }, 'not-a-board', 'boards[0]'],
    ['a file nobody gave', { text: LIST, ties: { fc: 'other.kicad_pcb' } }, 'bad-choice'],
    ['a diameter that is none', { text: LIST, insulation: { '28 AWG': 0 } }, 'bad-arguments'],
    ['a column with no meaning', { text: LIST, columns: { colour: 1 } }, 'bad-arguments'],
  ], () => ({ engine }))
  refuses('connections.take', empty, [['a call without the engine', { text: LIST }, 'no-engine']])
})

describe('the words of a list', () => {
  it('name each column the engine knows', () => { expect(ROLES.map(([r]) => r)).toEqual(python.call('list(__import__("kabelschau.connections", fromlist=["x"]).ROLES)')) })
  it('have an example that is read whole, with nothing in it that is refused', async () => {
    const r = await did(empty, 'connections.read', { text: EXAMPLE, boards, ties: { fc: 'fc.kicad_pcb', 'sensor-A': 'sensor.kicad_pcb', 'sensor-B': 'sensor.kicad_pcb' } }, { engine })
    expect(r.value.list.columns.every((c: any) => c.role)).toBe(true)
    expect(r.value.count).toMatchObject({ certain: r.value.count.lines, waits: 0 })
    expect(r.value.count.lines).toBeGreaterThan(2)
  })
})

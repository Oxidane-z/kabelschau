// A pin table (CSV) into the design, as a command: what the dialog of the editor imports with.
import { beforeAll, describe, expect, it } from 'vitest'
import { toBase64 } from '../../src/commands/content'
import type { Engine } from '../../src/commands/types'
import { normalize } from '../../src/model/normalize'
import { commandEngine } from './engine'
import { did, freeze, refuses } from './help'

const doc = freeze(normalize({ kabelschau: 2, name: 'bench', styles: [], splices: [],
  connectors: [{ id: 'J1', pincount: 4, pos: [0, 0] }, { id: 'J2', pincount: 4, pos: [600, 0] }, { id: 'J3', pincount: 4, pos: [600, 300] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: '5V', color: 'RD', awg: 26 }, { id: 'W2', from: 'J1.4', to: 'J2.4' }] }))
const TABLE = 'Pin;Signal;Farbe;Querschnitt [mm²];Ziel\r\n1;VBAT;rot;0,5;J2.1\r\n2;GND;sw;0,5;J2.2\r\n3;AUX;ge;0,14;J3.1\r\n9;X;;;J2.3\r\n'
let engine: Engine
beforeAll(async () => { ({ engine } = await commandEngine()) }, 60_000)

describe('pin-table', () => {
  it('is read without a change: what each row would do, and why one is not taken', async () => {
    const r = await did(doc, 'pins.read-table', { text: TABLE, connector: 'J1' }, { engine })
    expect(r.same).toBe(true)
    expect(r.value.rows.map((x: any) => [x.line, x.does, x.wire, x.from, x.to])).toEqual([[2, 'change', 'W1', 'J1.1', 'J2.1'], [3, 'add', '', 'J1.2', 'J2.2'], [4, 'add', '', 'J1.3', 'J3.1']])
    expect(r.value.rows[0].sets).toMatch(/signal VBAT, was 5V/)
    expect(r.value.skipped).toMatchObject([{ line: 5, code: 'unknown-pin' }])
    expect(r.value.columns.map((c: any) => c.role)).toEqual(['pin', 'signal', 'color', 'gauge', 'to'])
  })
  it('is imported: the wires added and changed, the runs that need a length, and what was left', async () => {
    const r = await did(doc, 'pins.import-table', { base64: toBase64(new TextEncoder().encode(TABLE)), connector: 'J1' }, { engine })
    expect(r.value).toMatchObject({ added: ['W3', 'W4'], changed: ['W1'], runs: ['S2'], skipped: [{ line: 5 }] })
    expect(r.doc.wires[0]).toMatchObject({ signal: 'VBAT', mm2: 0.5 })
    expect(r.notes).toEqual(['2 new wires, 1 changed.', 'Set the length of S2.', '1 row not taken.'])
    const again = await did(r.doc, 'pins.import-table', { text: TABLE, connector: 'J1' }, { engine })
    expect([again.same, again.notes]).toEqual([true, ['The table changes nothing. 1 row not taken.']])
  })
  it('is read as it is said to be', async () => {
    const r = await did(doc, 'pins.import-table', { text: 'a,b,c\n2,SCL,J2.2\n', connector: 'J1', heading: 1, delimiter: ',', columns: { pin: 0, signal: 1, to: 2 } }, { engine })
    expect(r.doc.wires.at(-1)).toMatchObject({ from: 'J1.2', to: 'J2.2', signal: 'SCL' })
  })
  refuses('pins.import-table', doc, [
    ['a table that does not say of which connector', { text: TABLE }, 'no-connector'],
    ['a connector that is not there', { text: TABLE, connector: 'J9' }, 'unknown-connector'],
    ['no table', { connector: 'J1' }, 'bad-arguments', 'text'],
    ['a column with no meaning', { text: TABLE, columns: { colour: 1 } }, 'bad-arguments'],
  ], () => ({ engine }))
  refuses('pins.import-table', doc, [['a call without the engine', { text: TABLE }, 'no-engine']])
})

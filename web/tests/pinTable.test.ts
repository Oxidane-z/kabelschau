import { beforeAll, expect, it } from 'vitest'
import { remove } from '../src/doc'
import { type PinTableChoices, type PinTablePlan, assign, setText, takePinTable } from '../src/pinTable'
import { commitAt, projectOf, ticketOf, undoDoc } from '../src/project'
import { forEngine, fromYaml, toYaml } from '../src/store'
import { type TestEngine, startEngine } from './engine'

const TEXT = `kabelschau: 2
name: bench
styles: []
connectors:
  - {id: J1, pincount: 4, pos: [0, 0], exit: right}
  - {id: J2, pincount: 4, pos: [600, 0], exit: left}
  - {id: J3, pincount: 4, pos: [600, 300]}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 100}
splices: []
wires:
  - {id: W1, from: J1.1, to: J2.1, signal: 5V, color: RD, awg: 26}
  - {id: W2, from: J1.4, to: J2.4}
`
const TABLE = 'Pin;Signal;Farbe;Querschnitt [mm²];Ziel\r\n1;VBAT;rot;0,5;J2.1\r\n2;GND;sw;0,5;J2.2\r\n3;AUX;ge;0,14;J3.1\r\n9;X;;;J2.3\r\n'
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60000)
const read = (doc: ReturnType<typeof fromYaml>, text: string, choices: PinTableChoices = { connector: 'J1' }) => engine.call<PinTablePlan>(
  '__import__("kabelschau.pintable", fromlist=["pin_table"]).pin_table(a[0], a[1].encode("utf-8"), a[2])', JSON.parse(forEngine(doc)), text, choices)

it('makes what the engine read of a table one change of the design, and leaves the design it was given', () => {
  const doc = fromYaml(TEXT), { plan } = read(doc, TABLE)
  const next = takePinTable(doc, JSON.parse(JSON.stringify(plan.edits)))!           // plain data is all it needs
  expect(next.wires).toEqual([
    { id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VBAT', color: 'RD', mm2: 0.5 },
    { id: 'W2', from: 'J1.4', to: 'J2.4' },
    { id: 'W3', from: 'J1.2', to: 'J2.2', signal: 'GND', color: 'BK', mm2: 0.5 },
    { id: 'W4', from: 'J1.3', to: 'J3.1', signal: 'AUX', color: 'YE', mm2: 0.14 }])
  expect(next.topology.segments.map(s => [s.id, ...s.between, s.length_mm])).toEqual([['S1', 'J1', 'J2', 100], ['S2', 'J1', 'J3', null]])
  expect(plan.skipped.map(r => [r.line, r.code])).toEqual([[5, 'unknown-pin']])
  expect(toYaml(doc)).toBe(TEXT)
  const report = engine.report(next)
  expect(report.issues.filter(i => i.level === 'error')).toEqual([])
  expect(report.routes.W4).toEqual(['S2'])
})

it('is one step, taken back by one undo, and is refused when the harness changed meanwhile', () => {
  const doc = fromYaml(TEXT), p = projectOf([['a', doc]], 'a'), next = takePinTable(doc, read(doc, TABLE).plan.edits)!
  const done = commitAt(p, ticketOf(p), next)
  expect(done.hists.a.doc.wires).toHaveLength(4)
  expect(undoDoc(done).hists.a.doc).toBe(doc)
  expect(commitAt(done, ticketOf(p), next)).toBe(done)
})

it('gives a new wire no number a wire had before', () => {
  const doc = fromYaml(TEXT), p = commitAt(projectOf([['a', doc]], 'a'), ticketOf(projectOf([['a', doc]], 'a')), remove(doc, { kind: 'wire', id: 'W2' }))
  const now = p.hists.a.doc
  expect(now.last).toEqual({ W: 2 })
  expect(takePinTable(now, { add: [{ from: 'J1.2', to: 'J2.2' }], change: [], runs: [] })!.wires.map(w => w.id)).toEqual(['W1', 'W3'])
})

it('changes nothing if any part of it names what the design does not have', () => {
  const doc = fromYaml(TEXT), fine = { from: 'J1.2', to: 'J2.2' }
  expect(takePinTable(doc, { add: [fine], change: [{ wire: 'W9', set: { signal: 'A' }, drop: [] }], runs: [] })).toBeNull()
  expect(takePinTable(doc, { add: [fine, { from: 'J1.3', to: 'J9.1' }], change: [], runs: [] })).toBeNull()
  expect(takePinTable(doc, { add: [fine], change: [], runs: [['J1', 'J9']] })).toBeNull()
  expect(takePinTable(doc, { add: [fine], change: [], runs: [] })!.wires).toHaveLength(3)
})

it('reads a table the way a person corrects it', () => {
  const doc = fromYaml(TEXT), text = 'Pin,Note,Where\n2,GND,J2.2\n'
  const first = read(doc, text).plan
  expect(first.columns).toEqual({ pin: 0 })
  const columns = assign(assign(first.columns, 1, 'signal'), 2, 'to')
  expect(read(doc, text, { connector: 'J1', columns }).plan.edits.add).toEqual([{ from: 'J1.2', to: 'J2.2', signal: 'GND' }])
  expect(assign(columns, 0, 'signal')).toEqual({ signal: 0, to: 2 })       // one column for each, and one thing for each column
  expect(assign(columns, 2, '')).toEqual({ pin: 0, signal: 1 })
})

it('says what a row sets and what that was', () => {
  expect(setText({ set: { signal: 'VBAT', mm2: 0.5 }, was: { signal: '5V', awg: 26 } })).toBe('signal VBAT, was 5V; size 0.5 mm², was AWG 26')
})

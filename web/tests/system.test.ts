import { describe, expect, it } from 'vitest'
import { type Doc, type Report, normalize } from '../src/doc'
import { archiveFiles, forEngine, fromYaml, toYaml } from '../src/store'
import { type Pick, type SystemGraph, boxes, manufacturing, pickInto, placeBoxes, placesOf, readView } from '../src/system'

// The System view keeps one thing of its own, where it draws each box (`system_view`); connectivity
// comes from the engine (report.system). Picking items picks their wires, and their manufacturing rows.

const doc = (): Doc => normalize({
  kabelschau: 3, name: 'three boards',
  connectors: [{ id: 'fc-J1', pincount: 4, pos: [0, 0] }, { id: 'sensor-J1', pincount: 4, pos: [300, 0] },
               { id: 'sensor-2-J1', pincount: 4, pos: [300, 200] }, { id: 'X9', pincount: 2, pos: [600, 0] }],
  topology: { segments: [{ id: 'S1', between: ['fc-J1', 'sensor-J1'], length_mm: 100 }, { id: 'S2', between: ['fc-J1', 'sensor-2-J1'], length_mm: 50 },
                         { id: 'S3', between: ['sensor-J1', 'X9'], length_mm: 20 }] },
  wires: [{ id: 'W1', from: 'fc-J1.1', to: 'sensor-J1.1' }, { id: 'W2', from: 'fc-J1.1', to: 'sensor-2-J1.1' }, { id: 'W3', from: 'sensor-J1.2', to: 'X9.1' }],
  devices: [{ id: 'fc', interfaces: [{ id: 'fc-J1' }] }, { id: 'sensor', interfaces: [{ id: 'sensor-J1' }] }, { id: 'sensor-2', interfaces: [{ id: 'sensor-2-J1' }] }],
  bindings: [{ interface: 'fc-J1', connector: 'fc-J1' }, { interface: 'sensor-J1', connector: 'sensor-J1' }, { interface: 'sensor-2-J1', connector: 'sensor-2-J1' }],
})
const dev = (id: string, connector: string) => ({ id, name: id, board: '', instances: [id], connectors: [connector],
  interfaces: [{ id: connector, ref: 'J1', connector, pins: 4 }] })
const graph: SystemGraph = {
  devices: [dev('fc', 'fc-J1'), dev('sensor', 'sensor-J1'), dev('sensor-2', 'sensor-2-J1')],
  connectors: [{ id: 'fc-J1', device: 'fc', interface: 'fc-J1', network: null }, { id: 'sensor-J1', device: 'sensor', interface: 'sensor-J1', network: null },
               { id: 'sensor-2-J1', device: 'sensor-2', interface: 'sensor-2-J1', network: null }, { id: 'X9', device: null, interface: null, network: null }],
  nodes: [], edges: [], nets: [], issues: [], networks: [],
  tests: [{ net: 'A', from: 'fc-J1.1', to: 'sensor-J1.1', expect: 'continuity', wires: ['W1'] },
          { net: 'A', from: 'fc-J1.1', to: 'sensor-2-J1.1', expect: 'continuity', wires: ['W2'] },
          { net: 'B', from: 'sensor-J1.2', to: 'X9.1', expect: 'continuity', wires: ['W3'] }],
  links: [{ id: 'device:fc|device:sensor', between: [{ device: 'fc' }, { device: 'sensor' }], interfaces: [], connectors: [], nets: ['A'], wires: ['W1'] },
          { id: 'device:fc|device:sensor-2', between: [{ device: 'fc' }, { device: 'sensor-2' }], interfaces: [], connectors: [], nets: ['A'], wires: ['W2'] },
          { id: 'connector:X9|device:sensor', between: [{ connector: 'X9' }, { device: 'sensor' }], interfaces: [], connectors: [], nets: ['B'], wires: ['W3'] }],
}

describe('the System view', () => {
  it('lays the boxes out from the busiest one, and puts a box where the design says', () => {
    const laid = boxes(doc(), graph)
    expect(laid.map(b => [b.key, b.pos, b.saved])).toEqual([
      ['device:fc', [40, 40], false], ['device:sensor', [340, 40], false], ['device:sensor-2', [340, 130], false], ['connector:X9', [640, 40], false]])
    const placed = boxes({ ...doc(), system_view: { devices: { 'sensor-2': [10, 500] } } }, graph)
    expect(placed.find(b => b.id === 'sensor-2')).toMatchObject({ pos: [10, 500], saved: true })
  })

  it('a box moved keeps every other where it is drawn, and changes nothing but system_view', () => {
    const d = doc(), laid = boxes(d, graph)
    const moved = placeBoxes(d, placesOf(laid, 'connector:X9', [700.4, 12.6]))
    expect(moved.system_view).toEqual({ devices: { fc: [40, 40], sensor: [340, 40], 'sensor-2': [340, 130] }, connectors: { X9: [700, 13] } })
    const { system_view: _v, ...rest } = moved
    expect(rest).toEqual(d)
    expect(forEngine(moved)).toBe(forEngine(d))                             // the engine is not asked again
  })

  it('keeps system_view in a YAML file, in the archive, and across a load; drops what is not a point', () => {
    const moved = placeBoxes(doc(), placesOf(boxes(doc(), graph), 'device:fc', [1, 2]))
    const text = toYaml(moved)
    expect(text).toContain("system_view:\n  devices:\n    fc: [1, 2]\n    sensor: [340, 40]\n    sensor-2: [340, 130]\n  connectors:\n    X9: [640, 40]\n")
    expect(fromYaml(text).system_view).toEqual(moved.system_view)
    expect(archiveFiles([moved])[0].text).toBe(text)
    expect(normalize(JSON.parse(JSON.stringify(moved))).system_view).toEqual(moved.system_view)     // as autosave keeps it
    expect(readView({ devices: { a: [1, 2], b: [1], c: 'x', d: [1, NaN] }, connectors: [] , other: 1 })).toEqual({ devices: { a: [1, 2] } })
    expect(readView({ devices: {} })).toBeUndefined()
    expect(normalize({ system_view: 'nothing' }).extra).toBeUndefined()      // a known section, never kept as an unknown one
  })

  it('picks items, and with Ctrl adds or takes them out; the wires in harness order', () => {
    const items: Pick[] = [{ key: 'net:A', label: 'net A', wires: ['W2', 'W1'] }, { key: 'net:B', label: 'net B', wires: ['W3'] }]
    const order = ['W1', 'W2', 'W3']
    const a = pickInto(null, items[0], false, items, order)
    expect(a).toEqual({ keys: ['net:A'], label: 'net A', wires: ['W1', 'W2'] })
    const ab = pickInto(a, items[1], true, items, order)
    expect(ab).toEqual({ keys: ['net:A', 'net:B'], label: 'net A, net B', wires: ['W1', 'W2', 'W3'] })
    expect(pickInto(ab, items[0], true, items, order)).toEqual({ keys: ['net:B'], label: 'net B', wires: ['W3'] })
    expect(pickInto(ab, items[1], false, items, order)).toEqual({ keys: ['net:B'], label: 'net B', wires: ['W3'] })
    expect(pickInto(a, items[0], true, items, order)).toBeNull()
  })

  it('lists the terminations of the wires picked, and the tests that go through them', () => {
    const end = (wire: string, e: 'from' | 'to', at: string) => ({ wire, end: e, at, signal: '', color: '', terminal: '', seal: '', strip_mm: null, shared: '', awg: null, mm2: null, gauge: '' })
    const report = { ends: [end('W1', 'from', 'fc-J1.1'), end('W1', 'to', 'sensor-J1.1'), end('W2', 'from', 'fc-J1.1'), end('W3', 'from', 'sensor-J1.2')],
                     test_table: [], system: graph } as unknown as Report
    const rows = manufacturing(report, { keys: ['x'], label: 'x', wires: ['W2'] })
    expect(rows.ends.map(r => r.wire + r.end)).toEqual(['W2from'])
    expect(rows.tests.map(t => t.to)).toEqual(['sensor-2-J1.1'])
    expect(manufacturing(report, null).tests).toHaveLength(3)
  })
})

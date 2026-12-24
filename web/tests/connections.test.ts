// The list a system is made from, in the file and in the editor: kept as it was read, whatever is worked on beside it.
import { describe, expect, it } from 'vitest'
import { type Doc, normalize, patchWire, remove } from '../src/doc'
import { draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { setAside } from '../src/unread'
import { load } from '../src/yamlRead'

const ROWS = [
  { id: 'K01', from: 'fc.J1', to: 'sensor-A.J1', kind: 'twisted', awg: 28, length_mm: 350, od_mm: 0.95, made: { runs: ['S1'], ends: [{ connector: 'X1' }, { connector: 'X2' }], wires: [{ id: 'W1', from: '1', to: '1', nets: ['A', 'A'], awg: 28 }] } },
  { id: 'K02', from: 'fc.J2', to: 'receiver.J1', pins: '1-1, 2-2', unread: { gauge: '28' }, note: '=A1' },
]
const pins = [{ pin: '1', net: 'A' }, { pin: '2', net: 'B' }]
const system = (connections?: unknown) => ({
  kabelschau: 3, name: 'system', styles: [], connectors: [{ id: 'X1', pincount: 2, pos: [0, 0] }, { id: 'X2', pincount: 2, pos: [600, 0] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['X1', 'X2'], length_mm: 100 }] }, wires: [{ id: 'W1', from: 'X1.1', to: 'X2.1', awg: 28 }],
  ...(connections !== undefined && { connections }),
  devices: [{ id: 'fc', interfaces: [{ id: 'fc-J1', ref: 'J1', pins }, { id: 'fc-J9', ref: 'J9', pins }] }, { id: 'sensor-A', interfaces: [{ id: 'sensor-A-J1', ref: 'J1', pins }] }],
  bindings: [{ connector: 'X1', interface: 'fc-J1' }, { connector: 'X2', interface: 'sensor-A-J1' }],
})
const LISTED = { source: { file: 'cables.csv', columns: { id: 0 } }, boards: { 'sensor A': 'sensor-A' }, insulation: { '28 AWG': 0.95 }, rows: ROWS }
const design = (connections?: unknown): Doc => normalize(system(connections))
const section = (d: Doc) => (load(toYaml(d)) as Record<string, unknown>).connections

describe('a design with a list of connections', () => {
  it('has it in the file, in the draft and for the engine, as it was', () => {
    const d = design(LISTED)
    expect(setAside(d)).toEqual([])
    expect(section(d)).toEqual(LISTED)
    expect(section(fromYaml(toYaml(d)))).toEqual(LISTED)
    expect(section(fromDraft(draftOf(d)))).toEqual(LISTED)
    expect((JSON.parse(forEngine(d)) as Doc).connections).toEqual(LISTED)
    expect(section(patchWire(d, 'W1', { signal: 'A' }))).toEqual(LISTED)
  })
  it('is of the format it would be without it, and is written as before where there is none', () => {
    // the number of the format is in the first lines, which are the same here and there
    const with_ = toYaml(design(LISTED)), at = with_.indexOf('connections:\n'), rest = with_.slice(at).search(/\n(?=[a-z])/)
    expect(at).toBeGreaterThan(0)
    expect(with_.slice(0, at) + with_.slice(at + rest + 1)).toBe(toYaml(design()))
    expect(toYaml(design())).not.toContain('connections')
  })
  it('keeps an entry that cannot be read, and the rest of the list beside it', () => {
    const odd = { rows: [ROWS[0], 'K02', { id: 'K03', from: ['fc', 'J1'] }, { from: 'fc.J2' }], insulation: 'thin', later: { a: 1 } }
    const d = design(odd)
    expect(setAside(d).map(x => x.where)).toEqual(['connections.rows[1]', 'connections: insulation', 'K03: from'])
    expect(d.connections!.rows!.map(r => r.id)).toEqual(['K01', 'K03', undefined])
    expect(section(d)).toEqual(odd)
    expect(section(fromDraft(draftOf(d)))).toEqual(odd)
    const [first] = setAside(d)
    expect((section(first.without(d)) as typeof odd).rows).toEqual([ROWS[0], ...odd.rows.slice(2)])
  })
  it.each([[[]], ['none'], [{ rows: 'K01' }]])('%j in its place stays what it is', odd => {
    const d = design(odd)
    expect(setAside(d)).toHaveLength(1)
    expect(section(d)).toEqual(odd)
  })
  it('keeps the connectors of its boards when the cable that met them goes', () => {
    const left = (d: Doc) => remove(d, { kind: 'connector', id: 'X1' }).devices?.map(x => x.interfaces?.map(i => i.id))
    expect(left(design(LISTED))).toEqual([['fc-J1', 'fc-J9'], ['sensor-A-J1']])
    expect(left(design())).toEqual([['fc-J9'], ['sensor-A-J1']])
  })
})

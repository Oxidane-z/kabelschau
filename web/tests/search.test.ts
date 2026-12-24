// Finding something in a design by a text (model/search.ts): what comes first, what is found at all, and where it is.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { normalize } from '../src/model/normalize'
import type { Net } from '../src/model/report'
import { type Kind, byKind, namedIn, placeOfFound, search } from '../src/model/search'
import type { Doc } from '../src/model/types'
import { load } from '../src/yamlRead'

const net = (name: string, pins: string[], wires: string[], signals: string[] = [name]): Net => ({ name, pins, wires, signals, splices: [], loose: [], shields: [] })
const doc = normalize({
  kabelschau: 5, name: 'Search',
  styles: [{ id: 'gh4', model: 'JST GH 1.25 mm, 4 circuits', maker: 'JST', part: 'GHR-04V-S', pincount: 4, terminals: [{ part: 'SSHL-002T-P0.2', awg: [26, 30] }] }],
  connectors: [{ id: 'J1', label: 'Power in', style: 'gh4', pos: [0, 0] }, { id: 'J10', label: 'S-band antenna', style: 'gh4', pos: [400, 0] }, { id: 'J2', pincount: 4, pos: [0, 400] }, { id: 'XJ1', pincount: 1, pos: [400, 400] }],
  topology: { nodes: [{ id: 'B1', pos: [200, 0] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 120, covering: 'braid', covering_part: 'PET-6' }, { id: 'S2', between: ['B1', 'J10'] }, { id: 'S3', between: ['B1', 'J2'] }] },
  splices: [{ id: 'SP1', at: 'B1', label: 'ground star' }], loose_ends: [{ id: 'LE1', at: 'B1', goes_to: 'chassis stud' }],
  cables: [{ id: 'C1', type: 'LiYCY', part: '0034-302' }, { id: 'C2', type: 'spare' }],
  finished_cables: [{ id: 'FC1', ends: ['J1', 'J2'], part: 'PATCH-9' }],
  wires: [
    { id: 'W1', from: 'J1.1', to: 'J10.1', signal: '5V', cable: 'C1' }, { id: 'W2', from: 'J1.2', to: 'J10.2', signal: 'GND', cable: 'C1' }, { id: 'W3', from: 'J1.2', to: 'J2.2', signal: 'GND' },
    { id: 'W10', from: 'J1.3', to: 'J2.3', signal: 'GND_SENSE' }, { id: 'W4', from: 'J2.4', to: 'LE1' }],
  devices: [{ id: 'fc', name: 'Flight computer', interfaces: [{ id: 'fc-J7', ref: 'J7' }] }, { id: 'hub', name: 'Hub', interfaces: [] }],
  bindings: [{ interface: 'fc-J7', connector: 'J1' }],
  labels: [{ id: 'L1', text: 'PWR {wire}', where: 'W1.from' }, { id: 'L2', text: 'to the hub', where: 'S2' }],
  parts: [{ item: 'cable tie', part: 'T18R', maker: 'HellermannTyton' }],
} as unknown as Partial<Doc>)
const NETS = [net('5V', ['J1.1', 'J10.1'], ['W1']), net('GND', ['J1.2', 'J10.2', 'J2.2'], ['W2', 'W3']), net('net-3', ['J2.4'], ['W4', 'GONE'], [])]
const names = namedIn(doc, NETS)
const find = (text: string, ...kinds: Kind[]) => search(names, text, kinds.length ? kinds : undefined).map(h => `${h.found.kind} ${h.found.id}`)

it('a wire is found by the group it is twisted in, and that is said', () => {
  const twisted = normalize({ ...doc, wires: doc.wires.map(w => (['W1', 'W3'].includes(w.id) ? { ...w, twist: 'T1' } : w)) } as Partial<Doc>)
  expect(search(namedIn(twisted), 't1', ['wire']).map(h => [h.found.id, h.rank, h.by])).toEqual([['W1', 1, 'T1'], ['W3', 1, 'T1']])
  expect(search(names, 't1', ['wire'])).toEqual([])                                        // the control
})

describe('a search', () => {
  it('has the exact id first, then ids that start with it, then what has it as a word, then what has it inside', () => {
    expect(find('j1', 'connector')).toEqual(['connector J1', 'connector J10', 'connector XJ1'])
    expect(search(names, 'j1', ['connector']).map(h => h.rank)).toEqual([0, 2, 5])
    // a wire on J1 before one that is only on J10, which comes later in the design here
    const more = normalize({ ...doc, wires: [{ id: 'W0', from: 'J10.4', to: 'J2.1' }, ...doc.wires] } as Partial<Doc>)
    expect(search(namedIn(more), 'j1', ['wire']).map(h => h.found.id)).toEqual(['W1', 'W2', 'W3', 'W10', 'W0'])
  })
  it('has what has exactly that written on it before an id that starts with it', () => {
    const d = normalize({ ...doc, connectors: [{ id: 'POWER1', pincount: 1 }, { id: 'J5', label: 'Power', pincount: 1 }] } as unknown as Partial<Doc>)
    expect(search(namedIn(d), 'power', ['connector']).map(h => h.found.id)).toEqual(['J5', 'POWER1'])
  })
  it('puts the start of a word before the middle of one', () => {
    const d = normalize({ ...doc, connectors: [{ id: 'A', label: 'overcan', pincount: 1 }, { id: 'B', label: 'main canbus', pincount: 1 }, { id: 'C', label: 'main CAN', pincount: 1 }] } as unknown as Partial<Doc>)
    expect(search(namedIn(d), 'can', ['connector']).map(h => h.found.id)).toEqual(['C', 'B', 'A'])
  })
  it('knows every kind by its id and by what is written on it', () => {
    for (const [text, first] of [['s-band', 'connector J10'], ['w3', 'wire W3'], ['liycy', 'cable C1'], ['gnd_sense', 'signal GND_SENSE'], ['GND', 'net GND'], ['net-3', 'net net-3'], ['s2', 'segment S2'], ['braid', 'segment S1'],
      ['ground', 'splice SP1'], ['flight', 'board fc'], ['b1', 'node B1'], ['stud', 'loose LE1'], ['L2', 'label L2'], ['pwr', 'label L1'], ['fc1', 'finished-cable FC1'], ['T18R', 'part T18R'], ['patch', 'part PATCH-9']]) expect([text, find(text)[0]]).toEqual([text, first])
  })
  it('finds a connector by its model and by the part numbers of what goes with it, and says which', () => {
    for (const number of ['GHR-04V-S', 'SSHL-002T-P0.2']) {
      const hits = search(names, number, ['connector'])
      expect(hits.map(h => [h.found.id, h.by])).toEqual([['J1', number], ['J10', number]])
    }
    expect(search(names, 'gh 1.25', ['connector'])[0]).toEqual({ found: expect.objectContaining({ id: 'J1' }), rank: 3 })     // the model is in the line already
  })
  it('takes a part number with other dashes or none, and never an id so', () => {
    expect([find('GHR04VS', 'connector'), find('ghr 04v s', 'connector')]).toEqual([['connector J1', 'connector J10'], ['connector J1', 'connector J10']])
    expect(find('J.10', 'connector')).toEqual([])
  })
  it('takes several words in any order', () => {
    expect(find('jst power')).toEqual(['connector J1'])
    expect(find('power molex')).toEqual([])
  })
  it('finds nothing by nothing', () => expect([find(''), find('  '), find('no such thing'), search([], 'J1')]).toEqual([[], [], [], []]))
})

describe('a signal and its net', () => {
  it('are one, where they have the same wires', () => {
    expect(find('gnd', 'signal', 'net')).toEqual(['net GND', 'signal GND_SENSE'])
    const split = namedIn(doc, [net('GND', ['J1.2', 'J10.2'], ['W2']), net('GND#2', ['J2.2'], ['W3'], ['GND'])])
    expect(search(split, 'gnd', ['signal', 'net']).map(h => [h.found.kind, h.found.id])).toEqual([['signal', 'GND'], ['net', 'GND'], ['net', 'GND#2'], ['signal', 'GND_SENSE']])
  })
  it('are not taken from the report of another design', () => {
    const other = [net('OTHER', ['P9.1', 'P8.1'], ['X1']), net('net-9', ['J2.1', 'P8.1'], [], [])]
    expect(search(namedIn(doc, other), 'other')).toEqual([])
    expect(search(namedIn(doc, other), 'net-9').map(h => h.found.text)).toEqual(['J2.1'])
  })
  it('are found without the report as signals only', () => expect(search(namedIn(doc), '5v').map(h => h.found.kind)).toEqual(['signal', 'wire']))
})

it('puts the kind with the best hit first, and keeps the order in each', () => {
  expect(byKind(search(names, 'w1', ['connector', 'wire', 'label'])).map(g => [g.kind, g.hits.map(h => h.found.id)])).toEqual([['wire', ['W1', 'W10']], ['label', ['L1']]])
  expect(byKind(search(names, 's2')).map(g => g.kind)[0]).toBe('segment')
})

describe('where it is', () => {
  const at = (text: string, kind: Kind) => placeOfFound(doc, search(names, text, [kind])[0].found)
  it.each<[string, Kind, unknown]>([
    ['J1', 'connector', { kind: 'connector', id: 'J1' }], ['S1', 'segment', { kind: 'segment', id: 'S1' }], ['LE1', 'loose', { kind: 'loose', id: 'LE1' }], ['B1', 'node', { kind: 'node', id: 'B1' }],
    ['C1', 'cable', { wires: ['W1', 'W2'] }], ['C2', 'cable', null], ['GND_SENSE', 'signal', { kind: 'wire', id: 'W10' }], ['GND', 'net', { wires: ['W2', 'W3'] }],
    ['net-3', 'net', { kind: 'wire', id: 'W4' }],                                  // without the wire that is gone since
    ['FC1', 'finished-cable', { wires: ['W3', 'W10'] }], ['fc', 'board', { wires: ['W1', 'W2', 'W3', 'W10'] }], ['hub', 'board', null],
    ['L1', 'label', { kind: 'wire', id: 'W1' }], ['L2', 'label', { kind: 'segment', id: 'S2' }], ['T18R', 'part', null],
  ])('%s, a %s', (text, kind, place) => expect(at(text, kind)).toEqual(place))
  it('is a pin, for a net without a wire', () => expect(placeOfFound(doc, namedIn(doc, [net('net-9', ['J2.1', 'XJ1.1'], [])]).find(n => n.found.id === 'net-9')!.found)).toEqual({ kind: 'pin', id: 'J2.1' }))
})

// The largest example: 99 connectors and 241 wires. A key press has 16 ms until the next picture.
describe('MOVE-IIIa', () => {
  const move = normalize(load(readFileSync(fileURLToPath(new URL('../../examples/move-iiia/harness.yaml', import.meta.url)), 'utf-8')) as Partial<Doc>)
  const nets = Array.from({ length: 221 }, (_, i) => net(`net-${i + 1}`, [move.wires[i].from, move.wires[i].to], [move.wires[i].id], []))
  const median = (f: () => unknown) => { const t = Array.from({ length: 31 }, () => { const from = performance.now(); f(); return performance.now() - from }).sort((a, b) => a - b); return t[15] }
  it('is looked through between two pictures, at each letter', () => {
    const all = namedIn(move, nets), listed = median(() => namedIn(move, nets))
    const each = ['s', 's-', 's-b', 's-band', 'k', 'k0', 'k03-1', '1', '.', 'zzzz', 'gnd ret', '503763'].map(text => [text, search(all, text).length, median(() => search(all, text))] as const)
    console.log(`MOVE-IIIa: ${all.length} names listed in ${listed.toFixed(2)} ms; ${each.map(([t, n, ms]) => `"${t}" ${n} in ${ms.toFixed(2)} ms`).join(', ')}`)
    expect(all.length).toBeGreaterThan(600)
    expect(Math.max(...each.map(x => x[2]))).toBeLessThan(16)
  })
})

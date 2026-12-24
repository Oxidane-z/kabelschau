import { describe, expect, it } from 'vitest'
import { addLoad } from '../src/calc'
import { nextId } from '../src/ids'
import { addConnector, addLabel, addSegment, addSplice, addWire, labelWireEnds, normalize, patchSegment, remove, setPair, type Doc } from '../src/doc'
import { commitDoc, projectOf, undoDoc, type Project } from '../src/project'
import { draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'

/** J1 and J2 joined by S1 (120 mm), and by S2 and S3 over B1; W1 is told to take S1. */
const looped = (): Doc => normalize({
  kabelschau: 2, name: 'loop',
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [400, 0] }],
  topology: { nodes: [{ id: 'B1', pos: [200, 200] }],
    segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 120 }, { id: 'S2', between: ['J1', 'B1'], length_mm: 100 }, { id: 'S3', between: ['B1', 'J2'], length_mm: 100 }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', via: ['S1'] }, { id: 'W2', from: 'J1.2', to: 'J2.2' }],
})
const open = (d: Doc): Project => projectOf([['h', d]])
const doc = (p: Project): Doc => p.hists.h.doc

describe('an id that is still named, or was used, is not given again', () => {
  it('a segment drawn after S1 was deleted is not S1: the wire told to go via S1 does not take it', () => {
    const gone = remove(looped(), { kind: 'segment', id: 'S1' })
    expect(gone.wires[0].via).toEqual(['S1'])                     // kept, for the checks to report (bad-via)
    const [d, id] = addSegment(gone, 'J1', 'J2')
    expect(id).toBe('S4')
    expect(d.wires[0].via).toEqual(['S1'])
  })

  it('nor is it the number of anything deleted before, named or not, after a reload too; undone, it is free again', () => {
    let p = open(looped())
    p = commitDoc(p, remove(doc(p), { kind: 'segment', id: 'S3' }))      // nothing names S3
    p = commitDoc(p, remove(doc(p), { kind: 'wire', id: 'W2' }))
    const back = fromDraft(draftOf(doc(p)))
    for (const d of [doc(p), back]) {
      expect(addSegment(d, 'J1', 'J2')[1]).toBe('S4')
      expect(addWire(d, 'J1.2', 'J2.2')[1]).toBe('W3')
    }
    // what is remembered is the editor's own: no file has it, and the engine is not told
    expect(toYaml(back)).not.toContain('last')
    expect(forEngine(back)).not.toContain('last')
    expect(addWire(doc(undoDoc(p)), 'J1.2', 'J2.2')[1]).toBe('W3')
    expect(addWire(looped(), 'J1.2', 'J2.2')[1]).toBe('W3')       // control: the next number
  })

  it.each<[string, Partial<Record<string, unknown>>, (d: Doc) => string, string]>([
    ['a connector', { bindings: [{ interface: 'fc/J7', connector: 'J7' }] }, d => addConnector(d, [0, 0], { pincount: 2 })[1], 'J8'],
    ['a connector', { mates: [{ from: 'J1', to: 'J9' }] }, d => addConnector(d, [0, 0], { pincount: 2 })[1], 'J10'],
    ['a connector', { wires: [{ id: 'W1', from: 'J1.1', to: 'J5.1' }] }, d => addConnector(d, [0, 0], { pincount: 2 })[1], 'J6'],
    ['a connector', { system_view: { connectors: { J4: [0, 0] } } }, d => addConnector(d, [0, 0], { pincount: 2 })[1], 'J5'],
    ['a segment', { labels: [{ id: 'L1', text: 'x', where: 'S8' }] }, d => addSegment(d, 'J1', 'J2')[1], 'S9'],
    ['a wire', { labels: [{ id: 'L1', text: 'x', where: 'W6.from' }] }, d => addWire(d, 'J1.2', 'J2.2')[1], 'W7'],
    ['a wire', { confirmations: [{ rule: 'net-mismatch', wires: ['W4'], fingerprint: 'x', by: 'a', why: 'b' }] }, d => addWire(d, 'J1.2', 'J2.2')[1], 'W5'],
    ['a splice', { wires: [{ id: 'W1', from: 'J1.1', to: 'SP3' }] }, d => addSplice(d, 'J1')[1], 'SP4'],
    ['a splice', { cables: [{ id: 'C1', shield_ends: [{ to: 'SP2' }] }] }, d => addSplice(d, 'J1')[1], 'SP3'],
    ['a cable', { wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', cable: 'C5' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }] },
      d => nextId(d, 'C'), 'C6'],
    ['a twist', { wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', twist: 'T5' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }] },
      d => String(setPair(d, 'W1', 'W2').wires[0].twist), 'T6'],
    ['a connector', { loads: [{ id: 'LD1', supply: ['J1.1', 'J6.1'], return: ['J6.2', 'J1.2'] }] }, d => addConnector(d, [0, 0], { pincount: 2 })[1], 'J7'],
    ['a load', { loads: [{ id: 'LD3', supply: ['J1.1', 'J2.1'] }] }, d => addLoad(d, { amps: 1 })[1], 'LD4'],
  ])('%s does not take the number %o names', (_what, more, add, id) => {
    expect(add(normalize({ ...looped(), wires: [], ...more }))).toBe(id)
  })

  it('nor the number of a load or a loose end that is gone, and what was on a deleted connector goes with it', () => {
    let p = open(normalize({ ...looped(), loose_ends: [{ id: 'LE1', at: 'J2' }], wires: [{ id: 'W1', from: 'J1.1', to: 'LE1' }],
      loads: [{ id: 'LD1', supply: ['J1.1', 'LE1'], return: ['LE1', 'J1.1'] }, { id: 'LD2', supply: ['X9.1', 'J2.1'], return: [] }] }))
    p = commitDoc(p, remove(doc(p), { kind: 'wire', id: 'W1' }))
    expect([doc(p).loose_ends, doc(p).loads?.map(l => l.id)]).toEqual([undefined, ['LD2']])
    expect(remove(doc(p), { kind: 'connector', id: 'J1' }).loads?.map(l => l.id)).toEqual(['LD2'])    // X9 was never there: for the checks to say
    expect(remove(doc(p), { kind: 'connector', id: 'J2' }).loads).toBeUndefined()
    p = commitDoc(p, { ...doc(p), loads: undefined })
    expect(addLoad(fromDraft(draftOf(doc(p))), { amps: 1 })[1]).toBe('LD3')
  })

  it('labels put on every wire end get the numbers that follow', () => {
    const [d, n] = labelWireEnds(addLabel(looped(), 'S1')[0])
    expect([n, d.labels?.map(l => l.id)]).toEqual([4, ['L1', 'L2', 'L3', 'L4', 'L5']])
  })
})

describe('what a deletion takes with it, in the same step', () => {
  const full = (): Doc => normalize({ ...looped(),
    splices: [{ id: 'SP1', at: 'J2' }],
    cables: [{ id: 'C1', type: 'shielded', shield: true }, { id: 'C2', type: 'spare, no wire yet' }],
    wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', cable: 'C1' }, { id: 'W2', from: 'J1.2', to: 'J2.2', cable: 'C1' }, { id: 'W3', from: 'J3.1', to: 'J1.1' }],
    connectors: [...looped().connectors, { id: 'J3', pincount: 2, pos: [0, 400] }],
    labels: [{ id: 'L1', text: 'a', where: 'W1.from' }, { id: 'L2', text: 'b', where: 'S1' }, { id: 'L3', text: 'never there', where: 'S77' }],
    mates: [{ from: 'J2', to: 'J3' }, { from: 'J1', to: 'J88' }],
    devices: [{ id: 'fc', interfaces: [{ id: 'fc/J1', pins: [] }] }],
    bindings: [{ interface: 'fc/J1', connector: 'J2' }, { interface: 'x/J1', connector: 'J99' }],
    system_view: { devices: { fc: [1, 2] }, connectors: { J2: [3, 4], J3: [5, 6] } },
    confirmations: [{ rule: 'net-mismatch', wires: ['W1'], fingerprint: 'x', by: 'a', why: 'b' }],
  })

  it('a connector: its wires, their cable and labels, its runs, splices, binding, board connector, mates and places; one undo brings all back', () => {
    const p = commitDoc(open(full()), remove(full(), { kind: 'connector', id: 'J2' })), d = doc(p)
    expect(d.wires.map(w => w.id)).toEqual(['W3'])
    expect(d.cables?.map(c => c.id)).toEqual(['C2'])
    expect(d.splices).toEqual([])
    expect(d.topology.segments.map(s => s.id)).toEqual(['S2'])
    expect(d.devices).toBeUndefined()
    expect(d.system_view).toEqual({ connectors: { J3: [5, 6] } })
    expect(d.confirmations).toHaveLength(1)                        // the checks report it as void
    expect(doc(undoDoc(p))).toEqual(full())
  })

  it('what named nothing before is left for the checks to report, whatever else is deleted', () => {
    for (const sel of [{ kind: 'connector', id: 'J2' }, { kind: 'wire', id: 'W1' }, { kind: 'segment', id: 'S1' }] as const) {
      const d = remove(full(), sel)
      expect(d.labels?.map(l => l.id)).toContain('L3')
      expect(d.mates).toContainEqual({ from: 'J1', to: 'J88' })
      expect(d.bindings).toContainEqual({ interface: 'x/J1', connector: 'J99' })
    }
  })

  it('a wire: its cable only with the last of its wires', () => {
    const one = remove(full(), { kind: 'wire', id: 'W1' })
    expect(one.cables?.map(c => c.id)).toEqual(['C1', 'C2'])
    expect(remove(one, { kind: 'wire', id: 'W2' }).cables?.map(c => c.id)).toEqual(['C2'])
  })
})

describe('undo', () => {
  it('has no step for a change that changes nothing', () => {
    const p = open(looped())
    expect(commitDoc(p, patchSegment(looped(), 'S1', { length_mm: 120 }))).toBe(p)
    expect(commitDoc(p, { ...looped(), allowance: undefined, meta: undefined })).toBe(p)
    expect(commitDoc(p, fromYaml(toYaml(looped())))).toBe(p)
    // control: one that does has one
    expect(commitDoc(p, patchSegment(looped(), 'S1', { length_mm: 121 })).hists.h.past).toHaveLength(1)
  })
})

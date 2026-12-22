import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { type Doc, type Mapping, type Wire, REVERSED, STRAIGHT, addConnector, addSplice, addWire, emptyDoc, mapPins, mappingOf,
         mappingsFor, normalize, patchSplice, remapPins, rewire, shieldEnds } from '../src/doc'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { fromYaml } from '../src/store'

// Wiring one connector to another again (Wire to another connector, in the inspector). Changing
// only the pins at the far end moves those ends and nothing else; anything more is worked out in
// full first, so that it can be shown before it is made.

const fixture = (name: string): Doc =>
  fromYaml(readFileSync(new URL(`../../tests/fixtures/editor/${name}`, import.meta.url), 'utf8'))
const wire = (d: Doc, id: string): Wire => d.wires.find(w => w.id === id)!
const without = (w: Wire, end: 'from' | 'to') => { const { [end]: _, ...rest } = w; return rest }

describe('rewiring A to B 1 to N, the wires recorded either way', () => {
  for (const [file, atB] of [['rewire-forward.yaml', 'to'], ['rewire-reversed.yaml', 'from']] as const) {
    it(`${file}: only the ends at B move; A to C, its joint, cables and labels stay as they were`, () => {
      const before = fixture(file)
      const [after] = mapPins(before, 'A', 'B', REVERSED)
      expect([wire(after, 'W1')?.[atB], wire(after, 'W2')?.[atB]]).toEqual(['B.2', 'B.1'])
      // id, size, cable, core, route, extra length, both terminals, signal and colour: as they were,
      // and each end keeps its own terminal and label however the wire was recorded
      for (const id of ['W1', 'W2']) expect(without(wire(after, id), atB)).toEqual(without(wire(before, id), atB))
      expect(after.wires.map(w => w.id)).toEqual(before.wires.map(w => w.id))
      for (const id of ['W3', 'W4', 'W5']) expect(wire(after, id)).toEqual(wire(before, id))
      expect(after.splices).toEqual(before.splices)
      expect(after.cables).toEqual(before.cables)
      expect(after.labels).toEqual(before.labels)
      expect({ ...after, wires: [] }).toEqual({ ...before, wires: [] })
      expect(mappingOf(after, 'A', 'B')).toBe('reversed')
    })

    it(`${file}: it is a change of pins only, said end by end, and one undo takes it back`, () => {
      const before = fixture(file)
      const plan = rewire(before, 'A', 'B', REVERSED)
      expect(plan.kind).toBe('remap')
      expect(plan.moved).toEqual([{ wire: 'W1', end: atB, was: 'B.1', now: 'B.2' }, { wire: 'W2', end: atB, was: 'B.2', now: 'B.1' }])
      expect([plan.added, plan.removed, plan.changed, plan.doubts]).toEqual([[], [], [], []])
      expect(plan.gone).toEqual({ splices: [], cables: [], labels: [] })
      expect(remapPins(before, 'A', 'B', REVERSED)!.doc).toEqual(plan.doc)
      // back the other way is a change of pins again, to the design as it was
      expect(rewire(plan.doc, 'A', 'B', STRAIGHT).doc).toEqual(before)
      const p = commitDoc(projectOf([['h', before]]), plan.doc)
      expect(undoDoc(p).hists.h.doc).toBe(before)
    })
  }
})

/** Two four-pin connectors of a finished cable whose two pairs are shielded: shield pins 1 and 4. */
function shieldedPairs(): [Doc, string, string] {
  const cab = { id: 'tw', pincount: 4, prebuilt: true, pairs: [[2, 3]], shield_pins: [1, 4],
    wirings: [{ name: 'through', to: [1, 2, 3, 4] }, { name: 'crossed', to: [1, 3, 2, 4] }] }
  let d: Doc = { ...emptyDoc(), styles: [cab] }
  d = addConnector(d, [0, 0], { style: 'tw' })[0]
  d = addConnector(d, [300, 0], { style: 'tw' })[0]
  d = addConnector(d, [300, 300], { pincount: 2 })[0]
  return [d, d.connectors[0].id, d.connectors[1].id]
}

describe('making the wiring again', () => {
  it('previews what is added, taken away and changed, and keeps the wires it can', () => {
    let d = emptyDoc()
    d = addConnector(d, [0, 0], { pincount: 3 })[0]
    d = addConnector(d, [300, 0], { pincount: 3 })[0]
    ;[d] = addWire(d, 'J1.1', 'J2.1')
    ;[d] = addWire(d, 'J1.1', 'J2.2')                  // a second wire on J1.1: which one stays is not certain
    d = { ...d, wires: d.wires.map(w => ({ ...w, signal: w.id === 'W1' ? 'CAN_H' : 'X', mm2: 0.35 })),
          labels: [{ id: 'L1', text: '{wire}', where: 'W2.to' }], cables: [{ id: 'K', type: 'spare' }] }
    d = { ...d, wires: d.wires.map(w => (w.id === 'W2' ? { ...w, cable: 'K' } : w)) }
    const plan = rewire(d, 'J1', 'J2', REVERSED)
    expect(plan.kind).toBe('regenerate')
    expect(remapPins(d, 'J1', 'J2', REVERSED)).toBeNull()
    expect(plan.moved).toEqual([{ wire: 'W1', end: 'to', was: 'J2.1', now: 'J2.3' }])
    expect(plan.removed.map(w => w.id)).toEqual(['W2'])
    expect(plan.added.map(w => [w.from, w.to])).toEqual([['J1.2', 'J2.2'], ['J1.3', 'J2.1']])
    expect(plan.gone).toEqual({ splices: [], cables: ['K'], labels: ['L1'] })
    expect(plan.doubts).toEqual(['J1.1 has 2 wires to J2: W1 stays and W2 is taken away.'])
    expect(wire(plan.doc, 'W1')).toEqual({ ...wire(d, 'W1'), to: 'J2.3' })
    expect(plan.doc.labels).toBeUndefined()
    expect(plan.doc.cables).toEqual([])
    expect(mappingOf(plan.doc, 'J1', 'J2')).toBe('reversed')
  })

  it('a finished cable of shielded pairs: the pairs move, and its own shield joints stay as they are', () => {
    const [d0, a, b] = shieldedPairs(), modes = mappingsFor(d0, a, b)
    const d = rewire(d0, a, b, modes[0]).doc
    expect([d.wires.length, d.cables!.length, d.splices.length]).toEqual([2 + 2 * 2 + 1, 1, 2])
    const plan = rewire(d, a, b, modes[1])
    expect(plan.kind).toBe('remap')
    expect(plan.moved.map(m => m.now)).toEqual([`${b}.3`, `${b}.2`])
    expect(plan.doc.splices).toEqual(d.splices)
    expect(plan.doc.cables).toEqual(d.cables)
    expect(plan.doc.wires.filter(w => !w.from.startsWith(a + '.') || !w.to.startsWith(b + '.'))).toEqual(
      d.wires.filter(w => !w.from.startsWith(a + '.') || !w.to.startsWith(b + '.')))
    expect(mappingOf(plan.doc, a, b)).toBe('made1')
  })

  it('a shield joint something else also uses is kept, and said so, not taken away', () => {
    const [d0, a, b] = shieldedPairs(), modes = mappingsFor(d0, a, b)
    let d = rewire(d0, a, b, modes[0]).doc
    const joint = d.splices.find(s => s.at === a)!.id
    ;[d] = addWire(d, joint, 'J3.1')                                 // the joint also carries a drain wire to J3
    // pairs recorded by hand, without their cable: making them again puts them in one
    d = { ...d, wires: d.wires.map(w => (w.cable ? { ...w, cable: undefined } : w)), cables: [] }
    const plan = rewire(d, a, b, modes[1])
    expect(plan.kind).toBe('regenerate')
    expect(plan.removed).toEqual([])
    expect(plan.gone.splices).toEqual([])
    expect(plan.doc.splices).toEqual(d.splices)
    expect(plan.doc.wires.find(w => w.to === 'J3.1')).toEqual(d.wires.find(w => w.to === 'J3.1'))
    expect(plan.changed).toEqual([{ wire: 'W1', field: 'cable', was: undefined, now: 'C1' }, { wire: 'W2', field: 'cable', was: undefined, now: 'C1' }])
    expect(plan.doubts).toEqual([`The shield joints ${joint} at ${a} and SP2 at ${b} are also used by W8: they are kept as they are.`])
  })

  it('a shield joint at A that belongs to A to C is never taken by rewiring A to B', () => {
    const [d0, a, b] = shieldedPairs()
    let d = patchSplice(addSplice(d0, a)[0], 'SP1', { shield: true, label: 'shield' })
    ;[d] = addWire(d, `${a}.1`, 'SP1')
    ;[d] = addWire(d, 'SP1', 'J3.2')
    const mode: Mapping = mappingsFor(d, a, b)[0]
    const plan = rewire(d, a, b, mode)
    expect(plan.doc.splices.find(s => s.id === 'SP1')).toEqual(d.splices[0])
    expect(plan.doc.wires.slice(0, 2)).toEqual(d.wires)
    expect(plan.doubts).toContain(`${a}.1 also has W1: the wires there would share a terminal.`)
  })

  it('wires nothing ran on are simply added, as before', () => {
    let d = emptyDoc()
    d = addConnector(d, [0, 0], { pincount: 2 })[0]
    d = addConnector(d, [300, 0], { pincount: 2 })[0]
    const plan = rewire(d, 'J1', 'J2', STRAIGHT)
    expect([plan.kind, plan.added.length, plan.removed.length, plan.moved.length]).toEqual(['add', 2, 0, 0])
    expect(mapPins(d, 'J1', 'J2', STRAIGHT)[0]).toEqual(plan.doc)
  })
})

/** B, three numbered pins, wired to K, a plug whose model names its pins T, R, S, through shielded
 *  cable C1; its shield is terminated at K on pin 1, written `K.1` (that is T), beside wire W1. */
const shieldAtK = (more: Partial<Doc> = {}): Doc => normalize({
  kabelschau: 4, name: 'shield',
  styles: [{ id: 'trs', model: '3.5 mm plug', pins: ['T', 'R', 'S'] }, { id: 'h3', pincount: 3 }],
  connectors: [{ id: 'B', style: 'h3', pos: [0, 0] }, { id: 'K', style: 'trs', pos: [400, 0] }, { id: 'X', pincount: 1, pos: [400, 200] }],
  topology: { segments: [{ id: 'S1', between: ['B', 'K'], length_mm: 200 }] },
  cables: [{ id: 'C1', shield: true, shield_ends: [{ to: 'K.1' }] }],
  wires: [{ id: 'W1', from: 'B.1', to: 'K.T', cable: 'C1' }, { id: 'W2', from: 'B.2', to: 'K.R', cable: 'C1' },
          { id: 'W3', from: 'B.3', to: 'K.S', cable: 'C1' }],
  ...more,
})

describe('a shield end terminated on a pin at B whose wire moves', () => {
  it('a change of pins moves it with the wire, found by its cavity however it is written', () => {
    const d = shieldAtK()
    const plan = remapPins(d, 'B', 'K', REVERSED)!
    expect(plan.kind).toBe('remap')
    expect(plan.moved.find(m => m.wire === 'W1')).toEqual({ wire: 'W1', end: 'to', was: 'K.T', now: 'K.S' })
    expect(plan.shields).toEqual([{ shield: 'C1.s', was: 'K.1', now: 'K.S' }])
    expect(plan.doc.cables![0].shield_ends).toEqual([{ to: 'K.S' }])
    expect([...shieldEnds(plan.doc)]).toEqual([['K.S', ['C1.s']]])
    expect(plan.doubts).toEqual([])                        // it was beside W1 before and is beside it after
    expect(plan.doc.kabelschau).toBe(4)
    // control: the same change of pins on the cable alone leaves nothing behind on K.T
    expect(shieldEnds(plan.doc).get('K.T')).toBeUndefined()
    // and one undo takes the end back with the wires
    const p = undoDoc(commitDoc(projectOf([['h', d]]), plan.doc))
    expect(p.hists.h.doc.cables![0].shield_ends).toEqual([{ to: 'K.1' }])
  })

  it('wiring made again moves it with the wire that stays, and lists it', () => {
    const d = shieldAtK({ wires: [{ id: 'W1', from: 'B.1', to: 'K.T', cable: 'C1' }, { id: 'W2', from: 'B.2', to: 'K.R', cable: 'C1' }] })
    expect(remapPins(d, 'B', 'K', REVERSED)).toBeNull()   // B.3 has no wire: one is added
    const plan = rewire(d, 'B', 'K', REVERSED)
    expect(plan.kind).toBe('regenerate')
    expect(plan.added.map(w => [w.from, w.to])).toEqual([['B.3', 'K.T']])
    expect(plan.shields).toEqual([{ shield: 'C1.s', was: 'K.1', now: 'K.S' }])
    expect(plan.doc.cables![0].shield_ends).toEqual([{ to: 'K.S' }])
  })

  it('stays, and says so, when a wire that does not move is on its pin too', () => {
    const d = shieldAtK()
    const held = { ...d, wires: [...d.wires, { id: 'W4', from: 'X.1', to: 'K.T' }] }
    const plan = rewire(held, 'B', 'K', REVERSED)
    expect(plan.shields).toEqual([])
    expect(plan.doc.cables![0].shield_ends).toEqual([{ to: 'K.1' }])
    expect(plan.doubts).toContain('C1.s is terminated on K.T and stays there: W4 stays on it too.')
  })
})

import { describe, expect, it } from 'vitest'
import { type Doc, type EndRow, REVERSED, STRAIGHT, normalize, patchLoose, remove, removeMany, rewire } from '../src/doc'
import { detachEnd, joinEnd, looseEnd, loosePos, looseWire, placeOf, terminalCell } from '../src/loose'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { setShieldEnd, shieldEndsOf } from '../src/shields'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'

// Wire ends that go to no pin (`loose_ends`), as the editor keeps, makes and takes them away. What the
// engine makes of them is in tests/test_loose_ends.py.

const TEXT = `kabelschau: 2
connectors:
  - {id: J1, pincount: 3, pos: [0, 0]}
  - {id: J2, pincount: 3, pos: [600, 0]}
topology:
  nodes:
    - {id: B1, pos: [300, 200]}
  segments:
    - {id: S1, between: [J1, B1], length_mm: 200}
    - {id: S2, between: [J1, J2], length_mm: 500}
splices: []
loose_ends:
  - {id: LE1, at: B1, finish: tinned, strip_mm: 5, x_note: kept}
  - {id: LE9, at: B1}
wires:
  - {id: W1, from: J1.1, to: LE1, color: RD}
  - {id: W2, from: J1.2, to: J2.1}
  - {id: W3, from: J1.3, to: J2.2, to_terminal: T-1}
`
const read = () => fromYaml(TEXT)
const wire = (d: Doc, id: string) => d.wires.find(w => w.id === id)!

describe('a loose end is kept', () => {
  it('by file, draft, archive and undo alike, with the fields this editor does not know', () => {
    const d = read()
    expect(d.loose_ends).toEqual([{ id: 'LE1', at: 'B1', finish: 'tinned', strip_mm: 5, x_note: 'kept' }, { id: 'LE9', at: 'B1' }])
    const text = toYaml(d)
    expect(text).toContain('loose_ends:\n  - {id: LE1, at: B1, finish: tinned, strip_mm: 5, x_note: kept}\n  - {id: LE9, at: B1}\n')
    expect(fromYaml(text)).toEqual(d)
    expect(toYaml(fromYaml(text))).toBe(text)
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(archiveFiles([d])[0].text).toBe(text)
    expect(JSON.parse(forEngine(d)).loose_ends).toEqual(d.loose_ends)
    const p = undoDoc(commitDoc(projectOf([['h', d]]), remove(d, { kind: 'loose', id: 'LE1' })))
    expect(p.hists.h.doc).toEqual(d)
  })

  it('a design with none says nothing of them', () => {
    const d = normalize({ connectors: [{ id: 'J1', pincount: 1 }] })
    expect('loose_ends' in d).toBe(false)
    expect(toYaml(d)).not.toContain('loose_ends')
  })

  it('when connectors are wired again, whichever way', () => {
    for (const mode of [STRAIGHT, REVERSED]) {
      const plan = rewire(read(), 'J1', 'J2', mode)
      expect(plan.doc.loose_ends).toEqual(read().loose_ends)
      expect(wire(plan.doc, 'W1')).toEqual(wire(read(), 'W1'))
      expect(plan.removed).not.toContain('W1')
    }
  })
})

describe('a loose end is made', () => {
  it('where a wire is let go over open canvas: a branch point there, with a run of no length yet', () => {
    const [d, made] = looseWire(read(), 'J2.3', [700.4, 300.6])
    expect(made).toEqual({ wire: 'W4', loose: 'LE10', run: true })
    expect(wire(d, 'W4')).toMatchObject({ from: 'J2.3', to: 'LE10' })
    expect(looseEnd(d, 'LE10')).toEqual({ id: 'LE10', at: 'B2' })              // nothing is said of its finish
    expect(d.topology.nodes[1]).toEqual({ id: 'B2', pos: [700, 301] })
    expect(d.topology.segments[2]).toEqual({ id: 'S3', between: ['J2', 'B2'], length_mm: null })
  })

  it('at a branch point: with no run added to one that has some', () => {
    const [d, made] = looseWire(read(), 'J2.3', 'B1')
    expect(made.run).toBe(false)
    expect(looseEnd(d, made.loose)!.at).toBe('B1')
    expect(d.topology).toEqual(read().topology)
    // control: one nothing runs to is joined to where the wire comes from
    const bare: Doc = { ...read(), topology: { ...read().topology, nodes: [...read().topology.nodes, { id: 'B2', pos: [0, 400] }] } }
    expect(looseWire(bare, 'J2.3', 'B2')[0].topology.segments[2].between).toEqual(['J2', 'B2'])
  })

  it('by detaching an end: it stays where it was, so the run does, and loses the terminal named there', () => {
    const [d, id] = detachEnd(read(), 'W3', 'to')!
    expect(id).toBe('LE10')                                                           // LE9 is there: above every one
    expect(wire(d, 'W3')).toEqual({ id: 'W3', from: 'J1.3', to: 'LE10' })
    expect(placeOf(d, 'LE10')).toBe('J2')
    expect(d.topology).toEqual(read().topology)
    expect(wire(detachEnd(read(), 'W3', 'from')![0], 'W3').to_terminal).toBe('T-1')      // control: the other end's stays
    expect(detachEnd(read(), 'W1', 'to')).toBeNull()                                     // loose already
  })
})

describe('a loose end goes', () => {
  it('when its wire is taken to a pin, which keeps everything else the wire carries', () => {
    const [d, id] = joinEnd(read(), 'LE1', 'J2.3')!
    expect(id).toBe('W1')
    expect(wire(d, 'W1')).toEqual({ id: 'W1', from: 'J1.1', to: 'J2.3', color: 'RD' })
    expect(d.loose_ends!.map(e => e.id)).toEqual(['LE9'])
    expect(d.topology).toEqual(read().topology)
    expect(joinEnd(read(), 'LE1', 'J1.1')).toBeNull()                       // its own other end
    // a connector nothing runs to is joined to where the loose end was
    const more: Doc = { ...read(), connectors: [...read().connectors, { id: 'J3', pincount: 1 }] }
    expect(joinEnd(more, 'LE1', 'J3.1')![0].topology.segments[2].between).toEqual(['B1', 'J3'])
  })

  it('with its wire, whichever of the two is deleted; another, with no wire yet, stays', () => {
    for (const sel of [{ kind: 'wire', id: 'W1' }, { kind: 'loose', id: 'LE1' }, { kind: 'pin', id: 'J1.1' }] as const) {
      const d = remove(read(), sel)
      expect(d.wires.map(w => w.id)).toEqual(['W2', 'W3'])
      expect(d.loose_ends!.map(e => e.id)).toEqual(['LE9'])
    }
    expect(remove(read(), { kind: 'wire', id: 'W2' }).loose_ends).toEqual(read().loose_ends)         // control
  })

  it('with the branch point it hangs at, and its wire', () => {
    const d = removeMany(read(), ['B1'])
    expect('loose_ends' in d).toBe(false)
    expect(d.wires.map(w => w.id)).toEqual(['W2', 'W3'])
  })
})

it('a load at a loose end goes with it: to the pin its wire is joined to, or away with the wire', () => {
  const loads = [{ id: 'LD1', supply: ['LE1', 'J1.1'], return: ['J1.2', 'J2.1'], amps: 1 }, { id: 'LD2', supply: ['J1.2', 'J2.1'], return: ['J2.2', 'J1.3'] }]
  const d: Doc = { ...read(), loads }
  expect(joinEnd(d, 'LE1', 'J2.3')![0].loads).toEqual([{ ...loads[0], supply: ['J2.3', 'J1.1'] }, loads[1]])
  expect(remove(d, { kind: 'loose', id: 'LE1' }).loads).toEqual([loads[1]])
  expect(remove(d, { kind: 'wire', id: 'W1' }).loads).toEqual([loads[1]])
  expect(remove(d, { kind: 'wire', id: 'W3' }).loads).toEqual(loads)               // control: no loose end of its own
})

it('the shield of a cable whose cores end loose is given its ends where they hang, not at the ids of the ends', () => {
  const d = fromYaml(`kabelschau: 2
connectors:
  - {id: J1, pincount: 3, pos: [0, 0]}
topology:
  nodes:
    - {id: B1, pos: [300, 0]}
  segments:
    - {id: S1, between: [J1, B1], length_mm: 200}
splices: []
loose_ends:
  - {id: LE1, at: B1}
  - {id: LE2, at: B1}
cables:
  - {id: C1, shield: true}
wires:
  - {id: W1, from: J1.1, to: LE1, cable: C1, core: 1}
  - {id: W2, from: J1.2, to: LE2, cable: C1, core: 2}
`)
  expect(shieldEndsOf(d, 'C1')).toEqual([{ at: 'J1', how: 'none' }, { at: 'B1', how: 'none' }])
  expect(setShieldEnd(d, 'C1', 'B1', 'insulated').cables![0].shield_ends).toEqual([{ at: 'B1', insulated: true }])
  expect(shieldEndsOf({ ...d, cables: [{ id: 'C1', shield: true, shield_ends: [{ to: 'LE1' }] }] }, 'C1')[1]).toEqual({ at: 'B1', how: 'pin', on: 'LE1' })
})

it('a cleared field of a loose end is left out of the file, not written empty', () => {
  const d = patchLoose(read(), 'LE1', { finish: undefined, strip_mm: undefined })
  expect(d.loose_ends![0]).toEqual({ id: 'LE1', at: 'B1', x_note: 'kept' })
})

it('loose ends at the end of a run go on from it side by side, and no two are drawn in one place', () => {
  const d = read(), a = loosePos(d, 'LE1', [300, 200]), b = loosePos(d, 'LE9', [300, 200])
  expect(a.at).not.toEqual(b.at)
  expect(a.at[0]).toBeGreaterThan(300)                                       // away from J1, where the run comes from
})

it('the ends table says what is known of an end in no connector, and warns only where nothing is', () => {
  const row = (p: Partial<EndRow>) => terminalCell({ at: 'LE1', terminal: '', kind: 'loose', finish: 'not given', goes_to: '', ...p } as EndRow)
  expect(row({})).toEqual({ text: 'no connector: finish not given', open: true })
  expect(row({ finish: 'soldered', goes_to: 'cell 1 +' })).toEqual({ text: 'no connector: soldered to cell 1 +', open: false })
  expect(row({ at: 'SP1', kind: 'splice' })).toEqual({ text: 'splice', open: false })
  expect(row({ at: 'J1.1', kind: 'pin' })).toEqual({ text: 'none', open: true })
})

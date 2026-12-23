import { expect, it } from 'vitest'
import { addLoad, patchLoad, removeLoad, shareFigures } from '../src/calc'
import { formatOf, patchSegment, remove } from '../src/doc'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'

const TEXT = `kabelschau: 2
name: loop
styles: []
connectors:
  - {id: J1, pincount: 2, pos: [0, 0], exit: right}
  - {id: J2, pincount: 2, pos: [600, 0], exit: left}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 1000, bend_radius_mm: 25}
splices: []
cables:
  - {id: C1, ohm_per_m: 0.05, g_per_m: 35, od_mm: 6.4, min_bend_mm: 30}
wires:
  - {id: W1, from: J1.1, to: J2.1, awg: 20, ohm_per_m: 0.02, g_per_m: 10, od_mm: 1.6, min_bend_mm: 25}
  - {id: W2, from: J2.2, to: J1.2, cable: C1}
loads:
  - {id: LD1, name: Fan, supply: [J1.1, J2.1], return: [J2.2, J1.2], amps: 2, contact_ohm: 0.01}
`

it('keeps the figures and the loads in the file, the draft, the archive and what the engine is given', () => {
  const doc = fromYaml(TEXT)
  expect(toYaml(doc)).toBe(TEXT)
  expect(formatOf(doc)).toBe(2)
  expect(toYaml(fromDraft(draftOf(doc)))).toBe(TEXT)
  expect(archiveFiles([doc])[0].text).toBe(TEXT)
  const sent = JSON.parse(forEngine(doc))
  expect(sent.loads).toEqual(doc.loads)
  expect(sent.wires[0]).toMatchObject({ ohm_per_m: 0.02, g_per_m: 10, od_mm: 1.6, min_bend_mm: 25 })
  expect(sent.topology.segments[0].bend_radius_mm).toBe(25)
})

it('adds, changes and takes away a load, and an emptied field goes', () => {
  const doc = fromYaml(TEXT), [two, id] = addLoad(doc, { supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: undefined })
  expect(id).toBe('LD2')
  expect(two.loads![1]).toEqual({ id: 'LD2', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'] })
  expect(patchLoad(two, 'LD2', { amps: 0 }).loads![1].amps).toBe(0)                    // nothing drawn is said, not empty
  expect(patchLoad(doc, 'LD1', { contact_ohm: undefined, name: '' }).loads![0]).toEqual({ id: 'LD1', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 2 })
  expect('loads' in removeLoad(doc, 'LD1')).toBe(false)
  expect('bend_radius_mm' in patchSegment(doc, 'S1', { bend_radius_mm: undefined }).topology.segments[0]).toBe(false)
})

it('takes a load away with a connector it is on, and keeps it when only its wire goes', () => {
  const doc = fromYaml(TEXT)
  expect('loads' in remove(doc, { kind: 'connector', id: 'J2' })).toBe(false)
  expect(remove(doc, { kind: 'wire', id: 'W1' }).loads).toEqual(doc.loads)
})

it('gives a wire\'s figures to the loose wires of its size that have none, and to no core of a cable', () => {
  const doc = fromYaml(TEXT)
  const wires = [...doc.wires, { id: 'W3', from: 'J1.1', to: 'J2.1', awg: 20, g_per_m: 12 }, { id: 'W4', from: 'J1.1', to: 'J2.1', awg: 24 },
                 { id: 'W5', from: 'J1.1', to: 'J2.1', awg: 20, cable: 'C1' }]
  const [next, n] = shareFigures({ ...doc, wires }, 'W1')
  expect(n).toBe(1)
  expect(next.wires[2]).toMatchObject({ ohm_per_m: 0.02, g_per_m: 12, od_mm: 1.6, min_bend_mm: 25 })      // its own mass stays
  expect(next.wires.filter((_, i) => i !== 2)).toEqual(wires.filter((_, i) => i !== 2))
})

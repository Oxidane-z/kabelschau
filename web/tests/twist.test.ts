import { describe, expect, it } from 'vitest'
import { fromYaml, toYaml } from '../src/files'
import { nextId } from '../src/ids'
import { coaxOf, isRf, knownCoax, shielded, takesCoax } from '../src/model/coax'
import { remove } from '../src/model/edit'
import { twistOf, twistsOf } from '../src/model/twist'

const YAML = `kabelschau: 5
name: pairs
styles: []
connectors:
  - {id: J1, pincount: 4, pos: [0, 0]}
  - {id: J2, pincount: 4, pos: [300, 0]}
topology:
  nodes: []
  segments:
    - {id: S1, between: [J1, J2], length_mm: 300}
splices: []
cables:
  - {id: K1, kind: coax, type: RG316, impedance_ohm: 50}
twists:
  - {id: T1, pitch_mm: 20, pair: true}
wires:
  - {id: W1, from: J1.1, to: J2.1, twist: T1}
  - {id: W2, from: J1.2, to: J2.2, twist: T1}
  - {id: W3, from: J1.3, to: J2.3, cable: K1}
`

describe('wires twisted together', () => {
  it('are read and written as they were', () => expect(toYaml(fromYaml(YAML)).trim()).toContain("twists:\n  - {id: T1, pitch_mm: 20, pair: true}\nwires:"))
  it('are a group by the name they give', () => {
    const doc = fromYaml(YAML)
    expect([...twistsOf(doc)].map(([id, t]) => [id, t.wires.map(w => w.id), t.said.pitch_mm])).toEqual([['T1', ['W1', 'W2'], 20]])
    expect([twistOf(doc, 'W1')?.said.id, twistOf(doc, 'W3')]).toEqual(['T1', undefined])
    expect(nextId(doc, 'T')).toBe('T2')
  })
  it('are no group any more when one is left', () => {
    const doc = remove(fromYaml(YAML), { kind: 'wire', id: 'W1' })
    expect([doc.twists, doc.wires.map(w => w.twist)]).toEqual([undefined, [undefined, undefined]])
    expect(remove(fromYaml(YAML), { kind: 'wire', id: 'W3' }).twists).toHaveLength(1)
  })
})

describe('a coaxial cable', () => {
  const doc = fromYaml(YAML), sma = { id: 'SMA', category: 'RF coaxial', cables: ['RG174/RG316/RG188'] }
  it('is the cable of its centre conductor, and has a shield', () => {
    expect([coaxOf(doc, doc.wires[2])?.id, coaxOf(doc, doc.wires[0]), shielded(doc.cables![0]), shielded({ id: 'C1' })]).toEqual(['K1', undefined, true, false])
  })
  it('is known by its type, and held against what a connector is made for', () => {
    expect([knownCoax('rg 316')?.type, knownCoax('RG999')]).toEqual(['RG316', undefined])
    expect([isRf(sma), takesCoax(sma, 'RG316'), takesCoax(sma, '1.13 mm'), takesCoax(sma, 'RG999'), takesCoax({ id: 'x' }, 'RG316')]).toEqual([true, true, false, undefined, undefined])
  })
})

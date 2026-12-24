import { describe, expect, it } from 'vitest'
import { WIRE_TYPES, figuresOf, knownWire, readWire, typeCalled, wireText } from '../src/model/wireTypes'
import type { Doc, Wire } from '../src/model/types'

const said = (text: string, more: string[] = []) => { const r = readWire(text, more); return r.ok ? r.said : r.why }
const doc = (...wires: Partial<Wire>[]): Doc => ({ kabelschau: 2, name: 'x', styles: [], connectors: [], topology: { nodes: [], segments: [] }, splices: [],
  wires: wires.map((w, i) => ({ id: `W${i + 1}`, from: `J1.${i + 1}`, to: `J2.${i + 1}`, ...w })) }) as unknown as Doc

describe('what a person writes for a wire', () => {
  it.each([
    ['28', { awg: 28 }], ['AWG 28', { awg: 28 }], ['awg28', { awg: 28 }], ['28 AWG', { awg: 28 }], ['#28 awg', { awg: 28 }],
    ['0.5 mm²', { mm2: 0.5 }], ['0,5 mm2', { mm2: 0.5 }], ['0.5mm^2', { mm2: 0.5 }], ['0,35 qmm', { mm2: 0.35 }], ['1.5 mm²', { mm2: 1.5 }],
    ['1061 28', { type: 'UL1061', awg: 28 }], ['ul 1061 awg 28', { type: 'UL1061', awg: 28 }], ['UL-1061, 28', { type: 'UL1061', awg: 28 }], ['28 AWG UL1061', { type: 'UL1061', awg: 28 }],
    ['UL1061', { type: 'UL1061' }], ['1061', { type: 'UL1061' }],
    ['M22759/32 26', { type: 'AS22759/32', awg: 26 }], ['22759/32 26', { type: 'AS22759/32', awg: 26 }],
    ['FLRY-B 0.35', { type: 'FLRY-B', mm2: 0.35 }], ['flry-b 1', { type: 'FLRY-B', mm2: 1 }], ['FLRY-B 0,5 mm²', { type: 'FLRY-B', mm2: 0.5 }],
    ['28 0.9 mm', { awg: 28, od_mm: 0.9 }], ['AWG 28 ⌀0.9 mm', { awg: 28, od_mm: 0.9 }], ['28, ø 0,9', { awg: 28, od_mm: 0.9 }], ['⌀0.9 mm', { od_mm: 0.9 }], ['OD 0,9 mm', { od_mm: 0.9 }], ['28 od 0.9', { awg: 28, od_mm: 0.9 }], ['UL1061 28 dia. 0.9mm', { type: 'UL1061', awg: 28, od_mm: 0.9 }],
    ['UL1061 28 1.0 mm', { type: 'UL1061', awg: 28, od_mm: 1 }],
    ['LiYv 0.25 mm² 1.3 mm', { type: 'LiYv', mm2: 0.25, od_mm: 1.3 }], ['H05V-K 0.75 mm²', { type: 'H05V-K', mm2: 0.75 }], ['Tefzel blue 26', { type: 'Tefzel blue', awg: 26 }],
    ['', {}],
  ])('%s', (text, is) => expect(said(text)).toEqual(is))

  it.each([
    ['0.5', /0\.5 mm² or OD 0\.5 mm/], ['0,5', /mm² or OD/], ['0.5 mm', /0\.5 mm² or OD 0\.5 mm/], ['LiYv 0.25', /mm² or OD/], ['120', /no size of a wire, and no type/], ['1234 28', /1234 is no type/],
    ['AWG 28 0.5 mm²', /two sizes/], ['AWG 60', /from 0 to 50/], ['RG316', /coaxial cable/], ['0 mm²', /no size/],
    ['AWG 28 ⌀0.6 mm16', /mm16 is not understood/], ['UL1061 28 mm', /28 mm² or OD 28 mm/], ['FLRY-B 0.5 mm', /0\.5 mm² or OD 0\.5 mm/], ['AWG', /AWG is not understood/], ['28 OD', /OD is not understood/], ['ACME 28 0.9 mmm', /mmm is not understood/],
  ])('is not guessed: %s', (text, why) => expect(said(text)).toMatch(why))

  it('is read back as it is shown', () => {
    for (const t of WIRE_TYPES) for (const { awg, mm2 } of t.sizes) for (const od_mm of [undefined, 3.3]) {
      const w = { type: t.type, ...(awg != null && { awg }), ...(mm2 != null && { mm2 }), ...(od_mm && { od_mm }) }
      expect(said(wireText(w))).toEqual(w)
    }
    for (const w of [{ awg: 28 }, { mm2: 0.5 }, { awg: 0, od_mm: 9 }, { type: 'LiYv', mm2: 0.25, od_mm: 1.3 }, { type: 'H05V-K' }]) expect(said(wireText(w))).toEqual(w)
  })
  it('knows a type by part of its name only where that is one', () => {
    expect([typeCalled('061'), typeCalled('32'), typeCalled('FLRY'), typeCalled('zz')]).toEqual([undefined, undefined, undefined, undefined])
    expect(said('9999 24', ['ACME 9999'])).toEqual({ type: 'ACME 9999', awg: 24 })
  })
})

describe('what is known of a wire', () => {
  it('has its size and diameter in every row, and a source', () => {
    for (const t of WIRE_TYPES) {
      expect(t.source).toMatch(/^.+: https:\/\/\S+$/)
      expect(t.sizes.every(s => (s.awg == null) !== (s.mm2 == null) && s.od_mm! > 0)).toBe(true)
    }
    expect(knownWire('ul 1061')?.type).toBe('UL1061')
  })
  it('shows the diameter only where it is not that of the data sheet', () => {
    expect(wireText({ type: 'UL1061', awg: 28, od_mm: 0.89 })).toBe('UL1061 AWG 28')
    expect(wireText({ type: 'UL1061', awg: 28, od_mm: 1 })).toBe('UL1061 AWG 28 ⌀1 mm')
    expect(wireText({ awg: 28, od_mm: 0.89 })).toBe('AWG 28 ⌀0.89 mm')
  })
  it('is what the wires of the design have, if they agree, and else what the data sheet says', () => {
    const w = { type: 'UL1061', awg: 28 }
    expect(figuresOf(doc(), w)).toEqual({ od_mm: 0.89, ohm_per_m: 0.2133 })
    expect(figuresOf(doc({ ...w, od_mm: 1 }), w)).toEqual({ od_mm: 1 })
    expect(figuresOf(doc({ ...w, od_mm: 1 }, { ...w, od_mm: 0.89 }), w)).toEqual({ od_mm: 0.89, ohm_per_m: 0.2133 })
    expect(figuresOf(doc({ type: 'LiYv', mm2: 0.25, od_mm: 1.3 }), { type: 'liyv', mm2: 0.25 })).toEqual({ od_mm: 1.3 })
    expect([figuresOf(doc(), { type: 'LiYv', mm2: 0.25 }), figuresOf(doc(), { type: 'UL1061' }), figuresOf(doc(), { awg: 28 })]).toEqual([undefined, undefined, undefined])
  })
})

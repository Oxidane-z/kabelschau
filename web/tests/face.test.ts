// The plain face of a connector made from a few figures: where its pins stand, what its name says, and that it is drawn
// with each pin in its place although it has no picture.
import { describe, expect, it } from 'vitest'
import { type Doc, type Style, addConnector, normalize, pinGrid, pinWorld, rotate } from '../src/doc'
import { COUNTED, type Figures, MOST_PINS, STARTS, drawnFrom, faceOf, madeModel, readName } from '../src/model/face'
import { hasFace, imageBox } from '../src/model/geometry'

/** The pins as they stand, a line for each row. */
const seen = (f: Figures) => {
  const { image_size: [w, h], pin_at } = faceOf(f), all = Object.entries(pin_at).map(([pin, [x, y]]) => ({ pin, x: x * w, y: Math.round(y * h) }))
  return [...new Set(all.map(p => p.y))].sort((a, b) => a - b).map(y => all.filter(p => p.y === y).sort((a, b) => a.x - b.x).map(p => p.pin).join(' '))
}
const face = (pins: number, rows: number, counted: Figures['counted'], start: Figures['start']): Figures => ({ pins, rows, counted, start })

describe('the face', () => {
  it.each<[Figures, string[]]>([
    [face(8, 2, 'along', 'left'), ['1 2 3 4', '5 6 7 8']], [face(8, 2, 'along', 'right'), ['4 3 2 1', '8 7 6 5']],
    [face(8, 2, 'across', 'left'), ['1 3 5 7', '2 4 6 8']], [face(8, 2, 'across', 'right'), ['7 5 3 1', '8 6 4 2']],
    [face(9, 2, 'along', 'left'), ['1 2 3 4 5', '6 7 8 9']], [face(7, 2, 'across', 'left'), ['1 3 5 7', '2 4 6']],
    [face(12, 3, 'along', 'left'), ['1 2 3 4', '5 6 7 8', '9 10 11 12']], [face(3, 3, 'along', 'left'), ['1', '2', '3']],
  ])('of %j has its pins so', (f, rows) => expect(seen(f)).toEqual(rows))
  it('staggers rows of different length, and has the pins as far apart one way as the other', () => {
    const { image_size: [w, h], pin_at } = faceOf(face(9, 2, 'along', 'left')), at = (pin: string) => [pin_at[pin][0] * w, pin_at[pin][1] * h]
    expect(at('6')[0]).toBeCloseTo((at('1')[0] + at('2')[0]) / 2, 1)
    expect(at('6')[1] - at('1')[1]).toBeCloseTo(at('2')[0] - at('1')[0], 1)
  })
  it('says what it was drawn from, and nothing where there is a picture or a pin was put elsewhere', () => {
    for (const pins of [2, 7, 8, 9, 40, MOST_PINS]) for (const rows of [2, 3]) for (const counted of COUNTED) for (const start of STARTS) {
      if (rows > pins) continue
      const f = face(pins, rows, counted, start), s: Style = { id: 'x', pincount: pins, ...faceOf(f) }, got = drawnFrom(s)
      // some can be read two ways, as one column can: what is drawn is the same
      expect(got && faceOf(got), JSON.stringify(f)).toEqual(faceOf(f))
      expect([drawnFrom({ ...s, image: 'data:image/png;base64,AA' }), drawnFrom({ ...s, pincount: pins + 1 }), drawnFrom({ ...s, pin_at: { ...s.pin_at, 1: [0.01, 0.01] } })]).toEqual([null, null, null])
    }
    expect([drawnFrom(undefined), drawnFrom({ id: 'x', pincount: 4 })]).toEqual([null, null])
  })
})

describe('a name', () => {
  it.each<[string, object]>([
    ['Micro-Fit 2x4 3.0 mm', { pins: 8, rows: 2, pitch_mm: 3 }], ['Micro-Fit 3.0 2x04', { pins: 8, rows: 2 }], ['Dupont 2 × 5, 2,54 mm', { pins: 10, rows: 2, pitch_mm: 2.54 }],
    ['Header 4x2', { pins: 8, rows: 2 }], ['Molex_Micro-Fit_2x04_P3.00mm', { pins: 8, rows: 2, pitch_mm: 3 }], ['JST XH 6 pins', { pins: 6 }], ['Superseal 4-way', { pins: 4 }],
    ['M8 4pol', { pins: 4 }], ['Bulgin 7 polig', { pins: 7 }], ['ITT Cannon 12P', { pins: 12 }], ['1x6 1.25mm', { pins: 6, rows: 1, pitch_mm: 1.25 }],
    // what is no count: sizes, part numbers, wire gauges and far too much
    ['Shell 10x20 mm', {}], ['501331-1207', {}], ['AWG 28', {}], ['', {}], ['Block 30x30', {}], ['Wire 0.5 mm²', {}], ['Ampseal 0 pins', {}], ['Rack 300 pins', {}],
  ])('%j says %j', (name, says) => expect(readName(name)).toEqual(says))
})

describe('a model made so', () => {
  const made = madeModel('  Micro-Fit  2x4 ', face(8, 2, 'along', 'left'), 3, ['own-micro-fit-2x4'])
  it('has its name, its figures and its face, an id that is free, and no other field to fill', () => {
    expect(made).toEqual({ id: 'own-micro-fit-2x4-2', model: 'Micro-Fit 2x4', pincount: 8, pitch_mm: 3, rows: 2, ...faceOf(face(8, 2, 'along', 'left')), note: expect.stringContaining('not checked') })
    expect(madeModel('', face(1, 1, 'along', 'left'), undefined, [])).toEqual({ id: 'own-connector-1-pin', model: 'Connector, 1 pin', pincount: 1, note: expect.any(String) })
    expect(madeModel('Stecker groß', face(4, 1, 'along', 'left'), undefined, []).id).toMatch(/^own-[a-z0-9-]+$/)
  })
  const bench = (style: Style): Doc => addConnector(normalize({ kabelschau: 2, name: 'Bench', styles: [style] } as unknown as Partial<Doc>), [100, 100], { style: style.id })[0]
  it('stands on the canvas with each pin in its place, also when it is turned', () => {
    const d = bench(made), id = d.connectors[0].id, at = (doc: Doc, pin: string) => pinWorld(doc, `${id}.${pin}`)!
    expect([hasFace(made), !!imageBox(made)]).toEqual([true, true])
    expect(at(d, '1')[1]).toBe(at(d, '4')[1])
    expect(at(d, '5')[1]).toBeGreaterThan(at(d, '1')[1])
    const turned = rotate(d, id)
    expect(at(turned, '1')[0]).toBeCloseTo(at(turned, '4')[0], 5)
    expect(pinGrid(d, d.connectors[0])).toEqual([['1', '5'], ['2', '6'], ['3', '7'], ['4', '8']])
  })
  it('of one row is a plain connector with a name', () => {
    const row = madeModel('JST 6 pins', face(6, 1, 'along', 'left'), 2.5, []), d = bench(row)
    expect([hasFace(row), 'image_size' in row, 'pin_at' in row]).toEqual([false, false, false])
    expect(new Set([1, 6].map(n => pinWorld(d, `${d.connectors[0].id}.${n}`)![0])).size + new Set([1, 6].map(n => pinWorld(d, `${d.connectors[0].id}.${n}`)![1])).size).toBe(3)
  })
})

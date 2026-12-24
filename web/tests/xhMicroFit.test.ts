// JST XH and Micro-Fit 3.0 of the catalogue in the editor: found by name and number, their pins where the housing has them on
// the canvas, in the pin table and on the formboard.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type Doc, type Report, type Style, STRAIGHT, addConnector, addSegment, mapPins, normalize, patchSegment, patchWire, pinGrid, pinWorld } from '../src/doc'
import { type FinderItem, matches, modelItem } from '../src/Finder'
import { board } from '../src/formboard'

const LIBRARY = JSON.parse(readFileSync(fileURLToPath(new URL('../src/builtin/connectors.json', import.meta.url)), 'utf-8')) as Style[]
const model = (id: string): Style => ({ ...LIBRARY.find(m => m.id === id)!, image: 'data:image/png;base64,iVBORw0KGgo=' })
/** Two of a model, joined pin to pin by a run of 300 mm. */
const cable = (id: string): Doc => {
  let d = normalize({ kabelschau: 2, name: 'Lead', styles: [model(id)] } as unknown as Partial<Doc>)
  for (const x of [0, 900]) d = addConnector(d, [x, 0], { style: id })[0]
  const [next, s] = addSegment(d, d.connectors[0].id, d.connectors[1].id)
  d = mapPins(patchSegment(next, s, { length_mm: 300 }), d.connectors[0].id, d.connectors[1].id, STRAIGHT)[0]
  for (const w of d.wires) d = patchWire(d, w.id, { awg: 22, od_mm: 1.6, color: 'BK' })
  return d
}

describe('XH and Micro-Fit 3.0', () => {
  it('are found by the family, the part number and the count', () => {
    const items: FinderItem[] = LIBRARY.map(s => modelItem('builtin', s)), found = (text: string, pins: number | null = null) => items.filter(i => matches(i, { text, pins })).map(i => i.id)
    expect(found('jst xh')).toHaveLength(9)
    expect(found('micro-fit')).toHaveLength(6)
    expect([found('XHP-4'), found('43025-0800'), found('430251200'), found('jst xh', 6), found('micro-fit', 4)]).toEqual([['jst-xh-04'], ['micro-fit-08'], ['micro-fit-12'], ['jst-xh-06'], ['micro-fit-04']])
  })
  it('have their pins in rows in the pin table, the one with pin 1 first', () => {
    const grid = (id: string) => { const d = cable(id); return pinGrid(d, d.connectors[0]) }
    expect(grid('jst-xh-03')).toEqual([['1'], ['2'], ['3']])
    expect(grid('micro-fit-06')).toEqual([['1', '4'], ['2', '5'], ['3', '6']])
    expect(grid('micro-fit-02')).toEqual([['1', '2']])
    expect(grid('micro-fit-12').map(r => r.join())).toEqual(['1,7', '2,8', '3,9', '4,10', '5,11', '6,12'])
  })
  it('stand on the canvas as on the mating face with the latch up: pin 1 below and at the left', () => {
    const d = cable('micro-fit-06'), upright = { ...d, connectors: d.connectors.map(c => ({ ...c, rot: 0 })) }, id = d.connectors[0].id
    const at = (pin: number) => pinWorld(upright, `${id}.${pin}`)!
    expect([at(1)[0] < at(3)[0], at(4)[0] < at(6)[0], at(1)[1] > at(4)[1]]).toEqual([true, true, true])
    expect(at(1)[0]).toBeCloseTo(at(4)[0], 1)
  })
  it('are at full size on the formboard, 2.5 and 3 mm from pin to pin, the two rows of Micro-Fit over each other', () => {
    for (const [id, n, apart] of [['jst-xh-05', 5, [2.5, 10]], ['micro-fit-06', 6, [3, 6, 0, 0]]] as const) {
      const d = cable(id)
      const ends = d.wires.map(w => ({ wire: w.id, end: 'from', at: w.from, color: 'BK', signal: '', awg: 22, mm2: null, gauge: 'AWG 22', terminal: '', finish: '', seal: '', strip_mm: null, shared: '', kind: 'pin' }))
      const { body } = board(d, { ends, segment_load: {}, segments: {}, labels: [], routes: {} } as unknown as Report)!
      const pins = [...body.matchAll(/<path d="M[-\d.]+,[-\d.]+ L([-\d.]+),([-\d.]+)" stroke="#000" stroke-width="0.22"/g)].slice(0, n).map(m => [Number(m[1]), Number(m[2])])
      const far = (a: number, b: number) => Math.round(Math.hypot(pins[a - 1][0] - pins[b - 1][0], pins[a - 1][1] - pins[b - 1][1]) * 10) / 10
      expect(pins).toHaveLength(n)
      expect(n === 5 ? [far(1, 2), far(1, 5)] : [far(1, 2), far(1, 3), far(1, 4), far(3, 6)]).toEqual(apart)
    }
  })
})

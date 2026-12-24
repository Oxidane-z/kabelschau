// Connectors with staggered rows of different length, as a D-Sub has them, and those with solder cups: where their pins
// stand in the editor and its papers, which wires join two of them, and that nobody misses a terminal in a solder cup.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Doc, type EndRow, type Report, type Style, STRAIGHT, addConnector, addSegment, mapPins, normalize, panelBox, patchSegment, patchWire, pinGrid, pinWorld, rotate } from '../src/doc'
import { icd } from '../src/documents'
import { board } from '../src/formboard'
import { terminalCell } from '../src/loose'
import { type TestEngine, startEngine } from './engine'

const LIBRARY = JSON.parse(readFileSync(fileURLToPath(new URL('../src/builtin/connectors.json', import.meta.url)), 'utf-8')) as (Style & { url?: string; iso?: string })[]
const model = (id: string): Style => { const { url: _u, iso: _i, ...s } = LIBRARY.find(m => m.id === id)!; return { ...s, image: 'data:image/png;base64,iVBORw0KGgo=' } }
/** Connectors of these models beside each other, the first joined to each of the others by a run of 300 mm. */
const bench = (...ids: string[]): Doc => {
  let d = normalize({ kabelschau: 2, name: 'Bench', styles: [...new Set(ids)].map(model) } as unknown as Partial<Doc>)
  ids.forEach((style, i) => { d = addConnector(d, [i * 900, 0], { style })[0] })
  for (const c of d.connectors.slice(1)) { const [next, s] = addSegment(d, d.connectors[0].id, c.id); d = patchSegment(next, s, { length_mm: 300 }) }
  return d
}
/** Two D-Subs wired one to one, every wire of 24 AWG and 0.9 mm. */
const cable = (a: string, b: string): Doc => {
  let d = bench(a, b)
  d = mapPins(d, d.connectors[0].id, d.connectors[1].id, STRAIGHT)[0]
  for (const w of d.wires) d = patchWire(d, w.id, { awg: 24, od_mm: 0.9, color: 'BK' })
  return d
}
const NINE = [['1', '6'], ['2', '7'], ['3', '8'], ['4', '9'], ['5', '']]

describe('staggered rows of different length', () => {
  it('stand beside each other in the pin table, the place after the shorter one empty', () => {
    // seen from the mating face a socket counts the other way: its table still starts at pin 1
    for (const id of ['dsub-crimp-m-09', 'dsub-crimp-f-09', 'dsub-cup-m-09', 'dsub-cup-f-09']) { const d = bench(id); expect(pinGrid(d, d.connectors[0])).toEqual(NINE) }
    const d = bench('dsub-crimp-f-25'), grid = pinGrid(d, d.connectors[0])
    expect([grid.length, grid[0], grid[11], grid[12]]).toEqual([13, ['1', '14'], ['12', '25'], ['13', '']])
    const box = panelBox(d, d.connectors[0])
    expect(box.w).toBe(2 * box.col)
  })
  it('are told from rows with a pin left out: such a connector is still listed pin by pin', () => {
    // 1 2 3 above, and 4 5 under the outer two: no pin lies between two of the longer row
    const pin_at = { 1: [0.2, 0.3], 2: [0.5, 0.3], 3: [0.8, 0.3], 4: [0.2, 0.7], 5: [0.8, 0.7] }
    const d = addConnector(normalize({ kabelschau: 2, styles: [{ id: 'z', pincount: 5, image: 'x', image_size: [100, 60], pin_at }] } as unknown as Partial<Doc>), [0, 0], { style: 'z' })[0]
    expect(pinGrid(d, d.connectors[0])).toEqual([['1'], ['2'], ['3'], ['4'], ['5']])
  })
  it('keep the plug and the socket mirror images of each other on the canvas', () => {
    // each as its picture has it: a run would turn them towards each other
    const placed = bench('dsub-crimp-m-09', 'dsub-crimp-f-09'), d = { ...placed, connectors: placed.connectors.map(c => ({ ...c, rot: 0 })) }
    const [m, f] = d.connectors.map(c => c.id)
    const x = (key: string) => pinWorld(d, key)![0], y = (key: string) => pinWorld(d, key)![1]
    expect([x(`${m}.1`) < x(`${m}.5`), x(`${m}.6`) < x(`${m}.9`), x(`${f}.1`) > x(`${f}.5`), x(`${f}.6`) > x(`${f}.9`)]).toEqual([true, true, true, true])
    // the row of five is the upper one in both, and pin 6 stands between 1 and 2
    for (const c of [m, f]) {
      expect(y(`${c}.1`)).toBeLessThan(y(`${c}.6`))
      expect((x(`${c}.6`) - x(`${c}.1`)) * (x(`${c}.6`) - x(`${c}.2`))).toBeLessThan(0)
    }
  })
})

describe('the formboard', () => {
  it('draws two staggered rows half a pitch apart, not as one long row', () => {
    for (const id of ['dsub-crimp-m-09', 'dsub-crimp-f-09']) {
      const d = cable(id, id)
      const ends = d.wires.map(w => ({ wire: w.id, end: 'from', at: w.from, color: 'BK', signal: '', awg: 24, mm2: null, gauge: 'AWG 24', terminal: '', finish: '', seal: '', strip_mm: null, shared: '', kind: 'pin' }))
      const { body } = board(d, { ends, segment_load: {}, segments: {}, labels: [], routes: {} } as unknown as Report)!
      // where each wire's fine line ends is its pin; the outline of the housing is the first closed shape
      const pins = [...body.matchAll(/<path d="M[-\d.]+,[-\d.]+ L([-\d.]+),([-\d.]+)" stroke="#000" stroke-width="0.22"/g)].slice(0, 9).map(m => [Number(m[1]), Number(m[2])])
      const far = (a: number, b: number) => Math.hypot(pins[a - 1][0] - pins[b - 1][0], pins[a - 1][1] - pins[b - 1][1])
      expect(pins.length).toBe(9)
      expect([far(1, 2), far(1, 5), far(6, 9), far(1, 6), far(6, 2)].map(v => Math.round(v * 10) / 10)).toEqual([2.8, 11.1, 8.3, 1.4, 1.4])
      const [x0, y0, x1, y1] = body.match(/<path d="M([-\d.]+),([-\d.]+) L([-\d.]+),([-\d.]+) L[^"]+ Z" fill="#fff" stroke="#000" stroke-width="0.3"/)!.slice(1).map(Number)
      expect(Math.hypot(x1 - x0, y1 - y0)).toBeCloseTo(4 * 2.77 + 2.77 + 2, 1)
    }
  })
})

describe('two D-Subs of one cable', () => {
  it('are wired pin 1 to pin 1, plug to socket and plug to plug', () => {
    for (const far of ['dsub-crimp-f-09', 'dsub-crimp-m-09']) {
      const d = cable('dsub-crimp-m-09', far), [a, b] = d.connectors.map(c => c.id)
      expect(d.wires.map(w => [w.from, w.to])).toEqual(Array.from({ length: 9 }, (_, i) => [`${a}.${i + 1}`, `${b}.${i + 1}`]))
      const turned = rotate(d, a)
      expect(pinGrid(turned, turned.connectors[0])).toEqual(NINE)
    }
  })
})

describe('a solder cup', () => {
  let engine: TestEngine
  beforeAll(async () => { engine = await startEngine() }, 60_000)
  it('is said to be soldered where a terminal would stand, and nothing is asked for', () => {
    const d = cable('dsub-cup-m-09', 'dsub-crimp-f-09'), report = engine.report(d), [cup, crimp] = d.connectors.map(c => c.id)
    expect(report.issues).toEqual([])
    const cell = (at: string) => terminalCell(report.ends.find(r => r.at === at)!)
    expect([cell(`${cup}.1`), cell(`${crimp}.1`)]).toEqual([{ text: 'soldered', open: false }, { text: '170-002-170L001', open: false }])
    const paper = icd(d, report, '2026-01-01', '').join('')
    expect([paper.split('>soldered<').length - 1, paper.split('>170-002-170L001<').length - 1]).toEqual([9, 9])
    expect(board(d, report)!.body.split('>soldered<').length - 1).toBe(9)
  }, 20_000)
  it('is not taken for a pin whose terminal is missing', () => {
    expect(terminalCell({ at: 'J1.1', terminal: '', kind: 'pin', finish: '', goes_to: '' } as EndRow)).toEqual({ text: 'none', open: true })
  })
})

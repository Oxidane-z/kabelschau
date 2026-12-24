import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { WireFigures } from '../src/inspector/Figures'
import { patchStyle, patchWire } from '../src/doc'
import { Library, diameters } from '../src/Library'
import { BUILTIN, catalogueTerminals, withCatalogueTerminals } from '../src/shelf'
import { fromYaml, toYaml } from '../src/store'
import { type TestEngine, startEngine } from './engine'

// The insulation a terminal takes, as the editor shows and keeps it, and what the engine in the browser makes of it.
// How each terminal is judged is in tests/test_terminal_fit.py.
const TEXT = `kabelschau: 2
styles:
- {id: zh, pincount: 2, part: ZHR-2, maker: JST, terminals: [{part: SZH-002T-P0.5, awg: [26, 28], od_mm: [0.8, 1.1]}, {part: SZH-003T-P0.5, awg: [28, 32], od_mm: [0, 0.9]}]}
connectors: [{id: A, style: zh}, {id: B, style: zh}]
cables: [{id: C1, part: C-2, cores: 2}]
topology: {segments: [{id: S1, between: [A, B], length_mm: 100}]}
wires:
- {id: W1, from: A.1, to: B.1, color: RD, awg: 28, cable: C1, core: 1}
- {id: W2, from: A.2, to: B.2, awg: 30, cable: C1, core: s}
`
const doc = fromYaml(TEXT), zh = doc.styles[0]
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

describe('the insulation a terminal takes', () => {
  it('is two numbers, or only the largest', () => {
    expect(diameters('0.5', '0.7')).toEqual([0.5, 0.7])
    expect(diameters('0.9', '0.5')).toEqual([0.5, 0.9])
    expect(diameters('', '0.74')).toEqual([0, 0.74])
    for (const [a, b] of [['0.5', ''], ['', ''], ['-1', '1'], ['0', '0'], ['x', '1']]) expect(diameters(a, b)).toBeUndefined()
  })

  it('is shown in the table of the model, an upper limit alone with no lower one', () => {
    const page = renderToStaticMarkup(createElement(Library, { doc, run: (() => {}) as never, onClose: () => {}, say: () => {}, mine: [], setMine: () => true }))
    const values = (label: string) => [...page.matchAll(new RegExp(`<input[^>]*aria-label="${label}"[^>]*>`, 'g'))].map(m => / value="([^"]*)"/.exec(m[0])?.[1])
    expect(values('Thinnest insulation, mm')).toEqual(['0.8', ''])
    expect(values('Thickest insulation, mm')).toEqual(['1.1', '0.9'])
  })

  it('is kept in the file as it was read, one that is no range too, for the checks to report', () => {
    expect(fromYaml(toYaml(doc))).toEqual(doc)
    const wrong = fromYaml(TEXT.replace('[0.8, 1.1]', '1.1'))
    expect(wrong.styles[0].terminals).toBeUndefined()
    expect(toYaml(wrong)).toContain('od_mm: 1.1')
  })

  it('is given with what the wire is: under Figures is only one that a shield has from a file, to be taken away', () => {
    const fields = (n: number) => renderToStaticMarkup(createElement(WireFigures, { doc, w: doc.wires[n], run: () => ({ ok: true }) }))
    expect([fields(0), fields(1)].map(f => f.includes('Outer ⌀'))).toEqual([false, false])
    expect(renderToStaticMarkup(createElement(WireFigures, { doc, w: { ...doc.wires[1], od_mm: 2 }, run: () => ({ ok: true }) }))).toContain('Outer ⌀')
  })
})

describe('the catalogue', () => {
  it('says of every terminal which insulation it takes', () => {
    const all = BUILTIN.flatMap(b => b.terminals ?? [])
    expect(all.length).toBeGreaterThan(50)
    expect(all.filter(t => !(t.od_mm?.length === 2 && t.od_mm[0] >= 0 && t.od_mm[0] < t.od_mm[1]))).toEqual([])
  })

  it('gives its figures to the models a design has already, and leaves which terminals they list', () => {
    const old = { ...zh, terminals: [{ part: 'SZH-003T-P0.5', awg: [28, 32] as [number, number], seal: 'S-1' }, { part: 'OWN-1', awg: 24 }] }
    expect(catalogueTerminals(old)).toEqual([{ part: 'SZH-003T-P0.5', awg: [28, 32], od_mm: [0.5, 0.9], seal: 'S-1' }, { part: 'OWN-1', awg: 24 }])
    expect(catalogueTerminals({ ...zh, terminals: undefined })).toHaveLength(2)
    for (const s of [{ ...zh, part: 'ZHR-99' }, { ...zh, maker: 'Molex' }, { ...zh, terminals: undefined, terminal: 'T-1' }, { ...zh, terminals: BUILTIN.find(b => b.part === 'ZHR-2')!.terminals }])
      expect(catalogueTerminals(s)).toBeNull()
    const [next, n] = withCatalogueTerminals({ ...doc, styles: [old, { ...zh, id: 'other', part: 'X' }] })
    expect([n, next.styles[0].terminals![0].od_mm, next.styles[1].part]).toEqual([1, [0.5, 0.9], 'X'])
    expect(withCatalogueTerminals(next)).toEqual([next, 0])
  })
})

describe('the engine in the browser', () => {
  it('asks which of two terminals it is, and takes the one the insulation fits', () => {
    const open = engine.report(doc)
    expect(open.issues.filter(i => i.rule === 'terminal-choice').map(i => [i.where, i.wires])).toEqual([['A.1', ['W1']]])
    expect(open.release!.formal).toBe(false)
    const thin = patchWire(doc, 'W1', { od_mm: 0.6 }), report = engine.report(thin)
    expect(report.issues.filter(i => i.code.startsWith('terminal-choice'))).toEqual([])
    expect(report.ends.filter(e => e.wire === 'W1').map(e => e.terminal)).toEqual(['SZH-003T-P0.5', 'SZH-003T-P0.5'])
    expect(report.bom.find(r => r.kind === 'terminal' && r.item === 'SZH-003T-P0.5')).toMatchObject({ part: 'SZH-003T-P0.5', missing: [] })
    const thick = engine.report(patchWire(thin, 'W1', { od_mm: 1.6 }))
    expect(thick.issues.filter(i => i.code === 'no-terminal-for-diameter').map(i => i.where)).toEqual(['A.1', 'B.1'])
    const one = engine.report(patchStyle(doc, 'zh', { terminals: [zh.terminals![0]] }))
    expect(one.issues.filter(i => i.code === 'terminal-diameter-unknown').map(i => i.wires)).toEqual([['W1']])
  })
})

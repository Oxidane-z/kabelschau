import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Doc, exitOf, footprint } from '../src/doc'
import { isCompound } from '../src/fileFormat'
import { ImportReport, type ImportRow, altiumRow } from '../src/ImportReport'
import { joinEnd } from '../src/loose'
import { fromYaml, toYaml } from '../src/store'
import { type TestEngine, startEngine } from './engine'

// An Altium wiring diagram (.WirDoc) as the editor opens it: read by the engine's worker, listed before it is
// opened, and laid out where the diagram has it. The diagrams are made by tests/altium_diagram.py; how each thing
// in one is read is in tests/test_altium_wiring.py.
const bytes = (name: string) => new Uint8Array(readFileSync(new URL(`../../tests/fixtures/altium/${name}`, import.meta.url)))
const WORKER = readFileSync(new URL('../src/engine.worker.ts', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

/** What the worker answers for a file that is not text: its own Python, run on these bytes. */
const read = (name: string, data = bytes(name)): ImportRow => {
  const source = WORKER.slice(WORKER.indexOf('def _kp_kicad'), WORKER.indexOf('`)', WORKER.indexOf('def _kp_kicad')))
  return altiumRow(name, engine.call(
    '(lambda ns: (exec(a[0], ns), ns["_kp_kicad"](a[1], type("File", (), {"to_bytes": lambda self: bytes(a[2])})()))[1])({})',
    source, { action: 'read', name }, [...data]))
}
const shown = (rows: ImportRow[]) => renderToStaticMarkup(createElement(ImportReport, { rows, open: () => {}, plan: () => {}, close: () => {} }))
  .replaceAll('&#x27;', "'").replace(/<[^>]+>/g, '|')

describe('an Altium wiring diagram', () => {
  it('is read by the worker, which has the module that reads it', () => {
    expect(isCompound(bytes('loom.WirDoc'))).toBe(true)
    expect(WORKER).toContain('altium_wiring: altiumWiringSource')
    const row = read('loom.WirDoc')
    expect([row.detection.format, row.detection.status]).toEqual(['altium-wiring', 'supported'])
    expect(row.imported!.summary).toEqual({ connectors: 4, cables: 1, wires: 7, splices: 1 })
    expect(row.doc!.wires.map(w => `${w.from}>${w.to}`)).toEqual(['J1.2>J2.1', 'J1.3>J2.2', 'J1.1>SP1', 'SP1>J3.1', 'SP1>J4.A', 'J1.4>J4.B', 'J1.5>NC1'])
  })

  it('stays where the diagram has it, with nothing on top of a connector', () => {
    const { doc, imported } = read('loom.WirDoc'), was = imported!.document as Doc
    expect(doc!.connectors.map(c => c.pos)).toEqual(was.connectors.map(c => c.pos))
    expect(doc!.topology.nodes.map(n => n.pos)).toEqual(was.topology.nodes.map(n => n.pos))
    expect(doc!.connectors.map(c => exitOf(doc!, c))).toEqual(['right', 'left', 'left', 'up'])
    const boxes = doc!.connectors.map(c => footprint(doc!, c))
    boxes.forEach((a, i) => boxes.slice(i + 1).forEach(b => expect(a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]).toBe(false)))
  })

  it('opens to be completed: no errors, and nothing formal until the lengths and gauges are filled in', () => {
    const { doc } = read('loom.WirDoc'), report = engine.report(doc!)
    expect(report.issues.filter(i => i.level === 'error')).toEqual([])
    expect(report.issues.filter(i => i.code === 'no-length')).toHaveLength(6)
    expect(report.issues.filter(i => i.code === 'incomplete-wire').map(i => i.where)).toEqual(['W6'])
    expect(report.release!.formal).toBe(false)
    expect(fromYaml(toYaml(doc!))).toEqual(doc)
  })

  it('keeps an end it cannot tell as an error, which joining it settles', () => {
    const { doc } = read('doubtful.WirDoc'), errors = (d: Doc) => engine.report(d).issues.filter(i => i.level === 'error').map(i => [i.code, i.where])
    expect(doc!.loose_ends).toMatchObject([{ id: 'W2-end', finish: 'unresolved' }])
    expect(errors(doc!)).toEqual([['bad-loose-end', 'W2-end']])
    expect(errors(fromYaml(toYaml(doc!)))).toEqual([['bad-loose-end', 'W2-end']])
    const [joined] = joinEnd(doc!, 'W2-end', 'J2.2')!
    expect(joined.wires.map(w => w.to)).toEqual(['J2.1', 'J2.2'])
    expect(errors(joined)).toEqual([])
    joined.topology.segments.forEach(s => { s.length_mm = s.between.includes('J2') ? 300 : 50 })
    expect(engine.report(joined).cut_list.map(r => r.length_mm)).toEqual([300, 300])                       // not by way of where it was
  })
})

describe('the list of files to open', () => {
  it('says what a diagram holds, and what is in doubt or left out, before it is opened', () => {
    const text = shown([read('loom.WirDoc'), read('doubtful.WirDoc')])
    expect(text).toContain('Altium harness wiring diagram')
    expect(text).toContain('4 connectors, 1 cable, 7 wires')
    expect(text).toContain('To check or fill in once it is open, and what is left out:')
    expect(text).toContain('no wire makes them. (J1.4 to J3.2 (Main(GND)/Valve(GND)))')
    expect(text).toContain('W2: one end is not joined')
    expect(text).toContain('1 record of a kind Kabelschau does not know (number 126)')
    expect(text).toContain('|Open 2 designs|')
  })

  it('says why a damaged one cannot be opened, and offers nothing', () => {
    const row = read('cut.WirDoc', bytes('loom.WirDoc').subarray(0, 7000)), text = shown([row])
    expect(row.doc).toBeUndefined()
    expect(text).toContain('Cannot be opened')
    expect(text).toContain('it is cut short')
    expect(text).not.toMatch(/\|Open \d/)
  })
})

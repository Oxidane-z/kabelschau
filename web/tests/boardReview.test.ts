import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { fitting, normalize } from '../src/doc'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { load } from '../src/yamlRead'

// What a design keeps of a board that PR 7D added: whether each board connector is fitted, for each
// file read (`dnp`), and what a wired pin `was` before a revised board's function or type was taken.
// The engine reads and writes the same file (tests/test_kicad_review.py); here the editor must read it
// to the same values, keep it through drafts, undo and archives, and write it back as it was.

const text = readFileSync(new URL('../../tests/fixtures/editor/board-review.yaml', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const body = text.split('\n').filter(l => !l.startsWith('#')).join('\n')

describe('a board connector not fitted, and a pin that was another type', () => {
  const doc = fromYaml(text)
  const [fc, sensor] = doc.devices!.map(d => d.interfaces![0])

  it('is read as the engine reads it', () => {
    expect(fc.dnp).toEqual({ 'kicad-pcb': true, 'kicad-netlist': false })
    expect(fc.pins![1]).toEqual({ pin: '2', net: '/I2C_SDA', type: 'output', was: { type: 'input' } })
    expect('dnp' in sensor).toBe(false)                                     // recorded before fitting was kept
    expect([fitting(fc), fitting(sensor), fitting({ dnp: { 'kicad-pcb': false } }), fitting({ dnp: { 'kicad-pcb': true } })])
      .toEqual(['conflict', 'unknown', 'no', 'yes'])
    const typed = load('devices: [{id: a, interfaces: [{id: i, dnp: {kicad-pcb: yes, kicad-netlist: "no"}, pins: [{pin: 1, was: {type: 0123}}]}]}]') as any
    expect(typed.devices[0].interfaces[0].dnp).toEqual({ 'kicad-pcb': true, 'kicad-netlist': false })
    expect(typed.devices[0].interfaces[0].pins[0].was).toEqual({ type: '0123' })
  })

  it('is written back as it was, as the engine writes it', () => {
    expect(toYaml(doc)).toBe(body)
    expect(archiveFiles([doc])[0].text).toBe(body)
  })

  it('is kept through the browser\'s draft, an undo step and the engine', () => {
    let again = doc
    for (let i = 0; i < 3; i++) again = fromDraft(draftOf(again))
    expect(again).toEqual(doc)
    expect(normalize(JSON.parse(JSON.stringify(doc)))).toEqual(doc)          // what undo and redo hold is the document
    const sent = JSON.parse(forEngine(doc)) as { devices: { interfaces: unknown[] }[] }
    expect(sent.devices[0].interfaces[0]).toEqual(fc)
    expect(load(toYaml(again))).toEqual(load(body))
  })
})

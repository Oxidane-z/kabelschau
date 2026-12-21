// The editor reads a YAML file to the same values as the engine (tests/test_reader.py reads the same files).
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { load, parse } from '../src/yamlRead'
import { detectText } from '../src/fileFormat'

const CASES = new URL('../../tests/fixtures/yaml/', import.meta.url)
const read = (name: string) => readFileSync(new URL(name, CASES), 'utf-8')

describe('yamlRead', () => {
  it('reads the shared cases as Python does', () => {
    expect(load(read('cases.yaml'))).toEqual(JSON.parse(read('cases.json')))
  })
  it('keeps text fields as written', () => {
    const d = load('meta: {part_number: 0050579404, revision: 1.10}\nwires: [{from: J1.10, to: 1.2, signal: ON}]') as any
    expect(d.meta).toEqual({ part_number: '0050579404', revision: '1.10' })
    expect(d.wires[0]).toEqual({ from: 'J1.10', to: '1.2', signal: 'ON' })
  })
  it('types number and flag fields', () => {
    const d = load("wires: [{awg: 24, mm2: .5, extra_mm: '12'}]\ncables: [{shield: yes, twisted: Off}]") as any
    expect(d.wires[0]).toEqual({ awg: 24, mm2: 0.5, extra_mm: 12 })
    expect(d.cables[0]).toEqual({ shield: true, twisted: false })
  })
  it('refuses a key given twice', () => {
    expect(() => parse('a: 1\nb: 2\na: 3')).toThrow()
    const found = detectText('kabelschau: 2\nname: x\nname: y\n')
    expect(found.status).toBe('refused')
    expect(found.issues[0].code).toBe('parse-error')
  })
  it('hands on typed data from detection', () => {
    const v2 = detectText('kabelschau: 2\nmeta: {part_number: 0123}\nconnectors: []\nwires: []\n').data as any
    expect(v2.meta.part_number).toBe('0123')
    expect(v2.kabelschau).toBe(2)
    const v1 = detectText("cables:\n  - {id: K1, length_mm: '120', from: {system: A, pin: 1}, to: {system: B}}\n").data as any
    expect(v1.cables[0].length_mm).toBe(120)
    expect(v1.cables[0].from.pin).toBe(1)
  })
})

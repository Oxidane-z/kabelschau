import { readdirSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import yaml from 'js-yaml'
import { detectData, detectText, isCompound } from '../src/fileFormat'
import { normalize } from '../src/doc'

// The same files and answers as tests/test_file_format.py: the editor and the command line agree.
const DIR = new URL('../../tests/fixtures/formats/', import.meta.url)
// read as Node reads text, keeping a byte order mark, to show that detectText ignores it
const text = (name: string) => readFileSync(new URL(name, DIR), 'utf8')
type Want = { format: string | null; status: string; codes: string[]; where?: string }
const EXPECTED = Object.fromEntries(Object.entries(JSON.parse(text('expected.json')) as Record<string, Want>)
  .filter(([k]) => !k.startsWith('_')))

describe('shared fixtures', () => {
  it('has an answer for every file', () => {
    expect(new Set(readdirSync(DIR).filter(n => n !== 'expected.json'))).toEqual(new Set(Object.keys(EXPECTED)))
  })

  for (const [name, want] of Object.entries(EXPECTED)) {
    it(name, () => {
      const got = detectText(text(name))
      expect([got.format, got.status]).toEqual([want.format, want.status])
      expect(got.issues.map(i => i.code)).toEqual(want.codes)
      if (want.where !== undefined) expect(got.issues[0].where).toBe(want.where)
      for (const issue of got.issues) {
        expect(Object.keys(issue).sort()).toEqual(['code', 'level', 'message', 'where'])
        expect(['error', 'warning']).toContain(issue.level)
      }
      expect(got.label).toBeTruthy()
      expect(got.status === 'supported').toBe(['kabelschau-1', 'kabelschau-2', 'kabelschau-3', 'kabelschau-4', 'kabelschau-5', 'wireviz', 'kicad-pcb', 'kicad-netlist'].includes(got.format ?? '') && !got.issues.some(i => i.level === 'error'))
      if (got.status !== 'supported') expect(got.issues.some(i => i.level === 'error')).toBe(true)
    })
  }
})

describe('isCompound', () => {
  it('knows an Altium document, which is not text, by its first bytes', () => {
    const file = (name: string) => new Uint8Array(readFileSync(new URL(name, DIR)))
    expect(['../altium/obc.PcbDoc', '../altium/obc.SchDoc', 'board.kicad_pcb', 'v2.yaml', 'empty.yaml'].map(n => isCompound(file(n)))).toEqual([true, true, false, false, false])
  })
})

describe('detectText', () => {
  it('hands back the parsed data of a file it can open', () => {
    expect(detectText(text('v2.yaml')).data).toEqual(yaml.load(text('v2.yaml')))
    expect((detectText(text('v2-bom.yaml')).data as { name: string }).name).toBe('With BOM')
    expect(detectText(text('board.kicad_pcb')).data).toBeUndefined()
  })

  it('calls a NUL byte a parse error', () => {
    expect(detectText('kabelschau: 2\nname: a\u0000b\n').issues.map(i => i.code)).toEqual(['parse-error'])
  })

  it('says where an S-expression breaks off', () => {
    expect(detectText(text('truncated.kicad_pcb')).issues[0].message).toContain('closing parenthesis')
    expect(detectText(text('unterminated-string.net')).issues[0].message).toContain('line 1')
    expect(detectText(text('broken.yaml')).issues[0].message).toContain('line')
  })

  it('writes the same messages as the command line where neither depends on a YAML parser', () => {
    // the Python side builds these from the same templates; see file_format.py
    expect(detectText(text('board.kicad_sch')).issues[0].message)
      .toBe("Recognized as a KiCad schematic. Kabelschau reads a board's netlist: export it from KiCad (File > Export > Netlist, KiCad format), or open the board (.kicad_pcb).")
    expect(detectText(text('mixed-v1-v2.yaml')).issues[0].message)
      .toBe('It matches more than one format: Kabelschau format 2 (topology), Kabelschau format 1 (cables).')
    expect(detectText(text('unknown-version.yaml')).issues[0].message)
      .toBe("'kabelschau: 99' is not a version this Kabelschau reads (it reads 2, 3, 4 and 5).")
  })
})

describe('detectData', () => {
  it('does not take a format 2 cable list for format 1', () => {
    const doc = yaml.load(text('v2.yaml')) as Record<string, unknown>
    doc.cables = [{ id: 'C1', type: '2-core', shield: true }]
    expect(detectData(doc).format).toBe('kabelschau-2')
    delete doc.kabelschau
    expect(detectData(doc).format).toBe('kabelschau-2')
  })

  it('sends the WireViz sample, that normalize alone opened as an empty harness, to the importer', () => {
    const data = yaml.load(text('wireviz.yml'))
    const blank = normalize(data)            // what the editor did before the check
    expect([blank.connectors.length, blank.wires.length]).toEqual([0, 0])
    expect(detectData(data).format).toBe('wireviz')
  })
})

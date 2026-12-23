import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../src/doc'
import { type DrawingSheet, drawingFiles, isDraft, printPage } from '../src/drawingSheets'
import { freeze, makePackage, verifyPackage } from '../src/package'
import { fromYaml } from '../src/store'
import { unzip, zip } from '../src/zip'
import { type TestEngine, startEngine } from './engine'
import { readPdf, words } from './pdfRead'

// The drawing on sheets of paper, by the real engine as the editor runs it: what it hands over and what
// goes in a package. How a sheet is laid out is measured in tests/test_drawing_sheets.py.
const read = (path: string) => fromYaml(readFileSync(new URL(path, import.meta.url), 'utf-8'))
const at = '2026-12-23T10:00:00.000Z', SIZE = { A4: [297, 210], A3: [420, 297] } as const

let engine: TestEngine, small: Doc, move: Doc, drawn: DrawingSheet[]
beforeAll(async () => {
  engine = await startEngine()
  small = read('../../examples/branch-demo/harness.yaml'); move = read('../../examples/move-iiia/harness.yaml')
  drawn = await engine.sheets(move, { date: '2026-12-23', paper: 'A3' })
}, 120_000)

describe('the drawing sheets', () => {
  it('are one SVG file each and one PDF, with a page of that paper for each sheet', async () => {
    for (const paper of ['A4', 'A3'] as const) {
      const got = await engine.sheets(small, { date: '2026-12-23', paper }), made = await drawingFiles(small, got, paper, at)
      expect(made.files.map(f => f.name)).toEqual([`${made.stem}.pdf`, ...got.map((_, i) => `${made.stem}-0${i + 1}.svg`)])
      expect([made.stem, made.draft, made.missing]).toEqual([`Branch_demo-drawing-${paper}`, false, []])
      const files = unzip(zip(made.files)), pages = readPdf(files[0].data).pages
      expect(pages).toHaveLength(got.length)
      for (const [i, p] of pages.entries()) {
        expect([Math.round(p.width), Math.round(p.height)]).toEqual(SIZE[paper])
        expect(words(p).join(' ')).toContain(`${i + 1} of ${got.length}`)
      }
    }
  })

  it('of a draft say so on every page of the PDF and in every file name, and a set that says so on some only is refused', async () => {
    expect(new Set(drawn.map(s => s.network)).size).toBeGreaterThan(5)
    const made = await drawingFiles(move, drawn, 'A3', at)
    expect(made.draft).toBe(true)
    for (const f of made.files) expect(f.name).toMatch(/-drawing-A3-draft(-\d\d\.svg|\.pdf)$/)
    const pages = readPdf((made.files[0] as { data: Uint8Array }).data).pages
    expect(pages).toHaveLength(drawn.length)
    for (const p of pages) expect(words(p).join(' ')).toMatch(/NOT FOR MANUFACTURE {1,2}· {1,2}5 TO CONFIRM/)
    expect(() => isDraft([{ ...drawn[0], svg: '<svg/>' }, ...drawn.slice(1)])).toThrow('Not every sheet')
    expect(isDraft([])).toBe(false)
  })

  it('print one to a piece of paper, at its size', () => {
    const page = printPage({ ...move, name: 'A <b>&' }, drawn, 'A3')
    expect(page).toContain('<title>A b></title>')
    expect(page).toContain('@page{size:A3 landscape;margin:0}')
    expect(page.match(/<svg [^>]*width="420mm" height="297mm"/g)).toHaveLength(drawn.length)
  })
})

describe('the drawing in a package', () => {
  const pack = (doc: Doc, o = {}) => makePackage(freeze(doc, engine.report(doc), at), engine, o)
  it('is a PDF of its sheets on the paper chosen for it, A3 if none is', async () => {
    for (const [o, paper] of [[{}, 'A3'], [{ drawingPaper: 'A4', paper: 'A3' }, 'A4']] as const) {
      const p = await pack(small, o), page = readPdf(p.files.find(f => f.name === 'Drawing.pdf')!.data).pages[0]
      expect([Math.round(page.width), Math.round(page.height)]).toEqual(SIZE[paper])
      expect(p.files.some(f => f.name.endsWith('.svg'))).toBe(false)
    }
  })

  it('comes as an SVG file for each sheet too when asked, a draft named and stamped as one', async () => {
    const p = await pack(move, { drawingSvg: true }), svg = p.files.filter(f => f.name.endsWith('.svg'))
    expect(svg.map(f => f.name)).toEqual(drawn.map((_, i) => `Drawing-draft-${String(i + 1).padStart(2, '0')}.svg`))
    for (const f of svg) expect(new TextDecoder().decode(f.data)).toContain('NOT FOR MANUFACTURE')
    expect((await verifyPackage(p.zip)).problems).toEqual([])
  }, 60_000)

  it('of a release has the revision as released, with the releases it follows', async () => {
    const parent = { name: small.name, revision: 'A', source_sha256: 'a'.repeat(64), package_sha256: '1'.repeat(64) }
    const doc = { ...small, meta: { ...small.meta, revision: 'B' }, parent } as Doc
    const past = [{ name: small.name, revision: 'A', released: '2026-10-01T09:00:00.000Z', by: 'R. One', why: 'First', sha256: '1'.repeat(64) }]
    const said = async (release: boolean) => {
      const report = engine.report(doc), r = report.release!
      const mark = { fingerprint: r.fingerprint!, rules: r.rules!, library: '', parent, review: { by: 'R. Two', why: 'Longer', fingerprint: r.fingerprint!, rules: r.rules! } }
      const p = await makePackage({ ...freeze(doc, report, at), ...(release ? { release: mark } : {}) }, engine, { releases: past })
      return readPdf(p.files.find(f => f.name === 'Drawing.pdf')!.data).pages.flatMap(words).join('|')
    }
    expect(await said(true)).toContain('B|released|2026-12-23|R. Two|Longer|revision A|A|released|2026-10-01|R. One|First')
    expect(await said(false)).toContain('B|checked|revision A|A|released|2026-10-01|R. One|First')
  })
})

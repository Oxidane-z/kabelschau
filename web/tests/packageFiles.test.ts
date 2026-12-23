import { readFileSync, readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../src/doc'
import { wrap } from '../src/documents'
import { wireEnds } from '../src/tables'
import { SOURCE, type Package, freeze, makePackage, verifyPackage } from '../src/package'
import { pdf, textWidth } from '../src/pdf'
import { fromYaml } from '../src/store'
import { unzip } from '../src/zip'
import { type TestEngine, startEngine } from './engine'
import { type Page, readPdf, words } from './pdfRead'

// The files of a manufacturing package, by the real engine, from the flight computer to sensor harness
// before its board was revised, with the revision taken and no wire moved, and rewired to follow it.
const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf-8')
const at = '2026-12-23T10:00:00.000Z', later = '2027-01-05T08:30:00.000Z'
const text = (p: Package, name: string) => new TextDecoder().decode(p.files.find(f => f.name === name)!.data)
const rows = (csv: string) => csv.trimEnd().split('\n').map(line => [...`,${line}`.matchAll(/,(?:"((?:[^"]|"")*)"|([^",]*))/g)].map(m => m[1]?.replace(/""/g, '"') ?? m[2]))
const records = (table: string[][]) => table.slice(1).map(r => Object.fromEntries(table[0].map((c, i) => [c, r[i]])))
const table = (p: Package, name: string) => records(rows(text(p, name)))
/** The cells of a workbook, each with whether it is a number. */
const sheet = (p: Package, name = 'BOM.xlsx') => {
  const xml = new TextDecoder().decode(unzip(p.files.find(f => f.name === name)!.data).find(f => f.name === 'xl/worksheets/sheet1.xml')!.data)
  return [...xml.matchAll(/<row [^>]*>(.*?)<\/row>/g)].map(([, row]) => {
    const cells: string[] = []
    for (const [, col, , v, t] of row.matchAll(/<c r="([A-Z]+)\d+" s="\d"( t="inlineStr")?>(?:<v>(.*?)<\/v>|<is><t[^>]*>(.*?)<\/t><\/is>)<\/c>/g))
      cells[[...col].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1] = v != null ? `#${v}` : t.replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    return cells
  })
}
const pages = (p: Package, name: string) => readPdf(p.files.find(f => f.name === name)!.data).pages
const scale = (p: Page) => p.lines.filter(l => Math.abs(l.from[1] - l.to[1]) < 1e-6).filter(l => { const w = Math.abs(l.to[0] - l.from[0]); return w > 99 && w < 101 })

let engine: TestEngine, before: Doc, accepted: Doc, followed: Doc
const make = (doc: Doc, o = {}, when = at) => makePackage(freeze(doc, engine.report(doc), when), engine, o)
beforeAll(async () => {
  engine = await startEngine()
  before = fromYaml(read('../../tests/fixtures/editor/package-fc.yaml'))
  const revised = (choice: string) => engine.call<Doc>('__import__("kabelschau.kicad", fromlist=["x"]).apply_update(a[0], [__import__("kabelschau.kicad", fromlist=["x"]).read_board(a[1], "fc-rev-c")["board"]], decisions={"fc-J1:moved": a[2]})["document"]',
    before, read('../../tests/fixtures/kicad/fc-rev-c.kicad_pcb'), choice)
  accepted = revised('accept'); followed = revised('follow')
}, 60_000)

describe('the files of a package', () => {
  it('are all there for a design that may be made, and none says draft', async () => {
    const p = await make(followed, { previous: before })
    expect(p.formal).toBe(true)
    expect(p.files.map(f => f.name)).toEqual([SOURCE, 'Formboard.pdf', 'Drawing.pdf', 'ICD.pdf', 'Changes.pdf', 'BOM.xlsx', 'Cutlist.csv', 'Cables.csv', 'Termination.csv', 'Labels.csv', 'Continuity.csv'])
    for (const f of p.files.filter(f => f.name.endsWith('.pdf'))) for (const page of readPdf(f.data).pages) expect(words(page).join(' ')).not.toMatch(/DRAFT|NOT FOR MANUFACTURE/)
    expect((await verifyPackage(p.zip)).problems).toEqual([])
    expect(p.manifest.previous).toMatchObject({ name: 'FC 线束', part_number: '00417', revision: 'A' })
  }, 20_000)                                                    // the first package reads the fonts too, which a busy computer takes longer for

  it('of a file with things the editor cannot use are a draft, and the design in it still has them', async () => {
    const source = read('../../tests/fixtures/editor/malformed.yaml'), p = await make(fromYaml(source))
    expect([p.formal, p.manifest.status]).toEqual([false, 'draft'])
    expect(text(p, SOURCE)).toContain(read('../../tests/fixtures/editor/malformed-saved.yaml').replace(/\r\n/g, '\n').trimEnd())
    for (const name of ['Cutlist-draft.csv', 'Termination-draft.csv', 'Continuity-draft.csv']) expect(rows(text(p, name))[0][0], name).toBe('NOT FOR MANUFACTURE')
    expect((await verifyPackage(p.zip)).problems).toEqual([])
  })

  it('have no list of changes without an earlier design, and the manifest says so', async () => {
    const p = await make(before)
    expect(p.files.map(f => f.name)).not.toContain('Changes.pdf')
    expect(p.manifest.notes.join()).toContain('no earlier design was given to compare with')
    expect(p.manifest.previous).toBeUndefined()
  })

  it('print 100 mm as 100 mm on every sheet, and a run as long as it says, on either paper', async () => {
    for (const [paper, wide] of [['A4', 297], ['A3', 420]] as const) {
      const made = pages(await make(before, { paper }), 'Formboard.pdf')
      expect(made.length).toBeGreaterThan(0)
      for (const p of made) {
        expect(Math.max(p.width, p.height)).toBeCloseTo(wide, 2)
        expect(scale(p)).toHaveLength(1)
        expect(Math.abs(scale(p)[0].to[0] - scale(p)[0].from[0])).toBeCloseTo(100, 3)
        // S1 is 250 mm: its centre line, wherever the sheets cut it
        const run = p.lines.filter(l => Math.abs(l.to[1] - l.from[1]) < 0.01 && Math.abs(l.to[0] - l.from[0]) > 1)
        expect(run.length).toBeGreaterThan(0)
      }
      const body = made[0].texts.find(t => t.text === 'S1 250')
      expect(body).toBeDefined()
    }
  })

  it('name every pin alike: interfaces, wire ends, cut list and tests', async () => {
    const p = await make(before), icd = pages(p, 'ICD.pdf').flatMap(words)
    const pins = ['fc-J1', 'sensor-J1'].flatMap(c => [1, 2, 3, 4].map(n => `${c}.${n}`))
    for (const pin of pins) expect(icd).toContain(pin)
    for (const r of table(p, 'Termination.csv')) expect(pins).toContain(r.at)
    for (const r of table(p, 'Cutlist.csv')) expect(pins).toEqual(expect.arrayContaining([r.from, r.to]))
    for (const r of table(p, 'Continuity.csv')) { expect(pins).toContain(r.from); if (r.expect === 'continuity') expect(pins).toContain(r.to); else expect(r.to).toBe('') }
    const wires = [...table(p, 'Cutlist.csv').map(r => r.wire), 'C1.s', 'S1']
    for (const r of table(p, 'Labels.csv')) expect(wires).toContain(r.where.replace(/\.(from|to)$/, ''))
    expect(icd.join(' ')).toContain('C1.s shield, held at this end only')
    expect(table(p, 'Continuity.csv').some(r => [r.from, r.to].includes('C1.s'))).toBe(false)      // no test of a far end it has not
  })

  it('know a cavity by its name, a connector by its mate, an end in no connector, and what comes with a finished assembly', async () => {
    const doc = fromYaml(`kabelschau: 4
name: Named
styles:
  - { id: s, model: Two, part: S-2, pincount: 3, pins: [VCC, RTN, NC], plug: P-1, terminals: [{ part: T-1, awg: [20, 28] }] }
  - { id: b, model: Bought, part: B-2, maker: M, pincount: 2, prebuilt: true }
connectors: [{ id: A, style: s }, { id: B, style: s }, { id: C, style: s }, { id: D, style: b }, { id: E, style: b }]
loose_ends: [{ id: L1, at: N1, finish: tinned, goes_to: cell 1 + }]
topology: { nodes: [{ id: N1, pos: [0, 90] }], segments: [{ id: S1, between: [A, B], length_mm: 100 }, { id: S2, between: [D, E], length_mm: 170 }, { id: S3, between: [A, N1], length_mm: 60 }] }
wires:
  - { id: W1, from: A.VCC, to: B.1, signal: P5, color: RD, awg: 24 }
  - { id: W2, from: A.2, to: L1, signal: RTN, color: BK, awg: 24 }
  - { id: K1, from: D.1, to: E.1, signal: X }
mates: [{ from: B, to: C, pins: { 1: 1, 2: 2 } }]
`)
    const p = await make(doc), icd = pages(p, 'ICD' + (p.formal ? '' : '-draft') + '.pdf').flatMap(words), of = (name: string) => table(p, name + (p.formal ? '' : '-draft') + '.csv')
    const report = engine.report(doc)
    for (const e of report.ends) expect(icd).toContain(e.at)
    expect(report.ends[0].at).toBe('A.VCC')
    expect(icd.join(' ')).toContain('no wire C.')
    expect(icd.join(' ')).toContain('plug P-1')
    expect(icd.join(' ')).toMatch(/K1 – – E\.1 fitted by its maker/)
    expect(of('Cutlist').map(r => r.wire)).toEqual(['W1', 'W2'])
    expect(of('Termination').find(r => r.at === 'L1')).toMatchObject({ wire: 'W2', terminal: '', kind: 'loose', finish: 'tinned', goes_to: 'cell 1 +', plug: '' })
    expect(icd.join(' ')).toMatch(/L1 N1 RTN W2 AWG 24 BK A\.RTN tinned/)
    expect(of('Continuity').find(r => r.to === 'L1')).toMatchObject({ from: 'A.RTN', expect: 'continuity', probe: expect.stringContaining('by hand') })
    // a bought cable's pins are taken, on the formboard as well, though nothing is crimped there
    const board = pages(p, 'Formboard' + (p.formal ? '' : '-draft') + '.pdf').flatMap(words).join(' ')
    expect(board).toMatch(/1 K1 X E\.1/)
    expect(board).not.toMatch(/1 – empty/)
    expect(of('Termination').filter(r => r.end !== 'plug').map(r => r.wire)).toEqual(['W1', 'W1', 'W2', 'W2'])
    expect(of('Termination').filter(r => r.end === 'plug').map(r => [r.at, r.plug])).toEqual(report.plugs.map(x => [x.at, 'P-1']))
    for (const x of report.plugs) expect(icd).toContain(x.at)
  })

  it('say which cable a housing comes on, by its own number, and list a bare lead of it once', async () => {
    const doc = fromYaml(`kabelschau: 5
name: Bought
styles: [{ id: h, model: Header, maker: Acme, part: H-4, pincount: 2 }]
connectors: [{ id: A, style: h }, { id: B, style: h }, { id: C, style: h }]
topology: { nodes: [{ id: N1, pos: [0, 90] }], segments: [{ id: S1, between: [A, N1], length_mm: 300 }, { id: S2, between: [B, C], length_mm: 100 }] }
loose_ends: [{ id: L1, at: N1, finish: tinned }]
finished_cables: [{ id: F1, ends: [A, N1], maker: Samtec, part: ARC-12, length_mm: 300 }]
wires: [{ id: W1, from: A.1, to: L1, color: RD, awg: 28 }, { id: W2, from: B.1, to: C.1, color: BK, awg: 28 }]
`)
    const p = await make(doc), icd = pages(p, 'ICD' + (p.formal ? '' : '-draft') + '.pdf').flatMap(words).join(' ')
    expect(icd).toContain('Housing: Acme, H-4, Header (comes on finished cable F1: Samtec, ARC-12).')
    expect(icd.match(/finished cable F1/g)).toHaveLength(1)                 // B and C are made here
    expect(icd.match(/L1 N1/g)).toHaveLength(1)
    expect(wireEnds(engine.report(doc)).map(e => [e.wire, e.at, !!e.bought]).sort()).toEqual([['W1', 'A.1', true], ['W1', 'L1', false], ['W2', 'B.1', false], ['W2', 'C.1', false]])
  })

  it('agree on how much there is of everything', async () => {
    for (const doc of [before, followed]) {
      const p = await make(doc), [head, ...body] = sheet(p), bom = body.map(r => Object.fromEntries(head.map((c, i) => [c, r[i] ?? ''])))
      const cut = table(p, 'Cutlist.csv'), ends = table(p, 'Termination.csv')
      const loose = cut.filter(r => !r.cable), sum = (list: { qty: string }[]) => list.reduce((n, r) => n + Number(r.qty.slice(1)), 0)
      expect(sum(bom.filter(r => r.kind === 'wire') as never)).toBe(loose.reduce((n, r) => n + Number(r.cut_mm), 0))
      expect(sum(bom.filter(r => r.kind === 'terminal') as never)).toBe(new Set(ends.filter(r => r.terminal).map(r => r.at)).size)      // two wires can share one
      expect(sum(bom.filter(r => r.kind === 'cable') as never)).toBe(table(p, 'Cables.csv').reduce((n, r) => n + Number(r.cut_mm), 0))
      expect(table(p, 'Cables.csv').map(r => r.wires)).toEqual([cut.filter(r => r.cable).map(r => r.wire).join(', ')])
      expect(bom.find(r => r.kind === 'cable')).toMatchObject({ part: '0034302', qty: '#250' })                     // a number as a number, a part number with its zeros
    }
  })

  it('come out the same from the design in the package, but for when they were made', async () => {
    for (const doc of [before, followed]) {
      const first = await make(doc), again = await make((await verifyPackage(first.zip)).doc!, {}, later)
      expect(again.files.map(f => f.name)).toEqual(first.files.map(f => f.name))
      for (const f of first.files.filter(f => /csv|yaml/.test(f.name))) expect(text(again, f.name)).toBe(text(first, f.name))
      expect(sheet(again)).toEqual(sheet(first))
      const said = (p: Package, name: string) => pages(p, name).map(q => words(q).map(t => t.replace(/20\d\d-\d\d-\d\d( \d\d:\d\d UTC)?/, 'when')))
      for (const name of ['Formboard.pdf', 'Drawing.pdf', 'ICD.pdf']) expect(said(again, name)).toEqual(said(first, name))
      expect(again.manifest.created).not.toBe(first.manifest.created)
    }
  })

  it('of a design that joins a ground and a supply are all drafts, each file by itself', async () => {
    const p = await make(accepted, { previous: before }), why = '2 to fix'
    expect([p.formal, p.manifest.status, p.manifest.warning, p.stem]).toEqual([false, 'draft', `DRAFT, NOT FOR MANUFACTURE: ${why}`, 'FC-package-draft'])
    for (const f of p.files) {
      expect(f.name === SOURCE || f.name.includes('-draft.')).toBe(true)
      if (f.name.endsWith('.csv')) for (const [i, r] of rows(text(p, f.name)).entries()) expect(r[0]).toBe(i ? `DRAFT: ${why}` : 'NOT FOR MANUFACTURE')
      if (f.name.endsWith('.pdf')) for (const page of readPdf(f.data).pages) expect(words(page).join(' ')).toContain('NOT FOR MANUFACTURE')
    }
    for (const [i, r] of sheet(p, 'BOM-draft.xlsx').entries()) expect(r[0]).toBe(i ? `DRAFT: ${why}` : 'NOT FOR MANUFACTURE')
    expect(text(p, SOURCE)).toMatch(/^# DRAFT, NOT FOR MANUFACTURE: 2 to fix\n/)
    expect((await verifyPackage(p.zip)).doc?.wires).toHaveLength(4)
  })

  it('say what a revision changed: the two wires moved, before and after, and their tests', async () => {
    const seen = pages(await make(followed, { previous: before }), 'Changes.pdf').flatMap(words), all = seen.join(' ')
    expect(all).toContain('W1 changed from fc-J1.1 fc-J1.4')
    expect(all).toContain('W4 changed from fc-J1.4 fc-J1.1')
    expect(all).toContain('W2 changed from_board')                                                  // not moved: the board calls J1 J7 now
    expect(all).not.toMatch(/W[23] changed from fc/)
    const kept = pages(await make(accepted, { previous: before }), 'Changes-draft.pdf').flatMap(words).join(' ')
    expect(kept).not.toMatch(/W\d changed from fc/)
    expect(kept).toContain('fc-J1.1 changed board net +3V3 GND')
  })

  it('K28 of MOVE-IIIa with its 5V and GND swapped: its two wires and their tests, and nothing else of the 241', async () => {
    const doc = fromYaml(read('../../examples/move-iiia/harness.yaml')), swap: Record<string, string> = { 'PLSB-4.1': 'PLSB-4.2', 'PLSB-4.2': 'PLSB-4.1' }
    const next = { ...doc, wires: doc.wires.map(w => (['K28-1', 'K28-2'].includes(w.id) ? { ...w, from: swap[w.from] ?? w.from, to: swap[w.to] ?? w.to } : w)) }
    const p = await make(next, { previous: doc }), name = p.formal ? '' : '-draft'
    const seen = pages(p, `Changes${name}.pdf`).flatMap(words), icd = new Set(pages(p, `ICD${name}.pdf`).flatMap(words))
    expect(doc.wires).toHaveLength(241)
    expect([...new Set(seen.flatMap(t => t.match(/\bK\d+-\d+\b/g) ?? []))].sort()).toEqual(['K28-1', 'K28-2'])
    const pins = [...new Set(seen.filter(t => /^[\w-]+\.\d+$/.test(t)))]
    expect(pins).toEqual(expect.arrayContaining(['PLSB-4.1', 'PLSB-4.2']))
    for (const pin of pins) expect(icd).toContain(pin)
  }, 60_000)

  it('show text the PDF fonts lack: drawn, or as its codes with a note, never dropped', async () => {
    const p = await make(before), icd = pages(p, 'ICD.pdf').flatMap(words).join(' ')
    expect(icd).toContain('[U+7EBF U+675F]')
    expect(icd).toMatch(/Sensor, 100 {1,2}\[U\+03A9\]/)
    expect(p.manifest.notes.join('\n')).toMatch(/ICD\.pdf prints the codes of letters it could not draw: .*线束.*Ω/)
    expect(sheet(p).flat()).not.toContain('undefined')
    const asked: string[] = [], missing = new Set<string>()
    const drawn = readPdf(await pdf(['<svg width="50mm" height="20mm" viewBox="0 0 50 20"><text x="2" y="9" font-size="4">R 线束 = 100 Ω</text></svg>'], { title: 'x', at, missing,
      draw: (s, ems) => { asked.push(s); return { w: Math.ceil(ems * 8), h: 8, bits: new Uint8Array(Math.ceil(ems) * 8).fill(255) } } }))
    expect([asked, drawn.pages[0].hidden, missing.size]).toEqual([['线束', 'Ω'], ['线束', 'Ω'], 0])                 // drawn, and still there to search for
    expect(words(drawn.pages[0])).toEqual(['R ', ' = 100 '])
    expect(drawn.raw).toContain('/ImageMask true')
  })

  it('can be made of every design among the fixtures, and each reads back', async () => {
    const dir = new URL('../../tests/fixtures/editor/', import.meta.url)
    for (const name of readdirSync(dir).filter(f => f.endsWith('.yaml'))) {
      const doc = fromYaml(readFileSync(new URL(name, dir), 'utf-8'))
      const p = await make(doc, { previous: doc }).catch(e => { throw new Error(`${name}: ${e.message}`) })
      expect((await verifyPackage(p.zip)).problems, name).toEqual([])
    }
  }, 120_000)

  it('are not made at all when a drawing holds what the PDF cannot show', async () => {
    const one = (svg: string) => [{ sheet: 1, of: 1, network: '', svg }]
    const strange = { ...engine, sheets: async () => one('<svg width="10" height="10" viewBox="0 0 10 10"><image href="x.png"/></svg>') }
    await expect(makePackage(freeze(before, engine.report(before), at), strange)).rejects.toThrow('does not know <image>')
    const curved = { ...engine, sheets: async () => one('<svg width="10" height="10" viewBox="0 0 10 10"><path d="M0,0 C1,1 2,2 3,3" stroke="#000"/></svg>') }
    await expect(makePackage(freeze(before, engine.report(before), at), curved)).rejects.toThrow('path command C')
    const unstamped = { ...engine, sheets: () => engine.sheets(before) }
    await expect(makePackage(freeze(accepted, engine.report(accepted), at), unstamped)).rejects.toThrow('does not say that the design is a draft')
  })
})

describe('the papers', () => {
  it('break a long cell into lines that fit, with every letter kept', () => {
    for (const s of ['503765-0098, 504052-0098/504051-0601', 'AVERYLONGPARTNUMBERWITHOUTANYPLACETOBREAKIT0123456789', '线束线束线束线束', '']) {
      const lines = wrap(s, 20)
      for (const line of lines) expect(textWidth(line, 2.35)).toBeLessThanOrEqual(20)
      expect(lines.join('').replace(/\s/g, '')).toBe(s.replace(/\s/g, ''))
    }
  })
  it('put no text over another, and none off the page', async () => {
    const long = { ...before, name: 'A name that goes on and on '.repeat(9), wires: before.wires.map((w, i) => (i ? w : { ...w, signal: 'A_SIGNAL_NAME_LONGER_THAN_ITS_COLUMN_IS_WIDE' })) }
    const p = await make(long, { previous: before })
    expect(p.files.some(f => f.name.startsWith('ICD'))).toBe(true)
    for (const page of p.files.filter(f => /^(ICD|Changes)/.test(f.name)).flatMap(f => readPdf(f.data).pages)) {
      for (const [i, a] of page.texts.entries()) {
        expect(a.x).toBeGreaterThan(5)
        for (const b of page.texts.slice(i + 1)) if (Math.abs(a.y - b.y) < 0.7 * Math.min(a.size, b.size) && a.x < b.x) expect(a.x + textWidth(a.text, a.size, a.bold, a.mono)).toBeLessThan(b.x + 0.1)
      }
    }
  })
})

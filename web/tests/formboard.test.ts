import { describe, expect, it } from 'vitest'
import { type Doc, type Report, emptyDoc } from '../src/doc'
import { demoDoc } from '../src/demo'
import { NAIL_PITCH, OVERLAP, TIE_PITCH, TOLERANCE, type Tiling, board, formboard, sheet, sheetName, shown, tiling } from '../src/formboard'
import { distances, tightest } from '../src/routing'
import { lengthPreview } from '../src/lengthPreview'
import { fromYaml } from '../src/store'

/** What the engine would say about the demo, as far as the formboard uses it. */
const report = (doc: Doc): Report => ({
  segment_load: Object.fromEntries(doc.topology.segments.map(s => [s.id, ['W1', 'W2', 'W3']])),
  segments: Object.fromEntries(doc.topology.segments.map(s => [s.id, { wires: 3, diameter_mm: 2, min_bend_mm: 12 }])),
  labels: [{ label: 'L1', text: 'KS-DEMO-01 rev A', kind: 'wrap', where: 'S1', at_mm: 30, run_mm: 120, part: '', maker: '' }],
  routes: Object.fromEntries(doc.wires.map(w => [w.id, []])),
  ends: doc.wires.flatMap(w => (['from', 'to'] as const).map(end => ({ wire: w.id, end, at: w[end], signal: w.signal ?? '', color: w.color ?? '',
    awg: w.awg ?? null, mm2: null, gauge: w.awg != null ? `AWG ${w.awg}` : '', terminal: w[end].startsWith('SP') ? '' : '503765-0098', seal: '', strip_mm: null, shared: '' }))),
} as unknown as Report)

describe('the formboard', () => {
  const doc = demoDoc(), rep = report(doc), b = board(doc, rep)!

  it('draws every run as long as its segment says, in millimetres', () => {
    expect(b.runs.map(r => r.id)).toEqual(doc.topology.segments.map(s => s.id))
    for (const r of b.runs) {
      const len = distances(r.pts)
      expect(r.nts).toBe(false)
      expect(Math.abs(len[len.length - 1] - r.length_mm!) / r.length_mm!).toBeLessThan(0.005)
      expect(r.drawn_mm).toBeCloseTo(len[len.length - 1])
    }
    // everything lies on the board
    for (const p of b.runs.flatMap(r => r.pts)) {
      expect(p[0]).toBeGreaterThan(0); expect(p[0]).toBeLessThan(b.width)
      expect(p[1]).toBeGreaterThan(0); expect(p[1]).toBeLessThan(b.height)
    }
    expect(b.outlines.map(o => o.id).sort()).toEqual([...doc.connectors.map(c => c.id), 'notes'].sort())
    expect(b.body).toContain('>S1  120<')
    expect(b.body).toContain('L1 “KS-DEMO-01 rev A” @ 30')
    expect(b.body).toContain('splice SP2, SP3')
    expect(b.body).toContain('>fold<')
  })

  it('cuts the board into overlapping sheets that keep the connectors whole', () => {
    for (const paper of ['A4', 'A3'] as const) {
      const t = tiling(b, paper), [pw, ph] = shown(paper, t.landscape)
      expect(t.split).toEqual([])
      // the sheets reach across the whole board, moved as it is
      expect((t.cols - 1) * (pw - OVERLAP) + pw).toBeGreaterThanOrEqual(b.width + t.shift[0])
      expect((t.rows - 1) * (ph - OVERLAP) + ph).toBeGreaterThanOrEqual(b.height + t.shift[1])
      // every point of every run is on a sheet that is printed
      for (const p of b.runs.flatMap(r => r.pts)) {
        expect(t.used.some(([i, j]) => {
          const x = i * (pw - OVERLAP) - t.shift[0], y = j * (ph - OVERLAP) - t.shift[1]
          return p[0] >= x && p[0] <= x + pw && p[1] >= y && p[1] <= y + ph
        })).toBe(true)
      }
    }
    expect(tiling(b, 'A3').used.length).toBeLessThanOrEqual(tiling(b, 'A4').used.length)
  })

  it('makes a sheet of the paper\'s size with a check scale, its name and its neighbours', () => {
    const t = tiling(b, 'A4'), [i, j] = t.used[0]
    const svg = sheet(b, t, i, j, 'Demo')
    expect(svg).toMatch(t.landscape ? /width="297mm" height="210mm" viewBox="0 0 297 210"/ : /width="210mm" height="297mm" viewBox="0 0 210 297"/)
    expect(svg).toContain('100 mm: measure this before use')
    expect(svg).toMatch(/H\d+(\.\d+)? /)                       // the scale's line
    expect(svg).toContain(`sheet ${sheetName(i, j)}, one of ${t.used.length}`)
    expect(svg).toContain('print at 100 %')
    if (t.cols > 1 || t.rows > 1) expect(svg).toContain('edge of ')
    const made = formboard(doc, rep, 'A4', 'demo')!
    expect(made.files.map(f => f.name)).toEqual([...t.used.map(([a, c]) => `demo-formboard-A4-${sheetName(a, c)}.svg`), 'demo-formboard-whole.svg'])
    expect(made.nts).toEqual([])
    expect(made.files.every(f => f.text.startsWith('<svg') && f.text.endsWith('</svg>'))).toBe(true)
  })

  it('lists beside each connector what goes in every cavity', () => {
    const table = b.tables.find(t => t.id === 'J1')!
    expect(table.rows[0]).toEqual(['PIN', 'WIRE', 'COLOUR', 'SIZE', 'SIGNAL', 'TO', 'TERMINAL'])
    const w = doc.wires.find(x => x.from === 'J1.1')!
    expect(table.rows[1]).toEqual(['1', w.id, w.color ?? '', String(w.awg ?? ''), w.signal ?? '', w.to, '503765-0098'])
    // every wire end at the connector has a row, and the board draws them
    expect(table.rows.length - 1).toBeGreaterThanOrEqual(doc.wires.filter(x => x.from.startsWith('J1.') || x.to.startsWith('J1.')).length)
    expect(b.tables.map(t => t.id).sort()).toEqual(doc.connectors.map(c => c.id).sort())
    expect(b.body).toContain('>TERMINAL<')
  })

  it('marks nails in pairs on both sides of every run, never further apart than the pitch', () => {
    for (const r of b.runs) {
      const mine = b.nails.filter(n => n.run === r.id)
      expect(mine.length).toBeGreaterThanOrEqual(2)
      expect(mine.length % 2).toBe(0)
      // each nail lies beside the centre line, not on it and not far from it
      for (const n of mine) {
        const near = Math.min(...r.pts.map(p => Math.hypot(p[0] - n.at[0], p[1] - n.at[1])))
        expect(near).toBeLessThan(6)
      }
      expect(mine.length / 2).toBeGreaterThanOrEqual(Math.floor(r.drawn_mm / NAIL_PITCH))
    }
  })

  it('bends no run tighter than its bundle allows, in millimetres', () => {
    for (const r of b.runs) {
      expect(r.tight).toBe(false)
      const seg = doc.topology.segments.find(s => s.id === r.id)!
      if (!seg.fold) expect(tightest(r.pts)).toBeGreaterThanOrEqual(12 * 0.98)
    }
    // the preview alone keeps the lengths when asked for a radius
    const asked = lengthPreview(doc, rep.segment_load, Object.fromEntries(doc.topology.segments.map(s => [s.id, 13])))
    expect(asked.approximate).toEqual([])
    expect(lengthPreview(doc, rep.segment_load).approximate).toEqual([])
  })

  it('draws a covering from where it starts to where it stops, and ties the bare runs', () => {
    const wrapped = doc.topology.segments.filter(s => s.covering)
    expect(wrapped.length).toBeGreaterThan(0)
    expect(b.covers.map(c => c.run).sort()).toEqual(wrapped.map(s => s.id).sort())
    for (const c of b.covers) {
      const r = b.runs.find(x => x.id === c.run)!
      expect(c.from_mm).toBeGreaterThan(0)
      expect(c.to_mm).toBeLessThan(r.drawn_mm)
      expect(b.body).toContain(`${c.covering} ${Math.round(c.from_mm)} to ${Math.round(c.to_mm)}`)
      expect(b.ties.some(t => t.run === c.run)).toBe(false)
    }
    for (const r of b.runs.filter(x => !b.covers.some(c => c.run === x.id))) {
      const at = b.ties.filter(t => t.run === r.id).map(t => t.at_mm)
      expect(at.length).toBeGreaterThanOrEqual(2)
      for (let i = 1; i < at.length; i++) expect(at[i] - at[i - 1]).toBeLessThanOrEqual(TIE_PITCH + 0.01)
      expect(at[0]).toBeGreaterThan(0)
      expect(at[at.length - 1]).toBeLessThan(r.drawn_mm)
    }
  })

  it('carries the notes and four marks whose diagonals check the joined board', () => {
    expect(b.body).toContain('NOTES')
    expect(b.body).toContain(TOLERANCE)
    const own = board({ ...doc, meta: { ...doc.meta, length_tolerance: '+5/-0 mm' } }, rep)!
    expect(own.body).toContain('Length tolerance: +5/-0 mm.')
    expect(own.body).not.toContain(TOLERANCE)
    expect(b.body).toContain(`both ${Math.round(b.diagonal * 10) / 10} mm`)
    for (const mark of 'ABCD') expect(b.body).toContain(`>${mark}<`)
    expect(Math.hypot(b.marks[1][0] - b.marks[0][0], b.marks[1][1] - b.marks[0][1])).toBeCloseTo(b.diagonal)
    expect(Math.hypot(b.marks[3][0] - b.marks[2][0], b.marks[3][1] - b.marks[2][1])).toBeCloseTo(b.diagonal)
    // every mark is on a sheet that is printed
    for (const paper of ['A4', 'A3'] as const) {
      const t = tiling(b, paper), [pw, ph] = shown(paper, t.landscape)
      for (const p of b.marks) expect(t.used.some(([i, j]) => {
        const x = i * (pw - OVERLAP) - t.shift[0], y = j * (ph - OVERLAP) - t.shift[1]
        return p[0] >= x && p[0] <= x + pw && p[1] >= y && p[1] <= y + ph
      })).toBe(true)
    }
    const t = tiling(b, 'A4'), [i, j] = t.used[0]
    expect(sheet(b, t, i, j, 'Demo')).toMatch(/shows x -?\d+ to -?\d+, y -?\d+ to -?\d+ mm of the board/)
  })

  it('keeps the title, the scale and the map off the part of the board a sheet shows', () => {
    for (const paper of ['A4', 'A3'] as const) for (const [i, j] of tiling(b, paper).used) {
      const svg = sheet(b, tiling(b, paper), i, j, 'Demo'), [x, y, w, h] = /<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"\/><\/clipPath>/.exec(svg)!.slice(1).map(Number)
      const own = svg.slice(svg.lastIndexOf('</g></g>', svg.indexOf('FORMBOARD 1:1')))
      const at = [...own.matchAll(/<(?:text|rect) x="([\d.]+)" y="([\d.]+)"/g)].map(m => [Number(m[1]), Number(m[2])])
      expect(at.length).toBeGreaterThan(5)
      for (const p of at) expect(p[0] > x && p[0] < x + w && p[1] > y && p[1] < y + h).toBe(false)
      // nor is a neighbour's edge named under something drawn after it
      const named = [...own.matchAll(/<text x="([\d.]+)" y="([\d.]+)"[^>]*>edge of/g)].map(m => [Number(m[1]), Number(m[2]), m.index])
      for (const [tx, ty, i] of named) for (const [, rx, ry, rw, rh] of [...own.slice(i).matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map(m => m.map(Number)))
        expect(tx < rx + rw && tx + 12 > rx && ty > ry && ty - 1.6 < ry + rh, `edge named at ${tx},${ty}`).toBe(false)
    }
  })

  it('finds a place of its own for every table of a crowded board, and says whose it is', () => {
    const n = 14, ids = Array.from({ length: n }, (_, i) => i + 1), pins = Array.from({ length: 16 }, (_, i) => i + 1)
    const crowd = fromYaml(`kabelschau: 2
name: Crowd
connectors:
${ids.flatMap(i => [`  - { id: L${i}, pincount: 16, pos: [0, ${i * 160}], exit: right }`, `  - { id: R${i}, pincount: 16, pos: [2000, ${i * 160}], exit: left }`]).join('\n')}
topology:
  segments:
${ids.map(i => `    - { id: S${i}, between: [L${i}, R${i}], length_mm: 120 }`).join('\n')}
wires:
${ids.flatMap(i => pins.map(p => `  - { id: W${i}-${p}, from: L${i}.${p}, to: R${i}.${p} }`)).join('\n')}
`)
    const made = board(crowd, report(crowd))!
    const boxes = [...made.body.matchAll(/<rect x="(-?[\d.]+)" y="(-?[\d.]+)" width="([\d.]+)" height="51" fill="#fff"/g)].map(m => m.slice(1).map(Number))
    expect(boxes).toHaveLength(2 * n)
    for (const [i, a] of boxes.entries()) for (const c of boxes.slice(i + 1))
      expect(a[0] < c[0] + c[2] && c[0] < a[0] + a[2] && a[1] < c[1] + 51 && c[1] < a[1] + 51).toBe(false)
  })

  it('stamps every sheet of a design that has errors', () => {
    const bad = { ...rep, issues: [{ level: 'error', code: 'bad-awg', where: 'W1', message: 'x' }, { level: 'warning', code: 'no-length', where: 'S1', message: 'y' }] } as unknown as Report
    const made = formboard(doc, bad, 'A4', 'demo')!
    for (const f of made.files) expect(f.text).toContain('NOT FOR MANUFACTURE · 1 error<')
    for (const f of formboard(doc, rep, 'A4', 'demo')!.files) expect(f.text).not.toContain('NOT FOR MANUFACTURE')
  })

  it('marks a run without a length, and has nothing to draw when none has one', () => {
    const loose = { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.map(s => (s.id === 'S4' ? { ...s, length_mm: null } : s)) } } as Doc
    const made = formboard(loose, report(loose), 'A4', 'x')!
    expect(made.nts).toEqual(['S4'])
    expect(made.files[made.files.length - 1].text).toContain('S4  no length  NTS')
    expect(made.files[made.files.length - 1].text).toContain('stroke-dasharray="3 2"')
    expect(formboard(emptyDoc(), null, 'A4', 'x')).toBeNull()
  })

  it('says when a bend is drawn tighter than the bundle allows', () => {
    const stiff = { ...rep, segments: Object.fromEntries(Object.entries(rep.segments).map(([id, v]) => [id, { ...v, min_bend_mm: 500 }])) } as Report
    expect(formboard(doc, stiff, 'A4', 'x')!.tight.length).toBeGreaterThan(0)
  })
})

describe('a formboard of more than 26 columns', () => {
  const doc = demoDoc(), b = board(doc, report(doc))!
  // every sheet's name, as its title says it
  const named = (svg: string) => /sheet (\w+), one of/.exec(svg)?.[1]

  it('names the columns A to Z, then AA, AB and on, as a spreadsheet does', () => {
    expect([0, 1, 25, 26, 27, 51, 52, 701, 702].map(i => sheetName(i, 0))).toEqual(['A1', 'B1', 'Z1', 'AA1', 'AB1', 'AZ1', 'BA1', 'ZZ1', 'AAA1'])
    expect(sheetName(26, 1)).toBe('AA2')
  })

  it('27 columns by 2 rows: 54 sheets, each its own name, its neighbours named on it', () => {
    const t: Tiling = { paper: 'A4', landscape: true, cols: 27, rows: 2, shift: [0, 0], split: [],
      used: Array.from({ length: 54 }, (_, k) => [k % 27, Math.floor(k / 27)] as [number, number]) }
    const sheets = new Map(t.used.map(([i, j]) => [sheetName(i, j), sheet(b, t, i, j, 'Wide')]))
    expect(sheets.size).toBe(54)
    for (const [name, svg] of sheets) expect(named(svg)).toBe(name)
    expect(sheets.get('Z1')).toContain('sheet Z1, one of 54')
    // Z1 has AA1 to its right and Z2 below; AA1 has Z1 to its left and AA2 below
    expect(sheets.get('Z1')).toContain('>edge of AA1<')
    expect(sheets.get('Z1')).toContain('>edge of Z2<')
    expect(sheets.get('AA1')).toContain('>edge of Z1<')
    expect(sheets.get('AA1')).toContain('>edge of AA2<')
    expect(sheets.get('AA2')).toContain('>edge of AA1<')
    expect(sheets.get('AA1')).not.toContain('>edge of A1<')
    // the map of all the sheets on each names every one of them once
    const map = [...sheets.get('AA1')!.matchAll(/text-anchor="middle" fill="#(?:fff|000)">(\w+)</g)].map(m => m[1])
    expect(map).toEqual([...sheets.keys()])
  })

  it('a board 27 sheets long: no two files of the ZIP have one name', () => {
    const long = fromYaml(`kabelschau: 2
name: Long
connectors:
  - { id: J1, pincount: 1, pos: [0, 0], exit: right }
  - { id: J2, pincount: 1, pos: [600, 0], exit: left }
topology:
  nodes: []
  segments:
    - { id: S1, between: [J1, J2], length_mm: 7100 }
wires:
  - { id: W1, from: J1.1, to: J2.1 }
`)
    const made = formboard(long, report(long), 'A4', 'long')!
    expect(made.tiling.cols).toBeGreaterThan(26)
    const names = made.files.map(f => f.name)
    expect(new Set(names).size).toBe(names.length)
    expect(names.length).toBe(made.tiling.used.length + 1)
    const last = made.tiling.used.find(([i]) => i === made.tiling.cols - 1)!
    expect(names).toContain(`long-formboard-A4-${sheetName(...last)}.svg`)
    expect(names.some(n => /-A[A-Z]\d+\.svg$/.test(n))).toBe(true)
  })
})

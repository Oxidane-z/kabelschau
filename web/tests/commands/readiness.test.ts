// What an export still lacks, as a program reads it, and every row of the bill of materials completed through the commands.
import { beforeAll, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { numbered } from '../../src/bought'
import { type Doc, normalize } from '../../src/doc'
import type { LackingRow, Readiness, Report } from '../../src/model/report'
import { load } from '../../src/yamlRead'
import type { TestEngine } from '../engine'
import { commandEngine, text } from './engine'

const read = (path: string) => normalize(load(text(path)) as Partial<Doc>)
const demo = read('examples/picolock-demo/harness.yaml')
let python: TestEngine, engine: Awaited<ReturnType<typeof commandEngine>>['engine']
beforeAll(async () => { ({ python, engine } = await commandEngine()) }, 60_000)
const ready = (d: Doc): Readiness => python.report(d).readiness!
const run = async (d: Doc, id: string, args: object): Promise<any> => execute({ doc: d, engine }, id as never, args as never)
const did = async (d: Doc, id: string, args: object): Promise<Doc> => { const r = await run(d, id, args); if (!r.ok) throw new Error(`${r.code}: ${r.message}`); return r.doc ?? d }
/** What part.give calls the thing that a need names. */
const KIND: Record<string, string> = { wire: 'wire', cable: 'cable', segment: 'covering', finished_cable: 'finished', style: 'model', part: 'part' }

/** Gives a row all that it lacks, as someone who sees only docs/commands.md would, from its needs alone. */
async function complete(d: Doc, row: LackingRow): Promise<Doc> {
  for (const { what, needs } of row.lacks) {
    if (needs.every(n => n.field === 'finished_cable')) {               // it is described with all there is to say, once
      for (const n of needs) {
        if (d.finished_cables?.some(f => f.ends.includes(n.id))) continue
        const ends = python.report(d).bom.find(b => b.finished && b.refs.includes(n.id))!.refs
        d = await did(d, 'finished.add', { ends: ends.length > 2 ? ends.slice(ends.indexOf(n.id), ends.indexOf(n.id) + 2) : ends, part: 'PN-1', length_mm: 123 })
      }
    } else if (what === 'part number' && needs[0].field === 'style') {
      d = await did(d, 'style.add', { model: 'Given', pins: 9, part: 'PN-1' })
      for (const n of needs) d = await did(d, 'connector.set', { id: n.id, style: d.styles.at(-1)!.id })
    } else if (what === 'part number') d = await did(d, 'part.give', { kind: KIND[needs[0].kind], ids: needs.map(n => n.id), part: 'PN-1' })
    else for (const n of needs) d = n.kind === 'segment' ? await did(d, 'segment.set', { id: n.id, length_mm: 123 }) : await did(d, 'finished.set', { id: n.id, length_mm: 123 })
  }
  return d
}

describe('design.readiness', () => {
  it('gives the block of the report, and how far the design is', async () => {
    const r = await run(demo, 'design.readiness', {})
    expect(r.value).toEqual({ readiness: ready(demo), state: 'checked', needs: python.report(demo).release!.needs })
    expect([r.value.readiness.may_be_made, r.value.readiness.to_order.rows, r.value.readiness.to_order.lacking.length]).toEqual([true, 18, 11])
    expect((await run(demo, 'report.get', { sections: ['readiness'] })).value.report).toEqual({ readiness: ready(demo) })
  })
  it('counts the nets that could not be judged as the list of problems does', async () => {
    for (const path of ['examples/picolock-demo/harness.yaml', 'tests/fixtures/editor/erc-through.yaml', 'tests/fixtures/editor/package-fc.yaml']) {
      const d = read(path)
      expect((await run(d, 'issues.list', {})).value.nets_not_judged, path).toBe(ready(d).nets.undecided.length)
    }
  })
  it('one part number given by a command takes exactly one row off', async () => {
    const row = ready(demo).to_order.lacking[0]
    expect(row).toMatchObject({ kind: 'cable', lacks: [{ what: 'part number', needs: [{ kind: 'cable', id: 'C1', field: 'part' }] }] })
    const next = await did(demo, 'part.give', { kind: 'cable', ids: ['C1'], maker: 'Acme', part: 'C-4' })
    expect([ready(next).to_order.rows, ready(next).to_order.lacking.length]).toEqual([18, 10])
    expect(python.report(next).release!.formal).toBe(true)
  })
})

describe('every row that cannot be ordered', () => {
  const HOUSING = { kabelschau: 5, name: 'Rows', styles: [{ id: 'h', model: 'Housing', pincount: 4 }, { id: 'c', model: 'Ready cable', pincount: 2, prebuilt: true }],
    connectors: [{ id: 'J1', style: 'h' }, { id: 'J2', pincount: 4 }, { id: 'J3', style: 'c' }, { id: 'J4', style: 'c' }, { id: 'J5', style: 'h' }, { id: 'J6', style: 'h' }],
    topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], covering: 'braid' }, { id: 'S2', between: ['J3', 'J4'], length_mm: 50 }, { id: 'S3', between: ['J5', 'J6'], length_mm: 50 }] }, splices: [],
    wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 26, color: 'RD' }, { id: 'W2', from: 'J1.2', to: 'J2.2', awg: 26, color: 'RD' }, { id: 'W3', from: 'J1.3', to: 'J2.3', cable: 'C1' }, { id: 'W4', from: 'J3.1', to: 'J4.1' }, { id: 'W5', from: 'J5.1', to: 'J6.1' }],
    cables: [{ id: 'C1', type: 'one core' }], finished_cables: [{ id: 'FC1', ends: ['J5', 'J6'] }], parts: [{ item: 'tie', qty: 2 }, { item: 'tape', qty: 1 }, { item: 'tie', qty: 1 }] }
  it('is completed by what its needs name, whatever it is, and goes off the list with that', async () => {
    const all = normalize(HOUSING as unknown as Partial<Doc>)
    expect(ready(all).to_order.lacking.map(r => [r.kind, ...r.lacks.map(l => l.what)].join(', ')).sort()).toEqual(['cable, part number, quantity', 'connector, part number', 'connector, part number',
      'connector, part number, length', 'connector, part number, length', 'covering, part number, quantity', 'part, part number', 'part, part number', 'wire, part number, quantity'])
    for (const row of ready(all).to_order.lacking) {
      const next = await complete(all, row), left = ready(next).to_order.lacking
      expect(left.length, row.item).toBeLessThan(ready(all).to_order.lacking.length)
      expect(left.map(r => `${r.kind} ${r.item}`), row.item).not.toContain(`${row.kind} ${row.item}`)
    }
    let d = all
    for (let left = ready(d).to_order.lacking, n = 0; left.length && n < 20; left = ready(d).to_order.lacking, n++) d = await complete(d, left[0])
    expect(ready(d).to_order.lacking).toEqual([])
  })
  it('of each example is given its number in the parts list where the engine says that it goes there', () => {
    let seen = 0
    for (const path of ['examples/picolock-demo/harness.yaml', 'examples/branch-demo/harness.yaml', 'examples/move-iiia/harness.yaml']) {
      const d = read(path), report: Report = python.report(d)
      for (const row of report.readiness!.to_order.lacking) for (const { needs } of row.lacks.filter(l => l.what === 'part number')) {
        const on = numbered(d, report.bom.find(b => b.find === row.find)!), named = needs.every(n => KIND[n.kind])
        expect(on, `${path} ${row.item}`).toEqual(named ? { kind: KIND[needs[0].kind], ids: needs.map(n => n.id) } : null)
        seen++
      }
    }
    expect(seen).toBeGreaterThan(35)
  })
})

describe('part.give', () => {
  it('gives a connector model and an extra part their number, and takes it away', async () => {
    const d = normalize({ kabelschau: 2, name: 'x', styles: [{ id: 'h', model: 'Housing', pincount: 1 }], connectors: [{ id: 'J1', style: 'h' }], parts: [{ item: 'tie', qty: 2 }, { part: 'T-1' }] } as unknown as Partial<Doc>)
    const model = await did(d, 'part.give', { kind: 'model', ids: ['h'], maker: 'Acme', part: ' H-1 ' })
    expect(model.styles[0]).toEqual({ ...d.styles[0], maker: 'Acme', part: 'H-1' })
    expect((await did(model, 'part.give', { kind: 'model', ids: ['h'], maker: null, part: null })).styles).toEqual(d.styles)
    const extra = await did(d, 'part.give', { kind: 'part', ids: ['parts[0]'], part: 'TIE-1' })
    expect(extra.parts).toEqual([{ item: 'tie', qty: 2, part: 'TIE-1' }, { part: 'T-1' }])
    expect((await did(extra, 'part.give', { kind: 'part', ids: ['parts[0]'], part: null })).parts).toEqual(d.parts)
  })
  it.each([[{ kind: 'part', ids: ['parts[7]'], part: 'X' }, 'not-found', /no parts\[7\]/], [{ kind: 'part', ids: ['tie'], part: 'X' }, 'not-found', /no tie/], [{ kind: 'model', ids: ['z'], part: 'X' }, 'not-found', /no z/],
    [{ kind: 'part', ids: ['parts[1]'], part: null }, 'no-name', /nothing else/]])('%j is refused', async (args, code, says) => {
    const d = normalize({ kabelschau: 2, name: 'x', styles: [{ id: 'h', model: 'Housing', pincount: 1 }], parts: [{ item: 'tie' }, { part: 'T-1' }] } as unknown as Partial<Doc>)
    expect(await run(d, 'part.give', args)).toMatchObject({ ok: false, code, message: expect.stringMatching(says) })
  })
})

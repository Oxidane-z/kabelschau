import { beforeAll, describe, expect, it } from 'vitest'
import { addFinished, farEnds, lacking, mayBeSoldered, middles, numbered, removeFinished, setFinished, setPart, type Candidate, type Edit, type Soldered } from '../src/bought'
import { type BomRow, type Doc, asFile, center, formatOf, normalize, remove } from '../src/doc'
import { freeze, makePackage, verifyPackage } from '../src/package'
import { commitDoc, projectOf, undoDoc } from '../src/project'
import { archiveFiles, draftOf, forEngine, fromDraft, fromYaml, toYaml } from '../src/store'
import { TABLES, csv } from '../src/tables'
import { unzip } from '../src/zip'
import { type TestEngine, startEngine } from './engine'

// What is bought and by which number, as the editor keeps and changes it. What the engine makes of it is
// in tests/test_finished_cables.py, test_part_numbers.py and test_soldered.py.

const TEXT = `kabelschau: 5
connectors:
  - {id: J1, pincount: 3, pos: [0, 0]}
  - {id: J2, pincount: 2, pos: [600, 0]}
  - {id: J3, pincount: 2, pos: [600, 300]}
  - {id: CELL, label: cell 1 +, pincount: 1, pos: [300, 400]}
topology:
  nodes:
    - {id: B1, pos: [300, 200]}
  segments:
    - {id: S1, between: [J1, J2], length_mm: 300, covering: braid}
    - {id: S2, between: [J1, B1], length_mm: 100}
    - {id: S3, between: [B1, J3], length_mm: 100}
    - {id: S4, between: [B1, CELL], length_mm: 80}
splices: []
loose_ends:
  - {id: LE1, at: B1}
finished_cables:
  - {id: FC1, ends: [J1, J2], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 305, x_note: kept}
wires:
  - {id: W1, from: J1.1, to: J2.1, awg: 28, color: RD}
  - {id: W2, from: J1.2, to: LE1, awg: 28, color: RD}
  - {id: W3, from: J1.3, to: J3.1, awg: 24, color: BK}
  - {id: W4, from: J3.2, to: CELL.1, awg: 24, color: BK}
`
const read = () => fromYaml(TEXT)
const done = (r: Edit): Doc => { if (!r.ok) throw new Error(`${r.code}: ${r.message}`); return r.doc }
const code = (r: Edit) => (r.ok ? 'done' : r.code)
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

describe('a finished cable is kept', () => {
  it('by file, draft, archive, engine and undo alike, in format 5, with the fields this editor does not know', () => {
    const d = read(), line = '  - {id: FC1, ends: [J1, J2], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 305, x_note: kept}\n'
    expect(d.finished_cables).toEqual([{ id: 'FC1', ends: ['J1', 'J2'], maker: 'Samtec', part: 'ARC6-08-12.0-LU-LU-3-1', length_mm: 305, x_note: 'kept' }])
    expect([d.kabelschau, d.extra]).toEqual([5, undefined])
    expect(toYaml(d)).toContain(`finished_cables:\n${line}`)
    expect(fromYaml(toYaml(d))).toEqual(d)
    expect(fromDraft(draftOf(d))).toEqual(d)
    expect(archiveFiles([d])[0].text).toBe(toYaml(d))
    expect((JSON.parse(forEngine(d)) as Doc).finished_cables).toEqual(d.finished_cables)
    const after = undoDoc(commitDoc(projectOf([['h', d]]), done(removeFinished(d, 'FC1'))))
    expect(after.hists[after.current].doc).toEqual(d)
  })

  it('and one the editor cannot use is set aside, and written back as it was', () => {
    const d = fromYaml(TEXT.replace('ends: [J1, J2]', 'ends: J1'))
    expect([d.finished_cables, d.unread?.map(u => [u.at, u.index])]).toEqual([undefined, [['finished_cables', 0]]])
    expect(toYaml(d)).toContain('finished_cables:\n  - {id: FC1, ends: J1, maker: Samtec')
    expect(toYaml(d).startsWith('kabelschau: 5\n')).toBe(true)
  })
})

describe('a finished cable is made and changed', () => {
  it('between a connector and a place its wires go to that is on none yet', () => {
    const d = done(removeFinished(read(), 'FC1'))
    expect([d.kabelschau, 'finished_cables' in d, d.wires.length]).toEqual([2, false, 4])
    expect(farEnds(d, 'J1')).toEqual(['J2', 'B1', 'J3'])
    expect(farEnds(read(), 'J1')).toEqual(['B1', 'J3'])                // J2 is on one: only what is on none is offered
    const made = addFinished(d, { ends: ['J1', 'B1'], part: ' ', length_mm: 100 })
    expect(made.ok && made.id).toBe('FC1')
    expect(done(addFinished(d, { ends: ['J1', 'B1'], part: '', length_mm: 100 })).finished_cables).toEqual([{ id: 'FC1', ends: ['J1', 'B1'], length_mm: 100 }])
    expect(toYaml(done(addFinished(d, { ends: ['J1', 'B1'], length_mm: 100 })))).toContain('finished_cables:\n  - {id: FC1, ends: [J1, B1], length_mm: 100}\n')      // the id first, as in every list
    expect(done(setFinished(read(), 'FC1', { maker: '', length_mm: undefined })).finished_cables)
      .toEqual([{ id: 'FC1', ends: ['J1', 'J2'], part: 'ARC6-08-12.0-LU-LU-3-1', x_note: 'kept' }])
  })

  it('and what cannot be is refused, with why', () => {
    const d = read()
    expect(code(addFinished(d, { ends: ['J3', 'J2'] }))).toBe('bad-finished-cable')      // J2 is on FC1
    expect(code(addFinished(d, { ends: ['J3', 'J3'] }))).toBe('bad-finished-cable')
    expect(code(addFinished(d, { ends: ['J3', 'J9'] }))).toBe('unknown-node')
    expect(code(addFinished(d, { ends: ['J3', 'B1'], length_mm: 0 }))).toBe('bad-length')
    expect([code(setFinished(d, 'FC9', {})), code(removeFinished(d, 'FC9'))]).toEqual(['not-found', 'not-found'])
    expect(code(setFinished(d, 'FC1', { ends: ['J1', 'J2', 'J3'] }))).toBe('done')
    expect(code(addFinished(d, { ends: ['J3', 'B1'] }))).toBe('done')
  })

  it('goes with a connector that is deleted, unless two ends are left', () => {
    const d = read(), three = done(setFinished(d, 'FC1', { ends: ['J1', 'J2', 'J3'] }))
    const one = remove(d, { kind: 'connector', id: 'J2' })
    expect([one.finished_cables, one.kabelschau]).toEqual([undefined, 2])
    expect(remove(three, { kind: 'connector', id: 'J2' }).finished_cables![0].ends).toEqual(['J1', 'J3'])
    expect(remove(d, { kind: 'connector', id: 'J3' }).finished_cables).toEqual(d.finished_cables)
    // a new one never takes the number of one that was in the design
    const next = commitDoc(projectOf([['h', d]]), one), at = next.hists[next.current].doc
    expect(done(addFinished(at, { ends: ['J1', 'J3'] })).finished_cables![0].id).toBe('FC2')
  })
})

describe('a part number', () => {
  const row = (d: Doc, item: string) => engine.report(d).bom.find(r => r.item === item)!
  it('is given to all that a row of the bill of materials is made of, in one step', () => {
    const d = done(removeFinished(read(), 'FC1')), before = row(d, 'AWG 28 RD')
    expect([before.refs, before.missing, lacking(before)]).toEqual([['W1', 'W2'], ['part'], 'no part number'])
    const on = numbered(d, before)!, next = done(setPart(d, { ...on, maker: ' Acme ', part: 'M22759/33-28-2' }))
    expect(next.wires.map(w => [w.maker, w.part])).toEqual([['Acme', 'M22759/33-28-2'], ['Acme', 'M22759/33-28-2'], [undefined, undefined], [undefined, undefined]])
    expect(row(next, 'AWG 28 RD')).toMatchObject({ maker: 'Acme', part: 'M22759/33-28-2', qty: 400, missing: [] })
    expect(row(next, 'AWG 24 BK').missing).toEqual(['part'])               // the others are as they were
    expect(next.kabelschau).toBe(2)
  })

  it('goes on a covering, a cable and a finished cable where each keeps it, and a blank takes it away', () => {
    const d: Doc = { ...read(), cables: [{ id: 'C1', type: '2-core' }] }
    const braid = numbered(d, row(d, 'braid'))!
    expect(braid).toEqual({ kind: 'covering', ids: ['S1'] })
    const covered = done(setPart(d, { ...braid, maker: 'Acme', part: 'BR-6' }))
    expect(covered.topology.segments[0]).toMatchObject({ covering: 'braid', covering_maker: 'Acme', covering_part: 'BR-6' })
    expect(done(setPart(covered, { ...braid, maker: '', part: '' })).topology.segments).toEqual(d.topology.segments)
    expect(done(setPart(d, { kind: 'cable', ids: ['C1'], part: '0012' })).cables).toEqual([{ id: 'C1', type: '2-core', part: '0012' }])
    const bought = engine.report(d).bom.find(r => r.finished)!
    expect(numbered(d, bought)).toEqual({ kind: 'finished', ids: ['FC1'] })
    expect(done(setPart(d, { ...numbered(d, bought)!, part: 'X' })).finished_cables![0]).toMatchObject({ maker: 'Samtec', part: 'X' })
  })

  it('is not given to what the design has no more, nor to a housing from there', () => {
    const d = read()
    expect(code(setPart(d, { kind: 'wire', ids: ['W1', 'W9'], part: 'X' }))).toBe('not-found')
    expect(code(setPart(d, { kind: 'wire', ids: [], part: 'X' }))).toBe('not-found')
    expect(numbered(d, { kind: 'connector', finished: false, refs: ['J3'] })).toBe(null)
  })

  it('that is missing is said of each row, with how many have no length', () => {
    const words = (missing: BomRow['missing'], unknown: number) => lacking({ missing, unknown })
    expect([words([], 0), words(['part', 'length'], 1), words(['length'], 3)]).toEqual(['', 'no part number, no length', 'no length (3)'])
  })
})

describe('soldered wire ends', () => {
  const list = (d: Doc) => engine.call<Candidate[]>('__import__("kabelschau.soldered", fromlist=["x"]).candidates(a[0])', asFile(d))
  const convert = (d: Doc, ids: string[]) => engine.call<Soldered>('__import__("kabelschau.soldered", fromlist=["x"]).convert(a[0], a[1], a[2])', asFile(d), ids, middles(d, ids))
  it('are made of the one-pin connectors chosen, each drawn where it was', () => {
    const d = read(), at = center(d, 'CELL')!
    expect(mayBeSoldered(d)).toBe(true)
    expect(list(d)).toMatchObject([{ connector: 'CELL', wires: ['W4'], blocked: '' }])
    const next = normalize(convert(d, ['CELL']).document)
    expect(next.connectors.map(c => c.id)).toEqual(['J1', 'J2', 'J3'])
    expect(next.topology.nodes[1]).toEqual({ id: 'CELL', pos: at.map(Math.round) })
    expect(next.loose_ends![1]).toEqual({ id: 'CELL-1', at: 'CELL', finish: 'soldered', goes_to: 'cell 1 +' })
    expect([next.finished_cables, mayBeSoldered(next), formatOf(next)]).toEqual([d.finished_cables, false, 5])
    expect(fromYaml(toYaml(next))).toEqual(next)
  })
})

it('a design with loose ends and a finished cable goes through the whole package', async () => {
  const d: Doc = { ...read(), styles: [{ id: 'cs1', model: '3-pin', pincount: 3, maker: 'Acme', part: 'H-3', terminal: 'T-1' }],
    name: 'Mixed', connectors: read().connectors.map(c => (c.id === 'J1' ? { ...c, style: 'cs1' } : c)) }
  const report = engine.report(d)
  expect(report.issues.filter(i => i.level === 'error')).toEqual([])
  expect(report.prebuilt_wires).toEqual(['W1'])
  const made = await makePackage(freeze(d, report, '2026-12-23T10:00:00.000Z'), engine), read_ = await verifyPackage(made.zip)
  expect([read_.problems, read_.doc]).toEqual([[], d])
  const files = unzip(made.zip), text = (name: string) => new TextDecoder().decode(files.find(f => f.name === name)!.data)
  const cells = (name: string, col: string) => { const [head, ...rows] = text(name).trim().split('\n').map(l => l.split(',')); return rows.map(r => r[head.indexOf(col)]) }
  expect(cells('Cutlist-draft.csv', 'wire')).toEqual(['W2', 'W3', 'W4'])
  expect(cells('Termination-draft.csv', 'at')).toEqual(['J1.2', 'LE1', 'J1.3', 'J3.1', 'J3.2', 'CELL.1'])
  expect(cells('Continuity-draft.csv', 'to')).toContain('LE1')
  expect(csv(TABLES.bom, report).split('\n').filter(l => l.includes('ARC6'))).toEqual(
    [expect.stringMatching(/^\d+,connector,"?finished cable.*,Samtec,ARC6-08-12\.0-LU-LU-3-1,1,pcs,.*"J1, J2",$/)])
})

import { beforeAll, describe, expect, it } from 'vitest'
import { type Package, freeze, makePackage } from '../src/package'
import { board } from '../src/formboard'
import { fromYaml } from '../src/store'
import { TABLES, csv } from '../src/tables'
import { unzip } from '../src/zip'
import { type TestEngine, startEngine } from './engine'
import { readPdf, words } from './pdfRead'

// Coaxial cables and wires twisted together in what a harness is made from: the tables, the package and the
// formboard. What the engine draws of them is in tests/test_drawing_coax.py.

const TEXT = `kabelschau: 5
name: Both
styles:
  - {id: sma, model: SMA plug, category: RF coaxial, pincount: 1, cables: [RG316], impedance_ohm: 50}
connectors:
  - {id: A1, style: sma, pos: [0, 0]}
  - {id: B1, style: sma, pos: [900, 0]}
  - {id: J1, pincount: 4, pos: [0, 300]}
  - {id: J2, pincount: 4, pos: [900, 300]}
topology:
  nodes: [{id: N1, pos: [300, 150]}, {id: N2, pos: [600, 150]}]
  segments:
    - {id: S1, between: [A1, N1], length_mm: 100}
    - {id: S2, between: [J1, N1], length_mm: 100}
    - {id: S3, between: [N1, N2], length_mm: 200}
    - {id: S4, between: [N2, B1], length_mm: 100}
    - {id: S5, between: [N2, J2], length_mm: 100}
splices: []
cables:
  - {id: K1, kind: coax, type: RG316, impedance_ohm: 50}
twists:
  - {id: T1, pitch_mm: 20, pair: true}
wires:
  - {id: W1, from: A1.1, to: B1.1, signal: RF, cable: K1}
  - {id: W2, from: J1.1, to: J2.1, signal: CAN_H, awg: 24, color: YE, twist: T1}
  - {id: W3, from: J1.2, to: J2.2, signal: CAN_L, awg: 24, color: GN, twist: T1}
  - {id: W4, from: J1.3, to: J2.3, signal: A, awg: 24, color: RD, twist: T2}
  - {id: W5, from: J1.4, to: J2.4, signal: B, awg: 24, color: BK, twist: T2}
`
const both = () => fromYaml(TEXT)
/** The same wires, and nothing said of a coax or of a twist. */
const plain = () => fromYaml(TEXT.replace('kind: coax, ', '').replace(/twists:\n.*\n/, '').replace(/, twist: T\d/g, ''))
let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

describe('the tables', () => {
  it('say which cables are coax, after the columns they had', () => {
    const [head, row] = csv(TABLES.cables, engine.report(both())).split('\n')
    expect(head).toBe('cable,type,shield,twisted,wires,length_mm,cut_mm,kind,impedance_ohm')
    expect(row).toBe('K1,RG316,true,false,W1,400,400,coax,50')
    expect(csv(TABLES.cables, engine.report(plain())).split('\n')[1]).toBe('K1,RG316,false,false,W1,400,400,,')
  })
  it('list the wires twisted together, and leave a pitch that is not given open', () => {
    expect(csv(TABLES.twists, engine.report(both()))).toBe('twist,wires,pair,pitch_mm,cable,take_up_percent\nT1,"W2, W3",true,20,,\nT2,"W4, W5",false,,,\n')
  })
  it('do not list a twist that comes made in a finished cable', () => {
    const doc = fromYaml(`${TEXT}finished_cables:\n  - {id: F1, ends: [J1, J2], maker: M, part: P, length_mm: 400}\n`)
    expect(engine.report(doc).twists).toHaveLength(2)
    expect(csv(TABLES.twists, engine.report(doc))).toBe('twist,wires,pair,pitch_mm,cable,take_up_percent\n')
  })
})

describe('the package', () => {
  const named = (p: Package, stem: string) => p.files.filter(f => f.name.startsWith(stem))
  it('has a table of the twists where there are any, and else the files it had', async () => {
    const p = await makePackage(freeze(both(), engine.report(both()), '2026-12-24T10:00:00.000Z'), engine)
    const [twists] = named(p, 'Twists')
    expect(new TextDecoder().decode(twists.data)).toContain('"W2, W3",true,20')
    expect(twists.about).toMatch(/twisted together/)
    expect(unzip(p.zip).map(f => f.name)).toContain(twists.name)
    const before = await makePackage(freeze(plain(), engine.report(plain()), '2026-12-24T10:00:00.000Z'), engine)
    expect(named(before, 'Twists')).toEqual([])
    const names = (q: Package) => q.files.filter(f => f !== twists).map(f => f.name.replace('-draft', ''))      // which of the two has findings open is not the point
    expect(names(p)).toEqual(names(before))
  }, 20_000)
  it('names the coax in the interface paper, where a wire has its size', async () => {
    const paper = async (doc: ReturnType<typeof both>) => readPdf(named(await makePackage(freeze(doc, engine.report(doc), '2026-12-24T10:00:00.000Z'), engine), 'ICD')[0].data).pages.flatMap(words).join(' ')
    expect((await paper(both())).match(/K1: RG316/g)).toHaveLength(2)
    expect(await paper(plain())).not.toContain('RG316')
  }, 20_000)
})

describe('the formboard', () => {
  it('says at each connector which wire is a coax and which are twisted together', () => {
    const doc = both(), b = board(doc, engine.report(doc))!, table = (id: string) => b.tables.find(t => t.id === id)!.rows
    expect(table('A1')).toEqual([['PIN', 'WIRE', 'COLOUR', 'SIZE', 'SIGNAL', 'TO', 'TERMINAL'], ['1', 'W1', '', 'K1: RG316 coax', 'RF', 'B1.1', '']])
    expect(table('J1').map(r => r.slice(0, 5))).toEqual([['PIN', 'WIRE', 'TWIST', 'COLOUR', 'SIZE'], ['1', 'W2', 'T1', 'YE', '24'], ['2', 'W3', 'T1', 'GN', '24'], ['3', 'W4', 'T2', 'RD', '24'], ['4', 'W5', 'T2', 'BK', '24']])
  })
  it('says on each run how many of its wires they are, and in its notes what is twisted by hand', () => {
    const doc = both(), body = board(doc, engine.report(doc))!.body
    expect(body).toContain('>5 wires (1 coax, 4 twisted)')
    expect(body).toContain('>1 coax')
    expect(body).toMatch(/>10\. Twist together before laying: W2 and W3, 20 mm per turn; W4 and W5, pitch not given\.</)
  })
  it('is as it was for a harness with neither', () => {
    const doc = plain(), b = board(doc, engine.report(doc))!
    expect(b.body).toContain('>5 wires')
    expect(b.body).not.toMatch(/coax|twist/i)
    expect(b.tables.find(t => t.id === 'J1')!.rows[0]).toEqual(['PIN', 'WIRE', 'COLOUR', 'SIZE', 'SIGNAL', 'TO', 'TERMINAL'])
  })
})

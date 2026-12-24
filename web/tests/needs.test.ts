import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../src/doc'
import { FIELDS, type Need, called, itemOf, needText, placeOf } from '../src/needs'

// What a problem needs, in words and as a place in the inspector. That the inspector really has each of these fields is
// tested on the page (tests/session/problems.test.ts).

/** What the engine can name, as docs/format-v2.md says it; tests/test_causes.py holds that table against the engine. */
const documented = (text: string): [string, string][] => [...text.matchAll(/^ {2}\| `([a-z_]+)` \| (.*) \|\r?$/gm)]
  .flatMap(([, kind, fields]) => [...fields.split(';')[0].matchAll(/`([a-z0-9_]+)`/g)].map(([, field]): [string, string] => [kind, field]))
const DOC = readFileSync(fileURLToPath(new URL('../../docs/format-v2.md', import.meta.url)), 'utf-8')
const NEEDS = documented(DOC).filter(([kind]) => kind !== 'kind')      // not the heading

const doc = normalize({
  kabelschau: 5, name: 'All', connectors: [{ id: 'J1', pincount: 4 }, { id: 'J2', pincount: 4 }, { id: 'J3', pincount: 2 }],
  topology: { nodes: [{ id: 'N1', pos: [0, 0] }], segments: [{ id: 'S1', between: ['J1', 'N1'] }, { id: 'S2', between: ['N1', 'J2'] }] },
  splices: [{ id: 'SP1', at: 'N1' }], loose_ends: [{ id: 'LE1', at: 'N1' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', cable: 'C1' }, { id: 'W2', from: 'J1.2', to: 'J2.2', mm2: 0.25 }, { id: 'W3', from: 'J1.3', to: 'LE1' },
    { id: 'W4', from: 'J1.4', to: 'J2.4', cable: 'C2', core: 's' }, { id: 'W5', from: 'J1.3', to: 'J2.3', cable: 'C2' }],
  cables: [{ id: 'C1' }, { id: 'C2' }, { id: 'C9' }], finished_cables: [{ id: 'FC1', ends: ['N1', 'J1'] }, { id: 'FC2', ends: ['N1'] }],
  labels: [{ id: 'L1', text: 'a', where: 'S1' }, { id: 'L2', text: 'b', where: 'W1.to' }, { id: 'L3', text: 'c', where: 'S9' }], mates: [{ from: 'J3', to: 'J2' }],
} as unknown as Partial<Doc>)
const need = (kind: string, id: string, field: string): Need => ({ kind, id, field })

describe('what a problem needs', () => {
  it('has a word for every field the engine can name, and a place for it or the reason why the inspector has none', () => {
    expect(NEEDS.length).toBeGreaterThan(40)
    expect(NEEDS).toEqual(expect.arrayContaining([['wire', 'awg'], ['mate', 'pins'], ['design', 'kabelschau'], ['parent', 'source_sha256']]))
    expect(NEEDS.filter(([kind, field]) => !called(need(kind, 'x', field))).map(n => n.join(' '))).toEqual([])
    expect(called(need('wire', '', 'id'))).toBe('Name')
  })
  it('and would say so of one that has none', () => {
    expect(documented('  | `wire` | `awg`, `twist`; its `id` is the wire |').filter(([kind, field]) => !called(need(kind, 'x', field)))).toEqual([['wire', 'twist']])
  })
  it('the reasons are sentences', () => {
    for (const s of Object.values(FIELDS).flatMap(f => Object.values(f))) if (typeof s !== 'string') expect(s[1]).toMatch(/^[A-Z].*\.$/)
  })

  it.each<[string, Need, unknown, string]>([
    ['a wire', need('wire', 'W1', 'awg'), { kind: 'wire', id: 'W1' }, 'wire W1 awg'],
    ['a wire that says its size in mm²', need('wire', 'W2', 'awg'), { kind: 'wire', id: 'W2' }, 'wire W2 mm2'],
    ['a wire that says no size, asked in mm²', need('wire', 'W1', 'mm2'), { kind: 'wire', id: 'W1' }, 'wire W1 awg'],
    ['a run', need('segment', 'S1', 'length_mm'), { kind: 'segment', id: 'S1' }, 'segment S1 length_mm'],
    ['a cable, on a wire in it', need('cable', 'C1', 'shield'), { kind: 'wire', id: 'W1' }, 'cable C1 shield'],
    ['a cable whose shield is a wire, on another wire of it', need('cable', 'C2', 'type'), { kind: 'wire', id: 'W5' }, 'cable C2 type'],
    ['a finished cable, on a connector of it', need('finished_cable', 'FC1', 'part'), { kind: 'connector', id: 'J1' }, 'finished_cable FC1 part'],
    ['a finished cable with bare leads only', need('finished_cable', 'FC2', 'part'), { kind: 'node', id: 'N1' }, 'finished_cable FC2 part'],
    ['a label on a run', need('label', 'L1', 'text'), { kind: 'segment', id: 'S1' }, 'label L1 text'],
    ['a label on the end of a wire', need('label', 'L2', 'text'), { kind: 'wire', id: 'W1' }, 'label L2 text'],
    ['a mate, named either way', need('mate', 'J2-J3', 'pins'), { kind: 'connector', id: 'J3' }, 'mate J3-J2 pins'],
    ['a loose end', need('loose_end', 'LE1', 'finish'), { kind: 'loose', id: 'LE1' }, 'loose_end LE1 finish'],
  ])('%s is given where it is shown', (_, n, at, mark) => expect(placeOf(doc, n)).toEqual({ at, mark }))

  it.each<[string, Need, RegExp]>([
    ['what is drawn', need('segment', 'S1', 'between'), /on the canvas/], ['what is declared about a pin', need('pin', 'J1.1', 'volts'), /System view/],
    ['what is signed', need('review', '', 'by'), /signs/], ['a name that is missing', need('wire', '', 'id'), /design file/],
    ['a wire that is not there', need('wire', 'W9', 'awg'), /no wire W9/], ['a cable with no wire', need('cable', 'C9', 'shield'), /no cable C9/],
    ['a field of a later engine', need('wire', 'W1', 'twist'), /no field twist of a wire/], ['a kind of a later engine', need('constructor', 'W1', 'name'), /no field name/],
  ])('%s has no field in the inspector, and says why', (_, n, why) => expect(placeOf(doc, n)).toEqual({ none: expect.stringMatching(why) }))

  it('a label on nothing is on nothing', () => expect([itemOf(doc, 'label', 'L3'), itemOf(doc, 'pin', 'J1.1')]).toEqual([null, null]))
})

describe('what is needed, in a line', () => {
  const wires = (field: string, ...ids: string[]) => ids.map(id => need('wire', id, field))
  it.each<[string, Need[], string]>([
    ['one field of one wire', wires('awg', 'W1'), 'gauge of W1'],
    ['two fields of the same wires', [...wires('awg', 'W1', 'W2', 'W3'), ...wires('color', 'W1', 'W2', 'W3')], 'gauge and colour of W1, W2 and W3'],
    ['each once', [...wires('awg', 'W1', 'W2'), ...wires('awg', 'W1'), ...wires('mm2', 'W2')], 'gauge of W1 and W2'],
    ['not of the same wires', [...wires('awg', 'W1', 'W2'), ...wires('color', 'W1')], 'gauge of W1 and W2; colour of W1'],
    ['many', wires('od_mm', ...Array.from({ length: 169 }, (_, n) => `K${n}`)), 'insulation diameter of 169 wires'],
    ['what is not known by its id alone', [need('cable', 'C1', 'min_bend_mm'), need('cable', 'C2', 'min_bend_mm')], 'least bend radius of cables C1 and C2'],
    ['several kinds', [need('segment', 'S1', 'length_mm'), ...wires('awg', 'W1')], 'length of S1; gauge of W1'],
    ['one that is not known here', [...wires('awg', 'W1'), need('wire', 'W1', 'twist')], ''],
    ['one without a name', [need('wire', '', 'id')], ''],
  ])('%s', (_, needs, text) => expect(needText(needs)).toBe(text))
})

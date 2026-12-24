// What is selected, by what is clicked: plain functions, and no page.
import { describe, expect, it } from 'vitest'
import { framed, meets } from '../../src/canvas/frame'
import type { Target } from '../../src/canvas/types'
import type { WirePath } from '../../src/canvas/wireLines'
import { type Doc, normalize } from '../../src/doc'
import { gapsOf, shared } from '../../src/inspector/Multi'
import type { Report } from '../../src/model/report'
import type { Wire } from '../../src/model/types'
import { type Does, menuFor } from '../../src/session/CanvasMenu'
import { type Held, litNow, picked, pickedFrom, present, toggled, togetherOf } from '../../src/session/selection'

const doc = normalize({ kabelschau: 3, name: 'Two', connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [400, 0] }],
  topology: { nodes: [{ id: 'B1', pos: [200, 200] }], segments: [] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }, { id: 'J1', from: 'J1.2', to: 'J2.1' }] } as Partial<Doc>)
const held = (more: Partial<Held>): Held => ({ sel: null, many: { ids: [], wires: [] }, rows: [], ...more })
const rows = ['A', 'B', 'C', 'D', 'E']

describe('what a click with Ctrl or Shift takes', () => {
  it('begins with the one thing that is selected, if it can be one of several', () => {
    const none = { ids: [], wires: [] }
    expect(togetherOf({ kind: 'wire', id: 'W1' }, none)).toEqual({ ids: [], wires: ['W1'] })
    expect(togetherOf({ kind: 'node', id: 'B1' }, none)).toEqual({ ids: ['B1'], wires: [] })
    for (const kind of ['segment', 'pin', 'splice', 'loose'] as const) expect(togetherOf({ kind, id: 'X' }, none)).toEqual(none)
  })
  it('takes one in or out, and never a wire for a connector of the same name', () => {
    const both = toggled(toggled({ ids: [], wires: [] }, 'placed', 'J1'), 'wire', 'J1')
    expect(both).toEqual({ ids: ['J1'], wires: ['J1'] })
    expect(toggled(both, 'placed', 'J1')).toEqual({ ids: [], wires: ['J1'] })
  })
  it.each<[string, string[], string, string | undefined, boolean, string[]]>([
    ['one more', ['A'], 'C', 'A', false, ['A', 'C']], ['one out', ['A', 'C'], 'C', 'A', false, ['A']],
    ['all down to it', ['B'], 'D', 'B', true, ['B', 'C', 'D']], ['all up to it', ['D', 'E'], 'B', 'D', true, ['D', 'E', 'B', 'C']],
    ['Shift with none before it', [], 'C', undefined, true, ['C']], ['Shift after one of another list', ['X'], 'C', 'X', true, ['X', 'C']],
  ])('in a list: %s', (_, had, id, last, range, now) => expect(pickedFrom({ rows, range }, had, id, last)).toEqual(now))
  it('picks from the list of a connector, and not that connector', () => {
    const a = picked(held({ sel: { kind: 'connector', id: 'J1' } }), 'B', { rows }), b = picked(a, 'D', { rows, range: true })
    expect([a.sel, a.many, b.many, b.rows]).toEqual([null, { ids: [], wires: ['B'] }, { ids: [], wires: ['B', 'C', 'D'] }, rows])
    expect(picked(held({ sel: { kind: 'wire', id: 'A' } }), 'C', { rows, range: true }).many.wires).toEqual(['A', 'B', 'C'])
    expect(picked(held({ many: { ids: ['J2'], wires: ['A'] } }), 'C', { rows }).many).toEqual({ ids: ['J2'], wires: ['A', 'C'] })
  })
})

describe('what is selected and is gone from the design', () => {
  it('is left out, and one that is left is selected by itself', () => {
    const all = held({ many: { ids: ['J1', 'B1'], wires: ['W1'] } })
    expect(present(doc, all)).toBe(all)
    expect(present(doc, held({ many: { ids: ['J1', 'J9'], wires: ['W1', 'W9'] } })).many).toEqual({ ids: ['J1'], wires: ['W1'] })
    expect(present(doc, held({ many: { ids: ['J9'], wires: ['W1'] } }))).toEqual(held({ sel: { kind: 'wire', id: 'W1' } }))
    expect(present(doc, held({ many: { ids: ['B1', 'J9'], wires: [] } }))).toEqual(held({ sel: { kind: 'node', id: 'B1' } }))
  })
  it('ends a list that none of is left', () => {
    expect(present(doc, held({ many: { ids: [], wires: ['W8'] }, rows: ['W8', 'W9'] }))).toEqual(held({}))
    expect(present(doc, held({ many: { ids: [], wires: ['W1'] }, rows: ['W1', 'W9'] }))).toMatchObject({ sel: null, many: { wires: ['W1'] }, rows: ['W1'] })
  })
})

describe('one thing that is selected, and what is lit', () => {
  const met = { ...doc, mates: [{ from: 'J1', to: 'J2', pins: { 1: 2 } }] } as Doc
  it('is the same object while it is there, so that nothing is drawn again, and nothing once it is gone', () => {
    for (const sel of [{ kind: 'connector', id: 'J1' }, { kind: 'pin', id: 'J1.2' }, { kind: 'wire', id: 'W1' }, { kind: 'node', id: 'B1' }] as const) { const h = held({ sel }); expect(present(doc, h)).toBe(h) }
    for (const sel of [{ kind: 'connector', id: 'B1' }, { kind: 'pin', id: 'J1.3' }, { kind: 'pin', id: 'J9.1' }, { kind: 'segment', id: 'S1' }] as const) expect(present(doc, held({ sel }))).toEqual(held({}))
  })
  it('is lit as far as it is there', () => {
    const f = { label: 'x', keys: ['k'], wires: ['W1', 'W2'], mates: ['J2.2=J1.1'] }
    expect(litNow(met, f)).toBe(f)
    expect(litNow(doc, { label: 'x', keys: [], wires: ['W1'] })).toMatchObject({ wires: ['W1'] })
    expect(litNow(doc, f)).toEqual({ ...f, mates: [] })
    expect(litNow(met, { ...f, wires: ['W1', 'W9'] })).toEqual({ ...f, wires: ['W1'] })
    expect([litNow(doc, { ...f, wires: ['W9'] }), litNow(doc, null)]).toEqual([null, null])
    const none = { label: 'a board that meets no wire', keys: ['device:b'], wires: [] }
    expect(litNow(doc, none)).toBe(none)
  })
})

describe('a frame', () => {
  it.each<[string, [number, number], [number, number], boolean]>([
    ['through it from side to side', [-5, 5], [15, 5], true], ['through a corner', [-1, 8], [3, 12], true], ['past a corner', [-3, 8], [3, 14], false],
    ['within it', [2, 2], [3, 3], true], ['upright, beside it', [11, -5], [11, 20], false], ['short of it', [-9, 5], [-1, 5], false], ['a point on its edge', [10, 10], [10, 10], true],
  ])('meets a line that goes %s: %s to %s', (_, p, q, yes) => expect(meets([0, 0, 10, 10], p, q)).toBe(yes))
  it('takes connectors and nodes by their middle, and wires only where it holds none of those', () => {
    const paths = doc.wires.map((w, i) => ({ w, d: '', ...(i < 2 && { pts: [[20, 10 + i * 100], [380, 10 + i * 100]] }) })) as WirePath[]
    expect(framed(doc, paths, [500, 300], [-50, -50])).toEqual({ ids: ['J1', 'J2', 'B1'], wires: [] })
    expect(framed(doc, paths, [150, 90], [170, 130])).toEqual({ ids: [], wires: ['W2'] })
    expect(framed(doc, paths, [190, -50], [170, 60]).wires).toEqual(['W1', 'J1'])           // one that has no way yet goes straight
    expect(framed(doc, paths, [150, 140], [170, 180])).toEqual({ ids: [], wires: [] })
  })
})

describe('the menu of the canvas', () => {
  const nets = [{ name: 'GND', signals: ['GND'], wires: ['W1', 'W2'], pins: ['J1.1', 'J1.2'], splices: [], loose: [] }, { name: 'J1.2', signals: [], wires: ['J1'], pins: ['J2.1'], splices: [], loose: [] }]
  const report = { nets, segment_load: {} } as unknown as Report, done: unknown[] = []
  const does = new Proxy({}, { get: (_, what) => (...a: unknown[]) => { done.push([what, ...a]) } }) as Does
  const menu = (at: Target, ids: string[] = [], wires: string[] = []) => menuFor(at, doc, report, { ids, wires }, does)
  const labels = (m: ReturnType<typeof menu>) => m.items.flatMap(i => (i ? [i.label] : []))
  it('selects the wires of a net, by a wire or a pin of it, where there are several', () => {
    for (const at of [{ kind: 'wire', id: 'W1' }, { kind: 'pin', id: 'J1.2' }] as const) menu(at).items.find(i => i?.label === 'Select the 2 wires of net GND')!.run!()
    expect(done.splice(0)).toEqual([['wires', ['W1', 'W2']], ['wires', ['W1', 'W2']]])
    expect(labels(menu({ kind: 'wire', id: 'J1' })).join()).not.toContain('Select')
    expect(labels(menuFor({ kind: 'wire', id: 'W1' }, doc, null, { ids: [], wires: [] }, does)).join()).not.toContain('Select')      // before the engine has said
  })
  it('is about all that is selected, if it is asked for on one of them, and else about that one', () => {
    const m = menu({ kind: 'wire', id: 'W1' }, ['B1'], ['W1', 'W2'])
    expect([m.select, labels(m).at(-1)]).toEqual([undefined, 'Delete 3 items'])
    m.items.at(-1)!.run!()
    expect(done.splice(0)).toEqual([['remove']])
    expect(labels(menu({ kind: 'wire', id: 'W1' }, [], ['W1', 'W2'])).at(-1)).toBe('Delete 2 wires')
    expect([menu({ kind: 'wire', id: 'J1' }, ['J1'], ['W1']).select, menu({ kind: 'node', id: 'J2' }, ['J1'], ['W1']).select]).toEqual([{ kind: 'wire', id: 'J1' }, { kind: 'connector', id: 'J2' }])
  })
  it('twists several wires, and undoes a group by any wire of it', () => {
    const wires = (n: number) => ({ ...doc, wires: doc.wires.map((w, i) => (i < n ? { ...w, twist: 'T1' } : w)) }) as Doc, ids = doc.wires.map(w => w.id)
    const at = (d: Doc, id: string, held: string[] = []) => menuFor({ kind: 'wire', id }, d, null, { ids: [], wires: held }, does).items.filter(i => /wist/.test(i?.label ?? ''))
    expect(at(doc, ids[0])).toEqual([])                                                      // one wire is twisted with nothing
    const [twist, ...none] = at(doc, ids[0], ids.slice(0, 2))
    twist!.run!()
    expect([twist!.label, none, done.splice(0)]).toEqual(['Twist together', [], [['twist', ids.slice(0, 2)]]])
    expect(at(wires(2), ids[1]).map(i => i!.label)).toEqual(['Untwist T1', 'Select the 2 wires of twist T1'])
    at(wires(2), ids[1])[0]!.run!()
    expect([at(wires(2), ids[1], ids.slice(0, 2)).map(i => i!.label)[0], done.splice(0)]).toEqual(['Untwist T1', [['untwist', ids.slice(0, 2)]]])
    expect(at(wires(2), ids[2], ids.slice(1, 3)).map(i => i!.label).slice(0, 2)).toEqual(['Twist together', 'Untwist'])
  })
  it('spaces three evenly, and lines up two', () => {
    expect(labels(menu({ kind: 'node', id: 'J1' }, ['J1', 'J2'])).filter(l => /Align|Space/.test(l))).toEqual(['Align left', 'Align top'])
    expect(labels(menu({ kind: 'node', id: 'J1' }, ['J1', 'J2', 'B1'])).filter(l => /Align|Space/.test(l))).toHaveLength(4)
  })
})

describe('what several wires have in common', () => {
  const w = (more: Partial<Wire>) => ({ id: 'W', from: 'J1.1', to: 'J2.1', ...more }) as Wire
  it('is a value, none, or mixed: also where only some have one', () => {
    expect(shared([w({ awg: 24 }), w({ awg: 24 })], 'awg')).toEqual({ value: '24', mixed: false })
    expect(shared([w({}), w({ signal: '' })], 'signal')).toEqual({ value: undefined, mixed: false })
    for (const other of [{ awg: 22 }, {}]) expect(shared([w({ awg: 24 }), w(other)], 'awg')).toEqual({ mixed: true })
  })
  it('and what they lack is counted', () => {
    const twenty = Array.from({ length: 20 }, (_, i) => w({ id: `W${i}`, color: 'RD', od_mm: 1, ...(i < 7 ? { awg: 24 } : i < 8 ? { mm2: 0.5 } : {}) }))
    expect(gapsOf(twenty)).toEqual([{ text: '12 of 20 have no gauge', ids: twenty.slice(8).map(x => x.id) }])
    expect(gapsOf(twenty.slice(7, 9))[0].text).toBe('1 of 2 has no gauge')
    expect(gapsOf(twenty.slice(8))[0].text).toBe('none has a gauge')
    expect(gapsOf(twenty.slice(0, 8))).toEqual([])
  })
})

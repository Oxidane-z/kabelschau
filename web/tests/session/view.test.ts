// Where the canvas is looked at from: the arithmetic of it, without a page.
import { describe, expect, it } from 'vitest'
import { type Doc, footprint, normalize } from '../../src/doc'
import type { View } from '../../src/model/types'
import { type Box, LEAST_TRUE, READABLE, boxesOf, bring, fit, freeSpot, groupOf, placeOn, roomOf, wayOf, zoomed } from '../../src/session/view'
import { load } from '../../src/yamlRead'
import { fixture } from './page'

const doc = normalize({ kabelschau: 3, name: 'View',
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [4000, 0] }, { id: 'J3', pincount: 2, pos: [0, 3000] }, { id: 'J4', pincount: 2, pos: [900, 3000] }],
  topology: { nodes: [{ id: 'N1', pos: [2000, 0] }], segments: [{ id: 'S1', between: ['J1', 'N1'], length_mm: 200 }, { id: 'S2', between: ['N1', 'J2'], length_mm: 200 }, { id: 'S3', between: ['J3', 'J4'], length_mm: 100 }] },
  splices: [{ id: 'X1', at: 'N1' }], loose_ends: [{ id: 'L1', at: 'J3' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }, { id: 'W2', from: 'J1.2', to: 'X1' }, { id: 'W3', from: 'J4.1', to: 'L1' }] } as Partial<Doc>)
const report = { routes: { W1: ['S1', 'S2'], W2: ['S1'], W3: ['S3'] }, segment_load: { S1: ['W1', 'W2'], S2: ['W1'], S3: ['W3'] } }
const size = [900, 700] as const, room = roomOf(size)
const on = ([l, t, r, b]: Box, v: View): Box => [l * v.k + v.tx, t * v.k + v.ty, r * v.k + v.tx, b * v.k + v.ty]
const inside = (a: Box, b: Box) => a[0] >= b[0] - 1 && a[1] >= b[1] - 1 && a[2] <= b[2] + 1 && a[3] <= b[3] + 1

describe('the room there is', () => {
  it('is the stage clear of its edges and of the buttons at the bottom', () => expect(room).toEqual([28, 32, 872, 642]))
  it('is less under the open tables, a drawer or both', () => {
    expect(roomOf(size, [[0, 400, 900, 700]])).toEqual([28, 32, 872, 342])
    expect(roomOf(size, [[632, 0, 900, 700]])).toEqual([28, 32, 604, 642])
    expect(roomOf(size, [[0, 400, 900, 700], [0, 0, 268, 700]])).toEqual([296, 32, 872, 342])
    expect(roomOf(size, [[900, 0, 1200, 700], [0, 700, 900, 744]])).toEqual(room)         // beside it
  })
  it('is all of it where hardly anything is left', () => expect(roomOf(size, [[0, 0, 900, 600]])).toEqual(room))
})

describe('showing everything', () => {
  it('puts all of it in the room, in the middle, and no larger than 135 %', () => {
    const all = boxesOf(doc), v = fit(all, room)
    expect(all.length).toBe(4 + 1 + 3)
    expect(all.every(b => inside(on(b, v), room))).toBe(true)
    expect(fit([[0, 0, 10, 10]], room)).toEqual({ k: 1.35, tx: 450 - 5 * 1.35, ty: 337 - 5 * 1.35 })
  })
  it('leaves room for the pin tables where all are shown', () => {
    expect(boxesOf(doc, { tables: true }).slice(0, 4)).toEqual(doc.connectors.map(c => footprint(doc, c)))
    expect(boxesOf(doc).slice(0, 4)).not.toEqual(doc.connectors.map(c => footprint(doc, c)))
  })
  it('goes far down only in True length, and to a corner of an empty canvas', () => {
    const wide: Box = [0, 0, 1e6, 10]
    expect([fit([wide], room).k, fit([wide], room, LEAST_TRUE).k, fit([], room)]).toEqual([0.02, 0.001, { tx: 80, ty: 80, k: 1 }])
  })
})

it('zooms about the middle, within its limits', () => {
  const v = { k: 1, tx: 100, ty: 50 }, mid = (v: View) => [(450 - v.tx) / v.k, (350 - v.ty) / v.k]
  expect([zoomed(v, 2, size).k, mid(zoomed(v, 2, size))]).toEqual([2, mid(v)])
  expect([zoomed(v, 9, size).k, zoomed(v, 0, size).k, zoomed(v, 0, size, LEAST_TRUE).k]).toEqual([3, 0.02, 0.001])
})

it('finds a free place for a new part, nearest the middle of the screen', () => {
  const v = { k: 1, tx: 450, ty: 350 }                                           // J1 is in the middle
  const [x, y] = freeSpot(doc, 100, 60, v, size), [l, t, r, b] = boxesOf(doc, { tables: true })[0]
  expect(x + 124 <= l || x >= r + 24 || y + 84 <= t || y >= b + 24).toBe(true)
  expect(Math.hypot(x, y)).toBeLessThan(600)
  expect(freeSpot(doc, 100, 60, { ...v, tx: -9000 }, size)).toEqual([9400, -30])  // nothing there: the very middle
})

it('knows what is joined to what is selected', () => {
  const left = new Set(['J1', 'N1', 'J2']), right = new Set(['J3', 'J4'])
  for (const [kind, id] of [['connector', 'J1'], ['node', 'N1'], ['segment', 'S2'], ['wire', 'W1'], ['pin', 'J2.1'], ['splice', 'X1']] as const) expect([id, groupOf(doc, { kind, id })]).toEqual([id, left])
  expect([groupOf(doc, { kind: 'loose', id: 'L1' }), groupOf(doc, null, ['J4', 'J1']), groupOf(doc, null), groupOf(doc, { kind: 'wire', id: 'W9' })]).toEqual([right, right, null, null])
})

it('knows the way of wires and mates, and shows the runs on it only', () => {
  expect([wayOf(doc, ['W1'], [], report.routes), wayOf(doc, ['W2'], [], report.routes), wayOf(doc, [], ['J3.1=J4.2'])]).toEqual([new Set(['J1', 'N1', 'J2']), new Set(['J1', 'N1']), new Set(['J3', 'J4'])])
  expect(placeOn(doc, { wires: ['W2'] }, report)!.frame[2]).toBeLessThan(2200)     // S2 goes on from N1, to J2 at 4000
  expect(placeOn(doc, { wires: ['W1'] }, report)!.frame[2]).toBeGreaterThan(4000)
  expect(placeOn(doc, { wires: ['W9'] }, report)).toBeNull()
})

describe('going to something', () => {
  const ALL = [['connector', 'J2'], ['node', 'N1'], ['segment', 'S1'], ['wire', 'W1'], ['pin', 'J2.1'], ['splice', 'X1'], ['loose', 'L1']] as const
  const small = fit(boxesOf(doc), room), away = { k: 1, tx: -20000, ty: -20000 }
  it('is asked where everything in view is too small to read', () => expect(small.k).toBeLessThan(READABLE))
  it.each(ALL)('%s %s: out of view or too small, it is brought in and can be read; again, nothing moves', (kind, id) => {
    const at = placeOn(doc, { kind, id }, report)!
    for (const from of [small, away, { ...away, k: 0.6 }, { ...away, k: 3 }]) {
      const v = bring(from, at, room)
      expect(v).not.toEqual(from)
      expect(v.k).toBeGreaterThanOrEqual(READABLE)
      expect(at.marks.some(m => inside(on(m, v), room))).toBe(true)
      expect(bring(v, at, room)).toBe(v)
    }
  })
  it.each(ALL)('%s %s: in view and readable, nothing moves', (kind, id) => {
    const at = placeOn(doc, { kind, id }, report)!, [l, t, r, b] = at.marks[0]
    for (const k of [READABLE, 1, 1.5]) { const v = { k, tx: 100 - l * k, ty: 100 - t * k }; expect([r - l < 500, b - t < 300, bring(v, at, room)]).toEqual([true, true, v]) }
  })
  it('keeps the zoom where it will do, and comes no closer than 100 % by itself', () => {
    const at = placeOn(doc, { kind: 'pin', id: 'J2.1' }, report)!
    expect([bring({ ...away, k: 0.8 }, at, room).k, bring({ ...away, k: 1.7 }, at, room).k, bring({ ...away, k: 0.1 }, at, room).k]).toEqual([0.8, 1.7, 1])
  })
  it('a wire is seen by either of its ends, and otherwise shown from its first', () => {
    const at = placeOn(doc, { kind: 'wire', id: 'W1' }, report)!, second = { k: 1, tx: -3700, ty: 200 }
    expect(bring(second, at, room)).toBe(second)
    expect(inside(on(at.marks[0], bring(away, at, room)), room)).toBe(true)
  })
  it('what is not on the canvas has no place', () => {
    for (const [kind] of ALL) expect(placeOn(doc, { kind, id: 'Q9' }, report)).toBeNull()
  })
})

// The case it is made for: 99 connectors, which fitted to the screen are a few pixels each.
describe('MOVE-IIIa', () => {
  const move = normalize(load(fixture('examples/move-iiia/harness.yaml')) as Partial<Doc>), all = fit(boxesOf(move), roomOf([1100, 750]))
  it('fits at a zoom nothing can be read at', () => expect(all.k).toBeLessThan(0.3))
  it('every connector, node, run, wire and pin can be gone to and read', () => {
    const room = roomOf([1100, 750], [[0, 455, 1100, 750]])
    const items = [...move.connectors.map(c => ['connector', c.id]), ...move.topology.nodes.map(n => ['node', n.id]), ...move.topology.segments.map(s => ['segment', s.id]),
      ...move.wires.flatMap(w => [['wire', w.id], ...[w.from, w.to].filter(e => e.includes('.')).map(e => ['pin', e])])] as ['connector', string][]
    expect(items.length).toBeGreaterThan(300)
    expect(items.filter(([, id]) => id === 'K46').length).toBe(1)
    const bad = items.filter(([kind, id]) => {
      const at = placeOn(move, { kind, id }), v = at && bring(all, at, room)
      return !v || v.k < READABLE || !at.marks.some(m => inside(on(m, v), room)) || bring(v, at, room) !== v
    })
    expect(bad).toEqual([])
  })
})

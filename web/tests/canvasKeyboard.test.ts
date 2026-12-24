// The canvas by keyboard: the order one goes in, what a key does, what a thing is called and what is said.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Spot, type Thing, type Way, among, changeSaid, drawingName, inSight, keyHint, keyOn, nameOf, nextToMeasure, placesOf, settled, spotOf, thingsAt, walk } from '../src/canvas/Keyboard'
import * as D from '../src/doc'
import { KEYS, keyOf } from '../src/session/keys'
import { load } from '../src/yamlRead'
import { type TestEngine, startEngine } from './engine'

let engine: TestEngine
beforeAll(async () => { engine = await startEngine() }, 60_000)

const read = (path: string) => D.normalize(load(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')) as D.Doc)
/** Two connectors in a row, a branch node between and below them, and a third connector under the first. */
const design = (more: object = {}) => D.normalize({
  kabelschau: 2, name: 'Walk', styles: [],
  connectors: [{ id: 'J3', pincount: 2, pos: [0, 400] }, { id: 'J2', pincount: 2, pos: [500, 10] }, { id: 'J1', label: 'FC power', pincount: 3, pos: [0, 0] }],
  topology: { nodes: [{ id: 'B1', pos: [250, 200] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 200 }, { id: 'S2', between: ['B1', 'J2'] }, { id: 'S3', between: ['B1', 'J3'], length_mm: 50 }] },
  splices: [{ id: 'SP1', at: 'B1', label: 'GND' }], loose_ends: [{ id: 'E1', at: 'J3', finish: 'tinned' }],
  wires: [{ id: 'W3', from: 'J1.3', to: 'J2.2', signal: 'SDA' }, { id: 'W1', from: 'J1.1', to: 'J2.1', signal: '5V', awg: 24, color: 'RD' }, { id: 'W2', from: 'J1.2', to: 'SP1', mm2: 0.5 },
    { id: 'W4', from: 'SP1', to: 'J3.1' }, { id: 'W5', from: 'J3.2', to: 'E1' }],
  ...more } as unknown as D.Doc)

const ids = (list: Thing[]) => list.map(t => t.id).join(' ')
const at = (doc: D.Doc, kind: Thing['kind'], id: string, of?: string): Spot => (of ? { thing: { kind, id }, of } : spotOf(doc, { kind, id })!)
const go = (doc: D.Doc, from: Spot, ...ways: Way[]) => { const s = ways.reduce((a, way) => walk(doc, a, way), from); return s.of ? `${s.thing.id} of ${s.of}` : s.thing.id }

describe('the order', () => {
  it('is that of a page: a row from left to right, then the next', () => {
    expect(ids(placesOf(design()))).toBe('J1 J2 B1 J3')
    // a little lower is the same row, below the middle of the first is the next
    const pair = (y: number) => ids(placesOf(design({ connectors: [{ id: 'J2', pincount: 2, pos: [300, 0] }, { id: 'J1', pincount: 2, pos: [0, y] }], topology: { nodes: [], segments: [] }, wires: [], splices: [], loose_ends: [] })))
    expect([pair(10), pair(60)]).toEqual(['J1 J2', 'J2 J1'])
  })
  it('of what is at a connector: runs, wires by their pins, pins, splices, loose ends', () => {
    const d = design()
    expect(['J1', 'B1', 'J3'].map(id => ids(thingsAt(d, id)))).toEqual(['S1 W1 W2 W3 J1.1 J1.2 J1.3', 'S1 S2 S3 W2 W4 SP1', 'S3 W4 W5 J3.1 J3.2 E1'])
  })
  it('goes to the next, in, along a wire or run to its other end, and out again', () => {
    const d = design(), j1 = at(d, 'connector', 'J1')
    expect(go(d, j1, 'next')).toBe('J2')
    expect(go(d, j1, 'in')).toBe('S1 of J1')
    expect(go(d, j1, 'in', 'in')).toBe('B1')                                      // along the run
    expect(go(d, j1, 'in', 'next')).toBe('W1 of J1')
    expect(go(d, j1, 'in', 'next', 'in')).toBe('J2.1 of J2')                      // along the wire, to the very pin
    expect(go(d, j1, 'in', 'next', 'in', 'in')).toBe('W1 of J2')
    expect(go(d, j1, 'in', 'next', 'in', 'in', 'in')).toBe('J1.1 of J1')          // and back along it
    expect(go(d, j1, 'in', 'next', 'in', 'out')).toBe('J2')
    expect(go(d, at(d, 'wire', 'W2', 'J1'), 'in')).toBe('SP1 of B1')
    expect(go(d, at(d, 'wire', 'W5', 'J3'), 'in')).toBe('E1 of J3')               // both ends at one connector
  })
  it('ends where there is no more, and jumps', () => {
    const d = design(), j1 = at(d, 'connector', 'J1')
    expect([go(d, j1, 'before'), go(d, j1, 'out'), go(d, j1, 'last'), go(d, j1, 'last', 'next'), go(d, j1, 'last', 'first')]).toEqual(['J1', 'J1', 'J3', 'J3', 'J1'])
    expect(['on', 'on', 'on'].map((_, i, a) => go(d, at(d, 'segment', 'S1', 'J1'), ...a.slice(0, i + 1) as Way[]))).toEqual(['W1 of J1', 'J1.1 of J1', 'J1.1 of J1'])
    expect([go(d, at(d, 'pin', 'J1.3', 'J1'), 'back'), go(d, at(d, 'pin', 'J1.1', 'J1'), 'back'), go(d, at(d, 'wire', 'W1', 'J1'), 'back', 'back')]).toEqual(['J1.1 of J1', 'W1 of J1', 'S1 of J1'])
    const lone = design({ wires: [], topology: { nodes: [{ id: 'B9', pos: [0, 0] }], segments: [] }, connectors: [], splices: [], loose_ends: [] })
    expect(go(lone, at(lone, 'node', 'B9'), 'in')).toBe('B9')
  })
  it.each(['examples/move-iiia/harness.yaml', 'examples/branch-demo/harness.yaml', 'tests/fixtures/editor/joints.yaml', 'tests/fixtures/editor/shield-follow.yaml'])('comes to everything drawn in %s', path => {
    const d = read(path)
    const all = [...d.connectors, ...d.topology.nodes, ...d.topology.segments, ...d.wires, ...d.splices, ...d.loose_ends ?? []].map(x => x.id)
      .concat(d.connectors.flatMap(c => D.pinsOf(d, c).map(p => `${c.id}.${p}`))).sort()
    /** Next to the end among the connectors, and at each of them in and next to the end. */
    const met = (inside: boolean) => {
      const seen = new Set<string>()
      for (let s: Spot = { thing: placesOf(d)[0], of: null }, was: Spot | null = null; was !== s; was = s, s = walk(d, s, 'next')) {
        seen.add(s.thing.id)
        if (inside) for (let t = walk(d, s, 'in'), before: Spot | null = null; before !== t; before = t, t = walk(d, t, 'next')) seen.add(t.thing.id)
      }
      return [...seen].sort()
    }
    expect(met(true)).toEqual([...new Set(all)])
    expect(met(false).length).toBeLessThan(all.length)                             // not so without going in
  })
  it('stays with a thing while the design changes, and goes on from where one was removed', () => {
    const d = design(), w1 = at(d, 'wire', 'W1', 'J1'), nth = among(d, w1).nth
    expect(settled(d, w1, nth)).toBe(w1)
    const less = D.remove(d, { kind: 'wire', id: 'W1' })
    expect(settled(less, w1, nth)).toEqual({ thing: { kind: 'wire', id: 'W2' }, of: 'J1' })
    const without = D.remove(d, { kind: 'connector', id: 'J1' })
    expect(settled(without, at(d, 'connector', 'J1'), 0)!.thing.id).toBe('J2')
    const other = { ...d, wires: d.wires.map(w => (w.id === 'W1' ? { ...w, from: 'J3.1' } : w)) }
    expect(settled(other, w1, nth)).toEqual({ thing: { kind: 'wire', id: 'W1' }, of: 'J3' })          // it was taken to another connector
    expect(settled(D.emptyDoc(), w1, nth)).toBeNull()
    expect(settled(d, null, 0)!.thing.id).toBe('J1')
  })
})

describe('the runs without a length', () => {
  const none = (...ids: string[]) => { const d = design(); return { ...d, topology: { ...d.topology, segments: d.topology.segments.map(s => ({ ...s, length_mm: ids.includes(s.id) ? undefined : 10 })) } } as D.Doc }
  const next = (d: D.Doc, id: string) => [nextToMeasure(d, id, false), nextToMeasure(d, id, true)]
  it('are gone through as the drawing is read, and round again', () => {
    const d = none('S1', 'S2', 'S3')                                          // J1 J2 B1 J3: so S1, S2, S3
    expect(['S1', 'S2', 'S3'].map(id => next(d, id))).toEqual([['S2', 'S3'], ['S3', 'S1'], ['S1', 'S2']])
  })
  it('are found from one that has a length by now, and there is none after the last', () => {
    expect(next(none('S1', 'S3'), 'S2')).toEqual(['S3', 'S1'])
    expect(next(none('S1'), 'S1')).toEqual([undefined, undefined])
    expect(next(none(), 'S2')).toEqual([undefined, undefined])
  })
})

describe('a key on the canvas', () => {
  const does = (key: string, more: object = {}, moves = false) => keyOn({ key, ...more }, moves)
  it('goes from thing to thing while nothing is selected that it moves', () => {
    expect(['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End', 'PageDown', 'PageUp', 'Enter', 'F2', 's'].map(k => does(k)))
      .toEqual(['next', 'before', 'in', 'out', 'first', 'last', 'on', 'back', 'open', 'length', 'select'])
    expect([does('F2', { shiftKey: true }), does('F2', { ctrlKey: true }), does('F2', { altKey: true })]).toEqual([null, null, null])
  })
  it('leaves the arrows to what is selected, and with Ctrl goes on all the same', () => {
    for (const key of ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft']) {
      expect([does(key, {}, true), does(key, { shiftKey: true }, true), does(key, { shiftKey: true })]).toEqual([null, null, null])
      expect(does(key, { ctrlKey: true }, true)).toBe(does(key))
      expect(does(key, { metaKey: true }, true)).toBe(does(key))
      expect(does(key, { altKey: true })).toBeNull()                               // the browser goes back with it
    }
  })
  it('takes no key that the page has a use for', () => {
    const mine = [{ key: 'Home' }, { key: 'End' }, { key: 'PageDown' }, { key: 'PageUp' }, { key: 'Enter' }, { key: 'F2' }, { key: 's' }, { key: 'S', shiftKey: true }, { key: 'ContextMenu' }, { key: 'F10', shiftKey: true },
      ...['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft'].map(key => ({ key, ctrlKey: true }))]
    for (const e of mine) expect([e.key, keyOn(e, true) !== null, keyOf(e)?.does]).toEqual([e.key, true, undefined])
    // and of the page's own keys only the plain arrows, while they move nothing
    const press = (on: string) => { const parts = on.split('+'), key = parts.pop() || '+'; return { key: key === 'space' ? ' ' : key.replace(/^arrow(.)/, (_, c) => `Arrow${c.toUpperCase()}`), ctrlKey: parts.includes('mod'), shiftKey: parts.includes('shift') } }
    expect(KEYS.flatMap(k => k.on).filter(on => keyOn(press(on), true) !== null)).toEqual([])
    expect(KEYS.flatMap(k => k.on).filter(on => keyOn(press(on), false) !== null)).toEqual(['arrowleft', 'arrowright', 'arrowup', 'arrowdown'])
  })
  it('is named in the line under the drawing', () => {
    expect(keyHint('')).toContain('Enter opens it')
    expect(keyHint('J1')).toMatch(/^Arrow keys move J1/)
    expect(['', 'J1'].flatMap(moves => [keyHint(moves), keyHint(moves, true)]).map(h => h.includes('F2 types its length'))).toEqual([false, true, false, true])
  })
})

describe('what a thing is called', () => {
  const name = (d: D.Doc, kind: Thing['kind'], id: string) => nameOf(d, null, { kind, id })
  it('says what it is, what it joins and what is not given', () => {
    const d = design()
    expect(name(d, 'connector', 'J1')).toBe('Connector J1, FC power, 3 pins')
    expect(name(d, 'connector', 'J2')).toBe('Connector J2, 2 pins')
    expect(name(d, 'wire', 'W3')).toBe('Wire W3, SDA, from J1.3 to J2.2, no gauge')
    expect(name(d, 'wire', 'W1')).toBe('Wire W1, 5V, from J1.1 to J2.1, 24 AWG, red')
    expect(name(d, 'wire', 'W2')).toBe('Wire W2, from J1.2 to splice SP1, 0.5 mm²')
    expect(name(d, 'wire', 'W5')).toBe('Wire W5, from J3.2 to loose end E1, no gauge')
    expect(name(d, 'segment', 'S1')).toBe('Segment S1, from J1 to B1, 200 mm')
    expect(name(d, 'segment', 'S2')).toBe('Segment S2, from B1 to J2, no length')
    expect(name(d, 'node', 'B1')).toBe('Branch node B1, 3 segments')
    expect(name(d, 'pin', 'J1.3')).toBe('Pin J1.3, SDA, wire W3 to J2.2')
    expect(name(d, 'splice', 'SP1')).toBe('Splice SP1, GND, 2 wires')
    expect(name(d, 'loose', 'E1')).toBe('Loose end E1, tinned, wire W5 to J3.2')
    const free = design({ wires: d.wires.filter(w => w.id !== 'W3') })
    expect(name(free, 'pin', 'J1.3')).toBe('Pin J1.3, free')
    expect(drawingName(d)).toBe('Harness: 3 connectors, 5 wires')
  })
  it('says how many problems it has, and how many wires a run carries', () => {
    const d = design(), report = engine.report(d)
    const about = (id: string) => report.issues.filter(i => i.where === id || i.refs?.includes(id) || i.wires?.includes(id)).length
    expect(about('S2')).toBeGreaterThan(0)
    expect(nameOf(d, report, { kind: 'segment', id: 'S2' })).toBe(`Segment S2, from B1 to J2, no length, 2 wires, ${about('S2')} problem${about('S2') > 1 ? 's' : ''}`)
    const issue = (where: string, more = {}) => ({ level: 'error', code: 'x', where, message: '', ...more })
    const with_ = { ...report, issues: [issue('J1'), issue('J1.1'), issue('W1', { refs: ['J1'] })] } as unknown as D.Report
    expect(nameOf(d, with_, { kind: 'connector', id: 'J1' })).toBe('Connector J1, FC power, 3 pins, 2 problems')
  })
})

describe('what is said of a change', () => {
  const j1: Thing = { kind: 'connector', id: 'J1' }, w1: Thing = { kind: 'wire', id: 'W1' }
  const said = (was: Partial<{ doc: D.Doc; sel: D.Sel; multi: string[]; wires: string[] }>, now: typeof was) => { const d = design(); return changeSaid({ doc: d, sel: null, multi: [], ...was }, { doc: was.doc ?? d, sel: null, multi: [], ...now }) }
  it('is what was selected, moved, turned or removed', () => {
    const doc = design()
    expect(said({ doc }, { doc, sel: w1 })).toBe('Wire W1 selected.')
    expect(said({ doc, sel: w1 }, { doc })).toBe('Nothing selected.')
    expect(said({ doc }, { doc, multi: ['J1', 'B1'] })).toBe('J1 and B1 selected.')
    expect(said({ doc, sel: j1 }, { doc: D.moveBy(doc, ['J1'], 10, 0), sel: j1 })).toBe('J1 moved to 10, 0.')
    expect(said({ doc, multi: ['J1', 'J2'] }, { doc: D.moveBy(doc, ['J1', 'J2'], 10, 0), multi: ['J1', 'J2'] })).toBe('J1 and J2 moved.')
    expect(said({ doc, sel: j1 }, { doc: D.rotate(doc, 'J1'), sel: j1 })).toMatch(/^J1 turned, wires leave (up|down|left|right)\.$/)
    expect(said({ doc, sel: w1 }, { doc: D.remove(doc, w1) })).toBe('Wire W1 removed.')
    expect(said({ doc, sel: j1 }, { doc: D.remove(doc, j1) })).toBe('Connector J1 removed.')
    expect(said({ doc }, { doc, multi: ['J1'], wires: ['W1', 'W2'] })).toBe('J1, W1 and W2 selected.')
    expect(said({ doc, wires: ['W1', 'W2'] }, { doc, wires: ['W1'] })).toBe('Wire W1 selected.')      // the last one of a list one picks from
  })
  it('is nothing where nothing of that happened', () => {
    const doc = design()
    expect(said({ doc, sel: w1 }, { doc, sel: w1 })).toBe('')
    expect(said({ doc, sel: w1 }, { doc: { ...doc, name: 'Other' }, sel: w1 })).toBe('')
    expect(said({ doc }, { doc: D.moveBy(doc, ['J1'], 10, 0) })).toBe('')
  })
})

describe('whether a thing is in view', () => {
  const view = { tx: 10, ty: 20, k: 2 }, size = [200, 100] as const
  it('is so once one of the parts it is known by is all on the canvas', () => {
    expect(inSight(view, size, [[0, 0, 95, 40]])).toBe(true)                    // to its very edges
    for (const out of [[-6, 0, 10, 10], [0, -11, 10, 10], [0, 0, 96, 10], [0, 0, 10, 41]] as const) expect(inSight(view, size, [out]), String(out)).toBe(false)
    expect(inSight(view, size, [[-60, 0, -50, 10], [0, 0, 10, 10]])).toBe(true)
    expect(inSight(view, size, [])).toBe(false)
  })
})

// Wires twisted together and coaxial cables on the canvas: which lanes they lie in, and the lines that are drawn.
import { describe, expect, it } from 'vitest'
import { type WirePath, layWires, stacked } from '../src/canvas/wireLines'
import { inkOf, foldsOf, pinWays } from '../src/canvas/lines'
import { type TwistMark, type WoundBefore, markAt, woundOf } from '../src/canvas/wound'
import * as D from '../src/doc'
import { laneOrder, placesIn, widths } from '../src/lanes'
import { LANE, distances } from '../src/routing'
import { halfTurn, strandsOf, windingWords, windingsOf, woundLines } from '../src/winding'

const J = (id: string, x: number, y: number, exit: D.Exit, pincount = 6, more = {}): D.Connector => ({ id, label: id, pincount, pos: [x, y], exit, ...more })
const W = (id: string, from: string, to: string, more = {}): D.Wire => ({ id, from, to, awg: 24, color: 'RD', ...more })
/** J1 through N1 and N2 to J2, with a branch at N2 to J3. */
const harness = (wires: D.Wire[], more: Partial<D.Doc> = {}): D.Doc => ({
  ...D.emptyDoc(), wires,
  connectors: [J('J1', 0, 0, 'right'), J('J2', 700, 40, 'left'), J('J3', 620, 400, 'left')],
  topology: { nodes: [{ id: 'N1', pos: [260, 60] }, { id: 'N2', pos: [430, 180] }],
    segments: [{ id: 'S1', between: ['J1', 'N1'] }, { id: 'S2', between: ['N2', 'N1'] }, { id: 'S3', between: ['N2', 'J2'] }, { id: 'S4', between: ['N2', 'J3'] }] },
  ...more,
})
const TO: Record<string, string[]> = { J2: ['S1', 'S2', 'S3'], J3: ['S1', 'S2', 'S4'] }
const reportOf = (d: D.Doc, routes: Record<string, string[]> = {}): D.Report => {
  const all = Object.fromEntries(d.wires.map(w => { const back = w.to.startsWith('J1'), far = (back ? w.from : w.to).split('.')[0], way = routes[w.id] ?? TO[far]; return [w.id, back ? [...way].reverse() : way] }))
  const load: Record<string, string[]> = {}
  for (const w of d.wires) for (const s of all[w.id]) (load[s] ??= []).push(w.id)
  return { routes: all, segment_load: load, nets: [], issues: [], labels: [] } as unknown as D.Report
}
/** What the canvas works out of a design, as useDrawing does. */
function drawn(d: D.Doc, { waves = true, before = new Map() as WoundBefore, report = reportOf(d) } = {}) {
  const bodies = D.housings(d), wide = widths(d, report.segment_load), folds = foldsOf(d, wide, bodies), windings = windingsOf(d), ways = pinWays(d)
  const curves = new Map(d.topology.segments.map(s => [s.id, D.segPath(d, s, wide.get(s.id), bodies)])), lengths = new Map([...curves].map(([id, c]) => [id, c && distances(c)]))
  const lanes = laneOrder(d, report, curves), made = woundOf(d, report, windings, { curves, lengths, lanes, folds }, waves, before)
  const paths = layWires(d, report, false, { curves, lengths, lanes, ways, folds, windings, wound: made.wound, kept: new Map() })
  return { ...made, lanes, paths, of: (id: string) => paths.find(p => p.w.id === id)! }
}
const pair = (more = {}) => [W('W1', 'J1.1', 'J2.1', { twist: 'T1', ...more }), W('W2', 'J1.4', 'J2.4', { twist: 'T1', color: 'BK', ...more })]
const apart = (p: D.Pos, q: D.Pos) => Math.hypot(p[0] - q[0], p[1] - q[1])
/** The sharpest turn between two pieces of a line, in radians, and its longest piece. */
const roughness = (pts: D.Pos[]) => {
  const line = pts.filter((p, i) => !i || apart(p, pts[i - 1]) > 0.3)
  let turn = 0, step = 0
  for (let i = 1; i < line.length; i++) {
    step = Math.max(step, apart(line[i - 1], line[i]))
    if (i < 2) continue
    const a = Math.atan2(line[i - 1][1] - line[i - 2][1], line[i - 1][0] - line[i - 2][0]), b = Math.atan2(line[i][1] - line[i - 1][1], line[i][0] - line[i - 1][0])
    turn = Math.max(turn, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))))
  }
  return { turn, step }
}
/** How often two lines change sides, seen from the first. */
const crossings = (a: D.Pos[], b: D.Pos[]) => {
  let n = 0
  for (let i = 1; i < a.length; i++) for (let j = 1; j < b.length; j++) {
    const [p, q, r, s] = [a[i - 1], a[i], b[j - 1], b[j]], side = (u: D.Pos, v: D.Pos, w: D.Pos) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0])
    if (side(p, q, r) * side(p, q, s) < 0 && side(r, s, p) * side(r, s, q) < 0) n++
  }
  return n
}

describe('which wires are wound round each other', () => {
  const cables: D.Cable[] = [{ id: 'K1', twisted: true }, { id: 'K2', pair: true }, { id: 'K3' }, { id: 'K4', kind: 'coax', type: 'RG316', impedance_ohm: 50 }, { id: 'K5', kind: 'coax' }]
  const wires = [...pair(), W('A', 'J1.2', 'J2.2', { cable: 'K1' }), W('B', 'J1.3', 'J2.3', { cable: 'K1' }), W('C', 'J1.5', 'J2.5', { cable: 'K1' }), W('S', 'J1.6', 'J2.6', { cable: 'K1', core: 's' }),
    W('P', 'J1.2', 'J3.2', { cable: 'K2' }), W('N', 'J1.3', 'J3.3', { cable: 'K2' }), W('X', 'J1.2', 'J3.4', { cable: 'K3' }), W('Y', 'J1.3', 'J3.5', { cable: 'K3' }),
    W('R', 'J1.1', 'J3.1', { cable: 'K4', color: undefined }), W('Q', 'J1.1', 'J3.1', { cable: 'K5', color: undefined }), W('L', 'J1.1', 'J3.1', { twist: 'T9' })]
  const d = harness(wires, { cables }), all = windingsOf(d), says = (id: string) => windingWords(d, wires.find(w => w.id === id)!, all)
  it('those of a twist, and the cores of a twisted cable or a pair, without its shield', () => {
    expect([...new Set(all.values())].map(g => [g.id, g.wires])).toEqual([['T1', ['W1', 'W2']], ['K1', ['A', 'B', 'C']], ['K2', ['P', 'N']]])
  })
  it('a core in a twist of its own is not wound with the rest of its cable', () => {
    const one = windingsOf({ ...d, wires: wires.map(w => (w.id === 'A' || w.id === 'B' ? { ...w, twist: 'T2' } : w)) })
    expect([one.get('A')?.wires, one.get('C')]).toEqual([['A', 'B'], undefined])
  })
  it('says so in words, and what is not given is said not to be', () => {
    expect(['W1', 'A', 'R', 'Q', 'X', 'L', 'S'].map(says)).toEqual(['twisted with W2 (T1)', 'twisted with B and C (K1)', 'coax RG316, 50 Ω', 'coax of no type, impedance not given', '', '', ''])
  })
  it('a coaxial cable has the grey of a colour that is not given, and never a tint of its own', () => {
    expect(['R', 'Q'].map(id => inkOf(wires.find(w => w.id === id)!, cables))).toEqual([D.wireCss(undefined), D.wireCss(undefined)])
    expect(inkOf({ ...wires[2], color: undefined }, cables)).not.toBe(D.wireCss(undefined))
  })
})

describe('their lanes', () => {
  const others = [2, 3].map(n => W(`X${n}`, `J1.${n}`, `J2.${n}`)), more = [5, 6].map(n => W(`X${n}`, `J1.${n}`, `J3.${n}`))
  const between = (d: D.Doc, ids: string[]) => {
    const { lanes } = drawn(d)
    return [...lanes].flatMap(([sid, { a, b }]) => [a, b].flatMap((list, end) => { const at = ids.map(i => list.indexOf(i)).filter(i => i >= 0); return at.length > 1 && Math.max(...at) - Math.min(...at) >= at.length ? [`${sid} ${end}`] : [] }))
  }
  it('are beside each other in every run, at both of its ends', () => {
    const wires = [...pair(), ...others, ...more]
    expect(between(harness(wires), ['W1', 'W2'])).toEqual([])
    expect(between(harness(wires.map(({ twist: _, ...w }) => w)), ['W1', 'W2']).length).toBeGreaterThan(0)      // the control
  })
  it('so are those of each pair in a cable of several, which stays together too', () => {
    const cores = [['A', 1, 'T1'], ['B', 3, 'T1'], ['C', 2, 'T2'], ['E', 5, 'T2']].map(([id, n, twist]) => W(id as string, `J1.${n}`, `J2.${n}`, { cable: 'K1', twist })), d = harness([...cores, W('X4', 'J1.4', 'J2.4'), W('X6', 'J1.6', 'J3.6')], { cables: [{ id: 'K1' }] })
    expect([['A', 'B'], ['C', 'E'], ['A', 'B', 'C', 'E']].map(ids => between(d, ids))).toEqual([[], [], []])
  })
  it('two pairs whose wires want the same places are not mixed', () => {
    const d = harness([['A', 1, 'T1'], ['B', 4, 'T1'], ['C', 2, 'T2'], ['E', 3, 'T2']].map(([id, n, twist]) => W(id as string, `J1.${n}`, `J2.${n}`, { twist })),
      { connectors: [J('J1', 0, 0, 'right', 4), J('J2', 700, 0, 'left', 4)], topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }] } })
    const { a, b } = drawn(d, { report: reportOf(d, { A: ['S1'], B: ['S1'], C: ['S1'], E: ['S1'] }) }).lanes.get('S1')!
    for (const list of [a, b]) expect(list.map(id => (id < 'C' ? 'T1' : 'T2')).filter((t, i, all) => t !== all[i - 1])).toHaveLength(2)
  })
  it('a coaxial cable takes two, and the other wires lie as before', () => {
    for (const n of [1, 2, 3, 8, 31]) expect([...placesIn(Array.from({ length: n }, (_, i) => `W${i}`), () => 1).values()]).toEqual(Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * LANE))
    expect([...placesIn(['a', 'b', 'c'], w => (w === 'b' ? 2 : 1)).values()]).toEqual([-1.5 * LANE, 0, 1.5 * LANE])
    const d = harness([W('W1', 'J1.1', 'J2.1', { cable: 'K1' }), W('W2', 'J1.2', 'J2.2')], { cables: [{ id: 'K1', kind: 'coax' }] })
    expect(widths(d, reportOf(d).segment_load).get('S1')).toBe(3)
  })
})

describe('the wave of each', () => {
  const lanes = (k: number) => Array.from({ length: k }, (_, i) => (i - (k - 1) / 2) * LANE)
  it.each([[2, false], [2, true], [3, false], [3, true], [4, true], [7, false]])('of %i wires begins and ends in their lanes, reversed there: %s', (k, turned) => {
    const from = lanes(k), to = turned ? [...from].reverse() : from, all = strandsOf(from, to, 300, [20, 35])!
    all.forEach((s, i) => {
      for (const at of [0, 20]) expect(s.across(at)).toBeCloseTo(from[i], 6)
      for (const at of [265, 300]) expect(s.across(at)).toBeCloseTo(to[i], 6)
      // it goes into the wave and out of it with no kink, and never leaves the lanes they have
      expect(Math.abs(s.across(20.5) - from[i])).toBeLessThan(0.05)
      expect(Math.abs(s.across(264.5) - to[i])).toBeLessThan(0.05)
      for (let at = 0; at <= 300; at++) expect(Math.abs(s.across(at))).toBeLessThanOrEqual((k - 1) / 2 * LANE + 1e-6)
    })
  })
  it('two that cross: one is in front each time, and it is the other one the next time', () => {
    const [a, b] = strandsOf(lanes(2), lanes(2), 200)!, front = (s: typeof a, at: number) => s.front.some(([x, y]) => at > x && at < y), over: string[] = []
    for (let at = 1; at < 200; at++) if ((a.across(at - 1) - b.across(at - 1)) * (a.across(at) - b.across(at)) < 0) { expect(front(a, at)).not.toBe(front(b, at)); over.push(front(a, at) ? 'a' : 'b') }
    expect(over.length).toBeGreaterThan(5)
    expect(over.every((x, i) => !i || x !== over[i - 1])).toBe(true)
  })
  it('there is none without room for a whole turn, nor of one wire', () => {
    const turn = 2 * halfTurn(LANE / 2)
    expect(strandsOf(lanes(2), lanes(2), turn + 1)).not.toBeNull()
    expect(strandsOf(lanes(2), lanes(2), turn - 1)).toBeNull()
    expect(strandsOf(lanes(2), [...lanes(2)].reverse(), turn + 1)).toBeNull()              // it would be half a turn, or one and a half
    expect(strandsOf(lanes(2), lanes(2), turn + 40, [30, 20])).toBeNull()
    expect(strandsOf([0], [0], 500)).toBeNull()
  })
  it('along a bend it is as far from the middle as on the straight', () => {
    const middle = Array.from({ length: 40 }, (_, i): D.Pos => [100 * Math.sin(i / 20), 100 - 100 * Math.cos(i / 20)]), all = strandsOf(lanes(2), lanes(2), distances(middle).at(-1)!)!
    for (const { line } of woundLines(middle, all)) for (const p of line) expect(Math.abs(apart(p, [0, 100]) - 100)).toBeLessThanOrEqual(LANE / 2 + 0.05)
  })
})

describe('a pair on the canvas', () => {
  const others = [2, 3, 5].map(n => W(`X${n}`, `J1.${n}`, n === 5 ? 'J3.5' : `J2.${n}`)), d = harness([...pair(), ...others])
  const pin = (end: string) => D.pinWorld(d, end)!
  it('winds from its first run to its last, through the nodes and with no jump there, from pin to pin', () => {
    const { of, marks } = drawn(d), [a, b] = [of('W1'), of('W2')]
    expect(marks).toEqual([])
    for (const { w, pts } of [a, b]) {
      expect([pts![0], pts!.at(-1)]).toEqual([pin(w.from), pin(w.to)])
      expect(roughness(pts!).turn).toBeLessThan(0.6)
      expect(roughness(pts!).step).toBeLessThan(15)                                          // not more than on a plain wire
    }
    expect(crossings(a.pts!, b.pts!)).toBeGreaterThan(20)
    // every run has its part of them, the nodes too
    for (const at of ['N1', 'N2'].map(n => D.center(d, n)!)) expect(Math.min(...a.front!.map(part => apart(part[0], at)))).toBeLessThan(40)
  })
  it('a wire that is in no twist lies where it lay', () => {
    const plain = drawn({ ...d, wires: d.wires.map(({ twist: _, ...w }) => w) }), order = (x: typeof plain) => x.lanes.get('S1')!.a.join()
    const alike = drawn(harness([W('W1', 'J1.1', 'J2.1', { twist: 'T1' }), W('W2', 'J1.2', 'J2.2', { twist: 'T1' }), W('X3', 'J1.3', 'J2.3')])), was = drawn(harness([W('W1', 'J1.1', 'J2.1'), W('W2', 'J1.2', 'J2.2'), W('X3', 'J1.3', 'J2.3')]))
    expect(order(plain)).not.toBe(order(drawn(d)))
    expect(alike.of('X3').d).toBe(was.of('X3').d)
    expect(alike.of('W1').d).not.toBe(was.of('W1').d)
  })
  it('it does not matter which way a wire of it goes', () => {
    const turned = harness([d.wires[0], { ...d.wires[1], from: 'J2.4', to: 'J1.4' }, ...others]), { of } = drawn(turned)
    expect([of('W2').pts![0], of('W2').pts!.at(-1)]).toEqual([pin('J2.4'), pin('J1.4')])
    expect(crossings(of('W1').pts!, of('W2').pts!)).toBeGreaterThan(20)
    expect(roughness(of('W2').pts!).turn).toBeLessThan(0.6)
  })
  it('ends where one of them turns off, side by side for the bend, and the other goes on alone', () => {
    const { of, wound } = drawn(harness([W('W1', 'J1.1', 'J2.1', { twist: 'T1' }), W('W2', 'J1.2', 'J3.2', { twist: 'T1' })]))
    expect(['W1', 'W2'].map(w => wound.get(w)!.map(x => [x.first, x.last]))).toEqual([[[0, 1]], [[0, 1]]])
    for (const w of ['W1', 'W2']) {
      expect(roughness(of(w).pts!).turn, w).toBeLessThan(0.6)
      const line = new Set(of(w).pts)                                                         // the bend takes nothing of the wave away
      expect(wound.get(w)![0].front.flat().every(p => line.has(p)), w).toBe(true)
    }
  })
  it('three wires wind too, and through a fold each leg does, without a gap that a plain wire has not', () => {
    const three = harness([1, 2, 3].map(n => W(`W${n}`, `J1.${n}`, `J2.${n}`, { twist: 'T1' }))), folded = { ...three, topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] as [string, string], fold: [380, -160] as D.Pos }] } }
    expect(drawn(three).of('W1').front!.length).toBeGreaterThan(3)
    const at = drawn(folded, { report: reportOf(folded, { W1: ['S1'], W2: ['S1'], W3: ['S1'] }) }), plain = drawn({ ...folded, wires: folded.wires.map(({ twist: _, ...w }) => w) }, { report: reportOf(folded, { W1: ['S1'], W2: ['S1'], W3: ['S1'] }) })
    for (const w of ['W1', 'W2', 'W3']) {
      expect(at.wound.get(w)![0].legs!.every(Boolean)).toBe(true)
      expect(at.of(w).d.match(/M/g)!.length).toBe(plain.of(w).d.match(/M/g)!.length)
      expect(at.of(w).fades).toEqual(plain.of(w).fades)
      // up to where it goes under the fold and from where it comes out: in its lane by then, with no jump into it
      const pieces = at.of(w).d.split('M').slice(1).map(d => d.split(' L').map(p => p.trim().split(',').map(Number) as D.Pos))
      for (const piece of pieces) expect(roughness(piece).turn, w).toBeLessThan(0.6)
      const line = new Set(at.of(w).pts), [f] = folded.topology.segments.map(s => s.fold)
      expect(at.of(w).front!.every(part => part.every(p => line.has(p)))).toBe(true)
      expect(Math.min(...at.of(w).front!.flat().map(p => apart(p, f)))).toBeGreaterThan(14)                // none on the bend itself
    }
  })
  it('is drawn as one: all its wires, and then what is in front, so that no other wire goes between', () => {
    const { paths } = drawn(harness([d.wires[0], ...others, d.wires[1]]))
    expect(stacked(paths).map(x => x.path.w.id + (x.front ? '+' : ''))).toEqual(['W1', 'W2', 'W1+', 'W2+', 'X2', 'X3', 'X5'])
    const plain = drawn(harness(others)).paths
    expect(stacked(plain).map(x => [x.path, x.nth, x.front])).toEqual(plain.map((p, i) => [p, i, false]))
    expect(plain.flatMap(p => [p.says, p.group, p.front, p.sheath]).filter(Boolean)).toEqual([])          // and nothing is drawn or said that was not
  })
  it('has a mark in place of the waves where the drawing is small, and where the run is short', () => {
    const far = drawn(d, { waves: false }), [mark] = far.marks
    expect(far.marks.map(m => [m.id, m.wires])).toEqual([['T1', ['W1', 'W2']]])
    expect([far.of('W1').front, far.of('W1').group]).toEqual([undefined, undefined])
    const short = harness(pair(), { connectors: [J('J1', 0, 0, 'right'), J('J2', 90, 0, 'left')], topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }] } })
    const near = drawn(short, { report: reportOf(short, { W1: ['S1'], W2: ['S1'] }) })
    expect(near.marks).toHaveLength(1)
    // on the wires, clear of the length of the run in the middle; beside that where there is no room
    const middle = (m: TwistMark) => { const s = distances(m.line), i = s.findIndex(x => x >= s.at(-1)! / 2); return m.line[i] }
    const on = markAt(mark, 1, 1).at, by = markAt(near.marks[0], 1, 1).at
    expect(Math.min(...mark.line.map(p => apart(p, on)))).toBeLessThan(4)
    expect(apart(on, middle(mark))).toBeGreaterThan(40)
    expect(middle(near.marks[0])[1] - by[1]).toBeGreaterThan(15)
  })
  it('what did not move is not worked out again, a folded run neither', () => {
    const wires = [...pair(), W('W3', 'J1.5', 'J3.1', { twist: 'T2' }), W('W4', 'J1.6', 'J3.2', { twist: 'T2' })]
    const two = harness(wires.map(w => (w.twist === 'T2' ? { ...w, from: w.from.replace('J1', 'J4') } : w)), { connectors: [...harness([]).connectors, J('J4', 60, 400, 'right')],
      topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], fold: [380, -160] }, { id: 'S2', between: ['J4', 'J3'] }] } }), routes = { W1: ['S1'], W2: ['S1'], W3: ['S2'], W4: ['S2'] }
    const before: WoundBefore = new Map(), a = drawn(two, { before, report: reportOf(two, routes) }), moved = D.moveBy(two, ['J4'], 0, 30), b = drawn(moved, { before, report: reportOf(moved, routes) })
    expect(b.wound.get('W1')![0]).toBe(a.wound.get('W1')![0])
    expect(b.wound.get('W3')![0]).not.toBe(a.wound.get('W3')![0])
  })
})

describe('a coaxial cable on the canvas', () => {
  const RF: D.Style = { id: 'SMA', name: 'SMA', category: 'RF coaxial', pincount: 1 } as D.Style
  const d = harness([W('W1', 'J1.1', 'J2.1', { cable: 'K1', color: undefined }), W('W2', 'J1.2', 'J2.2')], { cables: [{ id: 'K1', kind: 'coax', type: 'RG316' }], styles: [RF], connectors: [J('J1', 0, 0, 'right', 6), J('J2', 700, 40, 'left', 1, { style: 'SMA' }), J('J3', 620, 400, 'left')] })
  const tube = (p: WirePath) => p.sheath!.flat()
  it('has its sheath through all its runs, up to a connector for one; elsewhere its centre conductor comes out of it', () => {
    const line = drawn(d).of('W1'), all = tube(line), [a, b] = [line.pts![0], line.pts!.at(-1)!]
    expect([a, b]).toEqual([D.pinWorld(d, 'J1.1'), D.pinWorld(d, 'J2.1')])
    expect(all.at(-1)).toEqual(b)
    expect(apart(all[0], a)).toBeGreaterThan(10)
    expect(apart(all[0], a)).toBeLessThan(20)
    expect(distances(all).at(-1)! / distances(line.pts!).at(-1)!).toBeGreaterThan(0.95)
    expect(drawn(d).of('W2').sheath).toBeUndefined()
  })
  it('a short one keeps some of its sheath', () => {
    const both = { ...d, styles: [], connectors: [J('J1', 0, 0, 'right'), J('J2', 80, 0, 'left')], wires: [d.wires[0]], topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] as [string, string] }] } }
    const line = drawn(both, { report: reportOf(both, { W1: ['S1'] }) }).of('W1')
    expect(distances(tube(line)).at(-1)! / distances(line.pts!).at(-1)!).toBeGreaterThanOrEqual(0.39)
  })
})

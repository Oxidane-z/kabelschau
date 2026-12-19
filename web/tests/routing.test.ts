import { describe, expect, it } from 'vitest'
import { type Exit, type Pos, emptyDoc, exitDir, housings, segPath, throat, normalize, joinLooseParts } from '../src/doc'
import { type Bounds, type Pose, BEND, bendRadius, crossings, distances, dubins, joinRuns, offsetPath, route, sleeveHits, stretch, tightest, upperParts } from '../src/routing'

const runs = (a: Exit, b: Exit, at: Pos, obstacle = false) => ({
  ...emptyDoc(),
  connectors: [
    { id: 'A', pos: [0, 0] as Pos, pincount: 4, exit: a },
    { id: 'B', pos: at, pincount: 4, exit: b },
    ...(obstacle ? [{ id: 'C', pos: [176, -38] as Pos, pincount: 8 }] : []),
  ],
  topology: { nodes: [], segments: [{ id: 's', between: ['A', 'B'] as [string, string], length_mm: 100 }] },
})

const modes: Exit[] = ['up', 'right', 'down', 'left']
const pointsInBodies = (d: ReturnType<typeof runs>, path: Pos[]) =>
  path.filter(([x, y]) => housings(d).some(([l, t, r, b]) => x >= l && x <= r && y >= t && y <= b))

describe('canvas routes', () => {
  for (const a of modes) for (const b of modes) {
    it(`leaves both ports cleanly for ${a} / ${b}`, () => {
      for (const at of [[380, 0], [15, 320], [-230, -210], [360, 64]] as Pos[]) {
        const d = runs(a, b, at)
        const path = segPath(d, d.topology.segments[0], 6)!
        expect(pointsInBodies(d, path)).toEqual([])
        expect(path).toEqual(segPath(d, d.topology.segments[0], 6))
        for (const i of [0, 1]) {
          const c = d.connectors[i], p = i ? path.at(-1)! : path[0], q = i ? path.at(-2)! : path[1]
          expect(p).toEqual(throat(d, c))
          const [dx, dy] = exitDir(d, c)
          expect(((q[0] - p[0]) * dx + (q[1] - p[1]) * dy) / Math.hypot(q[0] - p[0], q[1] - p[1])).toBeGreaterThan(0.96)
        }
        const lengths = distances(path)
        expect(lengths.at(-1)).toBeLessThan(1100)
        expect(pointsInBodies(d, offsetPath(path, lengths, -9, 9))).toEqual([])
        expect(pointsInBodies(d, offsetPath(path, lengths, 9, -9))).toEqual([])
      }
    })
  }
  it('detours past a third housing with space for the outer lanes', () => {
    const d = runs('right', 'left', [470, 0], true)
    const p = segPath(d, d.topology.segments[0], 12)!
    for (const off of [-20, 0, 20]) expect(pointsInBodies(d, offsetPath(p, distances(p), off))).toEqual([])
    expect(d.topology.segments[0].length_mm).toBe(100)
  })
  it('shortens the fan in a tight gap instead of routing through the opposite body', () => {
    const d = runs('right', 'left', [62, 0])
    const p = segPath(d, d.topology.segments[0], 4)!
    expect(pointsInBodies(d, p)).toEqual([])
    expect(p.every(([x, y], i) => y === 39 && (!i || x > p[i - 1][0]))).toBe(true)
  })
  it('keeps overlapping parts finite while dragging, and survives missing connectors', () => {
    const d = runs('up', 'up', [0, 0])
    const p = segPath(d, d.topology.segments[0])!
    expect(offsetPath(p, distances(p), 2).flat().every(Number.isFinite)).toBe(true)
    d.connectors.pop()
    expect(segPath(d, d.topology.segments[0])).toBeNull()
  })
  it('accepts a single via id from a hand-written design in the inspector', () => {
    expect(normalize({ wires: [{ from: 'A.1', to: 'B.1', via: 'B1' }] }).wires[0].via).toEqual(['B1'])
  })
})

describe('connecting loose parts', () => {
  it('creates one run for the first wire, without changing an existing topology', () => {
    const d = { ...runs('right', 'left', [280, 0]), topology: { nodes: [], segments: [] } }
    const joined = joinLooseParts(d, 'A', 'B')
    expect(joined.topology.segments).toEqual([{ id: 'S1', between: ['A', 'B'], length_mm: null }])
    expect(joinLooseParts(joined, 'A', 'B')).toBe(joined)
    expect(joinLooseParts(d, 'A', 'A')).toBe(d)
    expect(joinLooseParts(d, 'A', 'SP1')).toBe(d)
    const fork = runs('right', 'left', [280, 0], true)
    expect(joinLooseParts(fork, 'A', 'C')).toBe(fork)
  })
})

describe('the whole width of a bundle', () => {
  const line: Pos[] = Array.from({ length: 21 }, (_, i) => [i * 10, 0] as Pos)
  it('is checked against housings, not only its centre line', () => {
    const beside: [number, number, number, number] = [80, 6, 120, 40]      // 6 away from the centre line
    expect(sleeveHits(line, 0, [beside])).toBe(false)
    expect(sleeveHits(line, 4, [beside])).toBe(false)
    expect(sleeveHits(line, 10, [beside])).toBe(true)
  })
  it('catches a part thinner than the spacing of the samples', () => {
    expect(sleeveHits(line, 0, [[93, -20, 97, 20]])).toBe(true)
  })
  it('leaves out the part a run comes out of', () => {
    expect(sleeveHits(line, 10, [[-30, -20, 5, 20]])).toBe(false)
  })
})

// The rule the whole canvas rests on: no line is bent tighter than its radius, whatever it joins.
const LANE_GAP = 3   // lanes are 3.6 apart
describe('the bend radius', () => {
  let seed = 7
  const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296
  const pose = (span: number): Pose => { const h = rnd() * Math.PI * 2; return { at: [(rnd() - 0.5) * span, (rnd() - 0.5) * span], dir: [Math.cos(h), Math.sin(h)] } }
  const heading = (p: Pos, q: Pos, dir: Pos) => ((q[0] - p[0]) * dir[0] + (q[1] - p[1]) * dir[1]) / Math.hypot(q[0] - p[0], q[1] - p[1])
  const inside = (pts: Pos[], boxes: Bounds[]) => pts.filter(([x, y]) => boxes.some(([l, t, r, b]) => x > l && x < r && y > t && y < b))

  it('there is always a line of arcs and a straight between two poses, however they lie', () => {
    for (let i = 0; i < 400; i++) {
      const r = 10 + rnd() * 60, a = pose(i % 3 ? 400 : 30), b = pose(i % 3 ? 400 : 30)
      const ways = dubins(a, b, r)
      expect(ways.length).toBeGreaterThan(0)
      for (const w of ways) {
        expect(w.pts[0]).toEqual(a.at)
        expect(w.pts[w.pts.length - 1]).toEqual(b.at)
        expect(tightest(w.pts)).toBeGreaterThan(r * 0.999)
        expect(Math.abs(distances(w.pts)[w.pts.length - 1] - w.length)).toBeLessThan(w.length * 0.01 + 0.01)
      }
      expect(ways.every((w, k) => !k || w.length >= ways[k - 1].length)).toBe(true)
    }
  })

  it('says how tightly a line is bent', () => {
    const ring = Array.from({ length: 40 }, (_, i): Pos => [Math.cos(i / 10) * 25, Math.sin(i / 10) * 25])
    expect(tightest(ring)).toBeCloseTo(25, 6)
    expect(tightest([[0, 0], [10, 0], [20, 0]])).toBe(Infinity)
    expect(tightest([[0, 0], [10, 0], [4, 0]])).toBe(0)
  })

  it('a routed line keeps its radius and its headings between any two poses, with or without housings in the way', () => {
    for (let i = 0; i < 300; i++) {
      const half = i % 4 === 0 ? 0 : rnd() * 30, a = pose(600), b = pose(600)
      const boxes: Bounds[] = i % 2 ? [] : Array.from({ length: 4 }, () => { const x = (rnd() - 0.5) * 500, y = (rnd() - 0.5) * 500; return [x, y, x + 40 + rnd() * 120, y + 40 + rnd() * 120] as Bounds })
      const pts = route([a, b], boxes, half), where = `case ${i}`
      expect(pts[0], where).toEqual(a.at)
      expect(pts[pts.length - 1], where).toEqual(b.at)
      expect(pts.flat().every(Number.isFinite), where).toBe(true)
      if (Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < 1) continue
      expect(tightest(pts), where).toBeGreaterThan(bendRadius(half) * 0.98)
      expect(heading(pts[0], pts[1], a.dir), where).toBeGreaterThan(0.98)
      expect(heading(pts[pts.length - 2], pts[pts.length - 1], b.dir), where).toBeGreaterThan(0.98)
    }
  })

  it('goes round a housing with its whole width, on arcs', () => {
    const box: Bounds = [150, -60, 250, 60], half = 9
    const pts = route([{ at: [0, 0], dir: [1, 0] }, { at: [400, 0], dir: [1, 0] }], [box], half)
    expect(sleeveHits(pts, half, [box])).toBe(false)
    expect(tightest(pts)).toBeGreaterThan(bendRadius(half) * 0.98)
    expect(distances(pts)[pts.length - 1]).toBeLessThan(520)                // leaning round it, not squared off
    // with no room to go round, it keeps its radius and passes through: the canvas marks such a run
    const shut: Bounds[] = [[300, -100, 320, 100], [480, -100, 500, 100], [300, -120, 500, -100], [300, 100, 500, 120]]   // walls all round the far end
    const through = route([{ at: [0, 0], dir: [1, 0] }, { at: [400, 0], dir: [1, 0] }], shut, half)
    expect(tightest(through)).toBeGreaterThan(bendRadius(half) * 0.98)
    expect(sleeveHits(through, half, shut)).toBe(true)
  })

  it('passes through a point on the way with the heading asked for there', () => {
    const pts = route([{ at: [0, 0], dir: [1, 0] }, { at: [150, 60], dir: [1, 0] }, { at: [300, 0], dir: [1, 0] }])
    expect(pts.some(p => p[0] === 150 && p[1] === 60)).toBe(true)
    expect(tightest(pts)).toBeGreaterThan(BEND * 0.98)
  })

  const line = (a: Pos, b: Pos): Pos[] => Array.from({ length: 21 }, (_, i) => [a[0] + (b[0] - a[0]) * i / 20, a[1] + (b[1] - a[1]) * i / 20])
  it('a wire changing run at a node turns on an arc, for every angle between the two runs', () => {
    for (let deg = -175; deg <= 175; deg += 5) {
      const h = deg * Math.PI / 180, away: Pos = [200 + Math.cos(h) * 200, Math.sin(h) * 200]
      const wire = joinRuns([{ pts: line([0, 0], [200, 0]), off: 0 }, { pts: line([200, 0], away), off: 0 }])
      expect(wire[0], `${deg}`).toEqual([0, 0])
      expect(wire[wire.length - 1][0], `${deg}`).toBeCloseTo(away[0], 6)
      expect(wire[wire.length - 1][1], `${deg}`).toBeCloseTo(away[1], 6)
      expect(tightest(wire), `${deg}`).toBeGreaterThan(BEND * 0.98)
    }
  })

  it('the wires of a bundle turn a corner side by side: the inside one at the least radius, none crossing', () => {
    const half = 7.2, lanes = [-7.2, -3.6, 0, 3.6, 7.2]
    const wires = lanes.map(off => joinRuns([
      { pts: offsetPath(line([0, 0], [200, 0]), distances(line([0, 0], [200, 0])), off), off, half },
      { pts: offsetPath(line([200, 0], [200, 200]), distances(line([200, 0], [200, 200])), off), off, half },
    ]))
    for (const w of wires) expect(tightest(w)).toBeGreaterThan(BEND * 0.98)
    const tight = wires.map(tightest)
    expect(Math.min(...tight)).toBeLessThan(BEND * 1.05)                    // the inside lane is at the limit
    // on the diagonal through the corner they keep their order and their distance
    const reach = wires.map(w => Math.min(...w.map(p => Math.hypot(p[0] - 150, p[1] - 50))))
    for (let i = 1; i < reach.length; i++) expect(Math.abs(reach[i] - reach[i - 1])).toBeGreaterThan(LANE_GAP)
  })
})

describe('one run over another', () => {
  const line = (a: Pos, b: Pos, n = 20) => Array.from({ length: n + 1 }, (_, i) => [a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n] as Pos)
  it('finds where two runs cross, the later one on top', () => {
    const found = crossings([['A', line([0, 0], [100, 0])], ['B', line([52, -40], [52, 40])]])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ over: 'B', under: 'A' })
    expect(found[0].at[0]).toBeCloseTo(52)
    expect(found[0].along).toBeCloseTo(40)
    expect(found[0].sin).toBeCloseTo(1)
  })
  it('a loop crosses itself once, its later part on top', () => {
    const loop = [...line([0, 0], [100, 0]), ...line([100, 0], [100, -60]).slice(1), ...line([100, -60], [52, -60]).slice(1), ...line([52, -60], [52, 40]).slice(1)]
    const found = crossings([['S', loop]])
    expect(found).toHaveLength(1)
    expect(found[0]).toMatchObject({ over: 'S', under: 'S' })
    expect(found[0].along).toBeCloseTo(100 + 60 + 48 + 60)
  })
  it('runs that share a node, lie side by side or only bend do not cross', () => {
    expect(crossings([['A', line([0, 0], [100, 0])], ['B', line([100, 0], [100, 80])]])).toEqual([])
    expect(crossings([['A', line([0, 0], [100, 0])], ['B', line([0, -5], [100, 5])]])).toEqual([])
    expect(crossings([['A', [...line([0, 0], [50, 0]), ...line([50, 0], [50, 50]).slice(1)]]])).toEqual([])
  })
  it('takes from a wire only the part that follows the upper run', () => {
    const upper = line([52, -40], [52, 40])
    const band = stretch(upper, distances(upper), 25, 55)
    expect(band[0][1]).toBeCloseTo(-15)
    expect(band[band.length - 1][1]).toBeCloseTo(15)
    // one wire that goes along the lower run, turns far away, and comes back down the upper one
    const wire = [...line([0, 2], [100, 2]), ...line([100, 2], [100, -60]).slice(1), ...line([100, -60], [54, -60]).slice(1), ...line([54, -60], [54, 40]).slice(1)]
    const parts = upperParts(wire, band, 6, [1, 0])
    expect(parts).toHaveLength(1)
    expect(parts[0].every(p => p[0] === 54)).toBe(true)
    expect(Math.min(...parts[0].map(p => p[1]))).toBeLessThan(-10)
    expect(Math.max(...parts[0].map(p => p[1]))).toBeGreaterThan(10)
  })
})

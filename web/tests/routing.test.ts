import { describe, expect, it } from 'vitest'
import { type Exit, type Pos, emptyDoc, exitDir, housings, segPath, throat, normalize, joinLooseParts } from '../src/doc'
import { distances, offsetPath, sleeveHits } from '../src/routing'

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

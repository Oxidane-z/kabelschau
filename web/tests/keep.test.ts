import { describe, expect, it } from 'vitest'
import { type Doc, emptyDoc, housings, moveBy, packComponents, pinsOf, segPath } from '../src/doc'
import { carry } from '../src/keep'
import { type Bounds, crossings, sleeveHits } from '../src/routing'

type Pos = [number, number]

describe('carry', () => {
  it('hands on what did not change as the very thing it was, and only that', () => {
    const was = { routes: { W1: ['S1'], W2: ['S1', 'S2'] }, issues: [{ code: 'a' }], n: 1 }
    const now = carry(was, { routes: { W1: ['S1'], W2: ['S1', 'S2'] }, issues: [{ code: 'b' }], n: 1 })
    expect(now.routes).toBe(was.routes)
    expect(now.issues).toEqual([{ code: 'b' }])
    expect(now).not.toBe(was)
    expect(carry(was, structuredClone(was))).toBe(was)
  })
  it('sees a key or an entry that came or went, and a list that became an object', () => {
    for (const [was, now] of [[{ a: 1 }, { a: 1, b: undefined }], [{ a: 1, b: 2 }, { a: 1 }], [[1, 2], [1]], [[], {}], [null, {}], [{ a: null }, { a: {} }]] as [unknown, unknown][]) {
      const want = structuredClone(now)
      expect(carry(was, now)).toStrictEqual(want)
      expect(carry(was, now)).not.toBe(was)
    }
  })
})

/** Two pairs of connectors, each joined by a run. */
const doc: Doc = { ...emptyDoc(), connectors: [
  { id: 'J1', pincount: 2, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 2, pos: [500, 40], exit: 'left' },
  { id: 'J3', pincount: 2, pos: [0, 900], exit: 'right' }, { id: 'J4', pincount: 2, pos: [500, 940], exit: 'left' }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }, { id: 'S2', between: ['J3', 'J4'] }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }, { id: 'W2', from: 'J3.1', to: 'J4.1' }] }

describe('what an edit leaves alone is not worked out again', () => {
  it('the housings stay the same list through a new name or colour, and are measured again when one is moved or grows', () => {
    const was = housings(doc)
    expect(housings({ ...doc, name: 'x' })).toBe(was)
    expect(housings({ ...doc, wires: doc.wires.map(w => ({ ...w, color: 'RD' })) })).toBe(was)
    expect(housings(moveBy(doc, ['J1'], 10, 0))[0]).toEqual([10, 0, was[0][2] + 10, was[0][3]])
    const grown = { ...doc, wires: [...doc.wires, { id: 'W3', from: 'J1.shell', to: 'J2.2' }] }
    expect(pinsOf(grown, grown.connectors[0])).toEqual(['1', '2', 'shell'])
    expect(housings(grown)[0][3]).toBeGreaterThan(was[0][3])
    expect(housings(doc)).toEqual(was)
  })
  it('a run far from what moved is the same line; one beside it is laid again', () => {
    const [S1, S2] = doc.topology.segments, moved = moveBy(doc, ['J3'], 0, 60)
    expect(segPath(moved, S1)).toBe(segPath(doc, S1))
    expect(segPath(moved, S2)).not.toEqual(segPath(doc, S2))
  })
  it('laying groups out does not write to the list of housings', () => {
    const folded = { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.map(s => ({ ...s, fold: [900, 400] as Pos })) } }
    const was = structuredClone(housings(folded))
    packComponents(folded)
    expect(housings(folded)).toEqual(was)
  })
})

describe('looking only where lines and housings meet misses nothing', () => {
  // lines and boxes from a fixed sequence, so that a failure can be repeated
  let seed = 7
  const r = (n: number) => (seed = (seed * 48271) % 2147483647) % n
  const line = (n: number): Pos[] => {
    let [x, y, a] = [r(900), r(900), r(628) / 100]
    return Array.from({ length: n }, (_, i): Pos => { a += i % 9 ? 0 : (r(200) - 100) / 60; x += Math.cos(a) * 7; y += Math.sin(a) * 7; return [x, y] })
  }
  const side = (a: Pos, b: Pos, c: Pos) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

  it('crossings: every pair of pieces that cross, tried one by one', () => {
    const paths = Array.from({ length: 24 }, (_, i): [string, Pos[]] => [`S${i}`, line(20 + r(120))])
    const found = crossings(paths), want: string[] = []
    let self = 0
    paths.forEach(([a, A], i) => paths.slice(i + 1).forEach(([b, B]) => {
      const reach = (P: Pos[], k: number) => Math.min(k, P.length - 2 - k)
      A.slice(1).forEach((_, k) => B.slice(1).forEach((_, m) => {
        const [p, q, s, t] = [A[k], A[k + 1], B[m], B[m + 1]]
        const angle = Math.abs((q[0] - p[0]) * (t[1] - s[1]) - (q[1] - p[1]) * (t[0] - s[0])) / 49
        if (side(p, q, s) * side(p, q, t) < 0 && side(s, t, p) * side(s, t, q) < 0 && angle > 0.3 && !(reach(A, k) < 3 && reach(B, m) < 3)) want.push(`${a} ${b}`)
      }))
    }))
    for (const c of found) if (c.over === c.under) self++
    expect(want.length).toBeGreaterThan(20)
    expect(self).toBeGreaterThan(0)
    expect(found.filter(c => c.over !== c.under).map(c => `${c.under} ${c.over}`).sort()).toEqual(want.sort())
  })

  it('housings in the way of a bundle: the same answer as with every housing looked at', () => {
    let hits = 0
    for (let n = 0; n < 3000; n++) {
      const pts = line(30), half = r(30), [x, y] = [r(1000), r(1000)], box: Bounds = [x, y, x + 20 + r(80), y + 20 + r(80)]
      // points along the bundle's middle and both its sides, close together
      const inside = ([u, v]: Pos) => u > box[0] && u < box[2] && v > box[1] && v < box[3]
      if (inside(pts[0]) || inside(pts[29])) continue
      const deep = pts.some(p => inside(p))
      const clear = pts.every(([u, v]) => u < box[0] - half - 8 || u > box[2] + half + 8 || v < box[1] - half - 8 || v > box[3] + half + 8)
      if (deep) { hits++; expect(sleeveHits(pts, half, [box])).toBe(true) }
      if (clear) expect(sleeveHits(pts, half, [box])).toBe(false)
    }
    expect(hits).toBeGreaterThan(5)
  })
})

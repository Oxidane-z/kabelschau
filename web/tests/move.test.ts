import { lengthPreview } from '../src/lengthPreview'
import { describe, expect, it } from 'vitest'
import yaml from 'js-yaml'
import source from '../../examples/move-iiia/cables.yaml?raw'
import complete from '../../examples/move-iiia/harness.yaml?raw'
import { BUILTIN } from '../src/shelf'
import { type Doc, type Pos, connectedGroups, freeFold, housings, moveBy, normalize, rotate, segFold, segPath, wireCss } from '../src/doc'
import { bendRadius, distances, LANE, offsetPath, sleeveHits, tightest } from '../src/routing'

// Project the real endpoint and pin data onto the canvas without needing a Python
// installation in the web job. The CLI conversion itself is covered in test_design.py.
function fixture() {
  const data = yaml.load(source) as {
    connectors: { id: string; style_ref?: string }[]
    cables: { id: string; from: { cref?: string }; to: { cref?: string }; fold?: boolean
      length_mm?: number; wires: { from_pin?: number; to_pin?: number }[] }[]
  }
  const ids = new Set<string>()
  const segments = data.cables.map(c => {
    const between = [c.from.cref ?? c.id + '-a', c.to.cref ?? c.id + '-b']
    between.forEach(id => ids.add(id))
    return { id: c.id, between, length_mm: c.length_mm, fold_hint: c.fold ? 'auto' : undefined }
  })
  const wires = data.cables.flatMap((c, i) => c.wires.map((w, j) => ({
    from: segments[i].between[0] + '.' + (w.from_pin ?? j + 1),
    to: segments[i].between[1] + '.' + (w.to_pin ?? j + 1), via: [c.id],
  })))
  const connectors = [...ids].map(id => ({ id, style: data.connectors.find(c => c.id === id)?.style_ref }))
  const styles = BUILTIN.map(b => ({ ...b, image: b.url }))
  return normalize({ connectors, styles, topology: { segments }, wires })
}

describe('MOVE-IIIa layout', () => {
  const doc = fixture()
  const segments = doc.topology.segments
  const count = (id: string) => doc.wires.filter(w => w.via?.[0] === id).length
  it('scales the routed MOVE-IIIa runs together without editing the original', () => {
    const before = JSON.stringify(doc)
    const load = Object.fromEntries(segments.map(s => [s.id, doc.wires.filter(w => w.via?.[0] === s.id).map(w => w.id)]))
    const result = lengthPreview(doc, load)
    expect(JSON.stringify(doc)).toEqual(before)
    expect(result.approximate).toEqual(['K03', 'K46', 'K47'])
    for (const s of result.doc.topology.segments) {
      if (!s.length_mm) continue
      const path = segPath(result.doc, s, count(s.id))!
      const actual = distances(path).at(-1)!
      expect(Math.abs(actual / (s.length_mm! * result.scale) - 1), s.id).toBeLessThan(0.005)
    }
  })
  it('packs the components and separates runs even on the two-row headers', () => {
    expect([doc.connectors.length, segments.length, doc.wires.length]).toEqual([99, 54, 220])
    expect(connectedGroups(doc)).toHaveLength(45)
    const boxes = housings(doc)
    expect(Math.max(...boxes.map(b => b[3]))).toBeLessThan(4000)
    const paths = segments.map(s => segPath(doc, s, count(s.id), boxes)!)
    for (const [i, path] of paths.entries()) {
      expect(path.flat().every(Number.isFinite)).toBe(true)
      for (let j = 0; j < i; j++) {
        const close = path.some(([x, y]) => paths[j].some(([u, v]) => Math.abs(x - u) < 8 && Math.abs(y - v) < 8))
        expect(close, segments[i].id + '/' + segments[j].id).toBe(false)
      }
    }
  })
  it('keeps the full width of every bundle out of every housing as laid out', () => {
    const boxes = housings(doc)
    const hit = segments.filter(s => sleeveHits(segPath(doc, s, count(s.id), boxes)!, (count(s.id) - 1) * LANE / 2, boxes))
    expect(hit.map(s => s.id)).toEqual([])
  })
  it('bends no run tighter than its bundle allows, as laid out and with every part turned', () => {
    let turned = doc
    for (let turn = 0; turn < 4; turn++) {
      const boxes = housings(turned)
      for (const s of turned.topology.segments) {
        const n = count(s.id), legs = segFold(turned, s, n, boxes)?.legs ?? [segPath(turned, s, n, boxes)!]
        for (const leg of legs) expect(tightest(leg), `${s.id} turn ${turn}`).toBeGreaterThan(bendRadius((n - 1) * LANE / 2) * 0.98)
      }
      for (const c of doc.connectors) turned = rotate(turned, c.id)
    }
  })
  for (const id of ['K03', 'K21', 'K27', 'K25']) {
    it(id + ' clears housings at both outer lanes across all 16 orientations', () => {
      const seg = segments.find(s => s.id === id)!, n = count(id)
      let turned = doc
      for (let i = 0; i < 16; i++) {
        const boxes = housings(turned)
        const legs = segFold(turned, seg, n, boxes)?.legs ?? [segPath(turned, seg, n, boxes)!]
        for (const leg of legs) {
          // Check the bend on each side separately, excluding the intended crease.
          const smooth = leg.slice(2).every(([x, y], j) => {
            const [a, b] = leg[j], [u, v] = leg[j + 1]
            const dot = (x - u) * (u - a) + (y - v) * (v - b)
            return dot >= Math.cos(0.6) * Math.hypot(x - u, y - v) * Math.hypot(u - a, v - b)
          })
          expect(smooth, 'sharp turn at orientation ' + i).toBe(true)
        }
        for (const leg of legs) for (const side of [-1, 0, 1]) {
          const lane = offsetPath(leg, distances(leg), side * LANE * (n - 1) / 2)
          expect(lane.every(([x, y]) => Number.isFinite(x + y) &&
            !boxes.some(([l, t, r, b]) => x > l && x < r && y > t && y < b)), 'orientation ' + i).toBe(true)
        }
        turned = rotate(turned, seg.between[0])
        if (i % 4 === 3) turned = rotate(turned, seg.between[1])
      }
      expect(housings(turned)).toEqual(housings(doc))
    })
  }
  it('moves a crease with the whole group and preserves cable lengths', () => {
    const s = segments.find(s => s.id === 'K21')!
    const moved = moveBy(doc, s.between, 60, -35)
    const fold = moved.topology.segments.find(v => v.id === s.id)!
    expect(fold.fold).toEqual([s.fold![0] + 60, s.fold![1] - 35])
    expect(fold.length_mm).toBe(170)
    const p: Pos = [20, 20]
    expect(freeFold(p, [[0, 0, 60, 80]], 4)).not.toEqual(p)
    expect(freeFold(p, [], 4)).toEqual(p)
  })
})

describe('the complete MOVE-IIIa design', () => {
  // examples/move-iiia/harness.yaml with the catalogue's pictures, as File > Load MOVE-IIIa opens it
  const raw = yaml.load(complete) as Partial<Doc>
  const doc = normalize({ ...raw, styles: raw.styles!.map(s => { const b = BUILTIN.find(x => x.id === s.id); return b ? { ...s, ...b, image: b.url } : s }) })

  it('opens whole, laid out, with its labels and cables', () => {
    expect([doc.connectors.length, doc.topology.segments.length, doc.wires.length]).toEqual([99, 54, 241])
    expect([doc.labels?.length, doc.cables?.length, doc.splices.length]).toEqual([98, 18, 2])   // 9 coax, K03, K25's 8 pairs
    expect(connectedGroups(doc)).toHaveLength(45)              // as the cable list: CDH's hubs join 11 runs
    expect(doc.connectors.every(c => c.pos?.every(Number.isFinite))).toBe(true)
  })
  it('draws every crimped wire in a colour of its own, not the grey of a wire without one', () => {
    const crimped = doc.wires.filter(w => w.awg)
    expect(crimped).toHaveLength(191)                        // 190 crimped, and K24 soldered
    for (const w of crimped) expect(wireCss(w.color), w.id).not.toBe(wireCss(undefined))
    expect(wireCss('LB')).toBe('#a0dfff')                  // K28, in the cable list's own colours
  })
})

import { describe, expect, it } from 'vitest'
import {
  type Doc, type Pos, type Report, addConnector, addNode, addSegment, addSplice, addWire, bezier, bodyOf,
  drawnRatio, emptyDoc, exitDir, mapPins, normalize, patchCable, patchSegment, patchWire, pinWorld, remove,
  rotate, segCurve, throat,
} from '../src/doc'
import { joinRuns } from '../src/Canvas'
import { laneOrder } from '../src/lanes'
import { fromYaml, toYaml } from '../src/store'

/** J1 on the left, a branch node, J2 above and J3 below it on the right. */
function fork(j2: Pos = [600, 0], j3: Pos = [600, 400]): Doc {
  let d = emptyDoc(), id: string
  ;[d] = addConnector(d, [0, 200], { pincount: 4 })
  ;[d] = addConnector(d, j2, { pincount: 2 })
  ;[d] = addConnector(d, j3, { pincount: 2 })
  ;[d, id] = addNode(d, [320, 220])
  ;[d] = addSegment(d, 'J1', id)
  ;[d] = addSegment(d, id, 'J2')
  ;[d] = addSegment(d, id, 'J3')
  return d
}
const empty: Report = { issues: [], nets: [], routes: {}, segment_load: {}, double_crimps: {}, cut_list: [], cut_summary: [], segments: {}, coverings: [], cables: [] }

describe('editing', () => {
  it('numbers new things and never mutates its input', () => {
    const d = fork(), frozen = JSON.stringify(d)
    expect(d.connectors.map(c => c.id)).toEqual(['J1', 'J2', 'J3'])
    expect(d.topology.segments.map(s => s.id)).toEqual(['S1', 'S2', 'S3'])
    const [w] = addWire(d, 'J1.1', 'J2.1')
    expect(w.wires).toHaveLength(1)
    expect(JSON.stringify(d)).toBe(frozen)
  })

  it('maps pins 1 to 1 and 1 to N, without repeating pairs', () => {
    const [a, n] = mapPins(fork(), 'J1', 'J2', 'straight')
    expect(n).toBe(2)
    expect(a.wires.map(w => [w.from, w.to])).toEqual([['J1.1', 'J2.1'], ['J1.2', 'J2.2']])
    expect(mapPins(a, 'J1', 'J2', 'straight')[1]).toBe(0)
    const [b] = mapPins(fork(), 'J2', 'J1', 'reversed')
    expect(b.wires.map(w => [w.from, w.to])).toEqual([['J2.1', 'J1.2'], ['J2.2', 'J1.1']])
  })

  it('a new wire continues the net it joins', () => {
    let d = fork()
    ;[d] = addWire(d, 'J1.1', 'J2.1')
    d = patchWire(d, 'W1', { signal: 'GND', color: 'BK', awg: 26 })
    ;[d] = addWire(d, 'J1.1', 'J3.1')
    expect(d.wires[1]).toMatchObject({ signal: 'GND', color: 'BK', awg: 26 })
  })

  it('deleting a connector takes its segments, splices and wires with it', () => {
    let d = fork()
    ;[d] = addSplice(d, 'J2')
    ;[d] = addWire(d, 'J1.1', 'J2.1')
    ;[d] = addWire(d, 'J1.2', 'SP1')
    ;[d] = addWire(d, 'J1.3', 'J3.1')
    d = remove(d, { kind: 'connector', id: 'J2' })
    expect(d.connectors.map(c => c.id)).toEqual(['J1', 'J3'])
    expect(d.topology.segments.map(s => s.id)).toEqual(['S1', 'S3'])
    expect(d.splices).toEqual([])
    expect(d.wires.map(w => w.id)).toEqual(['W3'])
  })

  it('blank fields are dropped, and a cable with nothing to say is forgotten', () => {
    let d = fork()
    ;[d] = addWire(d, 'J1.1', 'J2.1')
    d = patchWire(d, 'W1', { cable: 'C1', via: ['B1'] })
    d = patchCable(d, 'C1', { shield: true, type: 'coax' })
    expect(d.cables).toEqual([{ id: 'C1', shield: true, type: 'coax' }])
    d = patchCable(patchCable(d, 'C1', { shield: false }), 'C1', { type: '' })
    expect(d.cables).toEqual([])
    d = patchSegment(patchSegment(d, 'S1', { covering: 'braid' }), 'S1', { covering: '' })
    expect('covering' in d.topology.segments[0]).toBe(false)
    expect('via' in patchWire(d, 'W1', { via: undefined }).wires[0]).toBe(false)
  })
})

describe('geometry', () => {
  it('a plain connector faces its first segment and its cable leaves that way', () => {
    const d = fork(), j1 = d.connectors[0], j2 = d.connectors[1]
    expect(exitDir(d, j1)).toEqual([1, 0])
    expect(exitDir(d, j2)[0]).toBe(-1)
    const c = segCurve(d, d.topology.segments[0])!
    expect(c[0]).toEqual(throat(d, j1))
    expect(c[1][0]).toBeGreaterThan(c[0][0])            // leaves along the exit
    expect(c[1][1]).toBeCloseTo(c[0][1])
  })

  it('rotating a pictured connector turns its pins and its exit, four turns come back', () => {
    let d = fork()
    d = { ...d, styles: [{ id: 'm', pincount: 2, exit: 'down', image: 'data:,', image_size: [100, 60], pin_at: { 1: [0.2, 0.5], 2: [0.8, 0.5] } }] }
    d = { ...d, connectors: d.connectors.map(c => (c.id === 'J2' ? { id: 'J2', style: 'm', pos: c.pos } : c)) }
    const j2 = () => d.connectors[1]
    expect(exitDir(d, j2())).toEqual([0, 1])
    const before = pinWorld(d, 'J2.1')!, box = bodyOf(d, j2())
    d = rotate(d, 'J2')
    expect(exitDir(d, j2()).map(Math.round)).toEqual([-1, 0])     // down, turned clockwise, is left
    const turned = bodyOf(d, j2())
    expect([turned.w, turned.h]).toEqual([box.h, box.w])
    expect(pinWorld(d, 'J2.1')).not.toEqual(before)
    d = rotate(rotate(rotate(d, 'J2'), 'J2'), 'J2')
    expect(pinWorld(d, 'J2.1')![0]).toBeCloseTo(before[0])
    expect(pinWorld(d, 'J2.1')![1]).toBeCloseTo(before[1])
    expect(rotate(rotate(d, 'J2'), 'J2', true).connectors[1].rot ?? 0).toBe(0)
  })

  it('two segments between the same points are drawn apart', () => {
    let d = fork()
    ;[d] = addSegment(d, 'J1', 'B1')
    const mid = (i: number) => bezier(segCurve(d, d.topology.segments[i])!, 0.5)
    const a = mid(0), b = mid(3)
    expect(Math.hypot(a[0] - b[0], a[1] - b[1])).toBeGreaterThan(40)
    // and the same two, written the other way round, still part instead of landing on each other
    const flipped = { ...d, topology: { ...d.topology, segments: d.topology.segments.map((s, i) => (i === 3 ? { ...s, between: ['B1', 'J1'] as [string, string] } : s)) } }
    const c = bezier(segCurve(flipped, flipped.topology.segments[3])!, 0.5)
    expect(Math.hypot(a[0] - c[0], a[1] - c[1])).toBeGreaterThan(40)
  })

  it('says when a segment is drawn far out of proportion', () => {
    let d = fork()
    d = patchSegment(patchSegment(patchSegment(d, 'S1', { length_mm: 100 }), 'S2', { length_mm: 100 }), 'S3', { length_mm: 100 })
    expect(drawnRatio(d, d.topology.segments[0])).toBeGreaterThan(0.5)
    expect(drawnRatio(d, d.topology.segments[0])).toBeLessThan(2)
    d = patchSegment(d, 'S1', { length_mm: 5 })
    expect(drawnRatio(d, d.topology.segments[0])).toBeGreaterThan(5)
    expect(drawnRatio(patchSegment(d, 'S1', { length_mm: null }), d.topology.segments[0])).toBeNull()
  })
})

describe('wires', () => {
  const routes = { W1: ['S1', 'S2'], W2: ['S1', 'S3'] }
  const wired = (d: Doc) => addWire(addWire(d, 'J1.1', 'J2.1')[0], 'J1.2', 'J3.1')[0]
  const order = (d: Doc) =>
    laneOrder(d, { ...empty, routes }, new Map(d.topology.segments.map(s => [s.id, segCurve(d, s)]))).get('S1')

  it('in the trunk, each wire takes the side it will branch off to', () => {
    const up = order(wired(fork())), swapped = order(wired(fork([600, 400], [600, 0])))
    expect(up).toHaveLength(2)
    expect(swapped).toEqual([...up!].reverse())
  })

  it('joins runs smoothly: straight on stays put, a turn back becomes a loop without corners', () => {
    const line = (a: Pos, b: Pos): Pos[] => Array.from({ length: 11 }, (_, i) => [a[0] + (b[0] - a[0]) * i / 10, a[1] + (b[1] - a[1]) * i / 10])
    const sharpest = (pts: Pos[]) => {
      let worst = 0
      for (let i = 2; i < pts.length; i++) {
        const a = Math.atan2(pts[i - 1][1] - pts[i - 2][1], pts[i - 1][0] - pts[i - 2][0])
        const b = Math.atan2(pts[i][1] - pts[i - 1][1], pts[i][0] - pts[i - 1][0])
        worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))))
      }
      return worst
    }
    const straight = joinRuns([{ pts: line([0, 0], [100, 0]), off: 0 }, { pts: line([100, 0], [200, 0]), off: 0 }])
    expect(straight[0]).toEqual([0, 0])
    expect(straight[straight.length - 1]).toEqual([200, 0])
    expect(straight.every(p => Math.abs(p[1]) < 1e-6)).toBe(true)

    const back = joinRuns([{ pts: line([0, 0], [100, 0]), off: 0 }, { pts: line([100, 0], [10, 30]), off: 0 }])
    expect(back[back.length - 1]).toEqual([10, 30])
    expect(Math.max(...back.map(p => p[0]))).toBeGreaterThan(120)     // it swings out past the joint
    expect(sharpest(back)).toBeLessThan(Math.PI / 3)
  })
})

describe('files', () => {
  it('a design survives being saved as YAML and opened again', () => {
    let d = wiredDesign()
    expect(fromYaml(toYaml(d))).toEqual(d)
    d = { ...d, styles: [{ id: 'm', model: 'Pico', pincount: 2, exit: 'down', image: 'data:image/png;base64,AAAA', image_size: [10, 10], pin_at: { 1: [0.2, 0.5] } }] }
    expect(fromYaml(toYaml(d))).toEqual(d)
  })

  it('opens files with parts missing, and files that are not designs at all', () => {
    expect(normalize(null).connectors).toEqual([])
    expect(normalize({ connectors: [{ id: 7 }] }).connectors[0].id).toBe('7')
    expect(normalize({ connectors: [{ id: 'J1' }] }).connectors[0].pos).toBeDefined()
    expect(fromYaml('name: x\nwires: [{id: W1, from: J1.1, to: J2.1}]\n').wires).toHaveLength(1)
  })
})

function wiredDesign(): Doc {
  let d = fork()
  ;[d] = addSplice(d, 'B1')
  ;[d] = addWire(d, 'J1.1', 'J2.1')
  ;[d] = addWire(d, 'J1.2', 'SP1')
  d = patchWire(d, 'W1', { signal: '5V', color: 'RD', awg: 26, cable: 'C1', via: ['B1'], extra_mm: 5 })
  d = patchCable(d, 'C1', { type: '2-core', shield: true })
  d = patchSegment(d, 'S1', { length_mm: 120, covering: 'braid' })
  return { ...d, name: 'Round trip', allowance: { per_end_mm: 10, percent: 3 } }
}

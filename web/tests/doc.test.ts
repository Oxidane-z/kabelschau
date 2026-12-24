import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  pairMates, pinGrid, segFold, segPath, setFold, setPair,
  type Doc, type Pos, type Report, addConnector, addNode, addSegment, addSplice, addWire, bezier, bodyOf,
  drawnRatio, emptyDoc, exitDir, mapPins, mappingOf, mappingsFor, normalize, REVERSED, STRAIGHT, patchCable, patchSegment, patchWire, pinWorld, remove,
  rotate, segCurve, throat, housings,
} from '../src/doc'
import { LANE, bendRadius, distances, joinRuns, offsetPath, tightest } from '../src/routing'
import { addDoc, duplicateDoc, edit as editProject, moveDoc, projectOf, removeDoc, selectDoc } from '../src/project'
import { laneOrder } from '../src/lanes'
import { archiveFiles, fromYaml, toYaml, projectStem } from '../src/store'

describe('network projects', () => {
  it('keeps assembly membership on save, separates similar filenames and detaches duplicates', () => {
    const networks = ['Solar Y +', 'Solar Y -']
    const docs = networks.map(network => ({ ...emptyDoc(), name: network,
      assembly: { id: 'a', name: 'Satellite', network, networks } }))
    expect(docs.map(projectStem)).toEqual(['01-Solar_Y', '02-Solar_Y'])
    expect(fromYaml(toYaml(docs[0])).assembly).toEqual(docs[0].assembly)
    const p = duplicateDoc(projectOf([['a', docs[0]]]), 'a', 'b')
    expect(p.hists.b.doc.assembly).toBeUndefined()
    expect(p.hists.a.doc.assembly).toEqual(docs[0].assembly)
  })
})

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

  it('maps pins 1 to 1 and 1 to N', () => {
    const [a, n] = mapPins(fork(), 'J1', 'J2', STRAIGHT)
    expect(n).toBe(2)
    expect(a.wires.map(w => [w.from, w.to])).toEqual([['J1.1', 'J2.1'], ['J1.2', 'J2.2']])
    expect(mapPins(a, 'J1', 'J2', STRAIGHT)[0].wires).toHaveLength(2)
    const [b] = mapPins(fork(), 'J2', 'J1', REVERSED)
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
  it('leaves a cable where it is in the list when it is changed', () => {
    const three = { ...emptyDoc(), cables: [{ id: 'C1', type: 'a' }, { id: 'C2', type: 'b' }, { id: 'C3', type: 'c' }] }
    expect(patchCable(three, 'C2', { type: 'x' }).cables).toEqual([{ id: 'C1', type: 'a' }, { id: 'C2', type: 'x' }, { id: 'C3', type: 'c' }])
    expect(patchCable(three, 'C2', { type: '' }).cables!.map(c => c.id)).toEqual(['C1', 'C3'])
    expect(patchCable(three, 'C4', { type: 'd' }).cables!.map(c => c.id)).toEqual(['C1', 'C2', 'C3', 'C4'])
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
    laneOrder(d, { ...empty, routes }, new Map(d.topology.segments.map(s => [s.id, segCurve(d, s)]))).get('S1')?.b            // at the node, where they part

  it('in the trunk, each wire takes the side it will branch off to', () => {
    const up = order(wired(fork())), swapped = order(wired(fork([600, 400], [600, 0])))
    expect(up).toHaveLength(2)
    expect(swapped).toEqual([...up!].reverse())
  })

  it('two connectors whose pins run opposite ways: each end fans out in its own order', () => {
    let d = emptyDoc()
    d = addConnector(d, [0, 0], { pincount: 4 })[0]
    d = addConnector(d, [500, 0], { pincount: 4 })[0]
    const [a, b] = d.connectors.map(c => c.id)
    d = addSegment(d, a, b)[0]
    d = mapPins(d, a, b, REVERSED)[0]
    const sid = d.topology.segments[0].id, ids = d.wires.map(w => w.id)
    const lanes = laneOrder(d, { ...empty, routes: Object.fromEntries(ids.map(i => [i, [sid]])) }, new Map(d.topology.segments.map(s => [s.id, segCurve(d, s)]))).get(sid)!
    const straight = laneOrder(mapPins(d, a, b, STRAIGHT)[0], { ...empty, routes: Object.fromEntries(ids.map(i => [i, [sid]])) }, new Map(d.topology.segments.map(s => [s.id, segCurve(d, s)]))).get(sid)!
    const twisted = (l: { a: string[]; b: string[] }) => l.a.join() !== l.b.join()
    expect(twisted(lanes)).not.toBe(twisted(straight))               // one of the two mappings needs the twist, the other none
    const t = twisted(lanes) ? lanes : straight
    expect(t.b).toEqual([...t.a].reverse())                          // and it is a clean reversal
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
  it('keeps what it does not know through an edit and a save', () => {
    const text = `kabelschau: 2
name: Kept
x-notes: [checked by QA, 2026-12-21]
revision_log:
  - { rev: A, date: 2026-12-01, by: zz }
connectors: [{ id: J1, model: a, pincount: 2, pos: [0, 0], x-tag: blue }]
topology:
  nodes: [{ id: B1, pos: [100, 0] }]
  segments: [{ id: S1, between: [J1, B1], length_mm: 50 }]
  x-route-notes: under the tray
wires: [{ id: W1, from: J1.1, to: J1.2, x-test: ok }]
`
    let d = fromYaml(text)
    expect(d.extra).toEqual({ 'x-notes': ['checked by QA', '2026-12-21'], revision_log: [{ rev: 'A', date: '2026-12-01', by: 'zz' }] })
    ;[d] = addNode(d, { x: 50, y: 50 })
    d = remove(d, { kind: 'node', id: 'B1' })
    const again = fromYaml(toYaml(d))
    expect(again.extra).toEqual(d.extra)
    expect(again.topology['x-route-notes']).toBe('under the tray')
    expect(again.connectors[0]['x-tag']).toBe('blue')
    expect(again.wires[0]['x-test']).toBe('ok')
  })
})

describe('the boards a design plugs into (format 3)', () => {
  const text = readFileSync(new URL('../../tests/fixtures/formats/v3-boards.yaml', import.meta.url), 'utf8')

  it('are kept as read, written back as format 3, and board pins stay text', () => {
    const d = fromYaml(text)
    expect(d.kabelschau).toBe(3)
    expect(d.extra).toBeUndefined()
    expect(d.devices?.map(x => x.id)).toEqual(['A', 'B'])
    expect(d.devices?.[0].interfaces?.[0].pins).toEqual([{ pin: '1', net: '/VIN' }, { pin: '2', nc: true }])
    expect(d.bindings?.[0]).toEqual({ interface: 'A-J1', connector: 'A-J1', pins: { 1: 1, 2: 2 } })
    expect(Object.keys(d.bindings![0].pins!)).toEqual(['1', '2'])
    const saved = toYaml(d)
    expect(saved.startsWith('kabelschau: 3\n')).toBe(true)
    expect(saved).toContain("- {pin: '1', net: /VIN}")
    expect(saved).toContain("- {interface: A-J1, connector: A-J1, pins: {'1': 1, '2': 2}}")
    expect(fromYaml(saved)).toEqual(d)
    expect(archiveFiles([d])[0].text).toBe(saved)
  })

  it('deleting a connector takes its binding and the board connector only it mated', () => {
    let d = remove(fromYaml(text), { kind: 'connector', id: 'A-J1' })
    expect(d.bindings?.map(b => b.connector)).toEqual(['B-J1'])
    expect(d.devices?.map(x => x.id)).toEqual(['B'])
    expect(d.kabelschau).toBe(3)
    d = remove(d, { kind: 'connector', id: 'B-J1' })
    expect(d.bindings).toBeUndefined()
    expect(d.devices).toBeUndefined()
    expect(toYaml(d).startsWith('kabelschau: 2\n')).toBe(true)
  })

  it('a device no binding names stays, and one that is format 2 is written as 2', () => {
    const d = fromYaml(text.replace(/^bindings:[\s\S]*$/m, ''))
    expect(d.bindings).toBeUndefined()
    expect(remove(d, { kind: 'connector', id: 'A-J1' }).devices).toHaveLength(2)
    expect(fromYaml('kabelschau: 3\nname: x\n').kabelschau).toBe(2)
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

describe('wiring one connector to another', () => {
  const two = (): Doc => {
    let d = emptyDoc()
    d = addConnector(d, [0, 0], { pincount: 4 })[0]
    return addConnector(d, [300, 0], { pincount: 4 })[0]
  }
  it('changes the mapping over instead of adding to it', () => {
    const d0 = two(), [a, b] = d0.connectors.map(c => c.id)
    let [d, added, removed] = mapPins(d0, a, b, STRAIGHT)
    expect([added, removed, mappingOf(d, a, b)]).toEqual([4, 0, 'straight'])
    d = { ...d, wires: d.wires.map(w => (w.from === `${a}.2` ? { ...w, signal: 'SDA', color: 'BU' } : w)) }
    const ids = d.wires.map(w => w.id)
    ;[d, added, removed] = mapPins(d, a, b, REVERSED)                  // the same wires, their far ends moved
    expect([added, removed, d.wires.length, mappingOf(d, a, b)]).toEqual([0, 0, 4, 'reversed'])
    expect(d.wires.map(w => w.id)).toEqual(ids)
    expect(d.wires.find(w => w.from === `${a}.2`)).toMatchObject({ to: `${b}.3`, signal: 'SDA', color: 'BU' })
  })
  it("offers a finished cable's own wirings between its two ends", () => {
    let d = { ...emptyDoc(), styles: [{ id: 'cab', pincount: 4, prebuilt: true, wirings: [{ name: 'swap', to: [2, 1, 4, 3] }] }] }
    d = addConnector(d, [0, 0], { style: 'cab' })[0]
    d = addConnector(d, [300, 0], { style: 'cab' })[0]
    const [a, b] = d.connectors.map(c => c.id), modes = mappingsFor(d, a, b)
    expect(modes.map(m => m.name)).toEqual(['swap'])
    d = mapPins(d, a, b, modes[0])[0]
    expect(d.wires.map(w => w.to)).toEqual([`${b}.2`, `${b}.1`, `${b}.4`, `${b}.3`])
    expect(mappingOf(d, a, b)).toBe('made0')
  })
  it('a cable of shielded pairs: each pair is a cable, the shield pins join one conductor', () => {
    const cab = { id: 'tw', pincount: 6, prebuilt: true, pairs: [[2, 3], [5, 6]], shield_pins: [1, 4],
      wirings: [{ name: 'through', to: [1, 2, 3, 4, 5, 6] }, { name: 'turned', to: [4, 6, 5, 1, 3, 2] }] }
    let d: Doc = { ...emptyDoc(), styles: [cab] }
    d = addConnector(d, [0, 0], { style: 'tw' })[0]
    d = addConnector(d, [300, 0], { style: 'tw' })[0]
    const [a, b] = d.connectors.map(c => c.id)
    d = mapPins(d, a, b, mappingsFor(d, a, b)[0])[0]
    expect(d.cables).toHaveLength(2)
    expect(d.splices.map(s => s.at)).toEqual([a, b])
    const pinToPin = d.wires.filter(w => w.from.startsWith(a + '.') && w.to.startsWith(b + '.'))
    expect(pinToPin.map(w => w.cable)).toEqual(['C1', 'C1', 'C2', 'C2'])
    expect(d.wires).toHaveLength(4 + 2 * 2 + 1)                       // pairs, shield pins at both ends, the shield itself
    expect(mappingOf(d, a, b)).toBe('made0')
    d = mapPins(d, a, b, mappingsFor(d, a, b)[1])[0]                   // changing over leaves nothing behind
    expect([d.wires.length, d.cables!.length, d.splices.length, mappingOf(d, a, b)]).toEqual([9, 2, 2, 'made1'])
  })

describe('two rows, pairs, tight bends', () => {
  it('lists a two-row connector as two columns, from pin 1', () => {
    const pin_at = Object.fromEntries([1, 2, 3, 4, 5, 6].map(p => [String(p), [0.8 - 0.2 * Math.floor((p - 1) / 2), p % 2 ? 0.6 : 0.3]]))
    let d: Doc = { ...emptyDoc(), styles: [{ id: 'z', pincount: 6, image: 'x', image_size: [100, 60], pin_at }] }
    d = addConnector(d, [0, 0], { style: 'z' })[0]
    expect(pinGrid(d, d.connectors[0])).toEqual([['1', '2'], ['3', '4'], ['5', '6']])
    d = addConnector(d, [0, 200], { pincount: 3 })[0]
    expect(pinGrid(d, d.connectors[1])).toEqual([['1'], ['2'], ['3']])
  })
  it('marks two wires a differential pair and takes the mark away again', () => {
    let d = addConnector(emptyDoc(), [0, 0], { pincount: 4 })[0]
    d = addConnector(d, [300, 0], { pincount: 4 })[0]
    const [a, b] = d.connectors.map(c => c.id)
    d = mapPins(d, a, b, STRAIGHT)[0]
    const [w1, w2, w3] = d.wires.map(w => w.id)
    d = setPair(d, w1, w2)
    expect(pairMates(d, w1).map(w => w.id)).toEqual([w2])
    expect([d.twists, d.cables]).toEqual([[{ id: 'T1', pair: true }], undefined])
    d = setPair(d, w1, w3)                                          // re-pairing frees the old partner
    expect([pairMates(d, w2).length, pairMates(d, w3)[0].id, d.twists!.length]).toEqual([0, w1, 1])
    d = setPair(d, w3)
    expect([d.twists, d.wires.some(w => w.twist)]).toEqual([undefined, false])
  })
  it('an offset lane never runs backwards on the inside of a tight bend', () => {
    const hairpin: [Pos, Pos, Pos, Pos] = [[0, 0], [-60, 0], [-60, 30], [0, 30]]
    for (const off of [-40, 40]) {
      const path = Array.from({ length: 41 }, (_, i) => bezier(hairpin, i / 40))
      const pts = offsetPath(path, distances(path), off)
      let turned = 0
      for (let i = 2; i < pts.length; i++) {
        const ax = pts[i - 1][0] - pts[i - 2][0], ay = pts[i - 1][1] - pts[i - 2][1], bx = pts[i][0] - pts[i - 1][0], by = pts[i][1] - pts[i - 1][1]
        turned += Math.atan2(ax * by - ay * bx, ax * bx + ay * by)
      }
      expect(Math.abs(turned)).toBeLessThan(Math.PI * 1.2)            // half a turn, not a knot
    }
  })
})

describe('folds', () => {
  const pair = () => {
    let d = addConnector(emptyDoc(), [0, 0], { pincount: 4, exit: 'down' })[0]
    d = addConnector(d, [300, 400], { pincount: 4, exit: 'up' })[0]
    const [a, b] = d.connectors.map(c => c.id)
    return addSegment(d, a, b)[0]
  }
  it('a folded run goes through its fold and turns a right angle there', () => {
    let d = pair()
    const sid = d.topology.segments[0].id
    expect(segFold(d, d.topology.segments[0])).toBeNull()
    d = setFold(d, sid)
    const seg = d.topology.segments[0], f = segFold(d, seg)!
    expect(seg.fold).toBeDefined()
    expect(f.d1[0] * f.d2[0] + f.d1[1] * f.d2[1]).toBeCloseTo(0)
    expect(f.legs[0][f.legs[0].length - 1]).toEqual(seg.fold)
    expect(f.legs[1][0]).toEqual(seg.fold)
    const path = segPath(d, seg)!
    expect(path.some(p => p[0] === seg.fold![0] && p[1] === seg.fold![1])).toBe(true)
    // moved off its place of rest it gives, but only so far
    for (const at of [[150, 200], [-200, 200], [600, 300], [150, 900]] as Pos[]) {
      const g = segFold(d, { ...seg, fold: at })!, cos = g.d1[0] * g.d2[0] + g.d1[1] * g.d2[1]
      expect(cos).toBeLessThanOrEqual(Math.cos(Math.PI / 4) + 1e-9)
      expect(cos).toBeGreaterThanOrEqual(Math.cos(Math.PI * 3 / 4) - 1e-9)
    }
    d = setFold(d, sid, [120, 260])                                   // dragged somewhere else
    expect(d.topology.segments[0].fold).toEqual([120, 260])
    d = setFold(d, sid, null)
    expect('fold' in d.topology.segments[0]).toBe(false)
  })
  it('a fold is kept in the saved file', () => {
    const d = setFold(pair(), 'S1', [150, 200])
    expect(fromYaml(toYaml(d)).topology.segments[0].fold).toEqual([150, 200])
  })
  it('resolves old fold flags and conversion hints after layout and keeps the result on reload', () => {
    for (const [field, value] of [['fold', true], ['fold', 'up'], ['fold', 'down'],
      ['fold_hint', 'auto'], ['fold_hint', 'up'], ['fold_hint', 'down']] as const) {
      const d = normalize({
        connectors: [{ id: 'J1' }, { id: 'J2' }],
        topology: { segments: [{ between: ['J1', 'J2'], length_mm: 250, [field]: value }] },
      })
      const s = d.topology.segments[0]
      expect(s.fold).toHaveLength(2)
      expect(s.fold!.every(Number.isFinite)).toBe(true)
      if (value === 'up') expect(s.fold![1]).toBeLessThan(0)
      if (value === 'down') expect(s.fold![1]).toBeGreaterThan(0)
      expect(segPath(d, s, 4)!.flat().every(Number.isFinite)).toBe(true)
      expect(s).not.toHaveProperty('fold_hint')
      expect(fromYaml(toYaml(d)).topology.segments[0]).toEqual(s)
      const removed = fromYaml(toYaml(setFold(d, s.id, null))).topology.segments[0]
      expect(removed.fold).toBeUndefined()
      expect(removed.length_mm).toBe(250)
    }
  })
  it('handles saved positions, ignores invalid folds and preserves explicit coordinates', () => {
    const d = pair(), seg = d.topology.segments[0]
    const read = (fold: unknown) => normalize({ ...d, topology: { segments: [{ ...seg, fold }] } })
    for (const flag of [false, null, 'invalid', [42], ['2', 4], [Infinity, 4], [NaN, 0], [1, 2, 3]]) {
      expect(read(flag).topology.segments[0].fold).toBeUndefined()
    }
    expect(read(true).topology.segments[0].fold).toEqual(setFold(d, seg.id).topology.segments[0].fold)
    expect(read([0, -40.5]).topology.segments[0].fold).toEqual([0, -40.5])
  })
})

describe('several harnesses', () => {
  const named = (name: string) => ({ ...emptyDoc(), name })
  it('adds after the open one, goes to it, and keeps names apart', () => {
    let p = projectOf([['a', named('Loom')], ['b', named('Other')]], 'a')
    p = addDoc(p, named('Loom'), 'c')
    expect(p.order).toEqual(['a', 'c', 'b'])
    expect(p.current).toBe('c')
    expect(p.hists.c.doc.name).toBe('Loom 2')
    p = duplicateDoc(p, 'b', 'd')
    expect(p.order).toEqual(['a', 'c', 'b', 'd'])
    expect(p.hists.d.doc.name).toBe('Other copy')
  })
  it('keeps one history per harness', () => {
    let p = projectOf([['a', named('A')], ['b', named('B')]], 'a')
    p = editProject(p, h => ({ past: [...h.past, h.doc], doc: { ...h.doc, name: 'A2' }, future: [] }))
    p = selectDoc(p, 'b')
    expect(p.hists.a.past).toHaveLength(1)
    expect(p.hists.b.past).toHaveLength(0)
    expect(p.hists[p.current].doc.name).toBe('B')
  })
  it('removing goes to a neighbour, and never leaves the editor without a harness', () => {
    let p = projectOf([['a', named('A')], ['b', named('B')], ['c', named('C')]], 'c')
    p = removeDoc(p, 'c')
    expect(p.current).toBe('b')
    p = removeDoc(removeDoc(p, 'a'), 'b')
    expect(p.order).toHaveLength(1)
    expect(p.hists[p.current].doc.connectors).toEqual([])
    expect(moveDoc(projectOf([['a', named('A')], ['b', named('B')], ['c', named('C')]]), 'c', 'a').order).toEqual(['c', 'a', 'b'])
  })
})

describe('a fold wherever it is put', () => {
  const dir = (p: Pos, q: Pos): Pos => { const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1; return [(q[0] - p[0]) / l, (q[1] - p[1]) / l] }
  it('each leg comes to the fold with the heading the fold is drawn with, and stays out of the housings', () => {
    for (const exit of ['down', 'up', 'left', 'right'] as const) for (const far of [[640, 80], [-300, 420], [60, -380]] as Pos[]) {
      let d = addConnector(emptyDoc(), [0, 0], { pincount: 6, exit })[0]
      let nid: string
      ;[d, nid] = addNode(d, far)
      d = addSegment(d, d.connectors[0].id, nid)[0]
      d = { ...d, connectors: d.connectors.map(c => ({ ...c, exit })) }      // as it was asked for, whatever the run chose
      const boxes = housings(d)
      for (const at of [[330, 140], [330, -140], [-260, 60], [40, 300], [40, -300], [500, 400], [200, 120]] as Pos[]) {
        const f = segFold(d, { ...d.topology.segments[0], fold: at }, 6)
        if (!f) continue
        const [l0, l1] = f.legs, where = `${exit} ${far} ${at}`
        const in1 = dir(l0[l0.length - 4], l0[l0.length - 1]), out2 = dir(l1[0], l1[3])
        expect(in1[0] * f.d1[0] + in1[1] * f.d1[1], where).toBeGreaterThan(0.99)
        expect(out2[0] * f.d2[0] + out2[1] * f.d2[1], where).toBeGreaterThan(0.99)
        const cos = f.d1[0] * f.d2[0] + f.d1[1] * f.d2[1]
        expect(cos, where).toBeLessThanOrEqual(Math.cos(Math.PI / 4) + 1e-9)
        expect(cos, where).toBeGreaterThanOrEqual(Math.cos(Math.PI * 3 / 4) - 1e-9)
        // no doubling back sharply anywhere along a leg
        for (const leg of f.legs) for (let i = 2; i < leg.length; i++) {
          const u = dir(leg[i - 2], leg[i - 1]), v = dir(leg[i - 1], leg[i])
          expect(u[0] * v[0] + u[1] * v[1], where + ' kink').toBeGreaterThan(0.6)
        }
      }
    }
  })
})
})

describe('no run is bent tighter than its bundle allows', () => {
  const along = (p: Pos, q: Pos, dir: Pos) => ((q[0] - p[0]) * dir[0] + (q[1] - p[1]) * dir[1]) / Math.hypot(q[0] - p[0], q[1] - p[1])
  it('two parts one above the other, wires leaving to the right, the fold pulled anywhere: each leg leaves square and turns on its radius', () => {
    let d = addConnector(emptyDoc(), [0, 0], { pincount: 4, exit: 'right' })[0]
    d = addConnector(d, [40, 300], { pincount: 4, exit: 'right' })[0]
    d = addSegment(d, d.connectors[0].id, d.connectors[1].id)[0]
    const seg = d.topology.segments[0], boxes = housings(d)
    for (const n of [1, 4, 12]) for (let x = -400; x <= 500; x += 60) for (let y = -300; y <= 600; y += 60) {
      const f = segFold(d, { ...seg, fold: [x, y] }, n, boxes)!, where = `${n} wires, fold at ${x},${y}`
      const [l0, l1] = f.legs, r = bendRadius((n - 1) * LANE / 2)
      expect(tightest(l0), where).toBeGreaterThan(r * 0.98)
      expect(tightest(l1), where).toBeGreaterThan(r * 0.98)
      expect(along(l0[0], l0[1], [1, 0]), where).toBeGreaterThan(0.98)                         // out of the first part along its exit
      expect(along(l1[l1.length - 2], l1[l1.length - 1], [-1, 0]), where).toBeGreaterThan(0.98) // and into the second against its exit
      expect(along(l0[l0.length - 2], l0[l0.length - 1], f.d1), where).toBeGreaterThan(0.999)
      expect(along(l1[0], l1[1], f.d2), where).toBeGreaterThan(0.999)
    }
  })
  it('plain runs between parts turned every way, near and far', () => {
    for (const ea of ['up', 'right', 'down', 'left'] as const) for (const eb of ['up', 'right', 'down', 'left'] as const) {
      for (const at of [[90, 0], [0, 130], [140, 110], [380, 0], [15, 320], [-230, -210], [360, 64], [-120, 30]] as Pos[]) for (const n of [1, 9]) {
        let d = addConnector(emptyDoc(), [0, 0], { pincount: 6, exit: ea })[0]
        d = addConnector(d, at, { pincount: 6, exit: eb })[0]
        d = addSegment(d, d.connectors[0].id, d.connectors[1].id)[0]
        d = { ...d, connectors: d.connectors.map((c, i) => ({ ...c, exit: i ? eb : ea })) }
        const p = segPath(d, d.topology.segments[0], n)!, where = `${ea}/${eb} at ${at}, ${n} wires`
        expect(tightest(p), where).toBeGreaterThan(bendRadius((n - 1) * LANE / 2) * 0.98)
        expect(along(p[0], p[1], exitDir(d, d.connectors[0])), where).toBeGreaterThan(0.98)
        const e = exitDir(d, d.connectors[1])
        expect(along(p[p.length - 2], p[p.length - 1], [-e[0], -e[1]]), where).toBeGreaterThan(0.98)
      }
    }
  })
  it('runs through branch nodes, and several runs between the same two ends', () => {
    let d = addConnector(emptyDoc(), [0, 0], { pincount: 4, exit: 'right' })[0]
    d = addConnector(d, [420, -160], { pincount: 4, exit: 'left' })[0]
    d = addConnector(d, [300, 240], { pincount: 4, exit: 'up' })[0]
    let n: string
    ;[d, n] = addNode(d, [230, 40])
    for (const c of d.connectors) d = addSegment(d, c.id, n)[0]
    d = addSegment(d, d.connectors[0].id, n)[0]                                // a second run beside the first
    const paths = d.topology.segments.map(s => segPath(d, s, 5)!)
    for (const p of paths) expect(tightest(p)).toBeGreaterThan(bendRadius(2 * LANE) * 0.98)
    const mid = (p: Pos[]) => p[p.length >> 1]
    expect(Math.hypot(mid(paths[0])[0] - mid(paths[3])[0], mid(paths[0])[1] - mid(paths[3])[1])).toBeGreaterThan(40)
  })
  it('the demo harness as it opens', async () => {
    const { demoDoc } = await import('../src/demo')
    const d = demoDoc(), boxes = housings(d)
    for (const s of d.topology.segments) {
      const legs = segFold(d, s, 4, boxes)?.legs ?? [segPath(d, s, 9, boxes)!]
      for (const leg of legs) expect(tightest(leg), s.id).toBeGreaterThan(bendRadius(s.fold ? 1.5 * LANE : 4 * LANE) * 0.98)
    }
  }, 60000)                                                    // seconds of work, which a busy computer takes longer for
})

describe('a run that has to go round a part', () => {
  it('leans round it like a wire, not in right angles, and stays out of every housing', () => {
    let d = addConnector(emptyDoc(), [0, 0], { pincount: 4, exit: 'right' })[0]
    d = addConnector(d, [380, 200], { pincount: 4, exit: 'right' })[0]
    d = addConnector(d, [200, 90], { pincount: 4, exit: 'down' })[0]
    d = addSegment(d, d.connectors[0].id, d.connectors[1].id)[0]
    const boxes = housings(d), p = segPath(d, d.topology.segments[0], 4, boxes)!
    const heading = (i: number) => Math.atan2(p[i + 1][1] - p[i][1], p[i + 1][0] - p[i][0])
    // a squared detour is all horizontal and vertical; a laid one spends most of its length on the slant
    let slanted = 0
    for (let i = 0; i < p.length - 1; i++) {
      const off = Math.abs(((heading(i) % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2) - Math.PI / 4)
      if (off < Math.PI / 4 - 0.12) slanted++
    }
    expect(slanted / (p.length - 1)).toBeGreaterThan(0.4)
    for (let i = 1; i < p.length - 1; i++) {
      const turn = Math.abs(Math.atan2(Math.sin(heading(i) - heading(i - 1)), Math.cos(heading(i) - heading(i - 1))))
      expect(turn).toBeLessThan(0.6)
    }
    for (const q of p.slice(3, -3)) for (const [l, t, r, b] of boxes) expect(q[0] > l && q[0] < r && q[1] > t && q[1] < b).toBe(false)
  })
})

describe('the demo harness', () => {
  it('uses only Pico-Lock 1.00 mm housings and opens laid out, with its jumper folded', async () => {
    const { demoDoc } = await import('../src/demo')
    const d = demoDoc()
    expect(d.connectors).toHaveLength(7)
    for (const c of d.connectors) {
      const style = d.styles.find(s => s.id === c.style)!
      expect(style.family).toBe('Pico-Lock 1.00')
      expect(style.image, c.id).toBeTruthy()
      expect(c.pos).toBeDefined()
    }
    expect(new Set(d.styles.map(s => s.pincount))).toEqual(new Set([2, 3, 4, 5, 6]))
    expect(d.topology.segments.find(s => s.id === 'S7')!.fold).toBeDefined()
    const boxes = housings(d)
    for (const s of d.topology.segments) expect(segPath(d, s, 4, boxes), s.id).toBeTruthy()
  })
})

describe('an old conversion with parallel cables and no via', () => {
  it('offers each strayed cable its own run, and changes nothing until asked', async () => {
    const { routeFixes, applyRouteFixes } = await import('../src/routeFixes')
    const d = normalize({ connectors: [{ id: 'A', pincount: 2 }, { id: 'B', pincount: 2 }],
      topology: { segments: [{ id: 'K1', between: ['A', 'B'], length_mm: 250 }, { id: 'K2', between: ['A', 'B'], length_mm: 100 }] },
      wires: [{ from: 'A.1', to: 'B.1', cable: 'K1' }, { from: 'A.2', to: 'B.2', cable: 'K2' }, { from: 'A.1', to: 'B.2', cable: 'C9' }] })
    // what the engine reports: everything takes the shorter cable
    const report = { routes: { W1: ['K2'], W2: ['K2'], W3: ['K2'] } } as never
    const fixes = routeFixes(d, report)
    expect(fixes).toEqual([{ run: 'K1', wires: ['W1'], current: ['K2'], currentMm: 100, runMm: 250 }])
    expect(routeFixes(d, null)).toEqual([])
    const fixed = applyRouteFixes(d, fixes)
    expect(fixed.wires.map(w => w.via)).toEqual([['K1'], undefined, undefined])
    expect(d.wires[0].via).toBeUndefined()
    expect(applyRouteFixes(d, [])).toBe(d)
  })
})


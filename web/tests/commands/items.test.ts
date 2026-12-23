// Several items at once, and the nodes and runs of the harness.
import { describe, expect, it } from 'vitest'
import { align, duplicate, moveBy, removeMany, setFold } from '../../src/model/edit'
import { center } from '../../src/model/geometry'
import { did, harness, refuses } from './help'

const doc = harness()

describe('items.delete', () => {
  it('takes any kinds together, and what cannot be without them', async () => {
    const r = await did(doc, 'items.delete', { ids: ['J3', 'W3'] })
    expect(r.value).toEqual({ gone: { connectors: ['J3'], segments: ['S3'], wires: ['W3', 'W5'] } })
    expect(r.notes).toEqual(['Also taken away: segment S3, wire W5.'])
    expect(r.doc.connectors).toEqual(removeMany(doc, ['J3']).connectors)
  })
  it('takes the wires on a pin, and a loose end or splice with its own', async () => {
    expect((await did(doc, 'items.delete', { ids: ['J1.01'] })).value).toEqual({ gone: { wires: ['W1'], labels: ['L1'] } })
    expect((await did(doc, 'items.delete', { ids: ['LE1', 'SP1', 'S2'] })).value).toEqual({ gone: { segments: ['S2'], splices: ['SP1'], loose_ends: ['LE1'], wires: ['W4', 'W5'], labels: ['L2'] } })
  })
  it('takes a shield off a pin, with the wires there or alone, and says so', async () => {
    const on = (to: string) => ({ ...doc, cables: [{ id: 'C1', shield: true, shield_ends: [{ to }] }], wires: doc.wires.map(w => (w.id === 'W1' || w.id === 'W2' ? { ...w, cable: 'C1' } : w)) })
    const alone = await did({ ...on('J3.1'), wires: on('J3.1').wires.filter(w => w.id !== 'W3') }, 'items.delete', { ids: ['J3.1'] })
    expect([alone.doc.cables, alone.value, alone.notes]).toEqual([[{ id: 'C1', shield: true }], { gone: {} }, ['The shield of C1 is on J3.1 no more: what it does at that end is not given now.']])
    expect((await did(on('J1.3'), 'items.delete', { ids: ['J1.3'] })).value).toEqual({ gone: { wires: ['W3'] } })
  })
  it('takes the wire or the connector where both have the id, as it is told', async () => {
    const twins = { ...doc, wires: doc.wires.map(w => (w.id === 'W1' ? { ...w, id: 'J3' } : w)) }, gone = async (ids: unknown[]) => (await did(twins, 'items.delete', { ids })).value
    expect(await gone([{ kind: 'wire', id: 'J3' }])).toEqual({ gone: { wires: ['J3'] } })
    expect(await gone(['J3'])).toEqual(await gone([{ kind: 'connector', id: 'J3' }]))
    expect(await gone([{ kind: 'pin', id: 'J1.01' }, { kind: 'wire', id: 'W3' }])).toEqual({ gone: { wires: ['J3', 'W3'] } })
  })
  it('says which wires it leaves without a way, and only those it does', async () => {
    const r = await did(doc, 'segment.delete', { id: 'S3' })
    expect(r.notes).toEqual(['W3 and W5 have no run from one end to the other any more.'])
    expect((await did(r.doc, 'segment.delete', { id: 'S2' })).notes).toEqual(['Also taken away: label L2.', 'W1 and W2 have no run from one end to the other any more.'])
    const ring = { ...doc, topology: { ...doc.topology, segments: [...doc.topology.segments, { id: 'S4', between: ['J2', 'J3'] as [string, string] }] } }
    expect((await did(ring, 'segment.delete', { id: 'S3' })).notes).toEqual([])             // they go by S4 now
  })
  refuses('items.delete', { ...doc, wires: doc.wires.slice(1) }, [
    ['a wire by the id of a connector', { ids: [{ kind: 'wire', id: 'J3' }] }, 'not-found', 'J3'], ['a kind it does not know', { ids: [{ kind: 'label', id: 'L1' }] }, 'bad-arguments'],
    ['one that is not there, and takes none', { ids: ['J3', 'J9'] }, 'not-found', 'J9'], ['a pin that is not there', { ids: ['J3.9'] }, 'not-found', 'J3.9'], ['a label, which has a command of its own', { ids: ['L1'] }, 'not-found', 'L1'], ['a pin without a wire', { ids: ['J1.1'] }, 'no-match', 'J1.1'], ['nothing', { ids: [] }, 'bad-arguments', 'ids']])
})

describe('what is on the canvas', () => {
  it('is copied with the runs between, as the interface does', async () => {
    const r = await did(doc, 'items.duplicate', { ids: ['J1', 'B1', 'J1'] })
    expect(r.doc).toEqual(duplicate(doc, ['J1', 'B1'])[0])
    expect(r.value).toEqual({ ids: ['J4', 'B2'], segments: ['S4'] })
    expect(r).not.toHaveProperty('select')
    expect((await did(doc, 'items.duplicate', { ids: ['B1'], dx: 0, dy: 100 })).select).toEqual({ kind: 'node', id: 'B2' })
  })
  it('is moved, and lined up', async () => {
    expect((await did(doc, 'items.move', { ids: ['J1', 'B1'], dx: 10, dy: -5 })).doc).toEqual(moveBy(doc, ['J1', 'B1'], 10, -5))
    expect((await did(doc, 'items.align', { ids: ['J1', 'J2'], how: 'top' })).doc).toEqual(align(doc, ['J1', 'J2'], 'top'))
    expect((await did(doc, 'items.align', { ids: ['J1', 'B1', 'J2'], how: 'across' })).doc).toEqual(align(doc, ['J1', 'B1', 'J2'], 'across'))
  })
  it('is placed anew by layout.tidy, wherever it was, and nothing but the drawing changes', async () => {
    const heap = moveBy(moveBy(doc, ['J2'], -600, 0), ['J3'], -590, -390), r = await did(heap, 'layout.tidy', {})
    const at = r.doc.connectors.map(c => center(r.doc, c.id)!.join())
    expect(new Set(at).size).toBe(3)
    expect(r.doc.wires).toEqual(doc.wires)
    expect(r.doc.topology.segments).toEqual(doc.topology.segments)
    expect((await did(r.doc, 'layout.tidy', {})).doc.connectors).toEqual(r.doc.connectors)       // it does not depend on where they were
  })
  it('keeps a fold in the way of its run', async () => {
    const r = await did(setFold(doc, 'S1', [5000, 5000]), 'layout.tidy', {}), [x, y] = r.doc.topology.segments[0].fold!
    expect(Math.hypot(x, y)).toBeLessThan(2000)
  })
  const wrong: [string, unknown, string, string?][] = [['what has no place of its own', { ids: ['W1'], dx: 1, dy: 1 }, 'not-found', 'W1']]
  refuses('items.move', doc, [...wrong, ['no distance', { ids: ['J1'] }, 'bad-arguments', 'dx']])
  refuses('items.duplicate', doc, wrong)
  refuses('items.align', doc, [['what is not there', { ids: ['J1', 'J9'], how: 'left' }, 'not-found', 'J9'], ['one alone', { ids: ['J1', 'J1'], how: 'left' }, 'too-few', 'ids'], ['two to be spaced evenly', { ids: ['J1', 'J2'], how: 'down' }, 'too-few', 'ids'], ['a way there is not', { ids: ['J1', 'J2'], how: 'around' }, 'bad-arguments', 'how']])
  refuses('layout.tidy', { ...doc, connectors: [], topology: { nodes: [], segments: [] }, wires: [] }, [['an empty design', {}, 'empty']])
})

describe('nodes and segments', () => {
  it('are added where told, or where there is room', async () => {
    const r = await did(doc, 'node.add', { at: { x: 10.4, y: 20.6 } })
    expect([r.value, r.select, r.doc.topology.nodes[1]]).toEqual([{ node: 'B2' }, { kind: 'node', id: 'B2' }, { id: 'B2', pos: [10, 21] }])
    expect((await did(doc, 'node.add', { near: { x: 300, y: 200 } })).doc.topology.nodes[1].pos).not.toEqual([300, 200])
    expect((await did(doc, 'node.add', {})).value).toEqual({ node: 'B2' })
  })
  it('a run goes to a place, or to a new node, and says what runs beside it', async () => {
    const r = await did(doc, 'segment.add', { from: 'J2', to: 'J3', length_mm: 80 })
    expect(r.value).toEqual({ segment: 'S4' })
    expect(r.select).toEqual({ kind: 'segment', id: 'S4' })
    expect(r.doc.topology.segments[3]).toEqual({ id: 'S4', between: ['J2', 'J3'], length_mm: 80 })
    const open = await did(doc, 'segment.add', { from: 'B1', at: { x: 0, y: 600 } })
    expect([open.value, open.select]).toEqual([{ segment: 'S4', node: 'B2' }, { kind: 'node', id: 'B2' }])
    expect(open.doc.topology.segments[3].length_mm).toBeNull()
    expect((await did(doc, 'segment.add', { from: 'B1', to: 'J1' })).notes).toEqual(['S1 runs between B1 and J1 too: a wire takes the shorter way.'])
  })
  it('a segment changes in what is given; a length that is not known is said so', async () => {
    const r = await did(doc, 'segment.set', { id: 'S1', length_mm: null, covering: 'braid', covering_part: 'X', bend_radius_mm: 20, status: 'crimped' })
    expect(r.doc.topology.segments[0]).toEqual({ id: 'S1', between: ['J1', 'B1'], length_mm: null, covering: 'braid', covering_part: 'X', bend_radius_mm: 20, status: 'crimped' })
    const back = await did(r.doc, 'segment.set', { id: 'S1', covering: '', covering_part: null, bend_radius_mm: null, status: null })
    expect(back.doc.topology.segments[0]).toEqual({ id: 'S1', between: ['J1', 'B1'], length_mm: null })
    expect((await did(doc, 'segments.status', { ids: ['S1', 'S3'], status: 'installed' })).doc.topology.segments.map(s => s.status)).toEqual(['installed', undefined, 'installed'])
  })
  it('a run is folded as the interface does, or at a point, and unfolded', async () => {
    const r = await did(doc, 'segment.fold', { id: 'S1' })
    expect(r.doc).toEqual(setFold(doc, 'S1'))
    expect([r.value.x, r.value.y]).toEqual(r.doc.topology.segments[0].fold)
    expect((await did(doc, 'segment.fold', { id: 'S1', side: 'up' })).doc).toEqual(setFold(doc, 'S1', 'up'))
    expect((await did(doc, 'segment.fold', { id: 'S1', at: { x: 7, y: 8 } })).value).toEqual({ x: 7, y: 8 })
    expect((await did(r.doc, 'segment.unfold', { id: 'S1' })).doc.topology).toEqual(doc.topology)
    expect(await did(doc, 'segment.unfold', { id: 'S1' })).toMatchObject({ same: true, notes: ['S1 is not folded.'] })
  })
  it('are deleted with what is on them', async () => {
    expect((await did(doc, 'node.delete', { id: 'B1' })).value.gone).toEqual({ nodes: ['B1'], segments: ['S1', 'S2', 'S3'], splices: ['SP1'], loose_ends: ['LE1'], wires: ['W4', 'W5'], labels: ['L2'] })
    expect((await did(doc, 'segment.delete', { id: 'S2' })).value.gone).toEqual({ segments: ['S2'], labels: ['L2'] })
  })
  refuses('node.add', doc, [['two places', { at: { x: 0, y: 0 }, near: { x: 0, y: 0 } }, 'bad-arguments', 'near']])
  refuses('segment.add', doc, [['no far end', { from: 'J1' }, 'bad-arguments', 'to'], ['two far ends', { from: 'J1', to: 'J2', at: { x: 0, y: 0 } }, 'bad-arguments', 'at'], ['a place that is not there', { from: 'J1', to: 'SP1' }, 'not-found', 'SP1'],
    ['a run to where it starts', { from: 'J1', to: 'J1' }, 'same-place', 'J1'], ['a length below 0', { from: 'J1', to: 'J2', length_mm: -1 }, 'bad-arguments', 'length_mm']])
  const gone: [string, unknown, string, string] = ['one that is not there', { id: 'S9' }, 'not-found', 'S9']
  refuses('segment.set', doc, [['one that is not there', { id: 'S9', length_mm: 1 }, 'not-found', 'S9'], ['a length below 0', { id: 'S1', length_mm: -1 }, 'bad-arguments', 'length_mm']])
  refuses('segments.status', doc, [['one that is not there', { ids: ['S1', 'S9'], status: 'crimped' }, 'not-found', 'S9']])
  refuses('segment.fold', { ...doc, topology: { ...doc.topology, segments: [...doc.topology.segments, { id: 'S7', between: ['J1', 'gone'] }] } }, [gone, ['a side and a point', { id: 'S1', side: 'up', at: { x: 0, y: 0 } }, 'bad-arguments', 'at'], ['a run that is not drawn', { id: 'S7' }, 'no-place', 'S7']])
  refuses('segment.unfold', doc, [gone])
  refuses('segment.delete', doc, [gone])
  refuses('node.delete', doc, [['a connector', { id: 'J1' }, 'not-found', 'J1']])
})

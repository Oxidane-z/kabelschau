// Connectors: added, changed, and wired to one another by a mapping.
import { describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { wiring } from '../../src/commands/connector'
import { patchConnector, patchWire } from '../../src/model/edit'
import { exitOf, footprint, pinKey } from '../../src/model/geometry'
import { mapPins, mappingsFor } from '../../src/model/rewire'
import type { Doc } from '../../src/model/types'
import { did, harness, refuses, wireOf } from './help'

const doc = harness()
const connector = (d: Doc, id: string) => d.connectors.find(c => c.id === id)!

describe('connector.add', () => {
  it('puts a plain one on a free place, and answers its id', async () => {
    const r = await did(doc, 'connector.add', { pins: 6, label: ' Fan ' })
    expect(r.value).toEqual({ connector: 'J4' })
    expect(r.select).toEqual({ kind: 'connector', id: 'J4' })
    expect(connector(r.doc, 'J4')).toMatchObject({ pincount: 6, label: 'Fan' })
    const [a, b, c, d] = footprint(r.doc, connector(r.doc, 'J4'))
    for (const k of doc.connectors) { const [x, y, u, v] = footprint(r.doc, k); expect(a < u && x < c && b < v && y < d, k.id).toBe(false) }
  })
  it('puts one of a model with its middle at a point, facing as told', async () => {
    const r = await did(doc, 'connector.add', { style: 'cs1', at: { x: 1000, y: 500 }, exit: 'down' }), c = connector(r.doc, 'J4')
    expect(c.style).toBe('cs1')
    expect(exitOf(r.doc, c)).toBe('down')
    expect((await did(r.doc, 'connector.add', { pins: 1, near: { x: 1000, y: 500 } })).value).toEqual({ connector: 'J5' })
  })
  const cable = harness({ styles: [{ id: 'fc', model: 'Ready', pincount: 2, prebuilt: true, wirings: [{ name: 'crossed', to: [2, 1] }] }] })
  it('puts both ends of a finished cable, wired as its maker does', async () => {
    const r = await did(cable, 'connector.add', { style: 'fc', at: { x: 2000, y: 0 } })
    expect(r.value).toEqual({ connector: 'J4', far: 'J5', segment: 'S4', wires: ['W6', 'W7'] })
    expect(r.doc.wires.slice(-2).map(w => [w.from, w.to])).toEqual([['J4.1', 'J5.2'], ['J4.2', 'J5.1']])
  })
  refuses('connector.add', doc, [
    ['neither model nor pins', { label: 'Fan' }, 'bad-arguments', 'style'], ['both', { style: 'cs1', pins: 2 }, 'bad-arguments', 'pins'], ['two places', { pins: 2, at: { x: 0, y: 0 }, near: { x: 0, y: 0 } }, 'bad-arguments', 'near'],
    ['a model that is not in the design', { style: 'cs9' }, 'not-found', 'cs9'], ['too many pins', { pins: 201 }, 'bad-arguments', 'pins'], ['no pins', { pins: 0 }, 'bad-arguments', 'pins'], ['half a pin', { pins: 2.5 }, 'bad-arguments', 'pins'],
    ['a point with a number missing', { pins: 2, at: { x: 0 } }, 'bad-arguments', 'at.y'],
  ])
})

describe('connector.set', () => {
  const named = harness({ styles: [{ id: 'cs1', pincount: 4 }, { id: 'abc', pincount: 4, pins: ['A', 'B', 'C', 'D'] }, { id: 'two', pincount: 2 }] })
  it('keeps every wire on its cavity when the model changes', async () => {
    const r = await did(named, 'connector.set', { id: 'J1', style: 'abc' })
    expect(connector(r.doc, 'J1')).not.toHaveProperty('pincount')
    expect(r.doc.wires.map(w => pinKey(r.doc, w.from))).toEqual(['J1.A', 'J1.B', 'J1.C', 'J1.D', 'SP1'])      // J1.1 is pin A now, and is left as written
    // written by its name, a pin would be lost with the model that names it
    const lettered = { ...r.doc, wires: r.doc.wires.map(w => ({ ...w, from: pinKey(r.doc, w.from) })) }
    const back = await did(lettered, 'connector.set', { id: 'J1', style: null })
    expect(connector(back.doc, 'J1')).toMatchObject({ id: 'J1', pincount: 4 })
    expect(connector(back.doc, 'J1')).not.toHaveProperty('style')
    expect(back.doc.wires).toEqual(named.wires)
  })
  it('says which wires are on a pin that is no longer there, and puts on no model that has none for them', async () => {
    expect(await execute({ doc: named }, 'connector.set', { id: 'J1', style: 'two' })).toMatchObject({ ok: false, code: 'needs-replace', message: expect.stringMatching(/^two has no certain place at the same number for what is on pin 3 and pin 4 of J1\./) })
    expect((await did(named, 'connector.set', { id: 'J1', pins: 3 })).notes).toEqual(['W4 is on a pin J1 no longer has.'])
    expect((await did(named, 'connector.set', { id: 'J1', pins: 9 })).notes).toEqual([])
  })
  it('changes the label, the pins and the way it faces, and leaves the rest', async () => {
    const r = await did(doc, 'connector.set', { id: 'J2', label: 'Motor', pins: 5, exit: 'down' })
    expect(connector(r.doc, 'J2')).toMatchObject({ label: 'Motor', pincount: 5, exit: 'down' })
    expect(connector((await did(r.doc, 'connector.set', { id: 'J2', label: '' })).doc, 'J2')).not.toHaveProperty('label')
    expect(r.doc.wires).toBe(doc.wires)
  })
  refuses('connector.set', patchConnector(doc, 'J3', { style: 'cs1', pincount: undefined }), [
    ['a connector that is not there', { id: 'J9', label: 'x' }, 'not-found', 'J9'], ['a model that is not there', { id: 'J1', style: 'cs9' }, 'not-found', 'cs9'],
    ['a number of pins for one that has a model', { id: 'J3', pins: 3 }, 'has-model', 'pins'], ['the same with the model just given', { id: 'J1', style: 'cs1', pins: 3 }, 'has-model', 'pins'],
    ['too many pins', { id: 'J1', pins: 500 }, 'bad-arguments', 'pins'], ['nothing to change', { id: 'J1' }, 'bad-arguments'],
  ])
})

describe('connector.rotate', () => {
  it('turns it by a quarter, and back with four', async () => {
    let d = doc
    const seen = new Set<string>()
    for (let i = 0; i < 4; i++) { d = (await did(d, 'connector.rotate', { id: 'J1' })).doc; seen.add(exitOf(d, connector(d, 'J1'))) }
    expect(seen.size).toBe(4)
    expect(exitOf(d, connector(d, 'J1'))).toBe('right')
  })
  refuses('connector.rotate', doc, [['a connector that is not there', { id: 'J9' }, 'not-found', 'J9']])
})

describe('connector.delete', () => {
  it('takes all that hangs on it, and says what', async () => {
    const r = await did(patchWire(doc, 'W5', { via: ['S3', 'J1'] }), 'connector.delete', { id: 'J1' })
    expect(r.value).toEqual({ gone: { connectors: ['J1'], segments: ['S1'], loose_ends: ['LE1'], wires: ['W1', 'W2', 'W3', 'W4'], labels: ['L1'] } })
    expect(r.notes).toEqual(['Also taken away: segment S1, loose end LE1, wires W1, W2, W3 and W4, label L1.', 'W5 still has to pass what is gone: change via.'])
    expect(r.select).toBeNull()
    expect((await did(r.doc, 'connector.add', { pins: 2 })).value).toEqual({ connector: 'J4' })
  })
  refuses('connector.delete', doc, [['what is no connector', { id: 'B1' }, 'not-found', 'B1']])
})

describe('connector.connect', () => {
  const bare = harness({ wires: [], loose_ends: [], labels: [] }), apart = { ...bare, topology: { nodes: [], segments: [] }, splices: [] }
  it('wires two connectors pin by pin, over the pins the smaller one has', async () => {
    const r = await did(bare, 'connector.connect', { from: 'J1', to: 'J3', mapping: 'reversed' })
    expect(r.value).toMatchObject({ mapping: '1 to N', kind: 'add', added: ['W1', 'W2'], removed: [] })
    expect(r.doc.wires.map(w => [w.from, w.to])).toEqual([['J1.1', 'J3.2'], ['J1.2', 'J3.1']])
    expect(r.notes).toEqual(['Added 2 wires to J3.'])
  })
  it('adds the run between two that have none', async () => {
    const r = await did(apart, 'connector.connect', { from: 'J1', to: 'J2' })
    expect(r.value).toMatchObject({ mapping: '1 to 1', segment: 'S1', added: ['W1', 'W2', 'W3', 'W4'] })
    expect(r.notes[1]).toBe('Added segment S1 between them: set its length.')
  })
  it('adds none where one of the two has a run already, and says that the wires have no way', async () => {
    const more = { ...bare, connectors: [...bare.connectors, { id: 'J4', pincount: 2, pos: [0, 700], exit: 'right' }] } as Doc
    const r = await did(more, 'connector.connect', { from: 'J4', to: 'J3' })
    expect([r.value.segment, r.doc.topology]).toEqual([undefined, more.topology])
    expect(r.notes).toEqual(['Added 2 wires to J3.', 'No segments lead from J4 to J3 yet, so W1 and W2 have no way to go: add a segment.'])
  })
  it('moves only the ends at the second connector where that is all, and each wire keeps what it has', async () => {
    const straight = patchWire(mapPins(bare, 'J1', 'J3', mappingsFor(bare, 'J1', 'J3')[0])[0], 'W1', { awg: 20, part: 'P' })
    expect(await did(straight, 'connector.connect', { from: 'J1', to: 'J3' })).toMatchObject({ same: true, value: { kind: 'none', added: [] }, notes: ['J1 and J3 are wired 1 to 1 already.'] })
    const r = await did(straight, 'connector.connect', { from: 'J1', to: 'J3', mapping: '1 to N' })
    expect(r.value).toMatchObject({ kind: 'remap', added: [], removed: [], moved: [{ wire: 'W1', end: 'to', was: 'J3.1', now: 'J3.2' }, { wire: 'W2', end: 'to', was: 'J3.2', now: 'J3.1' }] })
    expect(wireOf(r.doc, 'W1')).toEqual({ id: 'W1', from: 'J1.1', to: 'J3.2', awg: 20, part: 'P' })
  })
  const doubled = harness({ wires: [{ id: 'W1', from: 'J1.1', to: 'J3.1' }, { id: 'W2', from: 'J1.1', to: 'J3.2' }], loose_ends: [], labels: [{ id: 'L1', text: 'x', where: 'W2.to' }] })
  it('says what it would take away without doing it, and does it if told to', async () => {
    const plan = await did(doubled, 'connector.connect', { from: 'J1', to: 'J3', mapping: 'straight', dry_run: true })
    expect(plan.same).toBe(true)
    expect(plan.value).toMatchObject({ kind: 'regenerate', removed: ['W2'], gone: { labels: ['L1'] }, doubts: [expect.stringContaining('J1.1 has 2 wires')] })
    const r = await did(doubled, 'connector.connect', { from: 'J1', to: 'J3', mapping: 'straight', accept_loss: true })
    expect(r.value).toEqual(plan.value)
    expect(r.doc.wires.map(w => w.id)).toEqual(['W1', ...r.value.added])
  })
  it('is what the inspector shows before it asks for it', async () => {
    for (const [d, from, to] of [[doubled, 'J1', 'J3'], [apart, 'J1', 'J2']] as const) {
      const plan = wiring(d, from, to, mappingsFor(d, from, to)[0]), r = await did(d, 'connector.connect', { from, to, mapping: 'straight', accept_loss: true })
      expect(r.doc.wires).toEqual(plan.doc.wires)
      expect(r.value).toMatchObject({ ...(plan.segment && { segment: plan.segment }), added: plan.added.map(w => w.id), removed: plan.removed.map(w => w.id), doubts: plan.doubts })
    }
  })
  refuses('connector.connect', doubled, [
    ['to take a wire away unasked', { from: 'J1', to: 'J3', mapping: 'straight' }, 'would-lose', 'accept_loss'], ['a connector with itself', { from: 'J1', to: 'J1' }, 'same-place'],
    ['a connector that is not there', { from: 'J1', to: 'J9' }, 'not-found', 'J9'], ['a mapping that is not on offer', { from: 'J1', to: 'J2', mapping: 'zigzag' }, 'unknown-mapping', 'mapping'],
  ])
  // W5 is on J3.2, and would share its terminal with the new wire
  refuses('connector.connect', harness({ wires: [doc.wires[4]], loose_ends: [], labels: [] }), [['what is in doubt', { from: 'J1', to: 'J3' }, 'would-lose', 'accept_loss']])
})

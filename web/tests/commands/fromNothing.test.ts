// A harness made from nothing, with commands alone, as a program makes one: the answer of each call has the
// ids the next one needs. The engine then says whether it can be built.
import { beforeAll, describe, expect, it } from 'vitest'
import { executeAll } from '../../src/commands'
import { patchWire } from '../../src/model/edit'
import { type Doc, emptyDoc } from '../../src/model/types'
import { type TestEngine, startEngine } from '../engine'
import { did, harness } from './help'

let real: TestEngine
beforeAll(async () => { real = await startEngine() }, 60_000)

describe('a harness from nothing', () => {
  const codes = (d: Doc) => real.report(d).issues.map(i => i.code)

  it('has no incomplete wire', async () => {
    let doc = emptyDoc()
    const call = async (id: string, args: unknown) => { const r = await did(doc, id, args); doc = r.doc; return r.value }
    await call('design.rename', { name: 'Fan loom' })
    const { style } = await call('style.take', { catalogue: '503764-0401' })
    const a = (await call('connector.add', { style, label: 'Board' })).connector, b = (await call('connector.add', { pins: 4, label: 'Fan' })).connector
    const { segment } = await call('segment.add', { from: a, to: b, length_mm: 250 })
    const { added } = await call('connector.connect', { from: a, to: b, mapping: 'straight' })
    expect(added).toHaveLength(4)
    expect(codes(doc)).toContain('incomplete-wire')                         // the control: they have no size and no colour yet
    await call('wires.set', { where: { has_none: ['size'] }, awg: 28 })
    for (const [i, color] of ['RD', 'BK', 'YE', 'GN'].entries()) await call('wire.set', { id: added[i], color, signal: `S${i + 1}` })
    expect(codes(doc)).not.toContain('incomplete-wire')
    expect(codes(doc)).not.toContain('no-length')
    const report = real.report(doc)
    expect(report.issues.filter(i => i.level === 'error')).toEqual([])
    expect(report.cut_list.map(r => [r.wire, r.length_mm, r.awg, r.color])).toEqual(added.map((w: string, i: number) => [w, 250, 28, ['RD', 'BK', 'YE', 'GN'][i]]))
    expect(report.routes[added[0]]).toEqual([segment])
  })

  it('is one step, or none: a call that is refused leaves nothing of those before it', async () => {
    const doc = emptyDoc(), two = [{ id: 'connector.add', args: { pins: 2 } }, { id: 'connector.add', args: { pins: 2 } }]
    const ok = await executeAll({ doc }, [...two, { id: 'wire.add', args: { from: 'J1.1', to: 'J2.1' } }])
    expect(ok).toMatchObject({ ok: true, value: [{ connector: 'J1' }, { connector: 'J2' }, { wire: 'W1', segment: 'S1' }] })
    const no = await executeAll({ doc }, [...two, { id: 'wire.add', args: { from: 'J1.1', to: 'J2.3' } }])
    expect(no).toMatchObject({ ok: false, code: 'not-found', call: 2 })
    expect(no).not.toHaveProperty('doc')
    expect(doc).toEqual(emptyDoc())
  })
})

describe('what an edit makes', () => {
  const doc = harness(), errors = (d: Doc) => real.report(d).issues.filter(i => i.level === 'error').map(i => `${i.code} at ${i.where}: ${i.message}`)
  it.each<[string, unknown]>([
    ['connector.add', { style: 'cs1' }], ['connector.set', { id: 'J1', style: 'cs1' }], ['connector.rotate', { id: 'J1' }], ['connector.connect', { from: 'J1', to: 'J2', mapping: 'reversed', accept_loss: true }], ['connector.delete', { id: 'J3' }],
    ['items.delete', { ids: ['J3', 'LE1'] }], ['items.duplicate', { ids: ['J1', 'B1', 'J2'] }], ['layout.tidy', {}], ['node.add', {}], ['segment.add', { from: 'J2', to: 'J3', length_mm: 10 }],
    ['segment.set', { id: 'S1', covering: 'braid', bend_radius_mm: 5, status: 'crimped' }], ['segment.fold', { id: 'S1' }], ['splice.add', { at: 'J2', label: 'x' }], ['splice.delete', { id: 'SP1' }],
    ['loose.add', { from: 'J3.2', at: { x: 1, y: 2 } }], ['loose.set', { id: 'LE1', finish: 'tinned', strip_mm: 3 }], ['loose.join', { id: 'LE1', to: 'J2.3' }], ['loose.delete', { id: 'LE1' }],
    ['wire.add', { from: 'J1.2', to: 'J3.2', mm2: 0.5 }], ['wire.detach', { id: 'W1', end: 'to' }], ['wire.pair', { id: 'W1', with: 'W2' }], ['wire.delete', { id: 'W1' }], ['wires.set', { where: { all: true }, mm2: 0.5, color: 'BK' }],
    ['label.add', { where: 'S1' }], ['label.wire_ends', {}], ['mate.set', { from: 'J1', to: 'J3' }], ['pin.declare', { pin: 'J1.1', role: 'supply-out', volts: 5, pull_up: { volts: 5 } }],
    ['style.add', { terminals: [{ part: 'T', awg: [22, 26], od_mm: [0, 1] }] }], ['style.pin_names', { id: 'cs1', pins: ['A', 'B', 'C', 'D'] }], ['style.take', { catalogue: '503764-0201' }],
    ['wire.figures', { id: 'W1', od_mm: 1.2, ohm_per_m: 0.05 }], ['load.add', { supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 1 }], ['part.give', { kind: 'covering', ids: ['S1'], part: 'X' }], ['finished_cable.add', { ends: ['J1', 'J2'], part: 'F', length_mm: 300 }],
  ])('%s leaves no error that was not there', async (id, args) => {
    const r = await did(doc, id, args)
    expect(r.same).toBe(false)
    expect(errors(r.doc).filter(e => !errors(doc).includes(e))).toEqual([])
  })
  it('is told by the command where the engine will find a wire without a way', async () => {
    for (const [id, ids] of [['segment.delete', 'S3'], ['node.delete', 'B1']]) {
      const r = await did(doc, id, { id: ids }), lost = real.report(r.doc).issues.filter(i => i.code === 'no-route').map(i => i.where)
      expect(lost.length).toBeGreaterThan(0)
      expect(r.notes.at(-1)).toBe(`${lost.length > 2 ? `${lost.slice(0, -1).join(', ')} and ${lost.at(-1)}` : lost.join(' and ')} have no run from one end to the other any more.`)
    }
  })
  it('would show one, if an edit made it', () => {
    expect(errors(doc)).toEqual([])
    expect(errors(patchWire(doc, 'W1', { to: 'J2.9' })).length).toBeGreaterThan(0)
  })
})

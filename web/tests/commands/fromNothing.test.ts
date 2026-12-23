// A harness made from nothing, with commands alone, as a program makes one: the answer of each call has the
// ids the next one needs. The engine then says whether it can be built.
import { beforeAll, describe, expect, it } from 'vitest'
import { executeAll } from '../../src/commands'
import { type Doc, emptyDoc } from '../../src/model/types'
import { type TestEngine, startEngine } from '../engine'
import { did } from './help'

describe('a harness from nothing', () => {
  let real: TestEngine
  beforeAll(async () => { real = await startEngine() }, 60_000)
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

// The acceptance test of the command layer (docs/architecture-and-ui-review.md, A2): from nothing, with commands
// alone, a small harness that the engine finds nothing missing in.
import { describe, expect, it } from 'vitest'
import { execute, executeAll } from '../../src/commands'
import type { Context } from '../../src/commands/types'
import { emptyDoc } from '../../src/model/types'
import { commandEngine } from './engine'

describe('a harness made by commands alone', () => {
  it('has two connectors, a run with a length and four wires, and no wire is incomplete', async () => {
    const { engine } = await commandEngine()
    let ctx: Context = { doc: emptyDoc(), engine }
    const done = async (id: string, args: object) => {
      const r = await execute(ctx, id, args) as { ok: boolean; doc?: Context['doc']; value: any; message?: string }
      expect(r, `${id}: ${r.message}`).toMatchObject({ ok: true })
      if (r.doc) ctx = { ...ctx, doc: r.doc }
      return r.value
    }
    const { style } = await done('style.take', { catalogue: 'jst-sh-04' })
    const { connector: a } = await done('connector.add', { style }), { connector: b } = await done('connector.add', { style })
    await done('segment.add', { from: a, to: b, length_mm: 250 })
    const signals = ['3V3', 'SDA', 'SCL', 'GND'], colours = ['RD', 'BU', 'YE', 'BK']
    const wires: string[] = []
    for (const [i, signal] of signals.entries()) wires.push((await done('wire.add', { from: `${a}.${i + 1}`, to: `${b}.${i + 1}`, signal })).wire)
    await done('wires.set', { ids: wires, awg: 28 })
    await done('wire.figures', { id: wires[0], od_mm: 0.7 })                  // the terminal takes insulation of 0.4 to 0.8 mm
    expect((await done('wire.share-figures', { id: wires[0] })).wires).toEqual(wires.slice(1))
    const all = await executeAll(ctx, wires.map((id, i) => ({ id: 'wires.set', args: { ids: [id], color: colours[i] } })))
    expect(all).toMatchObject({ ok: true })
    ctx = { ...ctx, doc: (all as { doc: Context['doc'] }).doc }

    const { report } = await done('report.get', { sections: ['issues', 'cut_list'] })
    expect(report.cut_list).toHaveLength(4)
    for (const row of report.cut_list) expect(row).toMatchObject({ length_mm: expect.any(Number) })
    expect(report.issues.filter((i: { code: string; where: string }) => i.code === 'incomplete-wire' || wires.includes(i.where))).toEqual([])
  }, 60_000)
})

it('the engine does say so of a wire that is incomplete: the test above can fail', async () => {
  const { engine } = await commandEngine(), doc = { ...emptyDoc(), connectors: [{ id: 'X1', pincount: 2 }, { id: 'X2', pincount: 2 }], topology: { nodes: [], segments: [{ id: 'S1', between: ['X1', 'X2'] as [string, string] }] }, wires: [{ id: 'W1', from: 'X1.1', to: 'X2.1' }] }
  const r = await execute({ doc, engine }, 'issues.list', { where: 'W1' }) as any
  expect(r.value.issues.map((i: { code: string }) => i.code)).toContain('incomplete-wire')
}, 60_000)

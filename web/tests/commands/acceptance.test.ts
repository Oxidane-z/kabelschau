// The acceptance test of the command layer (docs/architecture-and-ui-review.md, A2): from nothing, with commands
// alone, a small harness that the engine finds nothing missing in.
import { describe, expect, it } from 'vitest'
import { COMMANDS, execute, executeAll } from '../../src/commands'
import type { Context } from '../../src/commands/types'
import { emptyDoc } from '../../src/model/types'
import { commandEngine } from './engine'

const NEEDS = ['connector.add', 'run.connect', 'wire.add', 'wires.set'], missing = NEEDS.filter(id => !Object.hasOwn(COMMANDS, id))

// WAITING: the commands that edit a design are made beside these (A2a). Until all four are in the table this is
// skipped, and its name says which are missing. Their arguments below are what is expected of them: put them
// right once they are here.
describe.skipIf(missing.length > 0)(`a harness made by commands alone${missing.length ? ` (waits for ${missing.join(', ')})` : ''}`, () => {
  it('has two connectors, a run with a length and four wires, and no wire is incomplete', async () => {
    const { engine } = await commandEngine()
    let ctx: Context = { doc: emptyDoc(), engine }
    const done = async (id: string, args: object) => {
      const r = await execute(ctx, id, args) as { ok: boolean; doc?: Context['doc']; value: any; message?: string }
      expect(r, `${id}: ${r.message}`).toMatchObject({ ok: true })
      if (r.doc) ctx = { ...ctx, doc: r.doc }
      return r.value
    }
    const a = await done('connector.add', { model: 'jst-sh-04' }), b = await done('connector.add', { model: 'jst-sh-04' })
    await done('run.connect', { from: a.id, to: b.id, length_mm: 250 })
    const signals = ['3V3', 'SDA', 'SCL', 'GND'], colours = ['RD', 'BU', 'YE', 'BK']
    const wires: string[] = []
    for (const [i, signal] of signals.entries()) wires.push((await done('wire.add', { from: `${a.id}.${i + 1}`, to: `${b.id}.${i + 1}`, signal })).id)
    await done('wires.set', { ids: wires, awg: 28 })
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

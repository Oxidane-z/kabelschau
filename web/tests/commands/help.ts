// What the tests of the commands share: a small harness, and a call that takes no change of what it was given.
import { expect, it } from 'vitest'
import { type Context, execute } from '../../src/commands'
import { normalize } from '../../src/model/normalize'
import type { Doc, Sel } from '../../src/model/types'

/** Frozen through and through: a command that changed it in place would throw, and answer `failed`. */
export const freeze = <T>(x: T): T => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze) } return x }

/** J1 (4 pins) by B1 to J2 (4) and J3 (2), with a splice and a loose end at B1. */
export const harness = (more: Record<string, unknown> = {}): Doc => freeze(normalize({
  kabelschau: 2, name: 'Loom', styles: [{ id: 'cs1', model: 'Pico', pincount: 4 }],
  connectors: [{ id: 'J1', pincount: 4, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 4, pos: [600, 0], exit: 'left' }, { id: 'J3', pincount: 2, pos: [600, 400], exit: 'left' }],
  topology: { nodes: [{ id: 'B1', pos: [300, 200] }],
    segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 200 }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['B1', 'J3'], length_mm: 150 }] },
  splices: [{ id: 'SP1', at: 'B1' }], loose_ends: [{ id: 'LE1', at: 'B1' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VCC', color: 'RD', awg: 22 }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'GND', mm2: 0.5 },
    { id: 'W3', from: 'J1.3', to: 'J3.1' }, { id: 'W4', from: 'J1.4', to: 'LE1' }, { id: 'W5', from: 'SP1', to: 'J3.2', signal: 'GND' }],
  labels: [{ id: 'L1', text: '{wire}', where: 'W1.from' }, { id: 'L2', text: 'here', where: 'S2' }],
  ...more,
}))

export interface Done { doc: Doc; value: any; select?: Sel; notes: string[]; /** the design is as it was */ same: boolean }
/** The answer of a call that is to be done; one that is refused fails the test, and says why. */
export async function did(doc: Doc, id: string, args: unknown, more: Partial<Context> = {}): Promise<Done> {
  const r = await execute({ doc: freeze(doc), ...more }, id, args)
  if (!r.ok) throw new Error(`${id} was refused with ${r.code}: ${r.message}`)
  return { doc: r.doc ?? doc, value: r.value, ...('select' in r && { select: r.select }), notes: r.notes ?? [], same: !r.doc }
}
/** A test for each way a command refuses: what is wrong, the arguments, the code, and where. */
export function refuses(id: string, doc: Doc | (() => Doc), rows: [what: string, args: unknown, code: string, where?: string][], more: () => Partial<Context> = () => ({})) {
  it.each(rows)(`${id} refuses %s`, async (_what, args, code, where) => {
    const r = await execute({ doc: freeze(typeof doc === 'function' ? doc() : doc), ...more() }, id, args)
    expect(r).toMatchObject({ ok: false, code, ...(where !== undefined && { where }) })
    expect(r).not.toHaveProperty('doc')
    if (!r.ok) expect(r.message).toMatch(/^\S.*[.!…]$/s)
  })
}
export const wireOf = (doc: Doc, id: string) => doc.wires.find(w => w.id === id)!

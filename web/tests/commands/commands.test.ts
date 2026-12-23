// The commands called without the interface, as a program calls them.
import { describe, expect, it } from 'vitest'
import * as entrance from '../../src/commands'
import { COMMANDS, type Context, type Table, catalogue, execute, executeAll } from '../../src/commands'
import { entrance as entranceTo } from '../../src/commands/run'
import { addConnector, addSegment, addWire, rotate } from '../../src/model/edit'
import { type Doc, emptyDoc } from '../../src/model/types'

const freeze = <T>(x: T): T => { if (x && typeof x === 'object' && !Object.isFrozen(x)) { Object.freeze(x); Object.values(x).forEach(freeze) } return x }
/** Two connectors, a run and a wire between them; a command that changed it in place would throw. */
const doc: Doc = freeze((() => {
  let [d] = addConnector(emptyDoc(), [0, 0], { pincount: 2 });
  [d] = addConnector(d, [400, 0], { pincount: 2 });
  [d] = addSegment(d, 'J1', 'J2');
  [d] = addWire(d, 'J1.1', 'J2.1')
  return { ...d, wires: d.wires.map(w => ({ ...w, signal: 'VCC', mm2: 0.5 })) }
})())
const w1 = doc.wires[0].id
const ctx: Context = { doc }
const made = (r: Awaited<ReturnType<typeof execute>>) => { if (!r.ok) throw new Error(`${r.code}: ${r.message}`); return r.doc! }

describe('the catalogue', () => {
  it('lists every command by its id, with arguments a program can read', () => {
    expect(catalogue().map(c => c.id)).toEqual(Object.keys(COMMANDS))
    for (const [id, c] of Object.entries(COMMANDS)) expect(c.id).toBe(id)
    const list = catalogue()
    expect(JSON.parse(JSON.stringify(list))).toEqual(list)
    for (const c of list) for (const a of Object.values(c.args.properties)) expect(a.description, c.id).toBeTruthy()
  })
  it('is a copy: changing it changes no command', async () => {
    (catalogue().find(c => c.id === 'wire.set')!.args as { additionalProperties: unknown }).additionalProperties = true
    expect(await execute(ctx, 'wire.set', { id: w1, colour: 'RD' })).toMatchObject({ ok: false, code: 'bad-arguments' })
  })
  it('is all there is to call, with the two ways to call it', () => {
    expect(Object.keys(entrance).sort()).toEqual(['COMMANDS', 'catalogue', 'execute', 'executeAll'])
  })
})

describe('wire.set', () => {
  it('changes what is given and leaves the rest', async () => {
    const d = made(await execute(ctx, 'wire.set', { id: w1, color: 'RD', via: ['B1', 'S2'] }))
    expect(d.wires[0]).toEqual({ ...doc.wires[0], color: 'RD', via: ['B1', 'S2'] })
    expect(doc.wires[0].color).not.toBe('RD')
    expect(d.connectors).toBe(doc.connectors)
  })
  it('takes a value away with null, an empty text or an empty list', async () => {
    const d = made(await execute({ doc: made(await execute(ctx, 'wire.set', { id: w1, via: ['B1'] })) }, 'wire.set', { id: w1, signal: '', mm2: null, via: [] }))
    for (const key of ['signal', 'mm2', 'via']) expect(d.wires[0]).not.toHaveProperty(key)
  })
  it.each([
    ['a wire that is not there', { id: 'W99', signal: 'A' }, 'not-found', 'W99'],
    ['no wire', { signal: 'A' }, 'bad-arguments', 'id'],
    ['nothing to change', { id: w1 }, 'bad-arguments', undefined],
    ['an argument it does not have', { id: w1, colour: 'RD' }, 'bad-arguments', 'colour'],
    ['a text for a number', { id: w1, awg: '22' }, 'bad-arguments', 'awg'],
    ['a value that is not given, which JSON does not have', { id: w1, awg: undefined }, 'bad-arguments', 'awg'],
    ['no number', { id: w1, awg: NaN }, 'bad-arguments', 'awg'],
    ['one wrong entry of a list', { id: w1, via: ['B1', 2] }, 'bad-arguments', 'via[1]'],
    ['what is no JSON', { id: w1, signal: () => 'A' }, 'bad-arguments', undefined],
    ['no arguments', undefined, 'bad-arguments', 'id'],
    ['a list', [w1], 'bad-arguments', undefined],
  ])('refuses %s', async (_, args, code, where) => {
    const r = await execute(ctx, 'wire.set', args)
    expect(r).toMatchObject({ ok: false, code })
    if (!r.ok) { expect(r.where).toBe(where); expect(r.message).toBeTruthy() }
  })
  it('keeps no hold of the arguments: changing them later changes no design', async () => {
    const via = ['B1'], d = made(await execute(ctx, 'wire.set', { id: w1, via }))
    via.push('B2')
    expect(d.wires[0].via).toEqual(['B1'])
  })
})

describe('connector.rotate', () => {
  it('turns it as the edit does, and back again', async () => {
    const d = made(await execute(ctx, 'connector.rotate', { id: 'J1' }))
    expect(d).toEqual(rotate(doc, 'J1'))
    expect(made(await execute({ doc: d }, 'connector.rotate', { id: 'J1', back: true })).connectors[0].exit).toBe(rotate(rotate(doc, 'J1'), 'J1', true).connectors[0].exit)
  })
  it('refuses a connector that is not there', async () => {
    expect(await execute(ctx, 'connector.rotate', { id: w1 })).toMatchObject({ ok: false, code: 'not-found', where: w1 })
  })
})

describe('any call', () => {
  it('of no command says so, whatever the name', async () => {
    for (const id of ['wire.paint', 'toString', '__proto__', undefined as unknown as string]) expect(await execute(ctx, id, {})).toMatchObject({ ok: false, code: 'unknown-command' })
  })
  it('changes no released revision', async () => {
    expect(await execute({ doc, released: 'B' }, 'connector.rotate', { id: 'J1' })).toMatchObject({ ok: false, code: 'released', message: expect.stringContaining('Revision B') })
    expect(await executeAll({ doc, released: 'B' }, [{ id: 'connector.rotate', args: { id: 'J1' } }])).toMatchObject({ ok: false, code: 'released' })
  })
})

describe('several calls in one', () => {
  it('are each done on what the one before made', async () => {
    const r = await executeAll(ctx, [{ id: 'connector.rotate', args: { id: 'J1' } }, { id: 'connector.rotate', args: { id: 'J1' } }, { id: 'wire.set', args: { id: w1, signal: 'GND' } }])
    expect(made(r).connectors[0]).toEqual(rotate(rotate(doc, 'J1'), 'J1').connectors[0])
    expect(made(r).wires[0].signal).toBe('GND')
    expect(r).toMatchObject({ value: [null, null, null] })
  })
  it('are none of them done if one cannot be, and it says which', async () => {
    const r = await executeAll(ctx, [{ id: 'connector.rotate', args: { id: 'J1' } }, { id: 'wire.set', args: { id: 'W99', signal: 'A' } }])
    expect(r).toMatchObject({ ok: false, code: 'not-found', where: 'W99', call: 1, message: expect.stringMatching(/^calls\[1\] \(wire\.set\): /) })               // the number of `call`
    expect(r).not.toHaveProperty('doc')
    expect(await executeAll(ctx, 'wire.set' as never)).toMatchObject({ ok: false, code: 'bad-arguments' })
    expect(await executeAll(ctx, [null] as never)).toMatchObject({ ok: false, code: 'unknown-command', call: 0 })
  })
})

describe('the other kinds', () => {
  const seen: string[] = []
  const args = { type: 'object', properties: {}, additionalProperties: false } as const
  const table: Table = {
    'x.ask': { id: 'x.ask', title: 'Ask', kind: 'engine', args, run: async ({ engine }) => ({ ok: true, value: await engine!.task('report', {}) }) },
    'x.change': { id: 'x.change', title: 'Change', kind: 'engine', args, run: async ({ doc }) => ({ ok: true, doc: { ...doc, name: 'late' }, notes: ['done'] }) },
    'x.break': { id: 'x.break', title: 'Break', kind: 'engine', args, run: async () => { throw new Error('KeyError: x') } },
    'x.look': { id: 'x.look', title: 'Look', kind: 'view', args, run: () => { seen.push('look'); return { ok: true } } },
    'x.late': { id: 'x.late', title: 'Late', kind: 'edit', args, run: async ({ doc }) => ({ ok: true, doc }) },
  }
  const x = entranceTo(table), engine = { task: async () => 'answer' as never }
  it('want an engine or a screen, and say so where there is none', async () => {
    expect(await x.execute(ctx, 'x.ask', {})).toMatchObject({ ok: false, code: 'no-engine' })
    expect(await x.execute({ doc, engine }, 'x.ask', {})).toEqual({ ok: true, value: 'answer' })
    expect(await x.execute(ctx, 'x.look', {})).toMatchObject({ ok: false, code: 'no-view' })
  })
  it('answer a failure, and change no released revision either', async () => {
    expect(await x.execute({ doc, engine }, 'x.break', {})).toMatchObject({ ok: false, code: 'failed', message: 'KeyError: x' })
    expect(await x.execute({ doc, engine, released: 'B' }, 'x.change', {})).toMatchObject({ ok: false, code: 'released' })
    expect(await x.execute(ctx, 'x.late', {})).toMatchObject({ ok: false, code: 'failed' })
  })
  it('are done with others only if they can be left undone', async () => {
    expect(await x.executeAll({ doc, engine }, [{ id: 'x.change', args: {} }, { id: 'x.ask', args: {} }])).toMatchObject({ ok: true, doc: { name: 'late' }, value: [null, 'answer'], notes: ['done'] })
    expect(await x.executeAll({ doc, engine, view: { reveal: () => {} } }, [{ id: 'x.change', args: {} }, { id: 'x.look', args: {} }])).toMatchObject({ ok: false, code: 'not-in-batch', call: 1 })
    expect(seen).toEqual([])
  })
})

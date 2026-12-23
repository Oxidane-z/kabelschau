// Only what is in the design is selected or lit: what a program, a person or a step back takes away is let go of.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { type Page, openEditor } from './page'

const doc = normalize({ kabelschau: 4, name: 'All kinds', connectors: [{ id: 'J1', pincount: 3, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 3, pos: [600, 0], exit: 'left' }, { id: 'J3', pincount: 2, pos: [0, 400] }, { id: 'J4', pincount: 2, pos: [600, 400] }],
  topology: { nodes: [{ id: 'B1', pos: [300, 0] }, { id: 'B2', pos: [300, 300] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 100 }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['B1', 'B2'], length_mm: 50 }] },
  splices: [{ id: 'SP1', at: 'B1' }], loose_ends: [{ id: 'LE1', at: 'B2' }], mates: [{ from: 'J3', to: 'J4', pins: { 1: 1, 2: 2 } }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }, { id: 'W3', from: 'J1.3', to: 'SP1' }, { id: 'W4', from: 'SP1', to: 'LE1' }] } as Partial<Doc>)

let p: Page
const call = async (id: string, args: object = {}) => { const r = await (window as any).kabelschau.execute(id, args); if (!r.ok) throw new Error(`${id}: ${r.message}`); return r.value }
const now = () => call('view.get').then(({ selected, lit }) => [selected, lit && { wires: lit.wires, mates: lit.mates }])
const undo = () => p.button('Undo')
beforeAll(async () => { p = await openEditor([doc]); await p.checked() }, 90_000)
beforeEach(async () => { while (!undo().hasAttribute('disabled')) p.click(undo()); for (let i = 0; i < 3; i++) p.key('Escape') })

describe('what is taken away', () => {
  it('is neither selected nor lit any more: the wire that is left of two is', async () => {
    await call('view.reveal', { target: { wires: ['W1', 'W2'] } })
    await call('view.reveal', { target: { kind: 'wire', id: 'W1' } })
    expect(await now()).toEqual([{ kind: 'wire', id: 'W1' }, { wires: ['W1', 'W2'], mates: undefined }])
    await call('wire.delete', { id: 'W1' })
    expect(await now()).toEqual([null, { wires: ['W2'], mates: undefined }])
    expect(p.root.querySelector('.lit-note, .focus-note, .stage')!.textContent).toContain('1 wire')
    expect(p.root.querySelector('.inspector h3').textContent).not.toContain('W1')
    await call('wire.delete', { id: 'W2' })
    expect(await now()).toEqual([null, null])
  })
  it.each<[string, { kind: string; id: string }, string, object]>([
    ['a connector', { kind: 'connector', id: 'J3' }, 'connector.delete', { id: 'J3' }], ['a branch node', { kind: 'node', id: 'B2' }, 'node.delete', { id: 'B2' }],
    ['a run', { kind: 'segment', id: 'S3' }, 'segment.delete', { id: 'S3' }], ['a splice', { kind: 'splice', id: 'SP1' }, 'splice.delete', { id: 'SP1' }],
    ['a loose end', { kind: 'loose', id: 'LE1' }, 'loose.delete', { id: 'LE1' }], ['a pin of a connector', { kind: 'pin', id: 'J3.1' }, 'connector.delete', { id: 'J3' }],
    ['a pin that its connector lost', { kind: 'pin', id: 'J4.2' }, 'mate.delete', { from: 'J3', to: 'J4' }],
  ])('%s', async (_, item, id, args) => {
    await call('view.reveal', { target: item })
    expect((await now())[0]).toEqual(item)
    await call(id, args)
    if (item.id === 'J4.2') await call('connector.set', { id: 'J4', pins: 1 })
    expect((await now())[0]).toBeNull()
  })
  it('by a step back, too', async () => {
    const { connector } = await call('connector.add', { pins: 2 })
    await call('view.reveal', { target: { kind: 'connector', id: connector } })
    p.click(undo())
    expect((await now())[0]).toBeNull()
  })
  it('and a mate that is lit goes out with it', async () => {
    await call('view.reveal', { target: { wires: ['W1'], mates: ['J3.1=J4.1'] } })
    await call('mate.delete', { from: 'J3', to: 'J4' })
    expect((await now())[1]).toEqual({ wires: ['W1'], mates: [] })
  })
  it('but what is refused leaves it as it is', async () => {
    await call('view.reveal', { target: { kind: 'wire', id: 'W1' } })
    expect((await (window as any).kabelschau.execute('wire.delete', { id: 'W9' })).ok).toBe(false)
    expect((await now())[0]).toEqual({ kind: 'wire', id: 'W1' })
  })
})

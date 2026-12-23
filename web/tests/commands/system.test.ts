// Where the System view draws its boxes, as a command: what the drag of a box gives, and a program can.
import { describe, expect, it } from 'vitest'
import { check } from '../../src/commands/check'
import { TABLE } from '../../src/commands/table'
import { type Doc, normalize } from '../../src/doc'
import { did, refuses } from './help'

const doc = (more: Partial<Doc> = {}): Doc => normalize({
  kabelschau: 3, name: 'x', styles: [], splices: [], wires: [], topology: { nodes: [], segments: [] },
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'X9', pincount: 2, pos: [300, 0] }],
  devices: [{ id: 'fc', name: 'Flight computer', interfaces: [{ id: 'fc-J1', ref: 'J1', pins: [{ pin: '1' }, { pin: '2' }] }] }],
  bindings: [{ interface: 'fc-J1', connector: 'J1', pins: { 1: 1, 2: 2 } }], ...more,
})

describe('system.place', () => {
  it('puts boxes where they are said to be, on whole units, and changes nothing else', async () => {
    const d = doc(), r = await did(d, 'system.place', { boards: { fc: { x: 10.4, y: 20.6 } }, connectors: { X9: { x: 300, y: -5 } } })
    expect(r.doc.system_view).toEqual({ devices: { fc: [10, 21] }, connectors: { X9: [300, -5] } })
    const { system_view: _, ...rest } = r.doc, { system_view: __, ...was } = d
    expect(rest).toEqual(was)
  })
  it('leaves the others where they were put, and forgets those that are gone', async () => {
    const d = doc({ system_view: { devices: { fc: [1, 2], old: [3, 4] }, connectors: { gone: [5, 6] } } })
    expect((await did(d, 'system.place', { connectors: { X9: { x: 7, y: 8 } } })).doc.system_view).toEqual({ devices: { fc: [1, 2] }, connectors: { X9: [7, 8] } })
  })
  it('says that a connector on a board has no box of its own', async () => {
    const r = await did(doc(), 'system.place', { boards: { fc: { x: 0, y: 0 } }, connectors: { J1: { x: 1, y: 1 } } })
    expect(r.doc.system_view).toEqual({ devices: { fc: [0, 0] } })
    expect(r.notes).toHaveLength(1)
    expect(r.notes[0]).toMatch(/^J1 has no box of its own/)
  })
  refuses('system.place', doc, [
    ['a board that is not there', { boards: { nav: { x: 0, y: 0 } } }, 'not-found', 'nav'],
    ['a connector that is not there', { connectors: { J7: { x: 0, y: 0 } } }, 'not-found', 'J7'],
    ['a call with nothing to place', {}, 'bad-arguments'],
    ['half a place', { boards: { fc: { x: 1 } } }, 'bad-arguments'],
  ])
  it('takes a whole place', () => expect(check(TABLE['system.place'].args, { boards: { fc: { x: 1, y: 2 } } })).toBeNull())
})

// Which table is open under the canvas and how high, as it is kept for the next time.
import { beforeEach, describe, expect, it } from 'vitest'
import { DOCK_TABLES, DOCK_TABS, tabOf } from '../../src/commands/view'
import { dockOf, readDock } from '../../src/session/dockState'

const KEY = 'kabelschau.dock'
let kept: Map<string, string>
const box = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v) } }
beforeEach(() => { kept = new Map(); Object.assign(globalThis, { window: globalThis, innerWidth: 1440, innerHeight: 900 }) })

describe('what was kept', () => {
  it.each([null, '', '{', '7', 'null', '[]', '{"table":"toString"}', '{"table":4,"height":"high","last":3}', '{"height":-5}', '{"height":null}'])('%s is as nothing kept', was =>
    expect(readDock(was)).toEqual({ open: false, table: 'problems', last: {} }))
  it.each([['issues', 'problems'], ['cut', 'cut-list'], ['ends', 'ends'], ['labels', 'labels'], ['nets', 'nets'], ['bom', 'parts-list'], ['calc', 'calculations'], ['build', 'build'], ['mfg', 'tests']])(
    'the old tab %s is now %s', (was, is) => expect(readDock(JSON.stringify({ table: was }))).toEqual({ open: false, table: is, last: {} }))
  it('a tab opens what was last looked at in it', () => expect(readDock('{"table":"wires","last":{"wires":"mfg","x":"nets"}}').table).toBe('nets'))
  it('comes back as it was left, and closed, as the editor always starts', () => {
    const dock = dockOf(box)
    dock.set({ table: 'labels', height: 400 }); dock.set({ table: 'calculations' })
    expect(dock.now().open).toBe(true)
    expect(dockOf(box).now()).toEqual({ open: false, table: 'calculations', height: 400, last: { wires: 'labels' } })
  })
})

describe('the dock', () => {
  it('has a place for every table, and says when it changed', () => {
    const dock = dockOf(box), told: string[] = []
    const stop = dock.listen(() => { told.push(dock.now().table) })
    for (const table of DOCK_TABLES) dock.set({ table })
    stop(); dock.set({ table: 'problems' })
    expect(told).toEqual(DOCK_TABLES)
    expect(new Set(DOCK_TABLES.map(tabOf))).toEqual(new Set(DOCK_TABS))
  })
  it('closed and opened again it is on the same table', () => {
    const dock = dockOf(box)
    dock.set({ table: 'nets' }); dock.show(false)
    expect(dock.now()).toMatchObject({ open: false, table: 'nets' })
    dock.show(true)
    expect(dock.now()).toMatchObject({ open: true, table: 'nets' })
    dock.set({ table: 'problems' }); dock.set({ table: 'wires' })
    expect(dock.now().table).toBe('nets')
  })
  it('a low window makes it lower for as long as it is low', () => {
    const dock = dockOf(box)
    dock.set({ height: 500 })
    Object.assign(globalThis, { innerHeight: 600 })
    expect(dock.height()).toBe(600 - 54 - 240)
    Object.assign(globalThis, { innerHeight: 900 })
    expect(dock.height()).toBe(500)
  })
  it('goes on where nothing can be kept', () => {
    const dock = dockOf({ getItem: () => null, setItem: () => { throw new Error('full') } })
    dock.set({ table: 'ends' })
    expect(dock.now()).toMatchObject({ open: true, table: 'ends' })
    expect(kept.has(KEY)).toBe(false)
  })
})

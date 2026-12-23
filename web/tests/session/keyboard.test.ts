// What each key does, on the page: written against the editor before its keys became a table (session/keys.ts).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { normalize } from '../../src/doc'
import { type FakeElement, fire } from '../dom'
import { type Page, openEditor } from './page'

const design = () => normalize({ kabelschau: 3, name: 'Keys',
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [500, 0] }, { id: 'J3', pincount: 2, pos: [0, 900] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }] }, wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }] })

let p: Page
beforeAll(async () => { p = await openEditor([design()], { flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 60_000)
const has = (sel: string) => !!p.root.querySelector(sel)
const view = () => p.root.querySelector('svg.canvas > g, svg.canvas g').getAttribute('transform') as string
const zoom = () => p.root.querySelector('.zoom .pct').textContent as string
const picked = () => p.root.querySelectorAll('g.conn.selected').map(c => c.getAttribute('data-node'))
const places = () => Object.fromEntries(p.stored().connectors.map(c => [c.id, c.pos]))
const ctrl = { ctrlKey: true }, shift = { shiftKey: true }
const pick = (id: string, more = {}) => p.act(() => { const e = p.root.querySelector(`g.conn[data-node="${id}"]`); fire(e, 'pointerdown', more); fire(e, 'pointerup', more) })

/** The page as it is before each: nothing picked, everything in view, the design as it was. */
beforeEach(() => {
  for (const k of ['Escape', 'Escape', 'v']) p.key(k)
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', ctrl)
  p.key('f')
  expect([picked(), places(), has('.parts'), has('.helpcard'), has('.right')]).toEqual([[], { J1: [0, 0], J2: [500, 0], J3: [0, 900] }, false, false, true])
})

describe('a key', () => {
  it('opens and closes what stands beside the canvas', () => {
    for (const [k, sel] of [['i', '.right'], ['c', '.parts'], ['l', '.harnesses']]) {
      const was = has(sel)
      expect([p.key(k).defaultPrevented, has(sel)]).toEqual([false, !was])
      p.key(k)
      expect(has(sel)).toBe(was)
    }
    p.key('c'); p.key('l')
    expect([has('.parts:not(.harnesses)') && !has('.harnesses'), has('.harnesses')]).toEqual([false, true])          // one place for the two
    p.key('l')
    const tables = () => p.button('Pin tables').getAttribute('aria-pressed')
    p.key('t'); expect(tables()).toBe('true')
    p.key('t'); expect(tables()).toBe('false')
  })
  it('opens the parts with the cursor in their search', async () => {
    let marked = 0
    expect(p.key('/').defaultPrevented).toBe(true)
    p.root.querySelector('.parts .search input').select = () => { marked++ }
    await p.until(() => marked)
    p.key('/')
    expect([has('.parts'), marked]).toEqual([true, 2])                      // it does not close them
    p.key('c')
  })
  it('opens the help, and does not close it', () => {
    p.key('?', shift); expect(has('.helpcard')).toBe(true)
    p.key('?', shift); expect(has('.helpcard')).toBe(true)
    p.key('Escape'); expect(has('.helpcard')).toBe(false)
  })
  it('chooses the tool, and Space holds the hand while it is down', () => {
    p.key('h'); expect(has('.tool-hand')).toBe(true)
    p.key('v'); expect(has('.tool-hand')).toBe(false)
    expect(p.key(' ').defaultPrevented).toBe(true)
    expect(has('.tool-hand')).toBe(true)
    p.act(() => { fire(window, 'keyup', { key: ' ' }) }); expect(has('.tool-hand')).toBe(false)
    p.key(' '); p.act(() => { fire(window, 'blur') }); expect(has('.tool-hand')).toBe(false)
  })
  it('zooms, and shows everything or the group of what is selected', () => {
    const all = view(), k = zoom()
    expect(p.key('0', ctrl).defaultPrevented).toBe(true); expect(zoom()).toBe('100%')
    expect(p.key('=', ctrl).defaultPrevented).toBe(true); expect(zoom()).toBe('125%')
    expect(p.key('+', { ...ctrl, ...shift }).defaultPrevented).toBe(true); expect(zoom()).toBe('156%')
    expect(p.key('-', ctrl).defaultPrevented).toBe(true); expect(zoom()).toBe('125%')
    p.key('f'); expect([view(), zoom()]).toEqual([all, k])
    pick('J1'); p.key('F', shift); expect(view()).not.toBe(all)
    p.key('f'); p.key('Escape'); p.key('F', shift)
    expect([view(), p.root.querySelector('.toast').textContent]).toEqual([all, 'Select a connector or wire to focus its group.'])
  })
  it('selects everything, moves it and deletes it, each one step', () => {
    expect(p.key('a', ctrl).defaultPrevented).toBe(true)
    expect(picked()).toEqual(['J1', 'J2', 'J3'])
    expect(p.key('ArrowRight').defaultPrevented).toBe(true); expect(places().J2).toEqual([501, 0])
    p.key('ArrowUp', shift); expect(places().J2).toEqual([501, -10])
    p.key('ArrowLeft', shift); p.key('ArrowDown'); expect(places().J2).toEqual([491, -9])
    p.key('Delete'); expect([p.stored().connectors.length, picked()]).toEqual([0, []])
    for (let i = 0; i < 5; i++) expect(p.key('z', ctrl).defaultPrevented).toBe(true)
    expect(places().J2).toEqual([500, 0])
    p.key('z', { ...ctrl, ...shift }); expect(places().J2).toEqual([501, 0])
    p.key('y', ctrl); expect(places().J2).toEqual([501, -10])
  })
  it('duplicates, or copies and pastes, what is selected', () => {
    pick('J1'); expect(p.key('d', ctrl).defaultPrevented).toBe(true)
    expect([p.stored().connectors.length, picked()]).toEqual([4, ['J4']])
    pick('J2'); p.key('c', ctrl); expect(p.root.querySelector('.toast').textContent).toBe('Copied 1 item.')
    p.key('Escape'); p.key('v', ctrl); expect([p.stored().connectors.length, picked()]).toEqual([5, ['J5']])
  })
  it('turns a connector, and does nothing to anything else', () => {
    const before = p.stored(), exit = () => p.stored().connectors[0].exit
    pick('J1'); p.key('r'); expect([before.connectors[0].exit, exit()]).toEqual(['right', 'down'])
    p.key('R', shift); expect(exit()).toBe('right')
    p.key('Escape'); p.key('r'); p.key('ArrowLeft'); p.key('Delete')
    expect(p.stored()).toEqual(before)
  })
  it('of the browser is left to it', () => {
    for (const [k, more] of [['r', ctrl], ['f', ctrl], ['l', ctrl], ['ArrowLeft', {}], ['q', {}], ['Tab', {}], ['Enter', {}]] as [string, object][]) expect([k, p.key(k, more).defaultPrevented]).toEqual([k, false])
    expect([picked(), has('.harnesses')]).toEqual([[], false])
  })
  it('typed in a field is text, but for saving and opening', () => {
    const name = p.root.querySelector('input.docname') as FakeElement
    for (const k of ['c', 'i', '?', 'Delete', 't']) expect(p.key(k, { target: name }).defaultPrevented).toBe(false)
    expect([has('.parts'), has('.right'), has('.helpcard')]).toEqual([false, true, false])
    expect(p.key('z', { target: name, ...ctrl }).defaultPrevented).toBe(false)
    let opened = 0
    p.root.querySelectorAll('input').find(i => i.type === 'file')!.click = () => { opened++ }
    expect([p.key('o', { target: name, ...ctrl }).defaultPrevented, opened]).toEqual([true, 1])
  })
  it('of the canvas does nothing in the System view, where the zoom is its own', () => {
    pick('J1')
    p.click(p.button('System'))
    const before = p.stored(), all = zoom()
    for (const [k, more] of [['a', ctrl], ['Delete'], ['r'], ['i'], ['c'], ['l'], ['t'], ['ArrowLeft'], [' '], ['h'], ['/'], ['d', ctrl]] as [string, object?][]) p.key(k, more)
    expect([p.stored(), has('.harnesses'), has('.parts:not(.harnesses)'), has('.canvas.tool-hand')]).toEqual([before, false, false, false])
    expect(p.key('0', ctrl).defaultPrevented).toBe(true); expect(zoom()).toBe('100%')
    p.key('f'); expect(zoom()).toBe(all)
    p.click(p.button('Harness'))
  })
  it('does nothing to the design in True length, and Escape ends it', () => {
    pick('J1')
    p.click(p.button('True length'))
    p.key('ArrowLeft')
    p.key('Escape')
    expect([p.button('True length').getAttribute('aria-pressed'), places().J1, picked()]).toEqual(['false', [0, 0], ['J1']])
    p.click(p.button('True length')); p.key('v')
    expect(p.button('True length').getAttribute('aria-pressed')).toBe('false')
  })
})

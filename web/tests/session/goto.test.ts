// Going to something, on the page: a problem, a row of the tables, a net, what is lit in the System view. It is
// selected, the inspector is open on it, and it is on the screen and large enough to read, whatever was there before.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import type { RevealTarget } from '../../src/commands/types'
import { type Box, READABLE, placeOn } from '../../src/session/view'
import { load } from '../../src/yamlRead'
import { type FakeElement, fire } from '../dom'
import { type Page, fixture, openEditor } from './page'

const move = normalize(load(fixture('examples/move-iiia/harness.yaml')) as Partial<Doc>)
/** Two ends far apart: fitted together, neither can be read. */
const far = normalize({ kabelschau: 3, name: 'Far', connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [9000, 0] }, { id: 'J3', pincount: 2, pos: [0, 5000] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'CAN_H', color: 'RD', awg: 24 }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'CAN_L', color: 'GN', awg: 24 }] } as Partial<Doc>)

let p: Page
const size = [1440, 900] as const
beforeAll(async () => { p = await openEditor([far, move], { size, flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 90_000)
const has = (sel: string) => !!p.root.querySelector(sel)
const view = () => { const [tx, ty, k] = /translate\((\S+),(\S+)\) scale\((\S+)\)/.exec(p.root.querySelector('svg.canvas > g, svg.canvas g').getAttribute('transform'))!.slice(1).map(Number); return { tx, ty, k } }
/** Whether something is where it can be seen: on the stage, not under the open tables, and readable. */
const seen = (target: NonNullable<RevealTarget>, doc: Doc) => {
  const { tx, ty, k } = view(), s = p.root.querySelector('.stage').getBoundingClientRect(), dock = p.root.querySelector('.bottom').getBoundingClientRect()
  const on = ([l, t, r, b]: Box) => l * k + tx >= 0 && r * k + tx <= s.width && t * k + ty >= 0 && b * k + ty <= Math.min(s.height, dock.top - s.top)
  return { inView: placeOn(doc, target)!.marks.some(on), readable: k >= READABLE }
}
const SEEN = { inView: true, readable: true }
const row = (text: string) => p.root.querySelectorAll('.bottom-body tr, .bottom-body li').find(r => r.textContent.includes(text) && r.listeners !== undefined)!
/** The first cell of the row of a wire: that one goes to it, as the others are typed in. */
const handle = (text: string) => row(text).querySelector('td')
const press = (within: string, name: string) => { if (!p.root.querySelectorAll(`${within} button.on`).some(b => b.textContent.startsWith(name))) p.click(p.button(name, p.root.querySelector(within))) }
/** Opens a table: its tab, and in it the view of that name. */
const tab = (name: string) => { press('.bottom nav', name === 'Problems' ? name : 'Wires'); if (name !== 'Problems') press('.dock-views', name) }
const inspector = (open: boolean) => { if (has('.right') !== open) p.key('i') }
const harness = async (n: number) => { p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[n]); p.click(p.button('Harnesses')); await p.checked() }
const everything = () => p.key('f')
const J2 = { kind: 'connector', id: 'J2' } as const, W1 = { kind: 'wire', id: 'W1' } as const

describe('from a row of the tables', () => {
  beforeEach(() => { p.key('Escape'); p.key('Escape'); inspector(true); everything() })

  it('opens the inspector on it, if it is closed', () => {
    inspector(false)
    tab('Cut list'); p.click(handle('CAN_L'))
    expect([has('.right'), p.root.querySelector('.inspector').textContent.includes('W2')]).toEqual([true, true])
    expect(seen({ kind: 'wire', id: 'W2' }, far)).toEqual(SEEN)
  })
  it('comes closer, if it is too small to read', () => {
    expect(seen(W1, far)).toEqual({ inView: true, readable: false })         // the control: everything in view, a few pixels each
    tab('Cut list'); p.click(handle('CAN_H'))
    expect(seen(W1, far)).toEqual(SEEN)
  })
  it('brings it in, if it is out of view, and keeps the zoom', () => {
    p.key('0', { ctrlKey: true })
    expect(seen(W1, far)).toEqual({ inView: false, readable: true })
    tab('Nets'); p.click(row('CAN_H'))
    expect([seen({ kind: 'pin', id: 'J1.1' }, far), view().k]).toEqual([SEEN, 1])
  })
  it('brings it back from below the edge of the canvas, where the tables begin', () => {
    tab('Nets'); p.click(row('CAN_H'))
    const { tx, ty, k } = view(), svg = p.root.querySelector('svg.canvas')
    // the person moves it down, out of the canvas
    for (const [does, clientY] of [['down', 0], ['move', 330], ['up', 330]] as const) p.act(() => { fire(svg, `pointer${does}`, { button: 1, buttons: 4, clientX: 0, clientY }) })
    expect(view()).toEqual({ tx, ty: ty + 330, k })
    expect(seen({ kind: 'pin', id: 'J1.1' }, far).inView).toBe(false)
    p.click(row('CAN_L')); p.click(row('CAN_H'))
    expect(seen({ kind: 'pin', id: 'J1.1' }, far)).toEqual(SEEN)
  })
  it('leaves the view as it is, if it can be seen: again, or its neighbour', () => {
    tab('Nets'); p.click(row('CAN_H'))
    const there = view()
    p.click(row('CAN_L')); p.click(row('CAN_H'))
    expect(view()).toEqual(there)
  })
  it('stays there when the stage changes its size, until the person moves away', () => {
    tab('Cut list'); p.click(handle('CAN_H'))
    inspector(false); expect(seen(W1, far)).toEqual(SEEN)
    p.resize([1100, 700]); expect(seen(W1, far)).toEqual(SEEN)
    p.resize(size); inspector(true); expect(seen(W1, far)).toEqual(SEEN)
    p.key('-', { ctrlKey: true })
    p.resize([1300, 800])
    expect(view().k).toBeLessThan(READABLE)                                 // everything again, as before
    p.resize(size)
  })
  it('everything in view stays everything, as the inspector opens', () => {
    p.click(p.root.querySelector('.bottom nav button.on'))
    inspector(false); everything()
    const wide = view()
    inspector(true)
    expect(view().k).toBeLessThan(wide.k)
  })
  it('on a narrow page puts away the parts, which have the place of the inspector', () => {
    p.resize([900, 700])
    p.click(p.button('Parts'))
    expect([has('.parts'), has('.right')]).toEqual([true, false])
    tab('Cut list'); p.click(handle('CAN_H'))
    expect([has('.parts'), has('.right'), seen(W1, far)]).toEqual([false, true, SEEN])
    p.resize(size)
    expect([has('.parts'), has('.right')]).toEqual([true, true])            // there is room for both again
    p.click(p.button('Parts'))
  })
  it('in True length shows it there, and also in the view it comes back to', () => {
    p.click(p.button('True length'))
    tab('Cut list'); p.click(handle('CAN_H'))
    expect([has('.scale-note'), view().k >= READABLE]).toEqual([true, true])
    p.key('Escape')
    expect([has('.scale-note'), seen(W1, far)]).toEqual([false, SEEN])
  })
})

describe('from the System view', () => {
  beforeEach(() => { p.key('Escape'); p.key('Escape'); inspector(true); if (has('.system-view')) p.click(p.button('Harness')); everything(); p.click(p.button('System')) })
  const pressed = () => ['Harness', 'System'].map(b => p.button(b, p.root.querySelector('.views')).getAttribute('aria-pressed'))

  it('a row goes to the harness, with the inspector, which is closed in there', () => {
    inspector(false)
    expect(pressed()).toEqual(['false', 'true'])
    tab('Cut list'); p.click(handle('CAN_H'))
    expect([pressed(), has('.system-view'), has('.right'), seen(W1, far)]).toEqual([['true', 'false'], false, true, SEEN])
  })
  it('"Show in harness" shows the whole way, also once the inspector has taken its place again', () => {
    p.click(p.root.querySelectorAll('.sys-items button').find((b: FakeElement) => b.textContent.includes('CAN_H')))
    p.click(p.button('Show in harness'))
    const { k, tx } = view(), s = p.root.querySelector('.stage').getBoundingClientRect(), [l, , r] = placeOn(far, { wires: ['W1'] })!.frame
    expect([pressed(), has('.focus-note'), p.root.querySelector('.focus-note').textContent.includes('CAN_H')]).toEqual([['true', 'false'], true, true])
    expect(l * k + tx).toBeGreaterThan(20); expect(r * k + tx).toBeLessThan(s.width - 20)
    everything()
    expect(view().k).toBeLessThan(k)                                        // the control: J3 is not on the way
  })
})

// The case of the review: 99 connectors, a few pixels each. A click on a problem seemed to do nothing.
describe('MOVE-IIIa', () => {
  beforeAll(async () => { p.click(p.button('Harness')); await harness(1); tab('Problems') }, 60_000)
  beforeEach(() => { p.key('Escape'); p.key('Escape'); inspector(false); everything() })

  it('nothing in it can be read when all of it is shown', () => expect(view().k).toBeLessThan(READABLE))
  it.each(['K46', 'K47', 'K03'])('a click on the problem of %s goes there', id => {
    const problem = p.root.querySelectorAll('.bottom-body li, .bottom-body tr').find(r => r.textContent.includes(id) && /length/.test(r.textContent))
    expect(problem, `a problem of ${id}`).toBeTruthy()
    p.click(problem)
    expect(p.root.querySelector('.inspector').textContent).toContain(id)
    expect(seen({ kind: 'segment', id }, move)).toEqual(SEEN)
  }, 20_000)
})

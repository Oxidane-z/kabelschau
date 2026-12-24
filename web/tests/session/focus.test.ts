// Who has the keyboard: a dialog and a menu keep it and give it back, and it is never lost to nothing.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { FakeElement } from '../dom'
import { fire } from '../dom'
import { chooseBoard, dialogIn, dialogsOf, openEverything } from './everyDialog'
import { hands } from './hands'
import type { Page } from './page'

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEverything(); h = hands(p); await p.checked() }, 60_000)
const inside = (box: FakeElement | undefined) => !!box?.contains(h.holder())
const focus = (e: FakeElement) => p.act(() => e.focus())
const canvas = () => p.root.querySelector('svg.canvas') as FakeElement
const has = (sel: string) => !!p.root.querySelector(sel)
const pick = (id: string) => p.act(() => { const e = p.root.querySelector(`g.conn[data-node="${id}"]`); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const picked = () => p.root.querySelectorAll('g.conn.selected').map(c => c.getAttribute('data-node'))
beforeEach(() => {
  for (let i = 0; i < 4; i++) p.key('Escape')
  p.act(() => h.holder().blur())
  expect([has('[role="dialog"]'), has('.popup'), h.at() === document.body.textContent]).toEqual([false, false, true])
})

const DIALOGS = Object.keys(dialogsOf(undefined as never))
/** What has the keyboard before a dialog is opened by it: the button of its menu, or the button that opens it. */
const OPENER: Record<string, string> = { 'Manufacturing package': 'Export', Drawing: 'Export', Formboard: 'Export', 'Connector library': 'Manage…', 'New connector': 'New…' }

describe('a dialog', () => {
  it.each(DIALOGS)('%s has a name, keeps the keyboard and gives it back', async name => {
    const from = p.button(OPENER[name] ?? 'File')
    focus(from)
    dialogsOf(p)[name]()
    await p.until(() => dialogIn(p, name), name)
    const box = dialogIn(p, name)!
    expect([box.getAttribute('aria-modal'), inside(box)]).toEqual(['true', true])
    // round and round, forwards and back, and never out of it
    const round = (back: boolean) => {
      const met: FakeElement[] = []
      for (h.press('Tab', { shiftKey: back }); !met.includes(h.holder()); h.press('Tab', { shiftKey: back })) { expect(inside(box), `after ${met.length}`).toBe(true); met.push(h.holder()) }
      return met.length
    }
    expect(round(false)).toBeGreaterThan(0)
    expect(round(true)).toBe(round(false))
    // lost to the page, as when what had it is gone, it comes in again
    p.act(() => h.holder().blur())
    h.press('Tab')
    expect(inside(box)).toBe(true)
    h.press('Escape')
    expect([has('[role="dialog"]'), h.holder() === from]).toEqual([false, true])
  }, 20_000)                                                // the library has over a hundred stops
  it('that leads to another gives it back to what the first was opened from', async () => {
    focus(p.button('File'))
    await chooseBoard(p, 'Plan a harness')
    await p.until(() => dialogIn(p, 'Harness between boards'))
    expect(inside(dialogIn(p, 'Harness between boards'))).toBe(true)
    h.press('Escape')
    expect(h.at()).toContain('File')
  })
  it('gives it to the canvas if what it was opened from is gone', () => {
    focus(p.button('Manage…'))
    p.click(p.button('Manage…'))
    expect(inside(dialogIn(p, 'Connector library'))).toBe(true)
    const gone = p.button('Manage…')
    gone.setAttribute('disabled', '')
    h.press('Escape')
    expect(h.holder() === canvas()).toBe(true)
    gone.removeAttribute('disabled')
  })
  it('opened by a key or a command gives it back as well', async () => {
    focus(p.button('Parts'))
    h.press('?')
    expect([has('.helpcard'), inside(p.root.querySelector('.helpcard'))]).toEqual([true, true])
    h.press('Escape')
    expect([has('.helpcard'), h.at()]).toEqual([false, 'Parts'])
    const page = (window as unknown as { kabelschau: { execute: (id: string, args: object) => Promise<unknown> } }).kabelschau
    await page.execute('view.dialog', { dialog: 'library' })
    p.act(() => {})
    expect(inside(dialogIn(p, 'Connector library'))).toBe(true)
    h.press('Escape')
    expect(h.at()).toBe('Parts')
  })
  it('stays open when the pointer goes down in it and up beside it, as in marking text', () => {
    p.click(p.button('Manage…'))
    const back = p.root.querySelector('.modal-back'), box = dialogIn(p, 'Connector library')!
    p.act(() => { fire(box, 'pointerdown'); fire(back, 'click') })
    expect(has('[role="dialog"]')).toBe(true)
    p.act(() => { fire(back, 'pointerdown'); fire(back, 'click') })
    expect(has('[role="dialog"]')).toBe(false)
  })
})

describe('a menu', () => {
  const items = () => p.root.querySelectorAll('.popup [role="menuitem"]')
  it.each(['File', 'Export'])('%s is gone through with the arrows, and gives the keyboard back', name => {
    focus(p.button(name))
    h.press('Enter')
    const all = items(), n = all.length
    expect(n).toBeGreaterThan(3)
    expect(h.holder() === all[0]).toBe(true)
    h.press('ArrowDown'); expect(h.holder() === all[1]).toBe(true)
    h.press('ArrowUp'); h.press('ArrowUp'); expect(h.holder() === all[n - 1]).toBe(true)
    h.press('ArrowDown'); expect(h.holder() === all[0]).toBe(true)
    h.press('End'); expect(h.holder() === all[n - 1]).toBe(true)
    h.press('Home'); expect(h.holder() === all[0]).toBe(true)
    h.press('Escape'); expect([has('.popup'), h.holder() === p.button(name)]).toEqual([false, true])
    h.press('ArrowUp'); expect(h.holder()).toBe(items()[n - 1])                       // from the button: the last
    h.press('Escape'); h.press('ArrowDown'); expect(h.holder() === items()[0]).toBe(true)
    h.press('Tab'); expect([has('.popup'), h.holder() === p.button(name), h.holder() === document.body as unknown]).toEqual([false, false, false])
  })
  it('moves nothing that is selected', () => {
    pick('J8')
    const was = p.stored().connectors.find(c => c.id === 'J8')!.pos
    focus(p.button('File')); h.press('Enter')
    for (const k of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) h.press(k)
    expect(p.stored().connectors.find(c => c.id === 'J8')!.pos).toEqual(was)
    h.press('Escape')
    h.press('ArrowRight', { target: document.body })                                   // the control: it does without a menu
    expect(p.stored().connectors.find(c => c.id === 'J8')!.pos).not.toEqual(was)
    p.key('z', { ctrlKey: true })
  })
  it('of the canvas opens with its key on what the keyboard is at, and comes back to it', () => {
    focus(canvas())
    while (!h.heard()?.startsWith('Connector J8')) h.press('ArrowDown')
    h.press('F10', { shiftKey: true })
    p.act(() => { fire(canvas(), 'contextmenu') })
    expect([picked(), h.at()]).toEqual([['J8'], expect.stringContaining('Fit connected group')])
    expect(items().map(i => i.textContent).join()).toContain('Rotate clockwise')
    h.press('Escape')
    expect([has('.popup'), h.holder() === canvas(), h.heard()?.slice(0, 12), picked()]).toEqual([false, true, 'Connector J8', []])
    // asked for with the pointer it is that of what the pointer is on
    p.act(() => { fire(canvas(), 'contextmenu') })
    expect(items()[0].textContent).toContain('Paste')
    p.key('Escape')
  })
})

describe('a button', () => {
  it('is pressed with Space, which holds the hand only where nothing else has a use for it', () => {
    focus(p.button('Pin tables'))
    const was = p.button('Pin tables').getAttribute('aria-pressed')
    expect(h.press(' ').defaultPrevented).toBe(false)
    expect([p.button('Pin tables').getAttribute('aria-pressed') === was, has('.canvas.tool-hand')]).toEqual([false, false])
    h.press(' ')
    focus(canvas())
    expect(h.press(' ').defaultPrevented).toBe(true)
  })
  it('that goes with what it was for leaves the keyboard on the canvas', () => {
    pick('J8')
    const del = p.root.querySelectorAll('.right button').find(b => /^Delete/.test(b.textContent.trim()))!
    focus(del); h.press('Enter')
    expect(p.stored().connectors.some(c => c.id === 'J8')).toBe(false)
    expect(h.holder() === canvas()).toBe(true)
    p.key('z', { ctrlKey: true })
  })
})

describe('a list of models', () => {
  it('keeps the arrows it cannot use, so that they move nothing on the canvas', () => {
    pick('J8')
    const pos = () => p.stored().connectors.find(c => c.id === 'J8')!.pos, was = pos()
    const rows = p.root.querySelectorAll('.parts [data-fd-row]')
    focus(rows.at(-1)!)
    for (const k of ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowRight']) h.press(k)
    expect(pos()).toEqual(was)
  })
})

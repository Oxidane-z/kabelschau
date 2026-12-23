// Which Escape closes what, and in which order. Written against the editor as it was with a state and a line of
// its own for each dialog, before they became one: every row is one thing a person can have open.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type FakeElement, fire, type } from '../dom'
import { chooseBoard, dialogIn, dialogsOf, openEverything } from './everyDialog'
import type { Page } from './page'

let p: Page
beforeAll(async () => { p = await openEverything(); await p.checked() }, 60_000)
const in_ = (name: string) => dialogIn(p, name)
const field = (label: string) => p.root.querySelectorAll('input').find(i => i.getAttribute('aria-label') === label || i.parentNode.textContent.startsWith(label))!
const escape = (target: FakeElement = document.body as unknown as FakeElement) => p.key('Escape', { target })
const press = (name: string) => p.click(p.button(name))
const pick = (sel: string) => p.act(() => { const e = p.root.querySelector(sel); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const boards = (then: string) => chooseBoard(p, then)

/** What is open and what is picked, the one that Escape should come to first first. */
const now = () => {
  const has = (sel: string) => !!p.root.querySelector(sel), measured = p.button('True length')?.getAttribute('aria-pressed') === 'true'
  const picked = p.root.querySelectorAll('g.conn.selected').map(c => c.getAttribute('data-node')!)
  return [
    ...p.root.querySelectorAll('.modal-back [role="dialog"]').map(d => d.getAttribute('aria-label')),
    ...(has('.helpcard') ? ['help'] : []), ...(has('.system-view') ? ['System view'] : []), ...(has('.sys-picked') ? ['picked'] : []),
    ...(measured ? ['true length'] : []), ...(has('.popup.context') ? ['menu'] : []), ...(has('header.top .popup') ? ['File'] : []),
    ...(has('.focus-note') ? ['lit'] : []), ...(!measured && has('.canvas.tool-hand') ? ['hand'] : []),
    ...(picked.length > 1 ? ['several'] : picked),
  ]
}
const NOTHING: string[] = []
const lit = () => { press('System'); p.click(p.root.querySelector('.sys-items button')); press('Show in harness') }
const select = () => pick('g.conn[data-node="J8"]')

/** A dialog closes at the first Escape, and what is selected stays; the next comes to the selection. */
const DIALOGS = Object.keys(dialogsOf(undefined as never))
beforeEach(() => {
  for (let i = 0; i < 6 && now().filter(x => x !== 'System view').length; i++) escape()
  if (now().includes('System view')) press('Harness')
  expect(now()).toEqual(NOTHING)
})

describe('Escape closes an open dialog and nothing else', () => {
  it.each(DIALOGS)('%s', async name => {
    select()
    dialogsOf(p)[name]()
    await p.until(() => in_(name), name)
    expect(now()).toEqual([name, 'J8'])
    // no other key does anything while it is open
    const before = p.stored()
    for (const [k, more] of [['Delete'], ['v'], ['h'], ['r'], ['?'], ['i'], ['ArrowLeft'], ['z', { ctrlKey: true }], ['a', { ctrlKey: true }]] as [string, object?][]) p.key(k, more)
    expect(now()).toEqual([name, 'J8'])
    expect(p.stored()).toEqual(before)
    escape()
    expect(now()).toEqual(['J8'])
    escape()
    expect(now()).toEqual(NOTHING)
  })
})

describe('Escape with input that is not kept yet', () => {
  it('closes a dialog also while a field of it is typed in, and what was typed goes with it', async () => {
    for (let time = 0; time < 2; time++) {
      await boards('Add to this harness')
      await p.until(() => in_('Add a board') && field('Id of the new board'))
      expect(field('Id of the new board').value).toBe('')
      p.act(() => type(field('Id of the new board'), 'other'))
      escape(field('Id of the new board'))
      expect(now()).toEqual(NOTHING)
    }
  })
  it('of a review: the same', async () => {
    const harness = (n: number) => { press('Harnesses'); p.click(p.root.querySelectorAll('.hl-pick')[n]); press('Parts') }
    harness(1)                                               // one that can be reviewed
    await p.checked()
    for (let time = 0; time < 2; time++) {
      p.menu('File', 'Review and release')
      await p.until(() => field('Who reviews it'))
      expect(field('Who reviews it').value).toBe('')
      p.act(() => type(field('Who reviews it'), 'A. Person'))
      escape(field('Who reviews it'))
      expect(now()).toEqual(NOTHING)
    }
    harness(0)
    await p.checked()
  })
  it('first empties the search of the library, then closes it', () => {
    press('Manage…')
    const search = () => field('Search connector models')
    p.act(() => type(search(), 'molex'))
    escape(search())
    expect(now()).toEqual(['Connector library'])
    expect(search().value).toBe('')
    escape(search())
    expect(now()).toEqual(NOTHING)
  })
  it('in a field of the page drops what was typed, and what is selected stays', () => {
    select()
    const name = p.root.querySelector('input.docname'), was = name.value
    p.act(() => type(name, 'Other'))
    escape(name)
    expect([name.value, p.stored().name, ...now()]).toEqual([was, was, 'J8'])
  })
})

describe('Escape one after another', () => {
  // what is opened, and what is there after each Escape
  const TABLE: [string, () => void, string[][]][] = [
    ['the help card, then the selection', () => { select(); p.key('?') }, [['help', 'J8'], ['J8'], []]],
    ['the library, then the selection', () => { select(); press('Manage…') }, [['Connector library', 'J8'], ['J8'], []]],
    ['a menu on the canvas, then the selection', () => { select(); p.act(() => { fire(p.root.querySelector('g.conn[data-node="J8"]'), 'contextmenu') }) }, [['menu', 'J8'], ['J8'], []]],
    ['a menu on the canvas, then what is lit', () => { lit(); p.act(() => { fire(p.root.querySelector('svg.canvas'), 'contextmenu') }) }, [['menu', 'lit'], ['lit'], []]],
    ['the selection, then what is lit', () => { lit(); select() }, [['lit', 'J8'], ['lit'], []]],
    ['what is lit, then several that are selected', () => { lit(); p.key('a', { ctrlKey: true }) }, [['lit', 'several'], ['several'], []]],
    ['the hand and the selection together', () => { select(); p.key('h') }, [['hand', 'J8'], []]],
    ['True length, then the selection', () => { select(); press('True length') }, [['true length', 'J8'], ['J8'], []]],
    ['the help card over True length', () => { press('True length'); p.key('?') }, [['help', 'true length'], ['true length'], []]],
    ['what is picked in the System view, which stays open', () => { press('System'); p.click(p.root.querySelector('.sys-items button')) }, [['System view', 'picked'], ['System view'], ['System view']]],
    ['the help card, then what is picked in the System view', () => { press('System'); p.click(p.root.querySelector('.sys-items button')); p.key('?') }, [['help', 'System view', 'picked'], ['System view', 'picked'], ['System view']]],
  ]
  it.each(TABLE)('%s', (_, setup, steps) => {
    setup()
    expect(now()).toEqual(steps[0])
    for (const after of steps.slice(1)) { escape(); expect(now()).toEqual(after) }
  })

  it('a menu of the top bar: it closes alone, and its button has the keyboard again', () => {
    select()
    p.click(p.button('File'))
    expect(now()).toEqual(['File', 'J8'])
    escape(p.root.querySelector('header.top .popup button'))
    expect(now()).toEqual(['J8'])
    expect((document.activeElement as unknown as FakeElement).textContent).toContain('File')
  })
})

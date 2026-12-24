// The tables under the canvas and the panels beside it, on the page: what is where, by the mouse and by the keyboard,
// in a wide window and in a narrow one, and how often the canvas is drawn for it.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Entrance } from '../../src/commands/page'
import { type Doc, normalize } from '../../src/doc'
import { load } from '../../src/yamlRead'
import { type FakeElement, fire } from '../dom'
import { type Page, fixture, openEditor } from './page'

const drawn = vi.hoisted(() => ({ times: 0 }))
vi.mock('../../src/Canvas', async original => {
  const real = await original<typeof import('../../src/Canvas')>()
  return { ...real, Canvas: (props: Parameters<typeof real.Canvas>[0]) => { drawn.times++; return real.Canvas(props) } }
})

const WIDE = [1440, 900] as const, demo = normalize(load(fixture('examples/picolock-demo/harness.yaml')) as Partial<Doc>)
let p: Page
beforeAll(async () => { p = await openEditor([demo], { size: WIDE }); await p.checked() }, 90_000)
beforeEach(() => { p.resize(WIDE); p.key('Escape'); p.key('Escape') })

const $ = (sel: string) => p.root.querySelector(sel) as FakeElement, $$ = (sel: string) => p.root.querySelectorAll(sel)
const has = (sel: string) => !!$(sel), kept = (k: string) => localStorage.getItem(`kabelschau.${k}`)
/** As a program in the page calls it, and the page laid out after. */
const run = async (id: string, args: object) => { const r = await (window as unknown as { kabelschau: Entrance }).kabelschau.execute(id, args); p.act(() => {}); return r }
const tab = (name: string) => p.button(name, $('.bottom nav')), view = (name: string) => p.button(name, $('.dock-views'))
const open = (name: string, inside?: string) => { if (!tab(name).getAttribute('class')?.includes('on')) p.click(tab(name)); if (inside) p.click(view(inside)) }
const close = () => { const on = $('.bottom nav button.on'); if (on) p.click(on) }
const table = (label: string) => $$('.bottom-body table').find(t => t.getAttribute('aria-label') === label)!
const high = (sel: string) => $(sel).getBoundingClientRect().height
const at = () => $('svg.canvas').querySelector('g').getAttribute('transform')

describe('the tables', () => {
  it('are in five tabs, each with its count', () => {
    expect($$('.bottom nav button').map(b => b.textContent.replace(/\d+$/, ''))).toEqual(['Problems', 'Wires', 'Parts list', 'Tests and build', 'Calculations'])
    open('Wires', 'Cut list')
    expect(tab('Wires').textContent).toBe(`Wires${$$('.bottom-body tbody tr').length}`)
  })
  it.each([['Wires', 'Cut list', 'Cut list'], ['Wires', 'Ends', 'Terminations'], ['Wires', 'Labels', 'Labels'], ['Wires', 'Nets', 'Nets'], ['Tests and build', 'Continuity tests', 'Continuity tests']])(
    '%s has %s, with as many rows as it says', (name, inside, label) => {
      open(name, inside)
      expect(view(inside).getAttribute('aria-pressed')).toBe('true')
      expect(view(inside).textContent).toBe(`${inside}${table(label).querySelectorAll('tbody tr').length}`)
    })
  it('the rest: the problems, the parts list, how far building is, and the calculations', () => {
    open('Problems'); expect([has('.dock-views'), $('.bottom-body').textContent.length > 0]).toEqual([false, true])
    open('Parts list'); expect($$('.bottom-body tbody tr').length).toBeGreaterThan(3)
    open('Tests and build', 'Build status'); expect($('.bottom-body').textContent.length).toBeGreaterThan(0)
    open('Calculations'); expect($('.bottom-body').textContent).toMatch(/mass/i)
    const missing = $('.calc-missing')                      // the mass of no wire is given: one line, and not one for each
    expect([missing.nodeName, missing.querySelector('summary').textContent, missing.hasAttribute('open')]).toEqual(['DETAILS', expect.stringMatching(/^\d+ figures missing$/), false])
  })
  it.each([
    ['Tests and build', 'Build status', /^About build status$/, /a review stays valid/],
    ['Calculations', undefined, /^About loads$/, /goes out by one wire and comes back by another/],
    ['Calculations', undefined, /^About what is assumed for wire mass$/, /Wires and cables only/],
    ['Calculations', undefined, /^About the figures of /, /estimate/],
  ])('%s, %s: %s is explained when it is asked for', (name, inside, about, words) => {
    open(name, inside)
    const help = $$('.bottom-body button.help').find(b => about.test(b.getAttribute('aria-label') ?? ''))!
    const said = () => $('.bottom-body').querySelector('.help-text')?.textContent
    expect(said()).toBeUndefined()
    p.click(help); expect(said()).toMatch(words)
    p.click(help); expect(said()).toBeUndefined()
  })
  it('the tab that is open closes them, and a command opens and closes them too', async () => {
    open('Wires', 'Nets'); p.click(tab('Wires'))
    expect([has('.dock-sheet'), high('.bottom')]).toEqual([false, 44])
    expect(await run('view.show', { what: 'dock', on: true })).toMatchObject({ ok: true })
    expect(table('Nets')).toBeTruthy()
    expect(await run('view.dock', { table: 'bom' })).toEqual({ ok: true, value: { table: 'parts-list', height: 295 } })
    expect(tab('Parts list').getAttribute('aria-expanded')).toBe('true')
    await run('view.show', { what: 'dock', on: false })
    expect(has('.dock-sheet')).toBe(false)
  })
  it('of what is lit, the ends and the tests are shown alone, with the way to the rest', () => {
    open('Wires', 'Ends')
    const all = $$('.bottom-body tbody tr').length
    p.click(p.button('System')); p.click($$('.sys-items button')[0]); p.click(p.button('Terminations and tests'))
    const some = $$('.bottom-body tbody tr').length
    expect(some).toBeGreaterThan(0); expect(some).toBeLessThan(all)
    p.click(p.button('Their continuity tests', $('.bottom-body')))
    expect(table('Continuity tests')).toBeTruthy()
    p.click(p.button('Their ends', $('.bottom-body'))); p.click(p.button('Show every wire', $('.bottom-body')))
    expect($$('.bottom-body tbody tr').length).toBe(all)
    p.click(p.button('Harness', $('.views')))
  })
})

describe('the room of the canvas', () => {
  beforeEach(close)
  it('ends where the open tables begin', () => {
    const all = high('.stage')
    open('Problems')
    expect([high('.stage'), high('.bottom')]).toEqual([all - 295 + 44, 295])
    expect($('.stage').getBoundingClientRect().bottom).toBe($('.bottom').getBoundingClientRect().top)
  })
  it('a view moved by hand stays as the tables open, and close', () => {
    p.key('f'); p.key('-', { ctrlKey: true })
    const there = at()
    open('Problems'); expect(at()).toBe(there)
    close(); expect(at()).toBe(there)
  })
  it('everything in view stays everything: the control', () => {
    p.key('f')
    const there = at()
    open('Problems'); expect(at()).not.toBe(there)
  })
  it('the edge is moved by the keyboard, and what it came to is kept', () => {
    open('Problems')
    const grip = $('.dock-grip'), press = (key: string, more = {}) => p.key(key, { target: $('.dock-grip'), ...more })
    expect([grip.getAttribute('role'), grip.getAttribute('aria-valuenow'), grip.getAttribute('tabindex')]).toEqual(['separator', '295', '0'])
    expect(press('ArrowUp').defaultPrevented).toBe(true); expect(high('.bottom')).toBe(315)
    press('ArrowDown', { shiftKey: true }); expect(high('.bottom')).toBe(215)
    press('End'); expect([high('.bottom'), high('.stage')]).toEqual([606, 240])      // the canvas keeps what it needs
    press('ArrowUp'); expect(high('.stage')).toBe(240)
    expect(press('ArrowLeft').defaultPrevented).toBe(true)                          // it moves nothing on the canvas either
    press('Home'); expect([high('.bottom'), JSON.parse(kept('dock')!).height]).toEqual([140, 140])
    p.act(() => { fire($('.dock-grip'), 'dblclick') }); expect(high('.bottom')).toBe(295)
  })
  it('the edge is dragged: the canvas is drawn once for each step, and the height is kept at the end', () => {
    p.key('f'); open('Problems')
    const step = (type: string, clientY: number) => { const was = drawn.times; p.act(() => { fire($('.dock-grip'), type, { clientY }) }); return drawn.times - was }
    expect(step('pointerdown', 605)).toBe(0)
    expect([step('pointermove', 585), step('pointermove', 545), step('pointermove', 505)]).toEqual([1, 1, 1])
    expect([high('.bottom'), JSON.parse(kept('dock')!).height]).toEqual([395, 295])
    expect(step('pointerup', 505)).toBe(0)
    expect([high('.bottom'), JSON.parse(kept('dock')!).height]).toEqual([395, 395])
    p.act(() => { fire($('.dock-grip'), 'dblclick') })
  })
  it('opening, closing and a larger or smaller window draw it once each', () => {
    p.key('f')
    const count = (step: () => void) => { const was = drawn.times; step(); return drawn.times - was }
    expect([count(() => open('Problems')), count(close), count(() => p.resize([1400, 880])), count(() => p.resize([1300, 880]))]).toEqual([1, 1, 1, 1])
    expect(count(() => p.click(p.button('Pin tables')))).toBeGreaterThan(0)          // the control: it is counted
    p.click(p.button('Pin tables'))
    // where a panel goes for want of room: as often as when a person closes it
    expect(count(() => p.resize([900, 880]))).toBeLessThanOrEqual(count(() => p.click(p.button('Parts'))))
    p.click(p.button('Parts'))
  })
  it('is there in the System view as well, at 1024 px', () => {
    p.resize([1024, 768]); p.click(p.button('System')); open('Problems')
    expect([$('.stage').getBoundingClientRect().bottom, high('.bottom'), high('.stage') >= 240]).toEqual([768 - 295, 295, true])
    p.click(p.button('Harness', $('.views')))
  })
})

describe('a row, by the keyboard', () => {
  const rows = () => $$('.bottom-body tbody tr'), stops = () => rows().filter(r => r.getAttribute('tabindex') === '0')
  const press = (key: string) => p.key(key, { target: document.activeElement })
  it('is reached with the arrow keys and goes to its thing with Enter', () => {
    open('Wires', 'Ends')
    expect(stops()).toEqual([rows()[0]])                                             // one stop for the whole table
    p.act(() => rows()[0].focus())
    const before = $('.inspector')?.textContent
    expect(press('ArrowDown').defaultPrevented).toBe(true)
    expect([document.activeElement === rows()[1] as unknown, stops().length]).toEqual([true, 1])
    expect($('.inspector')?.textContent).toBe(before)                                // going along the rows selects nothing
    press('Enter')
    expect($('.inspector').textContent).toContain(rows()[1].querySelector('td').textContent)
    press('End'); expect(document.activeElement === rows().at(-1) as unknown).toBe(true)
    press('ArrowDown'); expect(document.activeElement === rows().at(-1) as unknown).toBe(true)
    press('Home'); expect(document.activeElement === rows()[0] as unknown).toBe(true)
  })
  it.each([['Wires', 'Labels'], ['Wires', 'Nets'], ['Tests and build', 'Continuity tests']])('so in %s, %s', (name, inside) => {
    open(name, inside)
    expect(stops().length).toBe(1)
    p.act(() => rows()[0].focus()); press('Enter')
    expect(has('.inspector')).toBe(true)
  })
})

describe('several wires, picked in a table', () => {
  const rows = (label = 'Cut list') => table(label).querySelectorAll('tbody tr'), id = (r: FakeElement) => r.querySelector('td').textContent
  const click = (r: FakeElement, more = {}) => p.act(() => { fire(r.querySelector('td'), 'click', more) })      // the first cell, which is the handle of the row in the cut list
  const marked = () => {
    const on = $$('.bottom-body tr.on')
    // told to a screen reader as well, which hears it of the rows of a grid only
    expect($$('.bottom-body tr[aria-selected="true"]').map(id)).toEqual(on.map(id))
    expect([on[0]?.closest('table').getAttribute('role'), on[0]?.closest('table').getAttribute('aria-multiselectable')]).toEqual(on.length ? ['grid', 'true'] : [undefined, undefined])
    return [...new Set(on.map(id))]
  }
  const selected = async () => (await run('view.get', {}) as { value: { selected: unknown } }).value.selected
  beforeEach(() => open('Wires', 'Cut list'))

  it('Ctrl takes one more, or takes it out, and the last one left is selected by itself', async () => {
    const [a, b, c] = rows().map(id)
    click(rows()[0]); expect(marked()).toEqual([a])
    const before = at()
    click(rows()[1], { ctrlKey: true }); click(rows()[2], { metaKey: true })
    expect([marked(), await selected(), at()]).toEqual([[a, b, c], { ids: [], wires: [a, b, c] }, before])
    expect($('.right').textContent).toContain('3 wires selected')
    click(rows()[0], { ctrlKey: true }); click(rows()[2], { ctrlKey: true })
    expect([marked(), await selected()]).toEqual([[b], { kind: 'wire', id: b }])
  })
  it('Shift takes all in between, from the one clicked before', async () => {
    const all = rows().map(id)
    click(rows()[4]); click(rows()[1], { shiftKey: true })
    expect((await selected() as { wires: string[] }).wires.sort()).toEqual(all.slice(1, 5).sort())
  })
  it('by the keyboard: Enter with Ctrl or Shift does the same', async () => {
    const [a, b, c] = rows().map(id), enter = (r: FakeElement, more = {}) => { p.act(() => r.querySelector('td').focus()); p.key('Enter', { target: r.querySelector('td'), ...more }) }
    enter(rows()[0]); enter(rows()[2], { shiftKey: true })
    expect(marked()).toEqual([a, b, c])
    enter(rows()[1], { ctrlKey: true })
    expect(marked()).toEqual([a, c])
  })
  it('in the ends a wire has two rows, and both are marked', () => {
    open('Wires', 'Ends')
    const ends = rows('Terminations'), one = id(ends[0]), other = ends.find(r => id(r) !== one)!
    click(ends[0]); click(other, { ctrlKey: true })
    expect(marked().sort()).toEqual([one, id(other)].sort())
    expect($$('.bottom-body tr.on').map(id).sort()).toEqual([one, one, id(other), id(other)].sort())
  })
  it('a click without a key begins anew: the control', () => {
    click(rows()[0]); click(rows()[1], { ctrlKey: true }); click(rows()[3])
    expect(marked()).toEqual([id(rows()[3])])
  })
})

describe('a narrow window', () => {
  const shown = () => ({ inspector: has('.right'), parts: has('.parts') }), choice = () => ['inspector', 'parts', 'harnesses'].map(kept)
  beforeEach(async () => { await run('view.show', { what: 'inspector', on: true }); await run('view.show', { what: 'parts', on: true }) })

  it('hides what it has no room for, and a wide one shows it again', () => {
    const was = choice()
    expect(shown()).toEqual({ inspector: true, parts: true })
    p.resize([900, 800]); expect(shown()).toEqual({ inspector: false, parts: true })
    p.resize([375, 700]); expect(shown()).toEqual({ inspector: false, parts: false })
    p.resize([1024, 768]); expect(shown()).toEqual({ inspector: true, parts: true })
    expect(choice()).toEqual(was)
  })
  it('a click changes what is wanted, also there: the control', () => {
    p.resize([900, 800])
    p.click(p.button('Parts')); expect(shown()).toEqual({ inspector: true, parts: false })
    p.resize(WIDE); expect([shown(), kept('parts')]).toEqual([{ inspector: true, parts: false }, '0'])
  })
  it('on a phone one lies over the canvas, and goes away without being forgotten', () => {
    p.resize([375, 700])
    p.click(p.button('Parts')); expect(shown()).toEqual({ inspector: false, parts: true })
    p.key('i'); expect(shown()).toEqual({ inspector: true, parts: false })
    p.key('i'); expect(shown().inspector).toBe(false)
    p.resize(WIDE); expect(shown().parts).toBe(true)
  })
  it.each([1440, 1280, 1024, 768, 375])('at %i px the name of the design, Export and every tab can be reached', w => {
    p.resize([w, 800]); close()
    expect([$('input.docname').value, $('input.docname').getAttribute('title')]).toEqual([demo.name, `Design name: ${demo.name}`])
    expect(p.button('Export', $('header.top')).textContent).toContain('Export')
    for (const name of ['Problems', 'Wires', 'Parts list', 'Tests and build', 'Calculations']) {
      close()
      const there = tab(name)
      if (there) p.click(there)
      else { p.click(tab('More')); p.click(p.button(name, $('.bottom nav .popup'))) }
      expect(tab(name).getAttribute('aria-expanded'), `${name} is in the row while it is open`).toBe('true')
    }
    close()
  })
  it('what the top bar drops is in the File menu', () => {
    const items = () => { p.click(p.button('File', $('header.top'))); const found = $$('header.top .popup button').map(b => b.textContent); p.click(p.button('File', $('header.top'))); return found.join(' | ') }
    expect(items()).not.toMatch(/How to|Dark look|Report an issue/)
    p.resize([375, 700])
    expect([has('.issue-link'), !!p.button('Help', $('header.top'))]).toEqual([false, false])
    for (const what of [/How to/, /(Dark|Light) look/, /Report an issue/, /Pin tables/, /YAML/]) expect(items()).toMatch(what)
    p.click(p.button('System', $('.views'))); expect(has('.system-view')).toBe(true)
    p.click(p.button('System', $('.views'))); expect(has('.system-view')).toBe(false)
  })
})

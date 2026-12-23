// The search in the design, on the page: Ctrl+F, what is found under which heading, the keys in it, and where it goes.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { normalize } from '../../src/model/normalize'
import { type Doc, emptyDoc } from '../../src/model/types'
import { load } from '../../src/yamlRead'
import { FakeElement, fire, type } from '../dom'
import { type Page, fixture, openEditor } from './page'

const move = normalize(load(fixture('examples/move-iiia/harness.yaml')) as Partial<Doc>)
const ctrl = { ctrlKey: true }

let p: Page
beforeAll(async () => { p = await openEditor([move, emptyDoc()], { size: [1440, 900], flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 90_000)
const has = (sel: string) => !!p.root.querySelector(sel)
const field = () => p.root.querySelector('.search-bar input') as FakeElement
const look = (text: string) => p.act(() => type(field(), text))
const press = (key: string, more = {}) => p.key(key, { target: field(), ...more })
const groups = () => p.root.querySelectorAll('.search-list [role="group"]').map(g => [g.getAttribute('aria-label'), g.querySelectorAll('[role="option"]').map(o => o.querySelector('b')?.textContent ?? o.textContent)] as [string, string[]])
const on = () => { const o = p.root.querySelectorAll('.search-list [aria-selected="true"]'); expect(o.length).toBeLessThan(2); return o[0]?.querySelector('b')?.textContent ?? o[0]?.textContent }
const note = () => p.root.querySelector('.search-note').textContent as string
const active = () => document.activeElement as unknown as FakeElement
const picked = () => p.root.querySelectorAll('g.conn.selected').map(c => c.getAttribute('data-node'))
beforeEach(() => {
  for (let i = 0; i < 4; i++) p.key('Escape')
  p.act(() => active().blur())
  if (has('.system-view')) p.click(p.button('Harness'))
  expect([has('.design-search'), has('.helpcard'), has('.focus-note'), picked()]).toEqual([false, false, false, []])
})

describe('Ctrl+F', () => {
  it('opens the search with the cursor in it, and Escape gives the keyboard back', () => {
    const name = p.root.querySelector('input.docname')
    for (const from of [document.body, name, p.button('Export')] as FakeElement[]) {      // one that can have it: Undo is disabled here
      p.act(() => from.focus())
      expect(p.key('f', { target: from, ...ctrl }).defaultPrevented).toBe(true)
      expect([has('.design-search'), active() === field()]).toEqual([true, true])
      press('Escape')
      expect([has('.design-search'), active() === from]).toEqual([false, true])
    }
  })
  it('pressed twice is the browser’s own search, which finds the page as it was', () => {
    p.key('f', ctrl)
    expect(press('f', ctrl).defaultPrevented).toBe(false)
    expect(has('.design-search')).toBe(false)
    expect(p.key('f', ctrl).defaultPrevented).toBe(true)                     // and the next one is ours again
    // a browser has drawn the page without the search before the page's own keys hear of the press: they must not, or it opens again
    const heard: string[] = [], hear = (e: Event) => { heard.push((e as KeyboardEvent).key) }
    window.addEventListener('keydown', hear)
    press('ArrowDown'); press('f', ctrl)
    window.removeEventListener('keydown', hear)
    expect(heard).toEqual(['ArrowDown'])
  })
  it('opens it from the System view, and in place of the help card, which names it', () => {
    p.click(p.button('System')); p.key('f', ctrl); expect(has('.design-search')).toBe(true); press('Escape')
    p.key('?'); expect(p.root.querySelector('.helpcard').textContent).toContain('Ctrl+F')
    expect(p.key('f', ctrl).defaultPrevented).toBe(true)
    expect([has('.design-search'), has('.helpcard')]).toEqual([true, false])
  })
  it('is the browser’s under a dialog that covers the page', () => {
    p.menu('File', 'Review and release')
    expect(p.key('f', ctrl).defaultPrevented).toBe(false)
    expect(has('.design-search')).toBe(false)
  })
  it('has a button too, and a click beside the search closes it', () => {
    p.click(p.button('Find in the design', p.root.querySelector('header.top')))
    expect(has('.design-search')).toBe(true)
    p.click(p.root.querySelector('.design-search')); expect(has('.design-search')).toBe(true)
    p.click(p.root.querySelector('.search-back')); expect(has('.design-search')).toBe(false)
  })
  it('f alone still shows everything, and / the parts', async () => {
    p.key('f'); p.key('/')
    expect([has('.design-search'), has('.parts')]).toEqual([false, true])
    p.key('c')
  })
})

describe('what is found', () => {
  beforeEach(() => { p.key('f', ctrl) })
  it('is under its kind, the kind with the best one first, and the first is chosen', () => {
    look('sbc-1')
    expect(groups().map(([kind]) => kind).slice(0, 2)).toEqual(['Connectors', 'Wires'])
    expect([groups()[0][1][0], on()]).toEqual(['SBC-1', 'SBC-1'])
    look('k03'); expect([groups()[0], on()]).toEqual([['Cables', ['K03']], 'K03'])
  })
  it('is found by a label, a model, a part number, a signal, a cable and a net', () => {
    const c = move.connectors.find(c => c.style === 'cs-5ab04926')!, style = move.styles.find(s => s.id === c.style)!, cable = move.cables![0].id
    for (const [text, kind, id] of [[c.label!, 'Connectors', c.id], [style.model!, 'Connectors', c.id], ...(style.part ? [[style.part, 'Connectors', c.id]] : []), ['COMMS data', 'Signals', 'COMMS data'], ['COMMS data#2', 'Nets', 'COMMS data#2'], [cable, 'Cables', cable]]) {
      look(text)
      expect([text, groups().find(([k]) => k === kind)?.[1]]).toEqual([text, expect.arrayContaining([id])])
    }
  })
  it('says how many more there are, and shows them', () => {
    look('k')
    const wires = () => groups().find(([k]) => k === 'Wires')![1], all = move.wires.length
    expect(wires()).toHaveLength(7)
    expect(wires()[6]).toBe(`Show ${all - 6} more`)
    expect(note()).toMatch(/^\d+ found\.$/)
    const before = groups().findIndex(([k]) => k === 'Wires'), steps = groups().slice(0, before).reduce((n, [, rows]) => n + rows.length, 6)
    for (let i = 0; i < steps; i++) press('ArrowDown')
    expect(on()).toBe(`Show ${all - 6} more`)
    press('Enter')
    expect([has('.design-search'), wires().length, on()]).toEqual([true, all, wires()[6]])
  })
  it('is nothing, and says so', () => {
    look('no such thing')
    expect([groups(), note(), on()]).toEqual([[], 'Nothing in this design matches “no such thing”.', undefined])
    expect(press('Enter').defaultPrevented).toBe(true)
    expect(has('.design-search')).toBe(true)
  })
})

describe('the keys in it', () => {
  beforeEach(() => { p.key('f', ctrl) })
  it('go up and down through all kinds and around, and start again with each letter', () => {
    look('sbc-1')
    const all = groups().flatMap(([, rows]) => rows)
    expect(all.length).toBeGreaterThan(2)
    const down = all.map(() => { const was = on(); expect(press('ArrowDown').defaultPrevented).toBe(true); return was })
    expect([down, on()]).toEqual([all, all[0]])
    press('ArrowUp'); expect(on()).toBe(all.at(-1))
    look('sbc'); expect(on()).toBe(groups()[0][1][0])
    // the field says which one is chosen, for who hears it
    expect(field().getAttribute('aria-activedescendant')).toBe(p.root.querySelector('.search-list [aria-selected="true"]').getAttribute('id'))
  })
  it('do nothing to the design', () => {
    const before = p.stored()
    look('sbc-1')
    for (const [k, more] of [['Delete'], ['Backspace'], ['r'], ['z', ctrl], ['a', ctrl], ['d', ctrl]] as [string, object?][]) press(k, more)
    expect([p.stored(), has('.design-search')]).toEqual([before, true])
  })
  it('Enter goes to a connector: selected, in the inspector, large enough to read', () => {
    look('sba-1'); press('Enter')
    expect([has('.design-search'), picked(), p.root.querySelector('.inspector').textContent.includes('SBA-1')]).toEqual([false, ['SBA-1'], true])
    expect(Number(p.root.querySelector('.zoom .pct').textContent.replace('%', ''))).toBeGreaterThanOrEqual(55)
    expect(active() === field()).toBe(false)
    p.key('Escape'); expect(picked()).toEqual([])                          // the keys are the canvas's again
  })
  it('Enter lights the wires of a signal, also from the System view', () => {
    press('Escape'); p.click(p.button('System')); p.key('f', ctrl)
    look('COMMS data'); expect(on()).toBe('COMMS data')
    press('Enter')
    const wires = move.wires.filter(w => w.signal === 'COMMS data').length
    expect([has('.system-view'), p.root.querySelector('.focus-note').textContent.includes(`${wires} wires`)]).toEqual([false, true])
  })
  const canvas = () => p.root.querySelector('svg.canvas') as FakeElement, view = () => canvas().querySelector('g').getAttribute('transform')
  const heard = () => p.root.querySelector('[role="treeitem"]')?.getAttribute('aria-label')
  const fromExport = () => { press('Escape'); p.act(() => p.button('Export').focus()); p.key('f', ctrl) }
  it('the keyboard goes to what was found, and it is named', () => {
    fromExport(); look('sba-1'); press('Enter')
    expect([active() === canvas(), heard()?.startsWith('Connector SBA-1, ')]).toEqual([true, true])
  })
  it('of a signal the keyboard is at the first of its wires, and what was brought into view stays there', () => {
    press('Escape'); p.click(p.button('System')); p.key('f', ctrl); look('COMMS data'); press('Enter')
    const first = move.wires.find(w => w.signal === 'COMMS data')!, there = view()
    expect([active() === canvas(), heard()?.startsWith(`Wire ${first.id}, COMMS data, `)]).toEqual([true, true])
    p.key('ArrowLeft', { target: canvas() })
    expect(heard()).toMatch(/^(Connector|Branch node) /)
    expect(view()).toBe(there)
  })
  it('closed without, the keyboard goes back', () => {
    fromExport(); look('sba-1'); press('Escape')
    expect(active() === p.button('Export')).toBe(true)
  })
  it('a click does as Enter does', () => {
    look('k03-1')
    p.click(p.root.querySelectorAll('.search-list [role="option"]').find(o => o.querySelector('b')?.textContent === 'K03-1'))
    expect([has('.design-search'), p.root.querySelector('.inspector').textContent.includes('K03-1')]).toEqual([false, true])
  })
  it('Tab stays in the search', () => {
    press('Tab'); expect(active().getAttribute('aria-label')).toBe('Close the search')
    p.key('Tab', { target: active() }); expect(active() === field()).toBe(true)
  })
})

it('each letter is drawn quickly in MOVE-IIIa', async () => {
  const { flushSync } = await import('react-dom')
  p.key('f', ctrl)
  const f = field(), value = Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!
  const took = ['s', 'sb', 'sbc', 'sbc-', 'sbc-1', 'k', 'k0', 'k03'].map(text => {
    const from = performance.now()
    flushSync(() => { value.set!.call(f, text); fire(f, 'input') })
    return performance.now() - from
  })
  console.log(`MOVE-IIIa, a letter with its list drawn: ${took.map(t => t.toFixed(1)).join(', ')} ms`)
  expect(groups()[0]).toEqual(['Cables', ['K03']])
  expect(took.sort((a, b) => a - b)[4]).toBeLessThan(50)
})

it('says that an empty design has nothing to find, also while the last check was of another', () => {
  p.key('Escape')
  p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[1]); p.click(p.button('Harnesses'))
  p.key('f', ctrl)
  expect(note()).toBe('There is nothing in this design yet.')
})

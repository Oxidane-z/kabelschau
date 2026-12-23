// The editor by keys alone: from the top bar over the canvas to the inspector and back, and what is heard on the way.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { normalize } from '../../src/doc'
import { type FakeElement, fire } from '../dom'
import { hands } from './hands'
import { type Page, openEditor } from './page'

const design = () => normalize({ kabelschau: 3, name: 'Keys',
  connectors: [{ id: 'J1', label: 'FC power', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [500, 0] }, { id: 'J3', pincount: 2, pos: [0, 5000] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }] }, wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'SDA' }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'SCL', awg: 28 }] })

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([design()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] }); h = hands(p); await p.checked() }, 60_000)
const canvas = () => p.root.querySelector('svg.canvas') as FakeElement
const onCanvas = () => h.holder() === canvas()
const heard = () => h.heard()?.replace(/, \d+ problems?/, '')
const chosen = () => p.root.querySelectorAll('.conn.selected, .node.selected, .wires .wire.selected, .seg.selected').map(e => e.getAttribute('data-node') ?? e.getAttribute('data-wire') ?? e.getAttribute('data-seg'))
const view = () => p.root.querySelector('svg.canvas g').getAttribute('transform') as string
const place = (id: string) => p.stored().connectors.find(c => c.id === id)?.pos
const wire = (id: string) => p.stored().wires.find(w => w.id === id)!
const toCanvas = () => { p.act(() => h.holder().blur()); h.tabTo(e => e === canvas()) }
beforeEach(() => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
  p.key('f')
  toCanvas(); h.press('Home')
  while (h.heard() && !heard()!.startsWith('Connector')) h.press('ArrowLeft')
  h.press('Home')
})

describe('by keys alone', () => {
  it('from the top bar over the canvas to the inspector, and back to the same wire', () => {
    p.act(() => (p.root.querySelector('input.docname') as FakeElement).focus())
    h.tabTo(e => e === canvas())
    expect([canvas().getAttribute('role'), canvas().getAttribute('aria-label'), heard()]).toEqual(['tree', 'Harness: 3 connectors, 2 wires', 'Connector J1, FC power, 2 pins'])
    h.press('ArrowRight'); expect(heard()).toBe('Segment S1, from J1 to J2, 200 mm, 2 wires')
    h.press('ArrowDown'); expect(heard()).toBe('Wire W1, SDA, from J1.1 to J2.1, no gauge')
    expect(chosen()).toEqual([])                                              // going through selects nothing
    h.press('Enter')
    expect([onCanvas(), p.root.querySelector('.right').contains(h.holder()), chosen()]).toEqual([false, true, ['W1']])
    h.tabTo(e => e.parentNode.textContent.startsWith('AWG') || e.getAttribute('aria-label') === 'AWG')
    h.write('26'); h.press('Enter')
    expect(wire('W1').awg).toBe(26)
    h.press('Escape')
    expect([onCanvas(), heard(), chosen()]).toEqual([true, 'Wire W1, SDA, from J1.1 to J2.1, 26 AWG', []])
    h.press('ArrowDown'); expect(heard()).toBe('Wire W2, SCL, from J1.2 to J2.2, 28 AWG')
    // and it is one stop: Tab leaves it, Shift+Tab comes back to where one was
    h.press('Tab'); expect(onCanvas()).toBe(false)
    h.press('Tab', { shiftKey: true }); expect([onCanvas(), heard()]).toEqual([true, 'Wire W2, SCL, from J1.2 to J2.2, 28 AWG'])
    h.tabTo(e => e === p.root.querySelector('input.docname'), true)
  })
  it('Escape out of a field that was not finished comes back too, and drops what was typed', () => {
    h.press('Enter'); h.write('Other'); h.press('Escape')
    expect([onCanvas(), heard(), chosen()]).toEqual([true, 'Connector J1, FC power, 2 pins', []])
    h.press('ArrowDown')
    expect([heard(), place('J1')]).toEqual(['Connector J2, 2 pins', [0, 0]])     // it goes on: what was opened is not moved by it
  })
  it('selects, moves and deletes, and says so once', () => {
    h.press('s'); expect([chosen(), h.said()]).toEqual([['J1'], 'Connector J1 selected.'])
    h.press('ArrowRight'); expect([place('J1'), h.said(), heard()]).toEqual([[1, 0], 'J1 moved to 1, 0.', 'Connector J1, FC power, 2 pins'])
    h.press('ArrowRight', { shiftKey: true }); expect(h.said()).toBe('J1 moved to 11, 0.')
    h.press('ArrowDown', { ctrlKey: true }); expect([heard(), chosen(), place('J1')]).toEqual(['Connector J2, 2 pins', ['J1'], [11, 0]])
    h.press('S', { shiftKey: true }); expect([chosen(), h.said()]).toEqual([['J1', 'J2'], 'J1 and J2 selected.'])
    h.press('S', { shiftKey: true }); expect(chosen()).toEqual(['J1'])
    h.press('Escape'); expect([chosen(), h.said(), onCanvas()]).toEqual([[], 'Nothing selected.', true])
    h.press('ArrowUp'); h.press('ArrowRight'); h.press('ArrowDown'); h.press('s'); h.press('Delete')
    expect([p.stored().wires.map(w => w.id), h.said(), heard()]).toEqual([['W2'], 'Wire W1 removed.', 'Wire W2, SCL, from J1.2 to J2.2, 28 AWG'])
  })
  it('takes wires together too, and says which', () => {
    h.press('ArrowRight'); h.press('ArrowDown'); h.press('S', { shiftKey: true })
    expect([chosen(), h.said()]).toEqual([['W1'], 'Wire W1 selected.'])
    h.press('ArrowDown'); h.press('S', { shiftKey: true })
    expect([chosen(), h.said(), p.root.querySelector('.inspector h3').textContent]).toEqual([['W1', 'W2'], 'W1 and W2 selected.', '2 wires selected'])
    h.press('ArrowUp'); expect(heard()).toBe('Wire W1, SDA, from J1.1 to J2.1, no gauge, selected')      // nothing that moves is selected: the arrows go on
    h.press('ArrowLeft'); h.press('S', { shiftKey: true })
    expect([chosen(), h.said()]).toEqual([['J1', 'W1', 'W2'], 'J1, W1 and W2 selected.'])
    h.press('ArrowRight'); expect([place('J1'), h.said()]).toEqual([[1, 0], 'J1 moved to 1, 0.'])
    h.press('S', { shiftKey: true }); expect(chosen()).toEqual(['W1', 'W2'])
    h.press('Delete'); expect([p.stored().wires, h.said(), onCanvas()]).toEqual([[], 'W1 and W2 removed.', true])
  })
  it('comes into view where it was not, and is left where it was', () => {
    const all = view()
    h.press('ArrowDown'); expect(heard()).toMatch(/^Connector J2/)
    h.press('End'); expect(heard()).toMatch(/^Connector J3/)
    const there = view()
    expect(there).not.toBe(all)
    h.press('Tab'); h.press('Tab', { shiftKey: true })
    expect(view()).toBe(there)                                                // in sight: coming back moves nothing
  })
  it('goes on over the change to True length and back, where nothing is moved', () => {
    h.press('ArrowDown'); h.press('s')
    p.click(p.button('True length'))
    expect([onCanvas(), p.root.querySelectorAll('svg.canvas').length]).toEqual([true, 1])
    h.press('ArrowUp'); expect([heard(), place('J2')]).toEqual(['Connector J1, FC power, 2 pins', [500, 0]])
    h.press('Escape'); expect([onCanvas(), heard(), p.button('True length').getAttribute('aria-pressed')]).toEqual([true, 'Connector J1, FC power, 2 pins', 'false'])
  })
  it('is not on the canvas while the System view lies over it', () => {
    p.click(p.button('System'))
    expect([canvas().getAttribute('tabindex'), canvas().getAttribute('aria-hidden')]).toEqual([null, 'true'])
    p.click(p.button('Harness'))
    expect([canvas().getAttribute('tabindex'), canvas().getAttribute('aria-hidden')]).toEqual(['0', null])
  })
  it('gets past everything before the canvas with the first Tab', () => {
    p.act(() => h.holder().blur())
    h.press('Tab'); expect(h.at()).toBe('Go to the canvas')
    h.press('Enter'); expect(onCanvas()).toBe(true)
  })
  it('hears what is refused where it always listens', () => {
    const line = p.root.querySelectorAll('.stage [role="status"]').find(e => e.getAttribute('class') !== 'fd-count')
    p.key('Escape'); h.press('F', { shiftKey: true })
    const said = p.root.querySelector('.toast')
    expect([said.textContent, p.root.querySelectorAll('.stage [role="status"]').includes(said)]).toEqual(['Select a connector or wire to focus its group.', true])
    expect(line).toBeTruthy()
  })
})

describe('with the pointer', () => {
  it('nothing is ringed or said, until a key is pressed', () => {
    const ring = () => p.root.querySelectorAll('.ring').length
    expect(ring()).toBe(1)
    p.act(() => { const e = p.root.querySelector('g.conn[data-node="J2"]'); fire(e, 'pointerdown'); fire(e, 'pointerup') })
    expect([ring(), h.said(), chosen(), canvas().getAttribute('aria-activedescendant')]).toEqual([0, '', ['J2'], null])
    h.press('ArrowLeft'); expect([ring(), place('J2')]).toEqual([0, [499, 0]])
    p.key('Escape'); h.press('ArrowDown')                                        // the first one shows where one is
    expect([ring(), heard()]).toEqual([1, expect.stringMatching(/^Connector/)])
  })
})

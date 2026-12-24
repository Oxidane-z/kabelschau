// The length of a run typed on the canvas, in the place of its label: by a click, by F2 and from the menu.
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { FakeElement, fire, type } from '../dom'
import { hands } from './hands'
import { type Page, openEditor } from './page'

/** Three connectors round a node, as a page is read: J1, J2, then B1, then J3. S1 has a length, the others have none. */
const design = normalize({ kabelschau: 3, name: 'Runs',
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [600, 0] }, { id: 'J3', pincount: 2, pos: [300, 700] }],
  topology: { nodes: [{ id: 'B1', pos: [300, 300] }], segments: [{ id: 'S3', between: ['J3', 'B1'] }, { id: 'S1', between: ['J1', 'B1'], length_mm: 100 }, { id: 'S2', between: ['J2', 'B1'] }, { id: 'S4', between: ['J1', 'J2'] }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 24, color: 'RD' }] } as unknown as Partial<Doc>)
const other = normalize({ ...design, name: 'Other' })

let p: Page
beforeAll(async () => { p = await openEditor([design, other], { flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 60_000)
const canvas = () => p.root.querySelector('svg.canvas') as FakeElement
const label = (id: string) => p.root.querySelector(`g.seg-label[data-seg="${id}"]`) as FakeElement
const field = () => p.root.querySelector('.length-field input') as FakeElement | null
const holder = () => document.activeElement as unknown as FakeElement
/** The run whose length is typed, by what a screen reader calls the field; it has the keyboard. */
const typing = () => { expect(field() === null || holder() === field()).toBe(true); return field()?.getAttribute('aria-label') ?? null }
const selected = () => p.root.querySelectorAll('g.seg.selected').map(s => s.getAttribute('data-seg'))
const lengths = () => Object.fromEntries(p.stored().topology.segments.map(s => [s.id, s.length_mm ?? null]).sort())
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const inspected = () => p.root.querySelectorAll('.inspector input').find(e => e.getAttribute('data-sets') === 'segment S1 length_mm')?.value
/** A click as a browser sends it: the press takes the keyboard from the field and gives it to the canvas. */
const click = (e: FakeElement, { to = [0, 0], ...more }: { to?: [number, number]; ctrlKey?: boolean; shiftKey?: boolean } = {}) => {
  p.act(() => { fire(e, 'pointerdown', more) })
  p.act(() => canvas().focus())
  const [clientX, clientY] = to
  p.act(() => { fire(canvas(), 'pointermove', { clientX, clientY, ...more }); fire(canvas(), 'pointerup', { clientX, clientY, ...more }); fire(canvas(), 'click', { clientX, clientY, ...more }) })
}
const write = (text: string) => p.act(() => { field()!.value = ''; type(field(), text) })
const press = (key: string, more = {}) => p.key(key, { target: holder(), ...more })
const harness = (n: number) => { p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[n]); p.click(p.button('Harnesses')) }
const undo = () => p.click(p.button('Undo'))

beforeEach(() => { expect([typing(), lengths()]).toEqual([null, { S1: 100, S2: null, S3: null, S4: null }]) })
afterEach(() => {
  if (field()) press('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) undo()
  p.key('Escape')
})

describe('a click on the length of a run', () => {
  it('makes a field of it, with the length marked, and selects the run', () => {
    click(label('S1'))
    expect([typing(), field()!.value, field()!.type, selected(), inspected()]).toEqual(['Length of S1 in mm', '100', 'number', ['S1'], '100'])
    expect(label('S1').querySelector('rect'), 'the label is not under it').toBeNull()
    expect(label('S2').querySelector('rect')).not.toBeNull()
  })
  it('stands where the label is, and is never smaller than it can be read', () => {
    const at = () => { const s = p.root.querySelector('.length-field').style; return [s.left, s.top].map(x => Math.round(Number.parseFloat(x))) }
    const place = () => {
      const [x, y] = /translate\(([-\d.]+),([-\d.]+)\)/.exec(label('S1').getAttribute('transform')!)!.slice(1).map(Number)
      const [tx, ty, k] = /translate\(([-\d.]+),([-\d.]+)\) scale\(([-\d.]+)\)/.exec(p.root.querySelectorAll('svg.canvas g').find(g => /scale/.test(g.getAttribute('transform') ?? ''))!.getAttribute('transform')!)!.slice(1).map(Number)
      return { at: [Math.round(x * k + tx), Math.round(y * k + ty)], k }
    }
    const scale = () => Number(/scale\(([\d.]+)\)/.exec(p.root.querySelector('.length-field').style.transform)![1])
    click(label('S1'))
    expect(at()).toEqual(place().at)
    for (let i = 0; i < 12; i++) p.act(() => { fire(field()!, 'wheel', { deltaY: 1, clientX: 400, clientY: 300 }) })       // the canvas has the wheel, and the number stays as it is
    expect([place().k < 0.4, at(), scale(), field()!.value]).toEqual([true, place().at, 1, '100'])
    for (let i = 0; i < 30; i++) p.act(() => { fire(field()!, 'wheel', { deltaY: -1, clientX: at()[0], clientY: at()[1] }) })
    expect([scale() > 1.5, typing()]).toEqual([true, 'Length of S1 in mm'])
    p.key('f')
  })
  it('does not, where the pointer was moved, or several are being picked', () => {
    click(label('S1'), { to: [30, 0] })
    expect([typing(), selected()]).toEqual([null, ['S1']])
    p.key('Escape')
    click(p.root.querySelector('g.conn[data-node="J1"]'))
    for (const more of [{ ctrlKey: true }, { shiftKey: true }]) {
      click(label('S1'), more)
      expect([typing(), selected(), p.root.querySelectorAll('g.conn.selected').length]).toEqual([null, [], 1])
    }
  })
  it('is none with the hand, which moves the drawing', () => {
    p.key('h')
    click(label('S1'))
    expect(typing()).toBeNull()
    p.key('v')
  })
})

describe('in the field', () => {
  it('Enter takes the length, and the canvas has the keyboard, on the run', () => {
    click(label('S2'))
    write('250'); press('Enter')
    expect([typing(), lengths().S2, holder() === canvas(), selected()]).toEqual([null, 250, true, ['S2']])
    p.key('z', { ctrlKey: true, target: holder() })
    expect(lengths().S2).toBeNull()
  })
  it('Escape leaves it as it was, with nothing to take back', () => {
    click(label('S1'))
    write('250'); press('Escape')
    expect([typing(), lengths().S1, holder() === canvas(), selected(), p.button('Undo').hasAttribute('disabled')]).toEqual([null, 100, true, ['S1'], true])
  })
  it('an empty one takes the length away', () => {
    click(label('S1'))
    p.act(() => { Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!.set!.call(field(), ''); fire(field()!, 'input') })
    press('Enter')
    expect(lengths().S1).toBeNull()
  })
  it('Tab takes it and goes on to the next run without one, round the drawing, and closes after the last', () => {
    click(label('S4'))
    write('40'); expect(press('Tab').defaultPrevented).toBe(true)
    expect([typing(), selected(), field()!.value]).toEqual(['Length of S2 in mm', ['S2'], ''])
    write('20'); press('Tab')
    expect(typing()).toBe('Length of S3 in mm')
    write('30'); press('Tab')
    expect([typing(), holder() === canvas(), lengths()]).toEqual([null, true, { S1: 100, S2: 20, S3: 30, S4: 40 }])
    undo(); expect(lengths()).toEqual({ S1: 100, S2: 20, S3: null, S4: 40 })                  // one length at a time
    undo(); expect(lengths()).toEqual({ S1: 100, S2: null, S3: null, S4: 40 })
    undo(); expect(lengths()).toEqual({ S1: 100, S2: null, S3: null, S4: null })
  })
  it('Shift+Tab goes to the one before, and nothing typed is nothing taken', () => {
    click(label('S1'))
    press('Tab', { shiftKey: true }); expect(typing()).toBe('Length of S3 in mm')
    press('Tab', { shiftKey: true }); expect(typing()).toBe('Length of S2 in mm')
    press('Tab'); expect(typing()).toBe('Length of S3 in mm')
    expect(p.button('Undo').hasAttribute('disabled')).toBe(true)
  })
  it('a click elsewhere takes it, and on the length of another run goes on there', () => {
    click(label('S2'))
    write('20'); click(label('S1'))
    expect([typing(), lengths().S2, selected()]).toEqual(['Length of S1 in mm', 20, ['S1']])
    write('110'); click(canvas())
    expect([typing(), lengths().S1, selected()]).toEqual([null, 110, []])
  })
  it('what cannot be a length is refused, says why, and the field stays with what was there', () => {
    click(label('S1'))
    for (const key of ['Enter', 'Tab']) {
      write('-5'); press(key)
      expect([typing(), field()!.value, lengths().S1]).toEqual(['Length of S1 in mm', '100', 100])
      expect(toast()).toMatch(/length/i)
    }
  })
  it('stays while another window is in front, with what was typed taken', () => {
    click(label('S2'))
    write('20'); p.act(() => { fire(field()!, 'focusout') })
    expect([typing(), lengths().S2]).toEqual(['Length of S2 in mm', 20])
  })
  it('goes with its harness, and what was typed goes to that one', () => {
    click(label('S2'))
    write('20'); p.act(() => { fire(document.body, 'pointerdown') })
    harness(1)
    expect([typing(), p.root.querySelector('input.docname').value, lengths().S2]).toEqual([null, 'Other', null])
    harness(0)
    expect([typing(), lengths().S2]).toEqual([null, 20])
  })
})

describe('without the pointer', () => {
  it('F2 on a run types its length, and Enter gives the keyboard back to it', () => {
    const { heard, tabTo } = hands(p)
    p.act(() => (document.activeElement as HTMLElement).blur())
    tabTo(e => e === canvas())
    press('ArrowLeft'); press('Home')
    expect(heard()).toMatch(/^Connector J1/)
    expect(press('F2').defaultPrevented, 'on a connector it is nothing').toBe(false)
    press('ArrowRight')
    expect(heard()).toMatch(/^Segment S1, .*100 mm/)
    expect(p.root.querySelector('.canvas-keys').textContent).toContain('F2 types its length')
    expect(press('F2').defaultPrevented).toBe(true)
    expect([typing(), selected()]).toEqual(['Length of S1 in mm', ['S1']])
    write('120'); press('Enter')
    expect([holder() === canvas(), heard(), lengths().S1]).toEqual([true, expect.stringMatching(/^Segment S1, .*120 mm/), 120])
  })
  it('the menu of a run has it, and so has a double click', () => {
    p.act(() => { fire(p.root.querySelector('g.seg[data-seg="S2"]'), 'contextmenu') })
    p.click(p.button('Set length…', p.root.querySelector('.popup.context')))
    expect([typing(), selected()]).toEqual(['Length of S2 in mm', ['S2']])
    press('Escape')
    const from = document.elementFromPoint
    document.elementFromPoint = () => p.root.querySelector('g.seg[data-seg="S3"]') as unknown as Element
    p.act(() => { fire(canvas(), 'dblclick') })
    document.elementFromPoint = from
    expect(typing()).toBe('Length of S3 in mm')
  })
  it('in True length nothing is typed', () => {
    click(label('S1')); press('Escape')
    p.click(p.button('True length'))
    p.act(() => canvas().focus())
    expect([press('F2').defaultPrevented, typing()]).toEqual([false, null])
    p.click(p.button('True length'))
  })
})

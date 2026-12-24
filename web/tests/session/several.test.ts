// Several things selected together, on the page: what is typed once for many wires, and what is done to connectors.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import type { Engine } from '../../src/commands/types'
import { type Doc, normalize } from '../../src/doc'
import { align } from '../../src/model/edit'
import { emptyDoc } from '../../src/model/types'
import { type FakeElement, fire, type } from '../dom'
import { startEngine } from '../engine'
import { type Page, fixture, openEditor } from './page'

/** The harness the board wizard makes between two boards, with nothing said of its wires. */
async function twoBoards(): Promise<Doc> {
  const python = await startEngine(), engine: Engine = { task: async (op, data, file) => python.ask(op, data, file) }
  const boards = ['fc', 'sensor'].map(n => ({ name: `${n}.kicad_pcb`, text: fixture(`tests/fixtures/kicad/${n}.kicad_pcb`) }))
  const r = await execute({ doc: emptyDoc(), engine }, 'board.harness', { boards, ends: [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }], length_mm: 300 })
  if (!r.ok) throw new Error(r.message)
  return r.doc!
}
/** J1 by J2 to J3, with a cable of two, a shield in it, and a wire in mm². */
const small = () => normalize({ kabelschau: 3, name: 'Small',
  connectors: [{ id: 'J1', pincount: 6, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 6, pos: [600, 0], exit: 'left' }, { id: 'J3', pincount: 2, pos: [600, 500], exit: 'left' }],
  topology: { nodes: [{ id: 'B1', pos: [300, 300] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 100 }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['B1', 'J3'], length_mm: 100 }] },
  cables: [{ id: 'C1', type: '2-core', shield: true }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'CAN_H', color: 'RD', awg: 24, cable: 'C1' }, { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'CAN_L', color: 'GN', awg: 24, cable: 'C1' },
    { id: 'W3', from: 'J1.3', to: 'J2.3', signal: 'GND', cable: 'C1', core: 's' }, { id: 'W4', from: 'J1.4', to: 'J2.4', signal: 'GND', mm2: 0.5 }, { id: 'W5', from: 'J1.5', to: 'J3.1', signal: 'EN' }],
} as Partial<Doc>)

let p: Page, boards: Doc
beforeAll(async () => { boards = await twoBoards(); p = await openEditor([boards, small()], { flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 90_000)
const ctrl = { ctrlKey: true }, shift = { shiftKey: true }
const on = (id: string) => id.startsWith('B') ? `g.node[data-node="${id}"]` : id.startsWith('W') ? `g.wire[data-wire="${id}"]` : `g.conn[data-node="${id}"]`
const press = (id: string, more = {}) => p.act(() => { const e = p.root.querySelector(on(id)); fire(e, 'pointerdown', more); fire(e, 'pointerup', more) })
const ask = (id: string, item: string) => { p.act(() => { fire(p.root.querySelector(on(id)), 'contextmenu') }); p.click(p.button(item, p.root.querySelector('.popup.context'))) }
const inspector = () => p.root.querySelector('.inspector') as FakeElement
const field = (label: string) => inspector().querySelectorAll('label').find(l => l.textContent.startsWith(label))!.querySelector('input') as FakeElement
const enter = (label: string, text: string) => { const f = field(label); p.act(() => type(f, text)); p.act(() => { fire(f, 'keydown', { key: 'Enter' }) }) }
const wire = (id: string) => p.stored().wires.find(w => w.id === id)!
const title = () => inspector().querySelector('h3').textContent
const toast = () => p.root.querySelector('.toast')?.textContent

describe('all wires between two boards', () => {
  it('take a gauge by one selection and one entry, and lose it by one step back', () => {
    const n = boards.wires.length, before = p.stored()
    expect([n > 2, before.wires.some(w => w.awg != null || w.mm2 != null)]).toEqual([true, false])
    ask('fc-J1', `Select the ${n} wires of fc-J1`)
    expect(title()).toBe(`${n} wires selected`)
    enter('AWG', '28')
    expect(p.stored().wires.map(w => w.awg)).toEqual(before.wires.map(() => 28))
    p.key('z', ctrl)
    expect(p.stored()).toEqual(before)
    expect(p.button('Undo').hasAttribute('disabled')).toBe(true)
  })
})

describe('wires picked together', () => {
  beforeAll(async () => { p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[1]); p.click(p.button('Harnesses')); await p.checked() }, 30_000)
  let before: Doc
  beforeEach(() => {
    p.key('Escape'); p.key('Escape')
    while (!p.button('Undo').hasAttribute('disabled')) p.key('z', ctrl)
    before = p.stored()
  })
  const lit = () => p.root.querySelectorAll('.wires .wire.selected').map(w => w.getAttribute('data-wire')).filter(Boolean)
  const boxes = () => inspector().querySelectorAll('.wire-pick'), box = (id: string) => boxes().find(b => b.querySelector('b').textContent === id)!
  const ticked = () => boxes().filter(b => b.getAttribute('aria-checked') === 'true').map(b => b.querySelector('b').textContent)
  const view = () => /translate\((\S+),(\S+)\) scale\((\S+)\)/.exec(p.root.querySelector('svg.canvas > g, svg.canvas g').getAttribute('transform'))!.slice(1).map(Number)
  /** A frame drawn on open canvas from one point of the drawing to another. */
  const frame = (a: [number, number], b: [number, number], more = {}) => {
    const [tx, ty, k] = view(), svg = p.root.querySelector('svg.canvas'), at = ([x, y]: [number, number]) => ({ clientX: x * k + tx, clientY: y * k + ty, ...more })
    for (const [does, where] of [['pointerdown', a], ['pointermove', b], ['pointerup', b]] as const) p.act(() => { fire(svg, does, at(where)) })
  }

  it('with Ctrl or Shift on the canvas, and out again', () => {
    press('W1'); press('W4', ctrl); press('W5', shift)
    expect([title(), lit()]).toEqual(['3 wires selected', ['W1', 'W4', 'W5']])
    p.act(() => { fire(p.root.querySelector('g.seg[data-seg="S1"]'), 'pointerdown', ctrl) })      // the run beside the wire that was meant
    expect(lit()).toEqual(['W1', 'W4', 'W5'])
    press('W4', { metaKey: true }); press('W5', ctrl)
    expect([title(), lit()]).toEqual(['Wire W1', ['W1']])                    // one wire is shown as it always was
    press('W2')
    expect(lit()).toEqual(['W2'])
  })
  it('by a frame across a run; a frame round connectors takes those alone', () => {
    frame([100, -200], [250, 400])
    expect(lit()).toEqual(['W1', 'W2', 'W3', 'W4', 'W5'])
    expect(p.root.querySelectorAll('g.conn.selected')).toEqual([])
    frame([-300, -300], [900, 200])
    expect([title(), lit(), inspector().querySelector('p').textContent]).toEqual(['2 items selected', [], 'J1, J2'])
    p.key('Escape'); press('W1'); frame([350, 320], [590, 700], shift)
    expect(lit()).toEqual(['W1', 'W5'])
  })
  it('by what they belong to, from the menu', () => {
    for (const [on, item, wires] of [['J1', 'Select the 5 wires of J1', ['W1', 'W2', 'W3', 'W4', 'W5']], ['J2', 'Select the 4 wires of J2', ['W1', 'W2', 'W3', 'W4']], ['W1', 'Select the 3 wires of cable C1', ['W1', 'W2', 'W3']]] as const) {
      ask(on, item)
      expect(lit()).toEqual(wires)
    }
    p.act(() => { fire(p.root.querySelector('g.seg[data-seg="S2"]'), 'contextmenu') })
    p.click(p.button('Select the 4 wires through S2', p.root.querySelector('.popup.context')))
    expect(lit()).toEqual(['W1', 'W2', 'W3', 'W4'])
    p.act(() => { fire(p.root.querySelector(on('W5')), 'contextmenu') })
    expect(p.root.querySelector('.popup.context').textContent).not.toContain('Select')       // its net is itself
    p.key('Escape')
  })
  it('from the rows of a connector, which stay there to pick more of', () => {
    press('J2')
    const row = (id: string) => inspector().querySelectorAll('.wire-line').find(r => r.querySelector('b').textContent === id)!
    p.click(row('W1'), ctrl)
    expect([title(), boxes().length, ticked()]).toEqual(['1 wire selected', 4, ['W1']])
    p.click(box('W4'), shift)
    expect([title(), ticked()]).toEqual(['4 wires selected', ['W1', 'W2', 'W3', 'W4']])
    p.click(box('W3'))
    expect([ticked(), boxes().length, lit()]).toEqual([['W1', 'W2', 'W4'], 4, ['W1', 'W2', 'W4']])
    for (const id of ['W1', 'W2', 'W4']) p.click(box(id))
    expect([title(), boxes().length]).toEqual(['0 items selected', 4])
    p.key('Escape'); expect(boxes()).toEqual([])
    press('J2'); p.click(row('W4')); expect(title()).toBe('Wire W4')         // without a key it is one wire, as before
  })

  it('say "mixed" where they differ, and are left alone until something is typed', () => {
    ask('J1', 'Select the 5 wires of J1')
    expect(['AWG', 'or mm²', 'Insulation ⌀', 'Signal', 'Cable', 'Extra'].map(l => [field(l).value, field(l).getAttribute('placeholder')]))
      .toEqual([['', 'mixed'], ['', 'mixed'], ['', 'not given'], ['', 'mixed'], ['', 'mixed'], ['', '0']])
    expect(inspector().querySelectorAll('.swatch.on')).toEqual([])
    for (const l of ['AWG', 'or mm²', 'Signal', 'Cable']) { p.act(() => field(l).focus()); p.act(() => field(l).blur()) }
    p.act(() => type(field('Signal'), 'X')); p.act(() => { Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field('Signal')), 'value')!.set!.call(field('Signal'), ''); fire(field('Signal'), 'input') }); p.act(() => field('Signal').blur())
    expect(p.stored()).toEqual(before)
    expect(p.button('Undo').hasAttribute('disabled')).toBe(true)
  })
  it('have one size: AWG takes mm² away, and mm² takes AWG', () => {
    press('W1'); press('W4', ctrl)
    enter('AWG', '26')
    expect([wire('W1').awg, wire('W4').awg, 'mm2' in wire('W4')]).toEqual([26, 26, false])
    expect([field('AWG').value, toast()]).toEqual(['26', expect.stringContaining('The size W4 had before is gone')])
    enter('or mm²', '0.25')
    expect(['W1', 'W4'].map(id => [wire(id).mm2, 'awg' in wire(id)])).toEqual([[0.25, false], [0.25, false]])
    p.key('z', ctrl); p.key('z', ctrl)
    expect(p.stored()).toEqual(before)
  })
  it('take a colour, a signal, a cable and an extra length, each one step', () => {
    press('W4'); press('W5', ctrl)
    p.click(inspector().querySelectorAll('.swatch').find(b => b.textContent === 'BK'))
    enter('Signal', 'RET'); enter('Cable', 'C7'); enter('Extra', '15')
    for (const id of ['W4', 'W5']) expect(wire(id)).toMatchObject({ color: 'BK', signal: 'RET', cable: 'C7', extra_mm: 15 })
    for (let i = 0; i < 4; i++) p.key('z', ctrl)
    expect(p.stored()).toEqual(before)
  })
  it('what is typed goes to those it was typed for, when another is picked', () => {
    press('W4'); press('W5', ctrl)
    p.act(() => type(field('AWG'), '22'))
    p.act(() => { fire(p.root.querySelector(on('W2')), 'pointerdown', ctrl) })
    expect([wire('W2').awg, wire('W4').awg, wire('W5').awg]).toEqual([24, 22, 22])
    expect([title(), field('AWG').getAttribute('placeholder')]).toEqual(['3 wires selected', 'mixed'])
  })
  it('are named where one cannot take a value, and the others can be given it', () => {
    ask('W1', 'Select the 3 wires of cable C1')
    enter('Insulation ⌀', '1.2')
    expect(p.stored()).toEqual(before)
    const told = inspector().querySelector('.refused')
    expect(told.textContent).toContain('W3 is the shield of a cable')
    p.click(p.button('Give it to the other 2', told))
    expect(before.wires.map(w => wire(w.id).od_mm)).toEqual([1.2, 1.2, undefined, undefined, undefined])
    expect(inspector().querySelector('.refused')).toBeNull()
  })
  it('say in a line what they lack, and those can be selected', () => {
    ask('J1', 'Select the 5 wires of J1')
    expect(inspector().querySelector('.gaps').textContent).toBe('2 of 5 have no gauge · 3 of 5 have no colour · none has an insulation diameter')
    p.click(p.button('2 of 5 have no gauge', inspector()))
    expect([title(), lit()]).toEqual(['2 wires selected', ['W3', 'W5']])
    enter('AWG', '24'); enter('Insulation ⌀', '')
    expect(inspector().querySelector('.gaps').textContent).toBe('none has a colour · none has an insulation diameter')
  })
  it('and connectors with them: each is done what can be done to it, and all are deleted', () => {
    press('J3'); press('B1', shift); press('W4', ctrl); press('W1', ctrl)
    expect([title(), inspector().querySelector('p').textContent]).toEqual(['4 items selected', 'J3, B1, 2 wires'])
    enter('AWG', '20')
    expect([wire('W4').awg, wire('W1').awg]).toEqual([20, 20])
    p.key('ArrowRight', shift)
    expect([p.stored().connectors[2].pos, p.stored().connectors[0].pos]).toEqual([[610, 500], [0, 0]])
    p.click(p.button('Duplicate without the wires'))
    expect([p.stored().connectors.length, p.stored().wires.length, title()]).toEqual([4, 5, '2 items selected'])
    p.key('z', ctrl)
    expect(title()).not.toBe('2 items selected')                             // the copies are gone, and are not selected any more
    press('J3'); press('W4', ctrl); p.key('Delete')
    expect([p.stored().connectors.map(c => c.id), p.stored().wires.map(w => w.id)]).toEqual([['J1', 'J2'], ['W1', 'W2', 'W3']])
    p.key('z', ctrl)
    expect(p.stored().wires).toHaveLength(5)
  })
  it('several connectors are lined up, copied and deleted as before, from the panel and from the menu', () => {
    press('J2'); press('J3', shift)
    expect(inspector().querySelectorAll('label')).toEqual([])                // no field of a wire
    p.click(p.button('Top', inspector()))
    expect(p.stored().connectors.map(c => c.pos)).toEqual(align(before, ['J2', 'J3'], 'top').connectors.map(c => c.pos))
    expect(p.stored()).not.toEqual(before)
    expect(p.button('Across', inspector()).hasAttribute('disabled')).toBe(true)
    p.key('z', ctrl)
    p.key('d', ctrl); expect(title()).toBe('2 items selected'); p.key('z', ctrl)
    press('J2'); press('J3', shift)
    p.act(() => { fire(p.root.querySelector(on('J3')), 'contextmenu') })
    const menu = p.root.querySelector('.popup.context')
    expect([title(), menu.textContent.includes('Rotate'), menu.textContent.includes('Space evenly')]).toEqual(['2 items selected', false, false])
    p.click(p.button('Delete 2 items', menu))
    expect(p.stored().connectors.map(c => c.id)).toEqual(['J1'])
    expect(toast()).toContain('Also taken away:')
  })
  it('a program selects them by the same command, and reads what is selected', async () => {
    const call = (id: string, args?: object) => (window as any).kabelschau.execute(id, args)
    const { value } = await call('wires.find', { where: { has_none: ['size'] } })
    await call('view.select', { wires: value.wires })
    expect(title()).toBe('2 wires selected')
    expect((await call('view.get')).value.selected).toEqual({ ids: [], wires: ['W3', 'W5'] })
    await call('view.select', { ids: ['J1'], wires: ['W1'] })
    expect((await call('view.get')).value.selected).toEqual({ ids: ['J1'], wires: ['W1'] })
    await call('view.select', { wires: ['W1'] })
    expect((await call('view.get')).value.selected).toEqual({ kind: 'wire', id: 'W1' })
  })
})

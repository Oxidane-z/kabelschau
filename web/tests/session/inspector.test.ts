// What is changed in the inspector goes by a command, each one step back, and is said and selected as the command says.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Table } from '../../src/commands/types'
import { type Doc, normalize } from '../../src/doc'
import { type FakeElement, fire, type } from '../dom'
import { hands } from './hands'
import { type Page, openEditor } from './page'

const calls: [string, unknown][] = []
vi.mock('../../src/commands/run', async original => {
  const real = await original<typeof import('../../src/commands/run')>()
  return { ...real, byPerson: (table: Table) => { const call = real.byPerson(table); return (...a: Parameters<typeof call>) => { if (!a[1].startsWith('view.')) calls.push([a[1], a[2]]); return call(...a) } } }
})

/** J1 by B1 to J2 and J3; J4 stands alone; J5 and J6 are mated by two mates. C1 is a cable of three with a shield, W4 and W5 share a pin. */
const bench = () => normalize({ kabelschau: 4, name: 'Bench',
  connectors: [{ id: 'J1', pincount: 6, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 4, pos: [600, 0], exit: 'left' }, { id: 'J3', pincount: 2, pos: [600, 400], exit: 'left' }, { id: 'J4', pincount: 2, pos: [0, 700], exit: 'right' },
    { id: 'J5', pincount: 2, pos: [0, 1000], exit: 'right' }, { id: 'J6', pincount: 2, pos: [600, 1000], exit: 'left' }],
  mates: [{ from: 'J5', to: 'J6', pins: { 1: '1' } }, { from: 'J6', to: 'J5', pins: { 2: '2' } }],
  topology: { nodes: [{ id: 'B1', pos: [300, 200] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 200, covering: 'braid' }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['B1', 'J3'], length_mm: 150 }] },
  splices: [{ id: 'SP1', at: 'B1' }], cables: [{ id: 'C1', type: '3-core', part: 'X-3', shield: true }],
  wires: [...[1, 2, 3].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, cable: 'C1', awg: 24 })),
    { id: 'W4', from: 'J1.4', to: 'J3.1', signal: 'GND', awg: 22, od_mm: 1.3, to_terminal: 'T-1' }, { id: 'W5', from: 'J1.4', to: 'J3.2', awg: 22 }],
} as Partial<Doc>)

let p: Page, h: ReturnType<typeof hands>, before: Doc
beforeAll(async () => { p = await openEditor([bench()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] }); h = hands(p); await p.checked() }, 60_000)
beforeEach(() => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
  before = p.stored(); calls.length = 0
})
const on = (id: string) => id.startsWith('B') ? `g.node[data-node="${id}"]` : id.startsWith('W') ? `g.wire[data-wire="${id}"]` : id.startsWith('S') ? `g.seg[data-seg="${id}"]` : `g.conn[data-node="${id}"]`
const pick = (id: string) => p.act(() => { const e = p.root.querySelector(on(id)); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const inspector = () => p.root.querySelector('.inspector') as FakeElement
const title = () => inspector().querySelector('h3').textContent
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const labelled = (label: string, within = inspector()) => within.querySelectorAll('label').find(l => l.textContent.startsWith(label)) as FakeElement
const enter = (label: string, text: string) => {
  const f = labelled(label).querySelector('input') as FakeElement
  p.act(() => { f.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value')!.set!.call(f, ''); fire(f, 'input') })
  if (text) p.act(() => type(f, text))
  p.act(() => { fire(f, 'keydown', { key: 'Enter' }) })
}
const choose = (e: FakeElement, value: string) => p.act(() => { e.value = value; fire(e, 'change') })
const select = (label: string) => inspector().querySelectorAll('select').find(s => s.getAttribute('aria-label') === label) ?? labelled(label).querySelector('select')
const tick = (label: string) => p.act(() => { const box = inspector().querySelectorAll('label').find(l => l.textContent.trim() === label)!.querySelector('input') as FakeElement; box.checked = !box.checked; fire(box, 'click') })
const press = (name: string) => p.click(p.button(name, inspector()))
/** As the parts list does, where a part number is given first. */
const give = async (args: object) => { expect(await (window as any).kabelschau.execute('part.give', args)).toMatchObject({ ok: true }); p.act(() => {}) }
const group = (name: string) => inspector().querySelectorAll('[role="group"]').find(g => g.getAttribute('aria-label') === name)
const cable = () => p.stored().cables![0]
/** One step back is all of it. */
const undone = () => { p.key('z', { ctrlKey: true }); expect(p.stored()).toEqual(before); expect(p.button('Undo').hasAttribute('disabled')).toBe(true) }

describe('the design as a whole', () => {
  it('takes an allowance, and gives it back when the field is emptied', () => {
    enter('Each end', '5'); enter('Plus', '2'); enter('Each end', '')
    expect(calls).toEqual([['design.allowance', { per_end_mm: 5 }], ['design.allowance', { percent: 2 }], ['design.allowance', { per_end_mm: null }]])
    expect(p.stored().allowance).toEqual({ percent: 2 })
  })
  it('takes the title block', () => {
    enter('Part no.', 'H-1')
    expect([calls, p.stored().meta]).toEqual([[['design.set', { part_number: 'H-1' }]], { part_number: 'H-1' }])
    undone()
  })
  it('labels every wire end once', () => {
    press('Label every wire end')
    expect([calls, toast()]).toEqual([[['label.wire-ends', {}]], 'Added 10 labels: one on each wire end that had none.'])
    press('Label every wire end')
    expect(toast()).toBe('Every wire end already has a label.')
    undone()
  })
})

describe('a wire', () => {
  it('is left loose at one end, and what is lost with it is said', () => {
    pick('W4'); press('Detach from J3.1')
    expect(calls).toEqual([['wire.detach', { id: 'W4', end: 'to' }]])
    expect([title(), toast()]).toEqual(['Loose end LE1', 'The terminal T-1 named for that end is gone.'])
    undone()
  })
  it('is paired, and taken out of its pair', () => {
    pick('W4'); choose(select('Paired with'), 'W5')
    expect([calls, p.stored().twists, p.stored().cables]).toEqual([[['wire.pair', { id: 'W4', with: 'W5' }]], [{ id: 'T1', pair: true }], before.cables])
    choose(select('Paired with'), '')
    expect(calls[1]).toEqual(['wire.unpair', { id: 'W4' }])
    expect(p.stored().wires).toEqual(before.wires)
  })
  it('leaves its cable for a pair only once that is said and wanted', () => {
    pick('W2'); enter('Cable', '')                                             // W1 is a core of C1 still, and W2 a loose wire
    const was = p.stored()
    calls.length = 0
    pick('W1'); choose(select('Paired with'), 'W2')
    expect([calls, p.stored()]).toEqual([[], was])
    expect(group('Pair W1 with W2')!.textContent).toContain('W1 would leave cable C1')
    press('Keep it as it is')
    expect([calls, group('Pair W1 with W2')]).toEqual([[], undefined])
    choose(select('Paired with'), 'W2'); press('Pair them')
    expect(calls).toEqual([['wire.pair', { id: 'W1', with: 'W2', accept_loss: true }]])
    expect(p.stored().wires.slice(0, 3).map(w => [w.cable, w.twist])).toEqual([[undefined, 'T1'], [undefined, 'T1'], ['C1', undefined]])
    p.key('z', { ctrlKey: true }); expect(p.stored()).toEqual(was)
  })
  it('says what its datasheet does, and gives it to the others of its size', () => {
    pick('W4'); enter('Ω per m', '0.05'); press('Give the other AWG 22 wires these (1)')
    expect(calls).toEqual([['wire.figures', { id: 'W4', ohm_per_m: 0.05 }], ['wire.share-figures', { id: 'W4' }]])
    expect([toast(), p.stored().wires[4].ohm_per_m]).toEqual(['Gave 1 more AWG 22 wire these figures, where they had none.', 0.05])
  })
  it('has a part number to change and to take away where one is given, and asks for none where not', async () => {
    pick('W4')
    expect([labelled('Maker'), labelled('Part no.')]).toEqual([undefined, undefined])
    await give({ kind: 'wire', ids: ['W4'], part: '3050' })
    enter('Maker', 'Alpha'); enter('Part no.', '3051')
    expect(calls.slice(-2)).toEqual([['part.give', { kind: 'wire', ids: ['W4'], maker: 'Alpha' }], ['part.give', { kind: 'wire', ids: ['W4'], part: '3051' }]])
    enter('Maker', ''); enter('Part no.', '')
    expect([p.stored(), labelled('Part no.')]).toEqual([before, undefined])
  })
})

describe('a cable', () => {
  it('is said to be what it is', () => {
    pick('W1'); enter('Type', '3-core PUR'); tick('Twisted'); tick('Differential pair')
    expect(calls).toEqual([['cable.set', { id: 'C1', type: '3-core PUR' }], ['cable.set', { id: 'C1', twisted: true }], ['cable.set', { id: 'C1', pair: true }]])
    expect([cable(), toast()]).toEqual([{ ...before.cables![0], type: '3-core PUR', twisted: true, pair: true }, 'C1 is marked as a pair, and has 3 wires.'])
    enter('g per m', '30')                                                      // of a core only what is its own is asked, so this is the cable's
    expect(calls[3]).toEqual(['cable.figures', { id: 'C1', g_per_m: 30 }])
  })
  it('keeps what is typed of it for itself, also when another wire is picked meanwhile', () => {
    pick('W1')
    p.act(() => type(labelled('Type').querySelector('input'), ' long'))
    pick('W4')
    expect([calls, title()]).toEqual([[['cable.set', { id: 'C1', type: ' long'.trim() }]], 'Wire W4'])
  })
  it('has a shield on a pin at one end, with its terminal, and is joined by a wire at both', () => {
    pick('W1'); choose(select('Shield at J1'), 'pin')
    expect(calls).toEqual([])                                                 // no pin is chosen yet
    choose(select('Shield at J1: pin'), '5'); enter('Terminal', 'T-9')
    choose(select('Shield at J2'), 'insulated')
    expect(calls).toEqual([['cable.shield-end', { id: 'C1', at: 'J1', on: 'J1.5' }], ['cable.shield-end', { id: 'C1', at: 'J1', terminal: 'T-9' }], ['cable.shield-end', { id: 'C1', at: 'J2', insulated: true }]])
    expect(cable().shield_ends).toEqual([{ to: 'J1.5', terminal: 'T-9' }, { at: 'J2', insulated: true }])
    choose(select('Shield at J2'), 'none'); choose(select('Shield at J2'), 'pin'); choose(select('Shield at J2: pin'), '4')
    expect(calls.slice(3)).toEqual([['cable.shield-end', { id: 'C1', at: 'J2', not_given: true }], ['cable.shield-end', { id: 'C1', at: 'J2', on: 'J2.4' }]])
    expect(toast()).toBe('The shield of C1 is joined at both ends: it is wire W6 of the cable now, core s.')
    expect(p.stored().wires[5]).toMatchObject({ id: 'W6', from: 'J1.5', to: 'J2.4', cable: 'C1', core: 's', from_terminal: 'T-9' })
  })
  it('loses its shield at once where nothing is said of it, else only once that is said', () => {
    pick('W1'); tick('Shielded'); tick('Shielded')
    expect(calls).toEqual([['cable.shield', { id: 'C1', on: false }], ['cable.shield', { id: 'C1', on: true }]])
    choose(select('Shield at J1'), 'insulated'); calls.length = 0
    tick('Shielded')
    expect([calls, group('Turn off the shield of C1')!.textContent]).toEqual([[], expect.stringContaining('insulated at J1')])
    press('Turn off the shield')
    expect([calls, cable()]).toEqual([[['cable.shield', { id: 'C1', on: false, accept_loss: true }]], { id: 'C1', type: '3-core', part: 'X-3' }])
  })
})

describe('a segment', () => {
  it('is folded, labelled, covered and built', async () => {
    pick('S1'); press('Fold this run'); press('Remove the fold'); press('Add a label'); press('Remove label L1')
    expect(calls).toEqual([['segment.fold', { id: 'S1' }], ['segment.unfold', { id: 'S1' }], ['label.add', { where: 'S1' }], ['label.delete', { id: 'L1' }]])
    choose(select('Build status of S1'), 'crimped'); choose(select('Build status of S1'), '')
    await give({ kind: 'covering', ids: ['S1'], part: '51036' }); enter('Maker', 'Tesa')
    expect(calls.slice(4).filter(c => !('part' in (c[1] as object)))).toEqual([['segment.set', { id: 'S1', status: 'crimped' }], ['segment.set', { id: 'S1', status: null }], ['part.give', { kind: 'covering', ids: ['S1'], maker: 'Tesa' }]])
  })
  it('is deleted, and nothing is selected then', () => {
    pick('S3'); press('Delete segment')
    expect([calls, title()]).toEqual([[['items.delete', { ids: [{ kind: 'segment', id: 'S3' }] }]], 'Design overview'])
    expect(toast()).toBe('W4 and W5 have no run from one end to the other any more.')
    undone()
  })
})

describe('a connector', () => {
  it('has as many pins as is typed, and says which wire is on none then', () => {
    pick('J3'); enter('Pins', '1')
    expect([calls, toast()]).toEqual([[['connector.set', { id: 'J3', pins: 1 }]], 'W5 is on a pin J3 no longer has.'])
    enter('Pins', '0')
    expect([p.stored().connectors[2].pincount, toast()]).toEqual([1, 'pins has to be 1 or more, not 0.'])
    enter('Pins', '')
    expect([p.stored().connectors[2].pincount, calls.length]).toEqual([1, 2])
  })
  it('gets a splice, which is selected', () => {
    pick('J3'); press('Add splice here')
    expect([calls, title()]).toEqual([[['splice.add', { at: 'J3' }]], 'Splice SP2'])
    undone()
  })
  it('says a signal and a colour of a pin, for every wire on it', () => {
    const signal = (pin: string) => inspector().querySelectorAll('input').find(i => i.getAttribute('aria-label') === `Signal on pin ${pin}`) as FakeElement
    pick('J1')
    p.act(() => type(signal('1'), 'CAN')); p.act(() => signal('1').blur())
    p.act(() => type(signal('4'), 'X')); p.act(() => signal('4').blur())
    expect(calls).toEqual([['wire.set', { id: 'W1', signal: 'CAN' }], ['wires.set', { where: { pin: 'J1.4' }, signal: 'X' }]])
    expect([p.stored().wires.map(w => w.signal), toast()]).toEqual([['CAN', undefined, undefined, 'X', 'X'], 'Changed 2 wires: W4 and W5.'])
    press('Colour of pin 1'); p.click(inspector().querySelectorAll('.pinpick .swatch').find(b => b.textContent === 'GN'))
    expect(calls[2]).toEqual(['wire.set', { id: 'W1', color: 'GN' }])
    expect(inspector().querySelector('.pinpick')).toBeNull()
  })
  it('is wired to another, and wired anew only once that is shown', () => {
    pick('J4'); choose(select('To'), 'J3'); press('Add 2 wires')
    expect([calls, group('Rewire J4 to J3')!.textContent]).toEqual([[], expect.stringContaining('Check before applying')])      // W4 is on J3.1 already
    press('Cancel')
    choose(select('To'), 'J2'); choose(select('Mapping'), 'reversed'); press('Add 2 wires'); press('Apply anyway')
    expect(calls).toEqual([['connector.connect', { from: 'J4', to: 'J2', mapping: 'reversed', accept_loss: true }]])
    expect(p.stored().wires.slice(5).map(w => [w.from, w.to])).toEqual([['J4.1', 'J2.2'], ['J4.2', 'J2.1']])
    choose(select('Mapping'), 'straight'); press('Rewire 1 to 1')
    expect([calls.length, group('Rewire J4 to J2')!.textContent]).toEqual([1, expect.stringContaining('W6: J2.2 → J2.1')])
    press('Apply')
    expect(calls[1]).toEqual(['connector.connect', { from: 'J4', to: 'J2', mapping: 'straight', accept_loss: true }])
    expect([toast(), group('Rewire J4 to J2')]).toEqual([expect.stringContaining('J4 to J2 is now wired 1 to 1: 2 wire ends moved at J2.'), undefined])
  })
  it('is mated with another, pin by pin, and parted', () => {
    pick('J4'); choose(select('Mate with'), 'J3'); press('Mate J4 with J3')
    expect([calls, toast()]).toEqual([[['mate.set', { from: 'J4', to: 'J3', pins: { 1: '1', 2: '2' } }]], 'J4 is mated with J3, with no wire.'])
    choose(select('Pins of the mate with J3'), 'whole'); choose(select('Pins of the mate with J3'), 'map'); choose(select('J4.2 meets'), '')
    expect(calls.slice(1)).toEqual([['mate.set', { from: 'J4', to: 'J3', pins: null }], ['mate.set', { from: 'J4', to: 'J3', pins: { 1: '1', 2: '2' } }], ['mate.set', { from: 'J4', to: 'J3', pins: { 1: '1' } }]])
    press('Remove the mate')
    expect([calls[4], p.stored().mates]).toEqual([['mate.delete', { from: 'J4', to: 'J3' }], before.mates])
  })
  it('keeps two mates with the same connector apart', () => {
    pick('J5')
    p.click(p.button('Remove the mate', inspector().querySelectorAll('.mate-edit')[1]))
    expect([calls, p.stored().mates]).toEqual([[['mate.delete', { from: 'J5', to: 'J6', nth: 2 }]], before.mates!.slice(0, 1)])
    undone()
  })
  it('comes on a finished cable, or is made here', () => {
    pick('J3'); choose(select('As one with'), 'J2'); enter('Maker', 'Samtec'); enter('Length', '300'); choose(select('Also ends at'), 'J1')
    expect(calls).toEqual([['finished.add', { ends: ['J3', 'J2'] }], ['finished.set', { id: 'FC1', maker: 'Samtec' }], ['finished.set', { id: 'FC1', length_mm: 300 }], ['finished.set', { id: 'FC1', ends: ['J3', 'J2', 'J1'] }]])
    press('Made here, not bought finished')
    expect([calls[4], p.stored().finished_cables]).toEqual([['finished.delete', { id: 'FC1' }], undefined])
  })
})

describe('by the keyboard', () => {
  const is = (c: string) => (e: FakeElement) => (e.getAttribute('class') ?? '').split(' ').includes(c)
  const field = () => [h.holder().nodeName, inspector().contains(h.holder())]
  beforeEach(() => { pick('J1'); p.act(() => (p.root.querySelector('.right') as FakeElement).focus()) })

  it('the pins are gone through as the rows of a table, and Enter opens one', () => {
    h.tabTo(is('pinrow')); expect(h.at()).toBe('Pin 1, to J2.1')
    for (const [key, pin] of [['ArrowDown', 'Pin 2, to J2.2'], ['End', 'Pin 6, not wired'], ['ArrowUp', 'Pin 5, not wired'], ['ArrowUp', 'Pin 4, to J3.1, J3.2'], ['Home', 'Pin 1, to J2.1']]) { h.press(key); expect(h.at()).toBe(pin) }
    expect([p.stored().connectors[0].pos, title()]).toEqual([[0, 0], 'Connector J1'])         // the arrows move nothing, and select nothing
    h.press('End'); h.press('ArrowUp'); h.press('ArrowUp'); h.press('Enter')
    expect([title(), field()]).toEqual(['Pin J1.4', ['INPUT', true]])
  })
  it('Tab goes on from a pin to its colour and its signal, and down the signals', () => {
    h.tabTo(is('pinrow')); h.press('ArrowDown')
    const way = ['Tab', 'Tab', 'Tab', 'Tab'].map(k => { h.press(k); return h.at() })
    expect(way).toEqual(['Colour of pin 2', 'Signal on pin 2', 'Signal on pin 3', 'Signal on pin 4'])
    const back = ['Tab', 'Tab', 'Tab', 'Tab', 'Tab'].map(k => { h.press(k, { shiftKey: true }); return h.at() })
    expect(back).toEqual(['Signal on pin 3', 'Signal on pin 2', 'Colour of pin 2', 'Pin 2, to J2.2', 'Signal on pin 1'])
  })
  it('a colour is picked from the colours, and Escape leaves it as it is', () => {
    h.tabTo(is('pinrow')); h.press('Tab'); h.press('Enter')
    expect([h.holder().getAttribute('title'), h.holder().getAttribute('aria-checked')]).toEqual(['No colour', 'true'])
    h.press('Escape')
    expect([h.at(), title(), inspector().querySelector('.pinpick'), calls]).toEqual(['Colour of pin 1', 'Connector J1', null, []])
    h.press('Enter'); h.tabTo(e => e.textContent === 'GN'); h.press('Enter')
    expect([h.at(), inspector().querySelector('.pinpick'), calls]).toEqual(['Colour of pin 1', null, [['wire.set', { id: 'W1', color: 'GN' }]]])
  })
  it('the wires of a connector are gone through too, and opened', () => {
    h.tabTo(is('wire-line')); expect(h.at()).toBe('Wire W1, J1.1 to J2.1, AWG 24')
    h.press('ArrowDown'); h.press('Enter')
    expect([title(), field()]).toEqual(['Wire W2', ['INPUT', true]])
  })
  it('or picked with others, to go on in their list', () => {
    h.tabTo(is('wire-line')); h.press('End'); h.press('Enter', { ctrlKey: true })
    expect([title(), h.holder().getAttribute('data-wire'), h.holder().getAttribute('aria-checked')]).toEqual(['1 wire selected', 'W5', 'true'])
  })
  it('and on a pin deleted, by a button that says which', () => {
    p.click(p.button('Select pin 2')); p.act(() => (p.root.querySelector('.right') as FakeElement).focus())
    h.tabTo(is('wire-row')); h.press('Tab')
    expect([h.at(), h.holder().textContent]).toEqual(['Delete wire W2', '×'])
    h.press('Enter')
    expect([calls, p.stored().wires.map(w => w.id)]).toEqual([[['items.delete', { ids: [{ kind: 'wire', id: 'W2' }] }]], ['W1', 'W3', 'W4', 'W5']])
  })
  it('and a click in the line of a pin or in the fields of a wire is for what is there', () => {
    p.click(inspector().querySelectorAll('input').find(i => i.getAttribute('aria-label') === 'Signal on pin 2'))
    expect(title()).toBe('Connector J1')
    p.click(p.button('Select pin 2')); expect(title()).toBe('Pin J1.2')
    p.click(inspector().querySelector('.wire-row .swatch')); expect(title()).toBe('Pin J1.2')
    pick('J1'); p.click(inspector().querySelectorAll('.wire-line')[2]); expect(title()).toBe('Wire W3')
  })
})

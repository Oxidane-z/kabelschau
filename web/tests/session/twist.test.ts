// Wires twisted together, on the page: by the inspector and by the menu of the canvas, each one step back.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { type FakeElement, fire, type } from '../dom'
import { type Page, openEditor } from './page'

/** Four loose wires from J1 to J2, and two cores of a cable, one of them its shield. */
const bench = () => normalize({ kabelschau: 2, name: 'Bench',
  connectors: [{ id: 'J1', pincount: 6, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 6, pos: [600, 0], exit: 'left' }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 300 }] }, cables: [{ id: 'C1', type: '1-core', shield: true }],
  wires: [1, 2, 3, 4, 5, 6].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, awg: 24, color: 'RD', signal: `S_${n}`, ...(n > 4 && { cable: 'C1' }), ...(n > 5 && { core: 's' }) })),
} as Partial<Doc>)
/** What a file may have wrong: a turn that is no length. */
const wrong = normalize({ ...bench(), name: 'Wrong', twists: [{ id: 'T1', pitch_mm: 'tight' }], wires: bench().wires.map((w, i) => (i < 2 ? { ...w, twist: 'T1' } : w)) } as unknown as Partial<Doc>)

let p: Page, before: Doc
beforeAll(async () => { p = await openEditor([bench(), wrong], { flags: { 'kabelschau.parts': '0' } }); await p.checked() }, 90_000)
const ctrl = { ctrlKey: true }
beforeEach(() => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', ctrl)
  before = p.stored()
})
const wire = (id: string) => p.root.querySelector(`g.wire[data-wire="${id}"]`)
const pick = (...ids: string[]) => ids.forEach((id, i) => p.act(() => { const e = wire(id), more = i ? ctrl : {}; fire(e, 'pointerdown', more); fire(e, 'pointerup', more) }))
const inspector = () => p.root.querySelector('.inspector') as FakeElement
const press = (name: string) => p.click(p.button(name, inspector()))
const menu = (id: string) => { p.act(() => { fire(wire(id), 'contextmenu') }); return p.root.querySelector('.popup.context') }
const group = () => inspector().querySelectorAll('[role="group"]').find(g => /^Twist /.test(g.getAttribute('aria-label') ?? ''))
const twists = (d = p.stored()) => [d.wires.map(w => w.twist ?? '-').join(' '), d.twists]
const heads = () => [...inspector().querySelectorAll('h4').map(h => h.textContent), ...inspector().querySelectorAll('.group summary').map(g => `${g.querySelector('.group-name').textContent}: ${g.querySelector('.said').textContent}`)]
const title = () => inspector().querySelector('h3').textContent
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const input = (kind: string) => group()!.querySelectorAll('input').find(i => i.type === kind) as FakeElement, turn = () => input('number')
const enter = (f: FakeElement, text: string) => { p.act(() => type(f, text)); p.act(() => { fire(f, 'keydown', { key: 'Enter' }) }) }

describe('wires twisted together', () => {
  it('by the inspector of several: then it says of what turn they are, and whether they are a pair', () => {
    pick('W1', 'W2')
    expect(group()).toBeUndefined()
    press('Twist together')
    expect([twists(), heads().at(-1)]).toEqual([['T1 T1 - - - -', undefined], 'Twist T1'])
    expect([turn().value, turn().getAttribute('placeholder'), turn().getAttribute('data-sets')]).toEqual(['', 'not given', 'twist T1 pitch_mm'])
    enter(turn(), '20')
    const box = input('checkbox')
    p.act(() => { box.checked = true; fire(box, 'click') })
    expect(twists()[1]).toEqual([{ id: 'T1', pitch_mm: 20, pair: true }])
    press('Untwist T1')
    expect([twists(), toast()]).toEqual([['- - - - - -', undefined], 'Twist T1 of W1 and W2 is gone, with its turn of 20 mm.'])
    for (let i = 0; i < 4; i++) p.key('z', ctrl)
    expect([p.stored(), p.button('Undo').hasAttribute('disabled')]).toEqual([before, true])
  })
  it('are listed with each wire of theirs, which leads to the others', () => {
    pick('W1', 'W2', 'W3'); press('Twist together')
    pick('W2')
    expect([title(), group()!.querySelectorAll('.wrap button').map(b => [b.textContent.trim(), b.getAttribute('aria-current')])]).toEqual(['Wire W2', [['W1 · S_1', 'false'], ['W2 · S_2', 'true'], ['W3 · S_3', 'false']]])
    p.click(group()!.querySelectorAll('.wrap button')[2])
    expect(title()).toBe('Wire W3')
    press('Take W3 out')
    expect([twists()[0], group()]).toEqual(['T1 T1 - - - -', undefined])
    expect(heads()).toContain('Twist: none')
    pick('W6')                                                                                       // a shield is twisted with none
    expect(heads().filter(h => h.startsWith('Twist'))).toEqual([])
  })
  it('by the menu of the canvas, which selects them too', () => {
    pick('W3', 'W4')
    p.click(p.button('Twist together', menu('W4')))
    expect(twists()[0]).toBe('- - T1 T1 - -')
    p.key('Escape'); pick('W1')
    p.click(p.button('Select the 2 wires of twist T1', menu('W3')))
    expect([title(), group()?.getAttribute('aria-label')]).toEqual(['2 wires selected', 'Twist T1'])
    p.click(p.button('Untwist T1', menu('W4')))
    expect(twists()[0]).toBe('- - - - - -')
  })
  it('of several groups, or of some of one, can be put together anew', () => {
    pick('W1', 'W2'); press('Twist together'); pick('W3', 'W4'); press('Twist together')
    pick('W2', 'W3')
    expect([group(), inspector().textContent.includes('W2 is in T1 and W3 is in T2.')]).toEqual([undefined, true])
    press('Twist together')
    expect(twists()[0]).toBe('- T3 T3 - - -')
    pick('W3', 'W2', 'W1'); press('Twist together'); pick('W1', 'W2')
    expect(twists()[0]).toBe('T3 T3 T3 - - -')
    press('Twist only these 2')
    expect(twists()[0]).toBe('T4 T4 - - - -')
  })
  it('that cannot be are refused, and why is said', () => {
    pick('W1', 'W5'); press('Twist together')
    expect([p.stored(), toast()]).toEqual([before, 'W1 is a loose wire, and W5 is a core of cable C1. Only loose wires, or cores of one cable, can be twisted together.'])
  })
  it('are paired by the wire, as one twist', () => {
    pick('W1')
    const s = inspector().querySelectorAll('select').find(x => x.querySelectorAll('option').some(o => o.getAttribute('value') === 'W2'))!
    expect(s.querySelectorAll('option').map(o => o.getAttribute('value')), 'not the shield').toEqual(['', 'W2', 'W3', 'W4', 'W5'])
    p.act(() => { s.value = 'W2'; fire(s, 'change') })
    expect([twists(), input('checkbox').checked]).toEqual([['T1 T1 - - - -', [{ id: 'T1', pair: true }]], true])
    expect(p.root.querySelectorAll('.wires .wire.selected, .wires .wire.hot').map(w => w.getAttribute('data-wire')).filter(Boolean)).toEqual(expect.arrayContaining(['W1', 'W2']))
  })
})

it('a problem of a twist leads to its field', async () => {
  p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[1]); p.click(p.button('Harnesses')); await p.checked()
  p.click(p.button('Problems', p.root.querySelector('.bottom')))
  const line = p.root.querySelectorAll('ul.issues li').find(e => e.textContent.includes('bad-twist'))!
  p.click(line.querySelector('button.go'))
  expect((document.activeElement as unknown as FakeElement).getAttribute('data-sets')).toBe('twist T1 pitch_mm')
  enter(turn(), '15')
  await p.until(() => !p.root.querySelectorAll('ul.issues li').some(e => e.textContent.includes('bad-twist')), 'the problem to go')
}, 30_000)

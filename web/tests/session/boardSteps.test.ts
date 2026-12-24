// From two boards to a harness, in the page: the connectors, then the length and the wires. What is certain is one line,
// and what is not is in sight. This holds how much a person sees, and how many clicks it takes.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { emptyDoc } from '../../src/doc'
import { type FakeElement, fire } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, fixture, openEditor } from './page'

let p: Page, h: ReturnType<typeof hands>, clicks = 0
beforeAll(async () => { p = await openEditor([emptyDoc()]); h = hands(p); await p.checked() }, 60_000)
const NAME = 'Harness between boards', box = () => dialogIn(p, NAME)!, kicad = (name: string, text = fixture(`tests/fixtures/kicad/${name}`)) => ({ name, data: text })
const FC = kicad('fc.kicad_pcb'), SENSOR = kicad('sensor.kicad_pcb')
/** Two boards, made of one with ids of their own, whose first connector is J3, that of the battery: one housing is known to mate it. */
const sure = ['Battery', 'Charger'].map((title, i) => {
  const [head, j1, j2, j3, ...rest] = FC.data.replace('Flight computer', title).replaceAll('f0c00000-', `f0c0000${i + 1}-`).split('\n\t(footprint ')
  return kicad(`${title}.kicad_pcb`, [head, j3, j2, j1, ...rest].join('\n\t(footprint '))
})
const NEXT = 'Next: length and wires', button = (name: string) => box().querySelectorAll('button').find(b => b.textContent === name)
const click = (e: FakeElement) => { clicks++; p.click(e) }
const labelled = (label: string) => box().findAll(e => e.getAttribute('aria-label') === label)[0]
const choose = (e: FakeElement, value: string) => p.act(() => { e.value = value; fire(e, 'change') })
const folds = () => box().querySelectorAll('button.fold').map(f => f.textContent)
const step = () => box().querySelector('header .muted').textContent
/** The words that stand there to be read: not those of a list, a button or a table. */
const prose = (e: FakeElement): string => (['OPTION', 'OPTGROUP', 'BUTTON', 'TABLE'].includes(e.nodeName) ? '' : [...e.childNodes].map(c => (c.nodeType === 3 ? c.textContent : prose(c as FakeElement))).join(' '))
const seen = () => ({ controls: box().querySelectorAll('button, input, select').length, words: prose(box()).split(/\s+/).filter(Boolean).length })
/** Two files chosen, and the harness between them asked for: the first click. */
const plan = async (files: typeof sure) => {
  p.choose(...files)
  await p.until(() => dialogIn(p, 'Files to open') && p.button('Plan a harness'))
  clicks = 0
  click(p.button('Plan a harness'))
  await p.until(() => dialogIn(p, NAME) && step()?.startsWith('Step'))
}
const ready = () => p.until(() => button('Create harness') && !button('Create harness')!.hasAttribute('disabled'), 'the wires')
const create = async () => { await ready(); click(button('Create harness')!); await p.until(() => !dialogIn(p, NAME), 'the harness'); return p.stored() }
beforeEach(() => { for (let i = 0; i < 4; i++) p.key('Escape'); expect(dialogIn(p, NAME)).toBeUndefined() })

describe('the clicks from two boards to a harness', () => {
  it('are two where the connectors are certain, and none more with its length', async () => {
    await plan(sure)
    expect([step(), h.at()]).toEqual(['Step 2 of 2: the length and the wires', 'Length in mm'])
    h.write('250')
    const made = await create()
    expect([made.topology.segments[0].length_mm, made.wires.length, made.connectors.map(c => c.pincount ?? 2)]).toEqual([250, 2, [2, 2]])
    expect(clicks).toBe(2)                                                    // three before there were two steps
  })
  it('are three with its length where a housing is to be chosen', async () => {
    await plan([FC, SENSOR])
    expect(step()).toBe('Step 1 of 2: the connectors')
    click(button(NEXT)!)
    expect(h.at()).toBe('Length in mm')
    h.write('250')
    const made = await create()
    expect([made.topology.segments[0].length_mm, made.wires.length]).toEqual([250, 4])
    expect(clicks).toBe(3)                                                    // as before
  })
  it('are one more for each connector that is another, on the second step too', async () => {
    await plan(sure)
    const list = labelled('End 1, connector')!, j1 = list.querySelectorAll('option').find(o => o.textContent.startsWith('J1'))!
    choose(list, j1.getAttribute('value')!); clicks++
    expect(step()).toBe('Step 2 of 2: the length and the wires')
    expect(box().querySelectorAll('.bh-line')[0].textContent).toContain('one of 2 that mate it')     // what is not certain now is said here
    const made = await create()
    expect([made.connectors[0].id.endsWith('J1'), clicks]).toEqual([true, 3])  // as before
  })
})

describe('what is in sight', () => {
  it('of the connectors: what is to be chosen, and why; the rest when it is asked for', async () => {
    await plan([FC, SENSOR])
    expect(seen().controls).toBeLessThanOrEqual(11)                           // 31 in one page before, with the wires
    expect(seen().words).toBeLessThanOrEqual(50)
    expect(box().querySelectorAll('.bh-end').map(e => [e.querySelectorAll('select').length, e.textContent.includes('2 housings mate it: choose the one you will use.')])).toEqual([[3, true], [3, true]])
    expect(box().textContent).not.toContain('Footprint')
    p.click(box().querySelector('.bh-end').querySelector('button.fold'))
    expect(box().textContent).toContain('SM04B-SRSS-TB')
  })
  it('of a connector whose housing is certain: one line, which opens the reasons and the other models', async () => {
    await plan(sure)
    p.click(button('Back')!)
    const end = box().querySelector('.bh-end') as FakeElement
    expect(end.querySelectorAll('select')).toHaveLength(2)
    expect(end.querySelector('button.fold').textContent).toMatch(/^Takes JST PH 2\.0 mm, 2 circuits/)
    p.click(end.querySelector('button.fold'))
    expect(end.querySelectorAll('select')).toHaveLength(3)
    expect(end.textContent).toContain('Footprint')
    choose(end.querySelectorAll('select')[2], '')
    expect(end.textContent).toContain('No housing chosen.')
    const list = end.querySelectorAll('select')[2], about = end.querySelector('button.fold')
    expect(about.textContent).toBe('About J3')
    p.click(about)
    p.act(() => list.focus())
    choose(list, 'jst-ph-02')                                                 // certain again: the list does not go away under the hand
    expect([end.textContent.includes('No housing chosen.'), end.contains(list), h.holder() === list]).toEqual([false, true, true])
  })
  it('of the wires: a line with their number, what they lack, and what to check before crimping', async () => {
    await plan([FC, SENSOR])
    p.click(button(NEXT)!)
    await ready()
    expect(seen().controls).toBeLessThanOrEqual(13)
    expect(seen().words).toBeLessThanOrEqual(140)
    expect([folds(), box().querySelector('table')]).toEqual([['4 wires by the same net name'], null])
    for (const says of ['check the cavity numbers', 'A net name proves nothing', 'Still missing: the length']) expect(box().textContent).toContain(says)
    p.click(box().querySelector('button.fold'))
    expect(box().querySelectorAll('tbody tr')).toHaveLength(4)
    expect(folds()).toEqual(['4 wires by the same net name'])                 // the line stays where it is, and closes them
    p.click(box().querySelector('button.fold'))
    expect(box().querySelector('table')).toBeNull()
  })
  it('where the files of a board disagree: a line that says how often', async () => {
    await plan([FC, kicad('fc.net'), SENSOR])
    expect(folds()[0]).toBe('The files of a board disagree about another part')
    p.click(box().querySelector('button.fold'))
    expect(box().textContent).toContain('H1 is on the board but not in the netlist')
  })
})

describe('a step back', () => {
  it('loses nothing that was given, and takes the keyboard along', async () => {
    await plan([FC, SENSOR])
    p.click(button(NEXT)!)
    await ready()
    h.write('250')
    p.act(() => labelled('Insulation diameter in mm')!.focus()); h.write('0.6')
    choose(labelled('Gauge for all wires')!, '28')
    p.click(box().querySelector('button.fold'))
    choose(labelled('Gauge of the wire on end 1 pin 1')!, '30')
    choose(labelled('End 2 pin wired to end 1 pin 4')!, '')
    p.act(() => button('Back')!.focus())
    h.press('Enter')
    expect([step(), box().contains(h.holder()), h.holder().nodeName]).toEqual(['Step 1 of 2: the connectors', true, 'SELECT'])
    p.act(() => button(NEXT)!.focus())
    h.press('Enter')
    expect([step(), h.at(), h.holder().value]).toEqual(['Step 2 of 2: the length and the wires', 'Length in mm', '250'])
    expect(box().querySelectorAll('tbody tr')).toHaveLength(4)
    const made = await create()
    expect(made.topology.segments[0].length_mm).toBe(250)
    expect(made.wires.map(w => [w.from.slice(-1), w.awg, w.od_mm])).toEqual([['1', 30, 0.6], ['2', 28, 0.6], ['3', 28, 0.6]])
  })
})

describe('Escape', () => {
  it('closes an explanation first, and then the dialog, on either step', async () => {
    for (const second of [false, true]) {
      await plan([FC, SENSOR])
      if (second) p.click(button(NEXT)!)
      p.act(() => labelled('About a harness between boards')!.focus())
      h.press('Enter')
      expect(box().querySelector('.help-text').textContent).toContain('opens as a new design')
      h.press('Escape')
      expect([!!dialogIn(p, NAME), box().querySelector('.help-text')]).toEqual([true, null])
      h.press('Escape')
      expect(dialogIn(p, NAME)).toBeUndefined()
    }
  })
})

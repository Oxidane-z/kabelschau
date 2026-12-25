// Harnesses from a list, for cables that are made: what the list or the boards changed is shown in three parts and chosen
// one by one, by keys. With the real engine, and the made-up system of tests/relisted.py.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Doc } from '../../src/model/types'
import { commandEngine } from '../commands/engine'
import { BY_HAND, FIRST, THEN, all, file, listed, made, updated } from '../commands/relisted'
import { FakeElement, fire } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, openEditor } from './page'

const NAME = 'Harnesses from a list'
let p: Page, h: ReturnType<typeof hands>, start: Doc
beforeAll(async () => {
  const { engine } = await commandEngine()
  p = await openEditor([await updated(await all(await made(engine), BY_HAND), engine)]); h = hands(p); start = p.stored()
}, 90_000)
beforeEach(() => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
})

const box = () => dialogIn(p, NAME)!, label = (name: string) => box().findAll(e => e.getAttribute('aria-label') === name)[0], part = (name: string) => label(name)?.textContent ?? ''
const go = (name: string) => h.tabTo(e => e.getAttribute('aria-label') === name || (e.nodeName === 'BUTTON' && e.textContent === name))
/** To the tick of a change, by what it says. */
const toTick = (says: string) => h.tabTo(e => e.nodeName === 'INPUT' && !!e.parentNode?.textContent.includes(says))
const tick = (says: string) => { toTick(says); p.act(() => { const e = h.holder(); e.checked = !e.checked; fire(e, 'click') }) }
const change = (value: string) => p.act(() => { const e = h.holder(); e.value = value; fire(e, 'change') })
const paste = (text: string) => { go('Cells of the list'); p.act(() => { Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!.set!.call(h.holder(), text); fire(h.holder(), 'input') }) }
const main = () => box().querySelector('footer').querySelectorAll('button').at(-1)!, ready = () => !main().hasAttribute('disabled')
const count = () => box().querySelector('.cl-count')?.textContent
const open = async () => { p.menu('File', 'Harnesses from a list…'); await p.until(() => box() && count(), 'the list of the design') }
const taken = async () => { go(main().textContent); h.press('Enter'); await p.until(() => !dialogIn(p, NAME), 'the dialog closed') }
const wire = (doc: Doc, id: string) => doc.wires.find(w => w.id === id)!, run = (doc: Doc, id: string) => doc.topology.segments.find(s => s.id === id)

describe('a list that has changed, for cables that are made', () => {
  it('is shown in three parts and taken in one step, which one undo takes back', async () => {
    await open(); paste(THEN); await p.until(() => count() === '12 lines: 1 certain, 1 waits, 10 made.' && ready(), 'the comparison')
    const will = part('Will be made or changed'), needs = part('Needs you')
    for (const text of ['Wires: 28 AWG, 0.95 mm → 26 AWG, 1 mm', 'W3: 3-3 SDA → 3-4 SDA', 'Kind: loose → twisted', 'Kind: loose → finished', 'main.J8 to sensor-B.J4', 'New, with 2 wires: 1-1 VBAT, 2-2 GND']) expect(will).toContain(text)
    for (const text of ['Length: 380 mm here, 400 mm in the list', 'led over branch points here', 'It has the ends of K09', 'W14, W15, W16, W17, S5, main-J5 and payload-J2 would go, and with them what was changed here: colour of W14.']) expect(needs).toContain(text)
    // the pins it waits for are those of the line it may be, which is asked there
    expect(needs).not.toContain('already have wires'); expect(label('Lines that wait')).toBeUndefined()
    // what a person did, and what is as it was, is out of the way
    expect(box().textContent).not.toContain('taken out here')
    go('4 lines differ from the list, as changed here'); h.press('Enter')
    expect(box().textContent).toContain('Without 1-1 FAULT, taken out here.')
    expect(box().textContent).toContain('8 lines are made, none of them unchanged')
    expect(main().textContent).toBe('Make 1 cable and take 9 changes')

    tick('Wires: 28 AWG, 0.95 mm → 26 AWG, 1 mm'); await p.until(() => main().textContent === 'Make 1 cable and take 8 changes')
    tick('New, with 2 wires'); await p.until(() => main().textContent === 'Take 8 changes')
    go('K01, Length'); expect(h.holder().querySelectorAll('option').map(o => o.textContent)).toEqual(['Decide later', 'Keep 380 mm', 'Take 400 mm'])
    change('take'); await p.until(() => main().textContent === 'Take 9 changes')
    go('K19 is K09'); h.press('Enter'); await p.until(() => part('Needs you').includes('It is what was K09') && ready(), 'the other name')
    expect(count()).toBe('11 lines: 1 certain, 0 wait, 10 made.')
    expect(p.stored()).toEqual(start)
    await taken()
    const doc = p.stored()
    expect([wire(doc, 'W3').awg, wire(doc, 'W3').color, wire(doc, 'W3').to, wire(doc, 'W12').awg, run(doc, 'S1')!.length_mm]).toEqual([28, 'GN', 'sensor-A-J1.4', 26, 400])      // the size of K01 was not wanted
    expect(doc.connections!.rows!.map(r => [r.id, !!r.made])).toContainEqual(['K19', true])
    expect(doc.connections!.rows!.find(r => r.id === 'K11')!.made).toBeUndefined()
    expect(run(doc, 'S5')).toBeTruthy()                                               // K05 is not in the list, and nobody took it out
    expect(p.root.textContent).toContain('Took 9 changes of K01, K02, K04, K07 and K08.')
    p.key('z', { ctrlKey: true })
    expect(p.stored()).toEqual(start)
  }, 60_000)

  it('giving up changes nothing, and what is not taken is there again', async () => {
    await open(); paste(THEN); await p.until(() => count()?.startsWith('12') && ready())
    go('K05, No longer in the list.'); change('take')
    p.key('Escape'); await p.until(() => !dialogIn(p, NAME))
    expect(p.stored()).toEqual(start)
    await open(); paste(THEN); await p.until(() => count()?.startsWith('12') && ready())
    expect((label('K05, No longer in the list.') as FakeElement).value ?? '').not.toBe('take')
    expect(main().textContent).toBe('Make 1 cable and take 9 changes')
  }, 60_000)

  it('without a list it is the boards that changed, and a change to the design meanwhile is compared again', async () => {
    await open()
    expect(count()).toBe('10 lines: 0 certain, 0 wait, 10 made.')
    await p.until(() => ready() && main().textContent === 'Take 4 changes', 'the pins of the two sensors')
    const api = (globalThis as unknown as { window: { kabelschau: { execute: (id: string, args: object) => Promise<{ ok: boolean }> } } }).window.kabelschau
    await p.act(async () => { expect(await api.execute('wire.set', { id: 'W7', color: 'PK' })).toMatchObject({ ok: true }) })
    await p.until(() => !ready(), 'that what is shown does not count any more'); await p.until(ready, 'the comparison')
    await taken()
    expect([wire(p.stored(), 'W7').color, wire(p.stored(), 'W7').to]).toEqual(['PK', 'sensor-B-J1.4'])
  }, 60_000)

  it('a name that is another connector now is asked, when the file of the board is there', async () => {
    await open(); paste(FIRST); await p.until(() => count() && ready())
    expect(label('Board files')).toBeUndefined()                                      // they are known, and what changed comes first
    go('4 boards, as the design has them'); h.press('Enter')
    const f = label('Board files'); p.act(() => { Object.assign(f, { files: [new File([file('payload-2.kicad_pcb').text], 'payload.kicad_pcb')] }); fire(f, 'change') })
    await p.until(() => part('Needs you').includes('Which of them is the cable for?') && ready(), 'the question')
    go('K10, Goes from'); expect(h.holder().querySelectorAll('option').map(o => o.textContent)).toEqual(['Leave it as it is', 'Take main.J10 to payload.J6'])
    change('take'); await p.until(() => ready() && main().textContent === 'Take 5 changes')
    await taken()
    expect(p.stored().bindings!.find(b => b.connector === 'payload-J6')!.interface).toBe('payload-J6-2')
  }, 60_000)

  it('pins that the names do not say any more are settled here, for a cable that is made too', async () => {
    await open(); paste(listed({ K04: 'K04;main;J4;payload;J5;loose;28;300;0.95;;;', K09: null })); await p.until(() => count() && ready())
    expect(part('Needs you')).toContain('K04')
    expect(box().textContent).toContain('Settle K04 here')
  }, 60_000)
})

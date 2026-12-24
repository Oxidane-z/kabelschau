// Harnesses from a list, on the page: the list is pasted, its boards chosen, and what waits and why can be read before
// the list is kept, all by keys. With the real engine, and the made-up boards of its tests (tests/listed.py).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { EXAMPLE } from '../../src/connections'
import { emptyDoc } from '../../src/model/types'
import { FakeElement, fire } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, fixture, openEditor } from './page'

const AT = 'tests/fixtures/connections/', LIST = fixture(`${AT}cables.csv`).replace(/\r\n/g, '\n')
const board = (name: string) => new File([fixture(AT + name)], name)
let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([emptyDoc()]); h = hands(p) }, 60_000)

const NAME = 'Harnesses from a list'
const box = () => dialogIn(p, NAME)!, inBox = (sel: string) => box().querySelector(sel) as FakeElement
const label = (name: string) => box().findAll(e => e.getAttribute('aria-label') === name)[0]
const part = (name: string) => label(name)?.textContent ?? ''
const go = (name: string) => h.tabTo(e => e.getAttribute('aria-label') === name || (e.nodeName === 'BUTTON' && e.textContent === name))
const change = (value: string) => p.act(() => { const e = h.holder(); e.value = value; fire(e, 'change') })
const paste = (text: string) => { go('Cells of the list'); p.act(() => { Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!.set!.call(h.holder(), text); fire(h.holder(), 'input') }) }
const files = (name: string, ...of: File[]) => p.act(() => { const e = label(name); Object.assign(e, { files: of }); fire(e, 'change') })
const keep = () => box().querySelectorAll('button').find(b => b.textContent === 'Keep the list')!
const open = async () => { p.menu('File', 'Harnesses from a list…'); await p.until(box, 'the dialog') }
const count = () => box().querySelector('.cl-count')?.textContent
const lines = (section: string) => (label(section)?.querySelectorAll('ul.cl-lines li b') ?? []).map(b => b.textContent)

/** Gives the two files, and says which boards they are. */
const tie = async () => {
  files('Board files', board('fc.kicad_pcb'), board('sensor.kicad_pcb')); await p.until(() => label('sensor-A is')?.querySelectorAll('option').length === 3, 'the files')
  for (const name of ['sensor-A is', 'sensor-B is']) { go(name); change('f:sensor.kicad_pcb') }
  await p.until(() => count() === '10 lines: 3 certain, 7 wait.' && !keep().hasAttribute('disabled'), 'the certain ones')
}

beforeEach(async () => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
})

describe('harnesses from a list, by keys', () => {
  it('a pasted list: what waits is said first, the boards are asked for, and keeping it is one step', async () => {
    p.act(() => p.button('File').focus())
    h.press('Enter')
    for (let i = 0; i < 20 && !h.at().startsWith(NAME); i++) h.press('ArrowDown')
    h.press('Enter')
    await p.until(box, 'the dialog')
    expect(box().textContent).toContain('are kept in the design')
    expect(p.button('Make', box())).toBeFalsy()
    expect(keep().hasAttribute('disabled')).toBe(true)

    paste(LIST)
    await p.until(() => count(), 'the lines')
    expect(count()).toBe('10 lines: 0 certain, 10 wait.')
    expect(part('Lines that wait')).toContain('There is no file for the board fc, so the pins of J1 are not known.')
    files('Board files', board('fc.kicad_pcb'), board('sensor.kicad_pcb'))
    await p.until(() => part('Boards of the list').includes('proposed as the names are the same'), 'the boards')
    expect(label('fc is').querySelectorAll('option').map(o => o.textContent)).toEqual(['no file yet', 'fc.kicad_pcb', 'sensor.kicad_pcb'])
    for (const name of ['sensor-A is', 'sensor-B is']) { go(name); change('f:sensor.kicad_pcb') }
    await p.until(() => count() === '10 lines: 3 certain, 7 wait.', 'the certain ones')
    expect(lines('Lines that wait')).toEqual(['K04', 'K05', 'K06', 'K07', 'K08', 'K09', 'K10'])
    expect(part('Boards of the list')).toContain('No file is given for it, so its pins are not known')
    // one housing at both ends lacks the same thing at both: said once
    expect(part('Lines that wait').split('The diameter over the insulation of the 28 AWG wire is not given').length - 1).toBe(1)

    // the certain ones are a count that unfolds
    const fold = box().querySelectorAll('details').find(d => d.textContent.startsWith('3 lines are certain'))!
    expect(fold.hasAttribute('open')).toBe(false)
    h.tabTo(e => e === fold.querySelector('summary'))
    expect(fold.textContent).toContain('4 wires: 1-1 +5V, 2-2 CANH, 3-3 CANL, 4-4 GND')
    expect(fold.textContent).toContain('at both ends')

    expect(part('Lines that wait')).toContain('The diameter over the insulation of the 28 AWG wire is not given.')
    go('Insulation diameter of 28 AWG wire in mm'); h.write('0')
    await p.until(() => box().textContent.includes('A diameter is a number of mm above 0'))
    expect(keep().hasAttribute('disabled')).toBe(true)
    h.write('0.95')
    await p.until(() => !part('Lines that wait').includes('is not given. A terminal') && !keep().hasAttribute('disabled'), 'the diameter')

    expect(p.stored().connections).toBeUndefined()                      // nothing before it is kept
    go('Keep the list')
    h.press('Enter')
    await p.until(() => !dialogIn(p, NAME), 'the dialog closed')
    const doc = p.stored()
    expect([doc.connections?.rows?.length, doc.connections?.insulation, doc.devices?.map(d => [d.id, d.interfaces?.length]), doc.connectors.length])
      .toEqual([10, { '28 AWG': 0.95 }, [['fc', 9], ['receiver', 1], ['sensor-A', 6], ['sensor-B', 6]], 0])
    expect(p.root.textContent).toContain('List kept. 10 lines:')
    p.key('z', { ctrlKey: true })
    expect([p.stored().connections, p.stored().devices]).toEqual([undefined, undefined])
  }, 30_000)

  it('the list a design has is there again, and a line gone from it is taken out only when asked to', async () => {
    await open(); paste(LIST); await p.until(() => count())
    p.click(keep()); await p.until(() => !dialogIn(p, NAME))
    expect(p.root.querySelector('.start').textContent).toContain('This design has a list of 10 connections')
    p.click(p.button('Look at the list'))
    await p.until(() => count(), 'the list of the design')
    expect([count(), keep().hasAttribute('disabled')]).toEqual(['10 lines: 0 certain, 10 wait.', true])
    paste(LIST.replace(/^K10.*\n/m, '').replace('K09;fc;J3', 'K09;fc;J2'))
    await p.until(() => lines('Lines no longer in the list').length, 'the line that is gone')
    expect([lines('Lines no longer in the list'), box().querySelectorAll('li').filter(l => l.textContent.includes(' · changed')).length]).toEqual([['K10'], 1])
    p.act(() => { const e = label('Lines no longer in the list').querySelector('input'); e.checked = true; fire(e, 'click') })
    await p.until(() => count()?.startsWith('9 lines'), 'nine lines')
    p.click(keep()); await p.until(() => !dialogIn(p, NAME))
    expect(p.stored().connections?.rows?.map(r => r.id)).toEqual(['K01', 'K02', 'K03', 'K04', 'K05', 'K06', 'K07', 'K08', 'K09'])
  }, 30_000)

  it('a diameter the design has for a size can be taken away again', async () => {
    const size = 'Insulation diameter of 28 AWG wire in mm', sized = () => part('Lines that wait').includes('over the insulation of the 28 AWG wire is not given')
    await open(); paste(LIST); await p.until(() => count())
    files('Board files', board('fc.kicad_pcb'), board('sensor.kicad_pcb')); await p.until(() => label('sensor-A is')?.querySelectorAll('option').length === 3, 'the files')
    for (const name of ['sensor-A is', 'sensor-B is']) { go(name); change('f:sensor.kicad_pcb') }
    await p.until(sized, 'that the diameter is asked for')
    go(size); h.write('0.95'); await p.until(() => !sized() && !keep().hasAttribute('disabled'))
    p.click(keep()); await p.until(() => !dialogIn(p, NAME))
    await open(); await p.until(() => count())
    expect([label(size).value || label(size).defaultValue, sized()]).toEqual(['0.95', false])
    go(size); p.act(() => { Object.getOwnPropertyDescriptor(FakeElement.prototype, 'value')!.set!.call(h.holder(), ''); fire(h.holder(), 'input') })
    await p.until(sized, 'that it is asked for again')
    go('sensor-B is'); change('d:sensor-A')                                  // and it stays away when something else is said
    await p.until(() => part('Boards of the list').includes('sensor-A, a board of the design') && !keep().hasAttribute('disabled'))
    expect(sized()).toBe(true)
    p.click(keep()); await p.until(() => !dialogIn(p, NAME))
    expect(p.stored().connections?.insulation).toBeUndefined()
  }, 30_000)

  it('the certain lines are made into cables, and one that waits is settled and made later', async () => {
    await open(); paste(LIST); await p.until(() => count()); await tie()
    go('Make 3 cables'); h.press('Enter')
    await p.until(() => !dialogIn(p, NAME), 'the dialog closed')
    const doc = p.stored()
    expect([doc.connectors.length, doc.wires.length, doc.topology.segments.map(s => s.length_mm)]).toEqual([6, 10, [350, 600, 200]])
    expect(doc.wires.some(w => w.color)).toBe(false)                                    // nobody asked for one
    expect(p.root.textContent).toContain('Made K01, K02 and K03: 3 cables with 10 wires.')

    // K08: its nets have different names on its two boards
    await open(); await p.until(() => count() === '10 lines: 0 certain, 7 wait, 3 made.', 'the list of the design')
    expect(box().querySelectorAll('details').find(d => d.textContent.startsWith('3 lines are made'))!.textContent).toContain('4 wires (W1, W2, W3, W4) on S1')
    go('Insulation diameter of 28 AWG wire in mm'); h.write('0.95')
    await p.until(() => !part('Lines that wait').includes('over the insulation of the 28 AWG'), 'the diameter')
    const settle = () => box().querySelectorAll('details.cl-settle').find(d => d.textContent.startsWith('Settle K08 here'))
    h.tabTo(e => e === settle()!.querySelector('summary')); h.press('Enter')
    const pin = (n: number) => `Pin of sensor-A.J4 for pin ${n} of K08`
    expect(label(pin(3)).querySelectorAll('option').map(o => o.textContent)).toEqual(['no wire', '1 · VALVE', '2 · LAMP', '3 · GND'])
    go(pin(1)); change('2'); go(pin(2)); change('1')
    expect(label(pin(1)).querySelectorAll('option').map(o => o.hasAttribute('disabled'))).toEqual([false, true, false, true])       // each pin once
    expect(count()).toBe('10 lines: 0 certain, 7 wait, 3 made.')                        // nothing counts before the button
    go('Settle K08 like this: 3 wires'); h.press('Enter')
    await p.until(() => count() === '10 lines: 1 certain, 6 wait, 3 made.', 'that it is certain')
    expect(box().textContent).toContain('Settled here: pins 1-2, 2-1, 3-3.')
    go('Undo this for K08'); h.press('Enter')
    await p.until(() => count() === '10 lines: 0 certain, 7 wait, 3 made.', 'that it waits again')
    h.tabTo(e => e === settle()!.querySelector('summary')); h.press('Enter')
    go('Pin to pin'); h.press('Enter'); go('Settle K08 like this: 3 wires'); h.press('Enter')
    await p.until(() => count() === '10 lines: 1 certain, 6 wait, 3 made.', 'that it is certain')
    p.act(() => { const e = box().querySelector('footer input'); e.checked = true; fire(e, 'click') })
    await p.until(() => !p.button('Make 1 cable', box()).hasAttribute('disabled'))
    p.click(p.button('Make 1 cable', box()))
    await p.until(() => !dialogIn(p, NAME), 'the dialog closed')
    const next = p.stored(), row = next.connections!.rows!.find(r => r.id === 'K08')!
    expect(row.settled).toEqual({ pins: '1-1, 2-2, 3-3' })
    expect(row.made!.wires.map(w => [w.id, w.from, w.to, !!w.color])).toEqual([['W11', 'fc-J8.1', 'sensor-A-J4.1', true], ['W12', 'fc-J8.2', 'sensor-A-J4.2', true], ['W13', 'fc-J8.3', 'sensor-A-J4.3', true]])
    expect(next.connectors.slice(0, 6)).toEqual(doc.connectors)                          // nothing moved
    p.key('z', { ctrlKey: true })
    expect(p.stored().wires).toEqual(doc.wires)
  }, 60_000)

  it('the package says how much of the list is not made, and leads back to it', async () => {
    await open(); paste(LIST); await p.until(() => count()); await tie()
    p.click(p.button('Make 3 cables', box())); await p.until(() => !dialogIn(p, NAME)); await p.checked()
    p.menu('Export', 'Manufacturing package')
    const line = () => dialogIn(p, 'Manufacturing package')?.querySelectorAll('.ready li').find(l => l.textContent.includes('From the list'))
    await p.until(line, 'the line')
    expect(line()!.querySelector('.state').textContent).toBe('7 of 10 cables not made')
    p.click(line()!.querySelector('button'))
    await p.until(box, 'the list')
  }, 30_000)

  it('cells without headings: it is asked which column is which', async () => {
    await open(); paste('K01\tfc\tJ1\tsensor-A\tJ1\nK02\tfc\tJ2\tsensor-B\tJ1\n')
    await p.until(() => inBox('[role="alert"]'), 'why it cannot be read')
    expect(inBox('[role="alert"]').textContent).toContain('No row has the headings.')
    expect(keep().hasAttribute('disabled')).toBe(true)
    for (const [i, role] of ['id', 'from_board', 'from_connector', 'to_board', 'to_connector'].entries()) {
      go(`Column ${i + 1} is`); change(role)
      await p.until(() => label(`Column ${i + 1} is`)?.querySelectorAll('option').length && box().textContent.includes(`${i + 1} of 5 columns read`), role)
    }
    expect(count()).toBe('2 lines: 0 certain, 2 wait.')
  }, 30_000)

  it('sixty lines, and an example to copy', async () => {
    const row = LIST.split('\n')[1]
    await open(); paste([LIST.split('\n')[0], ...Array.from({ length: 60 }, (_, i) => row.replace('K01', `L${i + 1}`))].join('\n'))
    await p.until(() => count(), 'the lines')
    expect(lines('Lines that wait')).toHaveLength(60)
    expect(label('Example list').textContent).toBe(EXAMPLE)
    let copied = ''
    Object.defineProperty(globalThis.navigator, 'clipboard', { value: { writeText: async (t: string) => { copied = t } }, configurable: true })
    go('Copy the example'); h.press('Enter')
    await p.until(() => box().textContent.includes('Copied.'))
    expect(copied).toBe(EXAMPLE)
  }, 30_000)

  it('a file that is no board is said, and the list stays', async () => {
    await open(); paste(LIST); await p.until(() => count())
    files('Board files', new File(['kabelschau: 2\nname: a\n'], 'a.yaml'), board('fc.kicad_pcb'))
    expect(box().textContent).toContain('Reading a.yaml')
    await p.until(() => part('Boards of the list').includes('9 connectors'), 'the board beside it')
    await p.until(() => !keep().hasAttribute('disabled'))
    expect(inBox('[role="alert"]').textContent).toBe('a.yaml is a Kabelschau design (format 2), not a board.')
    expect(count()).toBe('10 lines: 0 certain, 10 wait.')
    files('Board files', board('sensor.kicad_pcb'))
    await p.until(() => !inBox('[role="alert"]'), 'it to be forgotten')
  }, 30_000)
})

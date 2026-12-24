// A connector that is in no list, made from its name: what is read from it, the one thing that is asked, and that it is
// on the canvas and in the library after.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { emptyDoc } from '../../src/doc'
import { drawnFrom } from '../../src/model/face'
import { loadLibrary } from '../../src/shelf'
import { type FakeElement, fire, type } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, openEditor } from './page'

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([emptyDoc()], { flags: { 'kabelschau.parts': '1' }, size: [1440, 900] }); h = hands(p); await p.checked() }, 60_000)
beforeEach(() => { p.key('Escape'); expect(dialogIn(p, NAME)).toBeUndefined() })
const NAME = 'New connector', box = () => dialogIn(p, NAME)!
const field = () => box().querySelector('.field input'), write = (text: string) => p.act(() => { field().value = ''; type(field(), text) })
const steps = () => box().querySelectorAll('.nc-counts input').map(i => i.value)
const ways = () => box().querySelectorAll('.nc-ways input'), add = () => p.button('Add', box().querySelector('footer'))
const choose = (e: FakeElement) => p.act(() => { e.checked = true; fire(e, 'click'); fire(e, 'change') })
/** What Enter in a field does in a browser, and a click on the button of the form. */
const send = () => p.act(() => { fire(box().querySelector('form'), 'submit') })
const open = async () => { p.click(p.button('New…')); await p.until(() => dialogIn(p, NAME)) }
const program = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args)
const last = () => p.stored().styles.at(-1)!

describe('a new connector', () => {
  it('has its pins, rows and pitch from its name, and asks only how the pins are counted', async () => {
    await open()
    expect([field() === h.holder(), steps(), ways().length]).toEqual([true, ['4', '1'], 0])
    write('Micro-Fit 2x4 3.0 mm')
    expect([steps(), box().querySelector('.nc-counts').textContent.includes('3 mm apart'), ways().length]).toEqual([['8', '2'], true, 4])
    // none is chosen for the person, and without one there is nothing to add
    expect([ways().some(w => w.checked), add().hasAttribute('disabled')]).toEqual([false, true])
    expect(box().querySelector('[role="status"]').textContent).toContain('drawing')
    choose(ways().find(w => w.getAttribute('aria-label') === 'From the top right, row after row')!)
    expect(add().hasAttribute('disabled')).toBe(false)
    send()
    await p.until(() => !dialogIn(p, NAME))
    const style = last()
    expect(style).toMatchObject({ id: 'own-micro-fit-2x4-3-0-mm', model: 'Micro-Fit 2x4 3.0 mm', pincount: 8, rows: 2, pitch_mm: 3 })
    expect(drawnFrom(style)).toEqual({ pins: 8, rows: 2, counted: 'along', start: 'right' })
    expect(p.stored().connectors.map(c => c.style)).toEqual([style.id])
    // it is made once: the library has it, whole
    expect(loadLibrary()).toEqual([style])
    p.click(p.button('Undo'))
    expect([p.stored().connectors, p.stored().styles]).toEqual([[], []])
  })
  it('of one row is there after its name and Enter', async () => {
    await open()
    write('Superseal 1.5 4 pins')
    expect([steps(), ways().length]).toEqual([['4', '1'], 0])
    send()
    await p.until(() => !dialogIn(p, NAME))
    expect(last()).toMatchObject({ model: 'Superseal 1.5 4 pins', pincount: 4 })
    expect(last()).not.toHaveProperty('pin_at')
  })
  it('is offered where a search finds nothing, with the name that was searched for', async () => {
    const search = p.root.querySelector('.parts .fd-search input')
    p.act(() => { search.value = ''; type(search, 'Zzyzx 3x3') })
    p.click(p.button('New connector “Zzyzx 3x3”…'))
    await p.until(() => dialogIn(p, NAME))
    expect([field().value, steps()]).toEqual(['Zzyzx 3x3', ['9', '3']])
  })
  it('is opened by a program too, which makes one itself with style.add', async () => {
    expect(await program('view.dialog', { dialog: 'new-connector', name: '2x5' })).toMatchObject({ ok: true })
    await p.until(() => dialogIn(p, NAME))
    expect(steps()).toEqual(['10', '2'])
  })
})

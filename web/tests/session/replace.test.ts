// "Replace with another model": the way through the dialog, by hand, and what it leaves as it was.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { type FakeElement, fire, type } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, openEditor } from './page'

const many = (id: string, n: number, wires = n) => ({ id, model: `Row of ${n}`, pincount: n, terminals: [{ part: `T-${wires}`, awg: [22, 26] }] })
const design = (): Doc => normalize({
  kabelschau: 3, name: 'Loom',
  styles: [{ id: 'four', model: 'Four', pincount: 4, terminals: [{ part: 'F-1', awg: [22, 26] }] }, { id: 'three', model: 'Three', pincount: 3, terminals: [{ part: 'T-1', awg: [22, 24] }] },
    { id: 'five', model: 'Five', pincount: 5 }, many('row50', 50), many('row49', 49)],
  connectors: [{ id: 'J1', style: 'four', pos: [40, 60] }, { id: 'J2', pincount: 4, pos: [600, 0] }, { id: 'J3', style: 'row50', pos: [40, 400] }, { id: 'J4', pincount: 50, pos: [600, 400] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }, { id: 'S2', between: ['J3', 'J4'], length_mm: 200 }] },
  wires: [...[1, 2, 3, 4].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, signal: `S${n}`, awg: n === 3 ? 26 : 24 })),
    ...Array.from({ length: 50 }, (_, i) => ({ id: `W${i + 11}`, from: `J3.${i + 1}`, to: `J4.${i + 1}`, signal: `N${i + 1}`, awg: 24 }))],
} as Partial<Doc>)

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([design()]); h = hands(p); await p.checked() }, 60_000)
const NAME = 'Replace with another model', box = () => dialogIn(p, NAME)!
const program = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args)
const select = async (id: string) => { await program('view.select', { ids: [id] }); await p.until(() => p.root.querySelector('.inspector h3')?.textContent === `Connector ${id}`) }
const row = (pin: string) => box().querySelectorAll('tbody tr').find(r => r.querySelector('th').textContent === pin)!
const goes = (pin: string) => box().querySelectorAll('select').find(s => s.getAttribute('aria-label') === `Pin ${pin} goes to`)!
const choose = (e: FakeElement, value: string) => p.act(() => { e.value = value; fire(e, 'change') })
const model = (name: string) => box().querySelectorAll('[data-fd-row]').find(r => (r.getAttribute('aria-label') ?? '').startsWith(name))!
const replace = () => p.button('Replace', box().querySelector('footer'))
const barred = () => replace().hasAttribute('disabled')
const said = () => box().querySelector('.replace-said')?.textContent ?? ''
/** The line of the pins that keep their number, and all of them in sight. */
const kept = () => box().querySelector('button.fold')
const unfold = () => { if (kept()?.getAttribute('aria-expanded') === 'false') p.click(kept()) }
/** Opens it on a connector, from the inspector, and takes this model. */
const open = async (id: string, name: string) => {
  await select(id)
  p.click(p.button(NAME, p.root.querySelector('.inspector')))
  await p.until(() => dialogIn(p, NAME))
  p.click(model(name))
  await p.until(() => box().querySelector('tbody tr'))
}
beforeEach(() => { for (let i = 0; i < 4; i++) p.key('Escape'); expect(dialogIn(p, NAME)).toBeUndefined() })

describe('four pins to three', () => {
  it('shows first the pin that has no place, says so in words, and is not done before it has one', async () => {
    await open('J1', 'Three')
    await p.until(() => row('3'), 'what the checks say of pin 3')                    // that it keeps its number is not all there is to say of it
    expect([box().querySelectorAll('tbody tr').map(r => r.querySelector('th').textContent), kept().textContent]).toEqual([['4', '3'], '2 pins keep their number'])
    unfold()
    expect(box().querySelectorAll('tbody tr').map(r => r.querySelector('th').textContent)).toEqual(['4', '1', '2', '3'])
    expect(row('4').textContent).toContain('Not settled. The new model has no pin 4.')
    expect(row('1').textContent).toContain('By number.')
    expect([row('4').textContent.includes('W4'), row('4').textContent.includes('S4'), barred()]).toEqual([true, true, true])
    choose(goes('4'), 'open')
    await p.until(() => !barred(), 'Replace')
    expect(row('4').textContent).toContain('Left open.')
    expect(said()).toContain('W4 (S4) has no pin there: its end is left open at J1.')
    expect(box().querySelectorAll('tbody tr')[0]).toBe(row('4'))                    // it stays where the person is
  })
  it('shows the terminal each wire takes, and what the checks find of it', async () => {
    await open('J1', 'Three')
    unfold()
    await p.until(() => row('1').textContent.includes('T-1'), 'the terminals')
    await p.until(() => row('3').textContent.includes('takes AWG 26 (T-1)'), 'what does not fit')       // 26 AWG in 22 to 24
    expect(row('3').textContent).toContain('none yet')
  })
  it('wants two on one pin to be said twice', async () => {
    await open('J1', 'Three')
    choose(goes('4'), 'p:1')
    await p.until(() => row('4').textContent.includes('Two on one pin.'))
    expect([barred(), row('1').textContent.includes('Two on one pin.')]).toEqual([true, true])
    const tick = box().querySelector('.replace-said').querySelector('input')
    expect(tick.parentNode.textContent).toContain('Pins 1 and 4 both go to pin 1: W1 and W4 are joined there.')
    p.act(() => { tick.checked = true; fire(tick, 'click') })
    await p.until(() => !barred(), 'Replace')
  })
  it('is done in one step, and one undo gives back all of it', async () => {
    const before = p.stored()
    await open('J1', 'Three')
    choose(goes('4'), 'open')
    await p.until(() => !barred(), 'Replace')
    p.click(replace())
    await p.until(() => !dialogIn(p, NAME), 'the dialog to close')
    const after = p.stored(), wire = (d: Doc) => d.wires.find(w => w.id === 'W4')!
    expect(after.connectors[0]).toMatchObject({ id: 'J1', style: 'three', pos: [40, 60] })
    expect(wire(after)).toEqual({ ...wire(before), from: after.loose_ends![0].id })
    p.key('z', { ctrlKey: true })
    expect(p.stored()).toEqual(before)
  })
  it.each(['Escape', 'Cancel'])('changes nothing at all when it is given up with %s', async how => {
    const before = p.stored()
    await open('J1', 'Three')
    choose(goes('4'), 'open')
    await p.until(() => !barred(), 'Replace')
    if (how === 'Escape') p.key('Escape'); else p.click(p.button('Cancel', box()))
    expect(dialogIn(p, NAME)).toBeUndefined()
    expect(p.stored()).toEqual(before)
  })
})

describe('the model', () => {
  it('can be one of the catalogue, which comes into the design with the replacing and not with the look at it', async () => {
    const before = p.stored()
    await select('J2')
    p.click(p.button(NAME, p.root.querySelector('.inspector')))
    await p.until(() => dialogIn(p, NAME))
    p.act(() => type(box().querySelectorAll('input').find(i => i.getAttribute('aria-label') === 'Search connector models'), '503764-0401'))
    await p.until(() => box().querySelectorAll('.fd-fams .fd-item').length === 1, 'the model found')
    p.click(box().querySelector('.fd-fams .fd-item .fd-row'))
    await p.until(() => box().querySelector('tbody tr') && !barred(), 'the pins')
    expect(p.stored()).toEqual(before)
    p.click(p.button('Choose another model', box()))
    expect(box().querySelector('.fd-list')).toBeTruthy()
    p.key('Escape')
    expect(p.stored()).toEqual(before)
  })
  it('chosen in the inspector is put on at once where every pin keeps its number, and else leads here', async () => {
    await select('J1')
    const field = () => p.root.querySelectorAll('.inspector select').find(s => s.getAttribute('data-sets') === 'connector J1 style')!
    choose(field(), 'five')
    expect([p.stored().connectors[0].style, dialogIn(p, NAME)]).toEqual(['five', undefined])
    choose(field(), 'three')
    await p.until(() => dialogIn(p, NAME) && box().querySelector('tbody tr'), 'the dialog')
    expect(box().textContent).toContain('Three')
    expect([p.stored().connectors[0].style, barred()]).toEqual(['five', true])
    p.key('Escape')
    p.key('z', { ctrlKey: true })
  })
})

describe('by other ways', () => {
  it('is on the menu of a connector', async () => {
    p.act(() => { fire(p.root.querySelector('g.conn[data-node="J2"]'), 'contextmenu') })
    p.click(p.button(NAME, p.root.querySelector('.popup.context')))
    await p.until(() => dialogIn(p, NAME))
    expect(box().textContent).toContain('J2')
  })
  it('is opened by a program, which has to say of what', async () => {
    expect(await program('view.dialog', { dialog: 'replace-connector' })).toMatchObject({ ok: false, code: 'not-now' })
    expect(await program('view.dialog', { dialog: 'replace-connector', connector: 'J9' })).toMatchObject({ ok: false, code: 'not-found', where: 'J9' })
    expect(await program('view.dialog', { dialog: 'replace-connector', connector: 'J1', style: 'nine' })).toMatchObject({ ok: false, code: 'not-found', where: 'nine' })
    expect(await program('view.dialog', { dialog: 'help', connector: 'J1' })).toMatchObject({ ok: false, code: 'bad-arguments', where: 'connector' })
    expect(await program('view.dialog', { dialog: 'replace-connector', connector: 'J1', style: 'three' })).toMatchObject({ ok: true })
    await p.until(() => dialogIn(p, NAME) && box().querySelector('tbody tr'), 'the pins')
  })
  it('goes by the keyboard alone, with fifty pins', async () => {
    await select('J3')
    p.act(() => p.button(NAME, p.root.querySelector('.inspector')).focus())
    h.press('Enter')
    await p.until(() => dialogIn(p, NAME))
    p.act(() => model('Row of 49').focus())
    h.press('Enter')
    await p.until(() => box().querySelector('tbody tr'), 'the pin that is lost')
    expect([box().querySelectorAll('tbody tr').length, kept().textContent]).toEqual([1, '49 pins keep their number'])
    expect(box().contains(h.holder())).toBe(true)
    const met: string[] = []
    for (let i = 0; i < 60 && !met.at(-1)?.startsWith('Pin 50'); i++) { h.press('Tab'); met.push(h.holder().getAttribute('aria-label') ?? h.holder().textContent) }
    expect(met.at(-1)).toBe('Pin 50 goes to')                                   // the one that is lost is the first of them
    expect(met.length).toBeLessThan(4)
    choose(goes('50'), 'open')
    await p.until(() => !barred(), 'Replace')
    p.act(() => kept().focus())
    h.press('Enter')
    expect([box().querySelectorAll('tbody tr').length, box().querySelectorAll('tbody tr')[0].querySelector('th').textContent]).toEqual([50, '50'])
    choose(goes('7'), 'open')                                                    // what a person chose is not folded with the others
    h.press('Enter')
    await p.until(() => box().querySelectorAll('tbody tr').length === 2)
    expect(kept().textContent).toBe('48 pins keep their number')
  })
})

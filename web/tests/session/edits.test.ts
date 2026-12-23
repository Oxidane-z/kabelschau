// What a person changes in the tables, the System view and the library goes through a command, and is one step to undo.
// And the pins of a board, the lines of the System view and the pins on a picture, by keys alone.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { load } from '../../src/yamlRead'
import { type FakeElement, fire } from '../dom'
import { hands } from './hands'
import { type Page, fixture, openEditor } from './page'

/** What the interface ran, in order. What is only looked at (`view.*`) is left out. */
const ran = vi.hoisted(() => [] as [string, any][])
vi.mock('../../src/session/run', async original => {
  const real = await original<typeof import('../../src/session/run')>()
  return { ...real, runner: (...a: Parameters<typeof real.runner>) => { const run = real.runner(...a) as any; return (id: string, args: object) => { if (!id.startsWith('view.')) ran.push([id, args]); return run(id, args) } } }
})
const PNG = 'data:image/png;base64,AAAA', NEW = 'data:image/png;base64,BBBB'
vi.mock('../../src/shelf', async original => ({ ...await original<typeof import('../../src/shelf')>(), readImage: async () => ({ image: NEW, image_size: [40, 20] }) }))

const raw = load(fixture('tests/fixtures/editor/erc-declared.yaml')) as Record<string, any>
const design = normalize({ ...raw,
  styles: [{ ...raw.styles[0], image: PNG, image_size: [10, 10], pin_at: { 1: [0.1, 0.1] }, terminals: [{ part: 'T-1', awg: '22', note: 'ours' }, { part: 'T-2', awg: [28, 32], seal: 'S-2' }] }, { id: 'free', model: 'Free', pincount: 2 }],
  loads: [{ id: 'LD1', supply: ['fc-J1.1', 'sensor-J1.1'], return: ['X1.1', 'fc-J1.9'] }],
  // two things of one name, and in both the very same that is of no use
  cables: [{ id: 'C1', maker: 'one', type: { x: 1 } }, { id: 'C1', maker: 'two', type: { x: 1 } }],
} as Partial<Doc>)
const mine = [{ id: 'free', model: 'Free', pincount: 3 }, { id: 'own', model: 'Own', pincount: 2 }]

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([design], { flags: { 'kabelschau.library.v1': JSON.stringify(mine) }, size: [1440, 900] }); h = hands(p); await p.checked() }, 90_000)
beforeEach(() => { for (let i = 0; i < 4; i++) p.key('Escape'); expect(p.stored()).toEqual(first ??= p.stored()); ran.length = 0 })
let first: Doc | undefined

const $ = (sel: string) => p.root.querySelector(sel) as FakeElement, $$ = (sel: string) => p.root.querySelectorAll(sel)
const labelled = (name: string, within: FakeElement = p.root) => within.findAll((e: FakeElement) => /^(input|select)$/i.test(e.nodeName)
  && (e.getAttribute('aria-label') === name || e.closest('label')?.querySelector('span')?.textContent === name))[0] as FakeElement
const pick = (e: FakeElement, value: string) => p.act(() => { e.value = value; fire(e, 'change') })
const tick = (e: FakeElement) => p.act(() => { e.checked = !e.checked; fire(e, 'click') })
/** what is called so, of this kind */
const called = (tag: string, name: string) => $$(tag).find(e => e.getAttribute('aria-label') === name)!
/** a blank stands for a field that is emptied: the page hears of each letter only */
const type = (e: FakeElement, text: string) => { p.act(() => e.focus()); h.write(text || ' '); h.press('Enter') }
const toast = () => $$('.toast').map(t => t.textContent).join(' ')
/** Does something that is to be one step: what ran, and the design after it. It is undone again. */
function step(does: () => void): { ran: [string, any][]; doc: Doc } {
  const before = p.stored()
  ran.length = 0; does()
  const doc = p.stored(), did = [...ran]
  expect(doc).not.toEqual(before)
  p.click(p.button('Undo'))
  expect(p.stored()).toEqual(before)
  ran.length = 0
  return { ran: did, doc }
}
const nothing = (does: () => void) => { const before = p.stored(); does(); expect(p.stored()).toEqual(before) }
const table = (tab: string, view?: string) => {
  if (!p.button(tab, $('.bottom nav')).getAttribute('class')?.includes('on')) p.click(p.button(tab, $('.bottom nav')))
  if (view) p.click(p.button(view, $('.dock-views')))
}

describe('the tables', { timeout: 20_000 }, () => {
  it('a load is added, and the form is empty again', () => {
    table('Calculations')
    const form = called('form', 'New load')
    const { ran, doc } = step(() => {
      for (const [k, v] of [['Supply from', 'fc-J1.1'], ['to the load', 'X1.1'], ['Return from', 'X1.2'], ['to the source', 'fc-J1.4']]) pick(labelled(k, form), v)
      p.act(() => { fire(form, 'submit') })
    })
    expect(ran).toEqual([['load.add', { supply: ['fc-J1.1', 'X1.1'], return: ['X1.2', 'fc-J1.4'], amps: null }]])
    expect(doc.loads!.at(-1)).toEqual({ id: 'LD2', supply: ['fc-J1.1', 'X1.1'], return: ['X1.2', 'fc-J1.4'] })
    expect(p.button('Add load', form).hasAttribute('disabled')).toBe(true)       // no pin is chosen any more
  })
  it('a load is changed one value at a time, and an end that leads nowhere does not hold back the other', () => {
    table('Calculations')
    const card = called('section', 'Load LD1')
    expect(step(() => type(labelled('Name', card), 'Fan')).ran).toEqual([['load.set', { id: 'LD1', name: 'Fan' }]])
    expect(step(() => type(labelled('Current (A)', card), '0.5')).doc.loads![0].amps).toBe(0.5)
    expect(step(() => pick(labelled('Return from', card), 'X1.2')).doc.loads![0].return).toEqual(['X1.2', 'fc-J1.9'])
    nothing(() => type(labelled('Current (A)', card), '-1'))
    expect([toast(), labelled('Current (A)', card).value]).toEqual([expect.stringContaining('0 or more'), ''])
    expect(step(() => p.click(p.button('Remove load LD1'))).ran).toEqual([['load.delete', { id: 'LD1' }]])
  })
  it('two ends of a leg can be exchanged: the half that is not a leg yet waits, and is not in the design', () => {
    table('Calculations')
    const card = called('section', 'Load LD1')
    nothing(() => pick(labelled('Supply from', card), 'sensor-J1.1'))
    expect([ran, card.querySelector('[role="alert"]').textContent]).toEqual([[], 'The supply needs two different pins. Until then LD1 stays as it was.'])
    expect(step(() => pick(labelled('to the load', card), 'fc-J1.1')).ran).toEqual([['load.set', { id: 'LD1', supply: ['sensor-J1.1', 'fc-J1.1'] }]])
    expect(card.querySelector('[role="alert"]')).toBe(null)
  })
  it('a part number is given to all wires of a row', async () => {
    table('Parts list'); await p.checked()                                     // the rows are the report's: while it is old, none is given
    p.click($$('.bottom-body button').find(b => b.getAttribute('aria-label')?.startsWith('Give AWG 28')))
    const form = $('.bottom-body form')
    p.act(() => labelled('Part number', form).focus()); h.write(' P-1 ')
    const { ran, doc } = step(() => p.act(() => { fire(form, 'submit') }))
    expect(ran.map(([id, a]) => [id, a.kind, a.ids.length])).toEqual([['part.give', 'wire', 1]])
    expect(doc.wires.filter(w => w.part).map(w => [w.id, w.part, w.maker])).toEqual([[ran[0][1].ids[0], 'P-1', undefined]])
    expect($('.bottom-body form')).toBe(null)
  })
  it('how far building is, for one segment and for those that are ticked', () => {
    table('Tests and build', 'Build status')
    expect(step(() => pick(labelled('Status of S2'), 'installed')).ran).toEqual([['segments.status', { ids: ['S2'], status: 'installed' }]])
    tick(labelled('Tick S1')); tick(labelled('Tick S3'))
    const { ran, doc } = step(() => p.click(p.button('Set 2 segments')))
    expect([ran, doc.topology.segments.map(s => s.status)]).toEqual([[['segments.status', { ids: ['S1', 'S3'], status: 'installed' }]], ['installed', undefined, 'installed']])
    expect(labelled('Tick S1').checked).toBeFalsy()
  })
  it('of two things that are kept and say the same, the one whose button is pressed goes', () => {
    table('Problems')
    const aside = () => called('ul', 'Kept, not shown').querySelectorAll('li')
    expect(aside().map(l => l.querySelector('code').textContent)).toEqual(['C1: type', 'C1: type'])
    const held = (d: Doc) => d.cables!.filter(c => JSON.stringify(c).includes('"x":1')).map(c => c.maker)
    const { ran, doc } = step(() => p.click(p.button('Remove', aside()[1])))
    expect([ran, held(doc)]).toEqual([[['design.remove-unread', { where: 'C1: type', says: '{"x":1}', nth: 2 }]], ['one']])
    expect(held(step(() => p.click(p.button('Remove', aside()[0]))).doc)).toEqual(['two'])
  })
})

describe('the System view', { timeout: 20_000 }, () => {
  const row = (pin: string) => $(`tr[data-node="${pin}"]`), form = () => $('form.sys-pin')
  const system = () => p.click($$('button').find(b => b.textContent === 'System')), harness = () => p.click($$('button').find(b => b.textContent === 'Harness'))
  const board = (key: string) => { const b = $(`g.sys-box[data-box="${key}"]`); p.act(() => { fire(b, 'pointerdown'); fire(b, 'pointerup') }) }
  const electrical = (d: Doc, pin: number) => { const { net: _n, type: _t, ...said } = d.devices![0].interfaces![0].pins![pin - 1] as any; return said }

  it('what a pin is, each value a step', () => {
    system(); board('device:fc'); p.click(row('fc-J1.1'))
    const one = (does: () => void) => { const { ran, doc } = step(does); expect(ran.map(([id, a]) => [id, a.pin])).toEqual([['pin.declare', 'fc-J1.1']]); return electrical(doc, 1) }
    const was = { pin: '1', role: 'supply-out', volts: [3.2, 3.4], domain: '3V3' }
    expect(one(() => pick(labelled('Role', form()), ''))).toEqual({ pin: '1', volts: [3.2, 3.4], domain: '3V3' })
    expect(one(() => type(labelled('Highest volts', form()), '3.5'))).toEqual({ ...was, volts: [3.2, 3.5] })
    expect(one(() => type(labelled('Domain', form()), ''))).toEqual({ pin: '1', role: 'supply-out', volts: [3.2, 3.4] })
    expect(one(() => pick(labelled('Drive', form()), 'push-pull'))).toEqual({ ...was, drive: 'push-pull' })
    expect(one(() => type(labelled('Pair', form()), 'D'))).toEqual({ ...was, pair: 'D' })
    expect(one(() => pick(labelled('Polarity', form()), 'N'))).toEqual({ ...was, polarity: 'N' })
    harness()
  })
  it('of a pull-up one value is changed, and the other stays', () => {
    system(); board('device:sensor'); p.click(row('sensor-J1.2'))
    const up = (does: () => void) => step(does).doc.devices![1].interfaces![0].pins![1].pull_up
    expect(up(() => type(labelled('Pull-up volts', form()), '5'))).toEqual({ volts: 5, domain: '3V3' })
    expect(up(() => type(labelled('Pull-up volts', form()), ''))).toEqual({ domain: '3V3' })
    expect(up(() => type(labelled('Pull-up domain', form()), ''))).toEqual({ volts: [3.2, 3.4] })
    nothing(() => type(labelled('Pull-up volts', form()), 'much'))
    harness()
  })
  it('the pins of a board are gone through by keys: one stop of Tab, the arrow keys, Enter to its form and back', () => {
    system(); board('device:fc')
    p.act(() => $('.sys-up').focus())
    h.press('Tab'); expect(h.holder()).toBe(row('fc-J1.1'))
    h.press('ArrowDown'); h.press('ArrowDown'); expect(h.holder()).toBe(row('fc-J1.3'))
    h.press('End'); h.press('ArrowUp'); h.press('Enter', { ctrlKey: true })
    expect([form(), row('fc-J1.3').getAttribute('aria-selected'), row('fc-J1.1').getAttribute('aria-selected')]).toEqual([null, 'true', 'false'])
    h.press('ArrowUp'); h.press('Enter')
    expect(form().getAttribute('aria-label')).toBe('Electrical data of fc J1 pin 2')
    h.press('Enter'); expect(h.holder()).toBe(row('fc-J1.2'))                    // the way back had the keyboard
    h.press('Tab'); expect(row('fc-J1.1').parentNode.contains(h.holder())).toBe(false)
    harness()
  })
  it('the lines too, each with its name; Enter and Space pick one, with Ctrl one more', () => {
    system()
    const lines = $$('g.sys-link'), picked = () => $$('g.sys-link').filter(l => l.getAttribute('aria-pressed') === 'true').map(l => lines.indexOf(l))
    expect(lines.map(l => l.getAttribute('aria-label'))).toEqual(['Connection X1 – fc: 4 wires', 'Connection X1 – sensor: 4 wires', 'Connection fc – sensor: 6 wires'])
    h.tabTo(e => e.closest('g.sys-link') !== null)
    expect(h.holder()).toBe(lines[0])
    h.press('ArrowDown'); expect(h.holder()).toBe(lines[1])
    h.press('Enter'); expect(picked()).toEqual([1])
    h.press('End'); h.press(' ', { ctrlKey: true }); expect(picked()).toEqual([1, 2])
    h.press('Home'); h.press(' '); expect(picked()).toEqual([0])
    h.press('Tab'); expect(h.holder().closest('g.sys-link')).toBe(null)
    harness()
  })
})

describe('the library', { timeout: 20_000 }, () => {
  const dialog = () => $('[role="dialog"]'), sh = (d: Doc) => d.styles.find(s => s.id === 'sh-4')!, set = (args: object) => [['style.set', { id: 'sh-4', ...args }]]
  const open = () => p.click(p.button('Manage…')), row = (title: string, section = 0) => dialog().querySelectorAll('ul.fd-items')[section].querySelectorAll('.fd-row').find(b => b.getAttribute('aria-label')?.startsWith(title))
  beforeEach(open)
  it('a field of a model is one step, not one for each letter', () => {
    expect(step(() => type(labelled('Model', dialog()), 'Housing')).ran).toEqual(set({ model: 'Housing' }))
    expect(step(() => type(labelled('Pins', dialog()), '12')).ran).toEqual(set({ pins: 12 }))
    expect(sh(step(() => type(labelled('Maker', dialog()), '')).doc)).not.toHaveProperty('maker')
    expect(step(() => type(labelled('Part number', dialog()), 'P-9')).ran).toEqual(set({ part: 'P-9' }))
    expect(step(() => pick(labelled('Cable leaves', dialog()), 'up')).ran).toEqual(set({ exit: 'up' }))
    nothing(() => type(labelled('Model', dialog()), ''))
    nothing(() => type(labelled('Pins', dialog()), '201'))
    expect(labelled('Pins', dialog()).value).toBe('4')
  })
  it('a terminal is changed, and what a file says of it and of the others is not lost', () => {
    const cells = () => dialog().querySelectorAll('tr.terminal-row')
    const { ran, doc } = step(() => type(labelled('Thickest wire, AWG', cells()[1]), '26'))
    expect(ran).toEqual([['style.terminal', { id: 'sh-4', nth: 2, awg: [26, 32] }]])
    expect(sh(doc).terminals).toEqual([{ part: 'T-1', awg: '22', note: 'ours' }, { part: 'T-2', awg: [26, 32], seal: 'S-2' }])
    expect(sh(step(() => type(labelled('Strip length, mm', cells()[0]), '1.5')).doc).terminals![0]).toEqual({ part: 'T-1', awg: '22', note: 'ours', strip_mm: 1.5 })
    expect(step(() => p.click(p.button('Remove this terminal', cells()[0]))).ran).toEqual([['style.terminal-delete', { id: 'sh-4', nth: 1 }]])
    nothing(() => type(labelled('Terminal part number', cells()[0]), ''))
  })
  it('a new terminal is in the design once it has its part number, and Tab goes on to its wire', () => {
    nothing(() => p.click(p.button('Add a terminal')))
    const last = () => dialog().querySelectorAll('tr.terminal-row').at(-1)!
    const { ran, doc } = step(() => { p.act(() => labelled('Terminal part number', last()).focus()); h.write('T-3'); h.press('Tab'); expect(h.at()).toBe('Thickest wire, AWG') })
    expect([ran, sh(doc).terminals!.length]).toEqual([[['style.terminal', { id: 'sh-4', part: 'T-3' }]], 3])
  })
  it('the names of its pins', () => {
    const { ran, doc } = step(() => type(labelled('Name of pin 1', dialog()), 'A'))
    expect([ran, sh(doc).pins]).toEqual([[['style.pin-names', { id: 'sh-4', pins: ['A'] }]], ['A']])
  })
  it('its picture, and where the pins are on it: by a click, by numbers, and all taken away', async () => {
    const { ran: clicked, doc } = step(() => { p.click(p.button('2', $('.pin-strip'))); p.click($('.lib-image'), { clientX: 450, clientY: 175 }) })
    expect([clicked, sh(doc).pin_at]).toEqual([set({ pin_marks: { 2: { x: 0.5, y: 0.25 } } }), { 1: [0.1, 0.1], 2: [0.5, 0.25] }])
    expect(p.button('3', $('.pin-strip')).getAttribute('class')).toContain('on')      // the next one still to place
    nothing(() => type(labelled('From the left (%)', dialog()), '30'))
    expect(sh(step(() => type(labelled('From the top (%)', dialog()), '12.5')).doc).pin_at).toEqual({ 1: [0.1, 0.1], 3: [0.3, 0.125] })
    p.click(p.button('1', $('.pin-strip')))
    expect([labelled('From the left (%)', dialog()).value, labelled('From the top (%)', dialog()).value]).toEqual(['10', '10'])
    nothing(() => type(labelled('From the top (%)', dialog()), '120'))
    expect($('.lib-fields [role="alert"]').textContent).toBe('A place on the picture is from 0 to 100 %.')
    expect(step(() => type(labelled('From the top (%)', dialog()), '')).ran).toEqual(set({ pin_marks: { 1: null } }))
    expect(step(() => p.click(p.button('Clear all'))).ran).toEqual(set({ pin_marks: null }))
    const file = dialog().querySelectorAll('input').find(i => i.getAttribute('accept') === 'image/*')!
    p.act(() => { Object.assign(file, { files: [new File(['x'], 'x.png')] }); fire(file, 'change') })
    await p.until(() => ran.length, 'the picture')
    expect(ran).toEqual(set({ picture: { data: NEW, width: 40, height: 20 } }))
    expect(sh(p.stored())).toMatchObject({ image: NEW, image_size: [40, 20], pin_at: {} })
    p.click(p.button('Undo'))
  })
  it('a model is made, taken from a shelf, and deleted', async () => {
    const made = step(() => p.click(p.button('+ New model')))
    expect([made.ran, made.doc.styles.at(-1)!.model]).toEqual([[['style.add', {}]], 'New connector'])
    expect(step(() => p.click(row('Own', 1))).ran).toEqual([['style.take', { style: mine[1], accept_loss: false }]])
    expect(step(() => p.click(row('Free', 1))).ran).toEqual([['style.take', { style: mine[0], accept_loss: true }]])        // it was asked: the copy here differs
    p.click(row('Free'))
    const gone = step(() => p.click(p.button('Delete model')))
    expect([gone.ran, gone.doc.styles.map(s => s.id)]).toEqual([[['style.delete', { id: 'free' }]], ['sh-4']])
  })
})

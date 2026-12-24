// A coax in the inspector, on the page with the real checking engine: a wire drawn to a connector for coaxial cable is one,
// is shown as one and not as a wire with a gauge, and can be made one, or a loose wire again, with what is lost said first.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { COAX_TYPES, FROM_TABLE, knownCoax } from '../../src/model/coax'
import { type FakeElement, fire, type } from '../dom'
import { type Page, openEditor } from './page'

const RF = { pincount: 1, category: 'RF coaxial' }
/** R1 and R2 are for one type of coax. W1 and W2 are wires between J1 and J2, W3 runs from J1 to R1 and is none, W4 is a coax from R2 to J2. */
const bench = () => normalize({ kabelschau: 5, name: 'Bench',
  styles: [{ id: 'rf', model: 'MMCX for RG316', ...RF, cables: ['RG316'], impedance_ohm: 50 }, { id: 'any', model: 'Some RF', ...RF }, { id: 'cs1', model: 'Housing', pincount: 4, terminals: [{ part: 'T-28', awg: [28, 26] }, { part: 'T-24', awg: [24, 22] }] }],
  connectors: [{ id: 'J1', style: 'cs1', pos: [0, 0], exit: 'right' }, { id: 'J2', style: 'cs1', pos: [600, 0], exit: 'left' }, { id: 'R1', style: 'rf', pos: [600, 300], exit: 'left' }, { id: 'R2', style: 'rf', pos: [0, 300], exit: 'right' }, { id: 'R3', style: 'any', pos: [0, 600], exit: 'right' }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 200 }, { id: 'S2', between: ['J1', 'R1'], length_mm: 200 }, { id: 'S3', between: ['R2', 'J2'], length_mm: 200 }] },
  cables: [{ id: 'C1', kind: 'coax' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 26, color: 'RD' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }, { id: 'W3', from: 'J1.3', to: 'R1.1', awg: 26, color: 'WH' }, { id: 'W4', from: 'R2.1', to: 'J2.3', cable: 'C1' }],
} as unknown as Partial<Doc>)

let p: Page, before: Doc
beforeAll(async () => { p = await openEditor([bench()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] }); await p.checked() }, 60_000)
beforeEach(() => {
  for (let i = 0; i < 3; i++) p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
  before = p.stored()
})
const run = async (id: string, args: unknown) => { let r: unknown; const go = (window as unknown as { kabelschau: { execute: (id: string, args: unknown) => Promise<unknown> } }).kabelschau.execute(id, args).then(x => { r = x }); await go; p.act(() => {}); return r }
const pick = (sel: string) => p.act(() => { const e = p.root.querySelector(sel); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const wire = (id: string) => pick(`g.wire[data-wire="${id}"]`), connector = (id: string) => pick(`g.conn[data-node="${id}"]`)
const inspector = () => p.root.querySelector('.inspector') as FakeElement
const text = () => inspector().textContent.replace(/\s+/g, ' ')
const headings = () => inspector().querySelectorAll('.group-name').map(h => h.textContent)
const marks = () => inspector().querySelectorAll('[data-sets]').map(e => e.getAttribute('data-sets')!)
const field = (mark: string) => inspector().querySelectorAll('[data-sets]').find(e => e.getAttribute('data-sets') === mark) as FakeElement
const labelled = (label: string) => inspector().querySelectorAll('label').find(l => l.textContent.startsWith(label))?.querySelector('input') as FakeElement | undefined
const enter = (f: FakeElement, value: string) => { p.act(() => { f.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value')!.set!.call(f, ''); fire(f, 'input') }); p.act(() => type(f, value)); p.act(() => { fire(f, 'keydown', { key: 'Enter' }) }) }
const choose = (e: FakeElement, value: string) => p.act(() => { e.value = value; fire(e, 'change') })
const press = (name: string) => p.click(p.button(name, inspector()))
const group = (name: string) => inspector().querySelectorAll('[role="group"]').find(g => g.getAttribute('aria-label') === name)
const cable = (id = 'C1') => p.stored().cables?.find(c => c.id === id)
const table = (t: string) => Object.fromEntries(FROM_TABLE.filter(k => knownCoax(t)![k] != null).map(k => [k, knownCoax(t)![k]]))
const undone = () => { p.key('z', { ctrlKey: true }); expect(p.stored()).toEqual(before); expect(p.button('Undo').hasAttribute('disabled')).toBe(true) }

describe('a coax', () => {
  beforeEach(() => wire('W4'))

  it('is shown with its cable, and has no gauge, colour or insulation of a wire', () => {
    expect(headings()).toEqual(expect.arrayContaining(['Coax C1', 'Shield']))
    expect(marks()).toEqual(expect.arrayContaining(['cable C1 type', 'cable C1 impedance_ohm', 'cable C1 od_mm', 'cable C1 min_bend_mm', 'cable C1 part', 'cable C1 shield_ends']))
    expect(marks().filter(m => /^wire W4 (awg|mm2|color|od_mm|cable|part|from_terminal)$/.test(m))).toEqual([])
    expect(marks()).toContain('wire W4 to_terminal')                              // J2 is a crimp housing: there the centre conductor takes a terminal
    wire('W1')                                                                    // the control
    expect(marks()).toEqual(expect.arrayContaining(['wire W1 awg', 'wire W1 color', 'wire W1 from_terminal', 'wire W1 od_mm']))
  })
  it('has its types in a list, those its connector is made for first', () => {
    const list = field('cable C1 type'), groups = list.querySelectorAll('optgroup')
    expect(groups.map(g => [g.getAttribute('label'), g.querySelectorAll('option').map(o => o.textContent)])).toEqual([['Made for R2', ['RG316']], ['Other types', COAX_TYPES.map(t => t.type).filter(t => t !== 'RG316')]])
    expect(list.querySelectorAll('option').map(o => o.textContent).filter((_, i, all) => i === 0 || i === all.length - 1)).toEqual(['not given', 'another…'])
  })
  it('takes a type with its figures, in one step', () => {
    choose(field('cable C1 type'), 'RG316')
    expect(cable()).toEqual({ id: 'C1', kind: 'coax', type: 'RG316', ...table('RG316') })
    expect(field('cable C1 impedance_ohm').value).toBe(String(knownCoax('RG316')!.impedance_ohm))
    expect(p.root.querySelectorAll('a').filter(a => a.textContent?.includes('RG_316')).map(a => [a.getAttribute('href')?.slice(0, 8), a.getAttribute('rel')])).toEqual([['https://', 'noopener noreferrer']])     // where the figures are from
    undone()
  })
  it('takes any other by its name', () => {
    expect(labelled('Its name')).toBeUndefined()
    choose(field('cable C1 type'), '*')
    expect(p.stored()).toEqual(before)                                            // nothing is changed until it has a name
    enter(labelled('Its name')!, 'X-1')
    expect([cable(), labelled('Its name')!.value]).toEqual([{ id: 'C1', kind: 'coax', type: 'X-1' }, 'X-1'])
    press('About Coax C1')
    expect(text()).toContain('X-1 is not known here: give its impedance and its figures from its data sheet.')
    press('About Coax C1')
    choose(field('cable C1 type'), '')
    expect(cable()).toEqual({ id: 'C1', kind: 'coax' })
  })
  it('takes its figures and what to buy, each where it is asked for', () => {
    enter(field('cable C1 impedance_ohm'), '75'); enter(field('cable C1 od_mm'), '2.5'); enter(field('cable C1 min_bend_mm'), '15'); enter(field('cable C1 part'), 'P-316')
    expect(cable()).toEqual({ id: 'C1', kind: 'coax', impedance_ohm: 75, od_mm: 2.5, min_bend_mm: 15, part: 'P-316' })
  })
  it('has its shield on the shell of the connector made for it, and asks where it goes at the other', () => {
    expect(text()).toContain('At R2: on the shell.')
    expect(labelled('Shielded')).toBeUndefined()                                  // it always is
    expect(inspector().querySelectorAll('select').map(s => s.getAttribute('aria-label')).filter(l => l?.startsWith('Shield at'))).toEqual(['Shield at J2'])
    choose(field('cable C1 shield_ends'), 'pin')
    choose(inspector().querySelectorAll('select').find(s => s.getAttribute('aria-label') === 'Shield at J2: pin')!, '4')
    expect(cable()?.shield_ends).toEqual([{ to: 'J2.4' }])
  })
  it('whose shield is a wire is given with its centre conductor, to which that leads', async () => {
    await run('wire.coax', { id: 'W2' })
    await run('cable.shield-end', { id: 'C2', at: 'J1', on: 'J1.4' })
    expect(await run('cable.shield-end', { id: 'C2', at: 'J2', on: 'J2.4' })).toMatchObject({ ok: true, value: { wire: 'W5' } })
    wire('W5')
    expect([text().includes('This is the shield of coax C2, joined at both ends.'), labelled('Shielded'), labelled('Twisted')]).toEqual([true, undefined, undefined])
    press('W2')
    expect(headings()).toContain('Coax C2')
  })
  it('is made a loose wire at once where nothing is lost, and else asks first', () => {
    press('Make it a loose wire')
    expect([p.stored().cables, p.stored().wires.find(w => w.id === 'W4')]).toEqual([undefined, { id: 'W4', from: 'R2.1', to: 'J2.3' }])
    undone()
    wire('W4'); enter(field('cable C1 part'), 'P-316'); press('Make it a loose wire')
    expect(group('Make W4 a loose wire')!.textContent).toContain('P-316')
    expect(cable()?.part).toBe('P-316')
    p.click(p.button('Keep it as it is', group('Make W4 a loose wire')))
    expect(group('Make W4 a loose wire')).toBeUndefined()
    press('Make it a loose wire'); p.click(p.button('Make it loose', group('Make W4 a loose wire')))
    expect(p.stored().cables).toBeUndefined()
  })
  it('has a name on every control, and all of them take the keyboard', () => {
    const all = inspector().querySelectorAll('input, select, button')
    expect(all.filter(e => !e.focusable && !e.hasAttribute('disabled'))).toEqual([])
    expect(all.filter(e => !(e.getAttribute('aria-label') || e.closest('label')?.textContent.trim() || e.textContent.trim())).map(e => e.nodeName)).toEqual([])
  })
})

describe('what the checks miss of a coax', () => {
  const problems = () => p.root.querySelector('.bottom-body') as FakeElement
  /** The button of the problem of this rule on W4 or C1, which leads to where it is given. */
  const go = (rule: string) => problems().querySelectorAll('ul.issues li').find(l => l.querySelector('code.rule')?.textContent === rule && /\b(W4|C1)\b/.test(l.textContent))?.querySelector('button.go')
  const cursor = () => (document.activeElement as unknown as FakeElement).getAttribute('data-sets')

  it('leads to its type, and to the end of its shield, and is gone once they are given', async () => {
    p.click(p.button('Problems', p.root.querySelector('.bottom')))
    await p.until(() => go('incomplete-wire') && go('coax-shield'), 'the problems of W4')
    p.click(go('incomplete-wire'))
    expect(cursor()).toBe('cable C1 type')
    p.click(go('coax-shield'))
    expect(cursor()).toBe('cable C1 shield_ends')
    expect(group('Ends of the shield of C1')!.querySelector('.found')?.textContent).toMatch(/^At J2\.3 the shield of coax C1 goes nowhere\./)
    choose(field('cable C1 type'), 'RG316')
    choose(field('cable C1 shield_ends'), 'insulated')
    await p.until(() => !go('incomplete-wire') && !go('coax-shield'), 'the problems to go')
  }, 20_000)
})

describe('a wire that is no coax', () => {
  it('at a connector for coaxial cable says so, and is made one once what is lost is accepted', () => {
    wire('W3')
    expect(text()).toContain('R1 is a connector for coaxial cable, and this wire is not given as a coax.')
    press('Make it a coax')
    expect(p.stored()).toEqual(before)
    expect(group('Make W3 a coax')!.textContent).toMatch(/W3 would lose AWG 26 and colour WH/)
    p.click(p.button('Make it one', group('Make W3 a coax')))
    expect([cable('C2'), p.stored().wires.find(w => w.id === 'W3')]).toEqual([{ id: 'C2', kind: 'coax', type: 'RG316', ...table('RG316') }, { id: 'W3', from: 'J1.3', to: 'R1.1', cable: 'C2' }])
    expect(headings()).toContain('Coax C2')
    undone()
  })
  it('elsewhere can be made one too, and nothing says that it should be', () => {
    wire('W2')
    expect(text()).not.toContain('for coaxial cable')
    press('Make it a coax')
    expect(cable('C2')).toEqual({ id: 'C2', kind: 'coax' })
    undone()
  })
  it('has no such button where it shares its cable', async () => {
    await run('wires.set', { ids: ['W1', 'W2'], cable: 'C5' })
    wire('W1')
    expect(p.button('Make it a coax', inspector())).toBeUndefined()
  })
})

describe('a connector for coaxial cable', () => {
  it('says which cables it is for, and its impedance, or that they are not given', () => {
    connector('R1')
    expect(text()).toContain('For coaxial cable: RG316 · 50 Ω. The shield is on the shell.')
    connector('R3')
    expect(text()).toContain('For coaxial cable: which types is not given · impedance not given.')
    connector('J1')
    expect(text()).not.toContain('For coaxial cable')
  })
  it('lists a coax on it without a colour or gauge to give, as it lists a wire with them', () => {
    connector('R2')
    expect(marks().filter(m => m.startsWith('wire W4 '))).not.toEqual(expect.arrayContaining(['wire W4 awg']))
    connector('R1')
    expect(marks()).toContain('wire W3 awg')
  })
  it('makes a wire drawn to another one a coax, and says which', async () => {
    expect(await run('wire.add', { from: 'R1.1', to: 'R2.1' })).toMatchObject({ ok: true, notes: expect.arrayContaining([expect.stringMatching(/is a coax, in cable C2 of its own\. It is RG316/)]) })
    expect(p.stored().wires.at(-1)).toMatchObject({ id: 'W5', cable: 'C2' })
    wire('W5')
    expect(headings()).toContain('Coax C2')
    undone()
  })
})

describe('the library', () => {
  const dialog = () => p.root.querySelector('[role="dialog"]') as FakeElement
  const at = (label: string) => dialog().querySelectorAll('label').find(l => l.textContent.trim().startsWith(label))?.querySelector('input') as FakeElement | undefined
  const model = (id: string) => p.stored().styles.find(s => s.id === id)

  it('says of a model of your own that it is for coaxial cable, for which types, and its impedance', async () => {
    await run('view.dialog', { dialog: 'library' })
    p.click(dialog().querySelectorAll('.fd-row').find(r => r.getAttribute('aria-label')?.startsWith('Housing'))!)
    expect([at('For coaxial cable')!.checked, at('Cable types'), at('Impedance')]).toEqual([false, undefined, undefined])
    p.act(() => { at('For coaxial cable')!.checked = true; fire(at('For coaxial cable')!, 'click') })
    enter(at('Cable types')!, 'RG174, RG316'); enter(at('Impedance')!, '50')
    expect(model('cs1')).toMatchObject({ category: 'RF coaxial', cables: ['RG174', 'RG316'], impedance_ohm: 50 })
    enter(at('Cable types')!, ''); enter(at('Impedance')!, '')
    expect([model('cs1')!.cables, model('cs1')!.impedance_ohm]).toEqual([undefined, undefined])
    p.key('Escape')
  })
})

// The panels of a wire and of a run show what is asked of them most. The rest is in closed groups that say what is set in
// them, and explanations are asked for. This holds the numbers (docs/development-plan.md, "A simpler interface").
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { demoDoc } from '../../src/demo'
import { type FakeElement, fire } from '../dom'
import { type Page, openEditor } from './page'

/** The demo, and beside it a harness in which every group of a wire and of a run has something set. */
const full = () => normalize({ kabelschau: 4, name: 'Full',
  connectors: [{ id: 'J1', pincount: 6, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 6, pos: [600, 0], exit: 'left' }],
  topology: { nodes: [{ id: 'B1', pos: [300, 0] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 200, covering: 'braid', covering_part: 'BR-6', bend_radius_mm: 3, status: 'routed' }, { id: 'S2', between: ['B1', 'J2'] }] },
  cables: [{ id: 'C1', type: '2-core', shield: true }], twists: [{ id: 'T1', pair: true }],
  labels: [{ id: 'L1', text: 'here', where: 'S1' }, { id: 'L2', text: '{wire}', where: 'W1.from' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'CAN_H', color: 'RD', awg: 24, twist: 'T1', from_terminal: 'T-9', extra_mm: 10, via: ['B1'], part: 'P-24', od_mm: 1.2 },
    { id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'CAN_L', awg: 24, twist: 'T1' }, { id: 'W3', from: 'J1.3', to: 'J2.3', cable: 'C1', color: 'BK' }, { id: 'W4', from: 'J1.4', to: 'J2.4', cable: 'C1' }],
} as unknown as Partial<Doc>)

let p: Page
beforeAll(async () => { p = await openEditor([demoDoc(), full()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] }); await p.checked() }, 60_000)
const call = async (id: string, args: object) => { const r = await (window as any).kabelschau.execute(id, args); p.act(() => {}); return r }
const pick = (kind: 'wire' | 'seg' | 'conn', id: string) => p.act(() => { const e = p.root.querySelector(`g.${kind}[data-${kind === 'conn' ? 'node' : kind}="${id}"]`); fire(e, 'pointerdown'); fire(e, 'pointerup') })
const inspector = () => p.root.querySelector('.inspector') as FakeElement
const group = (name: string) => inspector().querySelectorAll('.group').find(g => g.querySelector('.group-name').textContent === name)!
const said = () => Object.fromEntries(inspector().querySelectorAll('.group summary').map(s => [s.querySelector('.group-name').textContent, s.querySelector('.said').textContent]))
const isOpen = (g: FakeElement) => !!(g as unknown as { open?: boolean }).open
/** What is in sight: not in a closed group, whose heading alone is. */
const seen = (sel: string) => inspector().querySelectorAll(sel).filter(e => { const g = e.closest('details'); return !g || isOpen(g) || !!e.closest('summary') })
const words = (all: FakeElement[]) => all.map(e => e.textContent).join(' ').split(/\s+/).filter(Boolean).length
const labelled = (label: string, within: FakeElement) => within.querySelectorAll('label').find(l => l.textContent.startsWith(label))?.querySelector('input') as FakeElement | undefined
const enter = (f: FakeElement, value: string) => { p.act(() => { f.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(f), 'value')!.set!.call(f, value); fire(f, 'input') }); p.act(() => { fire(f, 'keydown', { key: 'Enter' }) }) }
const close = () => p.act(() => { for (const g of inspector().querySelectorAll('.group')) (g as unknown as { open: boolean }).open = false })

describe('as it opens', () => {
  it.each([['wire', 'W1', 14], ['seg', 'S1', 16], ['conn', 'J1', 30]] as const)('the panel of a %s of the demo is small', (kind, id, most) => {
    pick(kind, id)
    expect(inspector().querySelector('h3').textContent).toContain(id)
    expect(seen('input, select, button, summary, [role="button"]').length).toBeLessThanOrEqual(most)
    expect(words(seen('.muted'))).toBeLessThanOrEqual(20)
  })
  it('a wire has its ends, signal, colour, size and cut length in sight', () => {
    pick('wire', 'W1')
    expect(seen('.item .field').map(f => f.querySelector('span').textContent)).toEqual(['Signal', 'Colour', 'Wire', 'Cut length'])
    expect(inspector().querySelector('.item .value').textContent).toMatch(/^\d+(\.\d+)? mm$/)
  })
  it('a connector has its name, model and every pin in sight, and says in its groups what else it is joined to', () => {
    pick('conn', 'J1')
    expect(seen('.item .field').map(f => f.querySelector('span').textContent)).toEqual(['Label', 'Model'])
    expect(seen('.pinrow').length).toBe(6)
    expect(said()).toEqual({ 'Both faces': 'wire side: 1 left', 'About the model': 'Molex 503764-0601', 'Wire to another connector': 'J2, J4', 'Mated without a wire': 'none', 'Finished cable': 'none', Splices: 'none', Wires: '6' })
  })
  it('nothing selected shows what is given of the design, and no counts or gestures', () => {
    p.key('Escape')
    expect(seen('label').map(l => l.querySelector('span').textContent)).toEqual(['Part no.', 'Revision', 'Author', 'Each end', 'Plus'])
    expect(words(seen('.muted'))).toBe(0)
  })
  it('the wires of a run are a list without fields, and lead to each', () => {
    pick('seg', 'S1')
    const lines = inspector().querySelectorAll('.wire-line')
    expect([lines.length > 1, lines[0].querySelectorAll('input, button, select').length]).toEqual([true, 0])
    const id = lines[1].querySelector('b').textContent
    p.click(lines[1])
    expect(inspector().querySelector('h3').textContent).toBe(`Wire ${id}`)
  })
})

describe('a closed group', () => {
  beforeAll(async () => { await call('project.select', { id: 'h2' }); await p.checked() }, 60_000)
  beforeEach(() => { p.key('Escape') })

  it('says what is set in it, or none', () => {
    pick('wire', 'W1')
    expect(said()).toEqual({ 'Ends and terminals': 'T-9, none at J2.1', Route: 'S1, S2 (as given) +10 mm', Cable: 'none', Twist: 'T1, with W2', Pair: 'with W2', Labels: '“W1”', 'Part number': 'P-24', Figures: '⌀1.2 mm' })
    pick('wire', 'W3')
    expect(said()).toMatchObject({ Cable: 'C1 · 2-core · shielded', Figures: 'none', Twist: 'none', Labels: 'none' })
    pick('seg', 'S1')
    expect(said()).toEqual({ 'Bend radius': '3 mm', Fold: 'none', Labels: '“here”', 'Build status': 'routed', 'Part number of the covering': 'BR-6' })
  })
  it('of a part number is there only where one is given: it is given in the Parts list', () => {
    pick('wire', 'W2'); expect(Object.keys(said())).toEqual(['Ends and terminals', 'Route', 'Cable', 'Twist', 'Pair', 'Labels', 'Figures'])
    pick('seg', 'S2'); expect(Object.keys(said())).toEqual(['Bend radius', 'Fold', 'Labels', 'Build status'])
    pick('wire', 'W1')
    enter(labelled('Part no.', group('Part number'))!, '')
    expect(said()).not.toHaveProperty('Part number')
    p.key('z', { ctrlKey: true })
    expect(said()).toMatchObject({ 'Part number': 'P-24' })
  })
  it('has a mark where a problem asks for something in it, and opens when that problem leads there', async () => {
    pick('wire', 'W1'); close()
    const marked = () => inspector().querySelectorAll('.group').filter(g => g.querySelector('.lacks')).map(g => g.querySelector('.group-name').textContent)
    expect(marked()).toEqual(['Figures'])                                              // the run is bent to 3 mm, and nothing says how far the wire may be
    p.click(p.button('Problems', p.root.querySelector('.bottom')))
    const go = () => p.root.querySelectorAll('.bottom-body ul.issues li').find(l => l.querySelector('code.rule')?.textContent === 'bend-estimate')?.querySelector('button.go') as FakeElement | undefined
    await p.until(go, 'the problem of the bend')
    p.key('Escape'); expect(isOpen(group('Figures') ?? {} as FakeElement)).toBe(false)
    p.click(go())
    expect([inspector().querySelector('h3').textContent, isOpen(group('Figures')), isOpen(group('Route'))]).toEqual(['Wire W1', true, false])
    expect((document.activeElement as unknown as FakeElement).getAttribute('data-sets')).toBe('wire W1 min_bend_mm')
  })
})

describe('an explanation', () => {
  it('is opened by its ? and closed again, by Escape too, and is tied to it for who hears it', () => {
    pick('wire', 'W1')
    const g = group('Route'), help = () => g.querySelector('.help') as FakeElement
    expect([help().getAttribute('aria-label'), help().getAttribute('aria-expanded'), g.querySelector('.help-text')]).toEqual(['About Route', 'false', null])
    p.click(help())
    expect(g.querySelector('.help-text').textContent).toContain('takes the shortest way')
    expect([help().getAttribute('aria-expanded'), help().getAttribute('aria-describedby')]).toEqual(['true', g.querySelector('.help-text').getAttribute('id')])
    p.act(() => { fire(help(), 'keydown', { key: 'Escape' }) })
    expect([g.querySelector('.help-text'), inspector().querySelector('h3').textContent]).toEqual([null, 'Wire W1'])       // and the wire is still selected
  })
})

describe('the colour of a wire', () => {
  it('is one line where it has one, which opens the colours; and they are there at once where it has none', () => {
    pick('wire', 'W1')
    expect([inspector().querySelectorAll('.swatch').length, inspector().querySelector('.colour-one').textContent]).toEqual([0, 'redRD'])
    p.click(inspector().querySelector('.colour-one'))
    expect((document.activeElement as unknown as FakeElement).getAttribute('data-sets')).toBe('wire W1 color')               // on the one it has
    pick('wire', 'W2')
    expect(inspector().querySelectorAll('.swatch').length).toBeGreaterThan(10)
    pick('wire', 'W1')
    expect(inspector().querySelectorAll('.swatch').length).toBe(0)
  })
})

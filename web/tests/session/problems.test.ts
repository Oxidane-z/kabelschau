// The list of problems, on the page with the real checking engine: problems of one cause are one line, what keeps the
// harness from being made comes first, and each leads to the field where what is missing is given.
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { WIRE_IS, FIELDS, sets } from '../../src/needs'
import { load } from '../../src/yamlRead'
import { type FakeElement, fire, type } from '../dom'
import { type Page, fixture, openEditor } from './page'

const TERMINALS = [{ part: 'T-28', awg: [28, 26] }, { part: 'T-24', awg: [24, 22] }]
/** What a new harness between two boards is like: four wires with neither gauge nor colour, whose terminals wait for the
 *  gauge, and a run without a length. Nine problems are of one cause. */
const fresh = normalize({
  kabelschau: 4, name: 'Fresh', styles: [{ id: 'cs1', model: 'Housing', pincount: 4, terminals: TERMINALS }],
  connectors: [{ id: 'J1', style: 'cs1', pos: [0, 0] }, { id: 'J2', style: 'cs1', pos: [600, 0] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }] },
  wires: [1, 2, 3, 4].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}` })),
} as unknown as Partial<Doc>)
/** One problem, and nothing else. */
const one = normalize({ ...fresh, name: 'One', wires: fresh.wires.map(w => ({ ...w, awg: 26, color: 'RD' })) })
/** Every kind of thing the inspector shows, each with all it can have. */
const all = normalize({
  kabelschau: 5, name: 'All', styles: [{ id: 'cs1', model: 'Housing', pincount: 4, terminals: TERMINALS }],
  connectors: [{ id: 'J1', style: 'cs1', pos: [0, 0] }, { id: 'J2', style: 'cs1', pos: [600, 0] }, { id: 'J3', pincount: 2, pos: [0, 400] }, { id: 'J4', pincount: 2, pos: [600, 400] }, { id: 'J5', pincount: 2, pos: [900, 400] }],
  topology: { nodes: [{ id: 'N1', pos: [300, 0] }], segments: [{ id: 'S1', between: ['J1', 'N1'], length_mm: 100, covering: 'braid' }, { id: 'S2', between: ['N1', 'J2'], length_mm: 100 }, { id: 'S3', between: ['J3', 'J4'], length_mm: 100 }, { id: 'S4', between: ['J3', 'J5'], length_mm: 100 }] },
  splices: [{ id: 'SP1', at: 'N1' }], loose_ends: [{ id: 'LE1', at: 'N1', finish: 'stripped' }],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 26, color: 'RD' }, { id: 'W2', from: 'J1.2', to: 'J2.2', mm2: 0.14, cable: 'C1', color: 'BK' }, { id: 'W3', from: 'J1.3', to: 'LE1', awg: 26 },
    { id: 'W4', from: 'J1.4', to: 'SP1', awg: 26, twist: 'T1' }, { id: 'W5', from: 'J2.4', to: 'SP1', awg: 26, twist: 'T1' }, { id: 'W6', from: 'J3.1', to: 'J4.1', awg: 26 }, { id: 'W7', from: 'J3.2', to: 'J5.1', awg: 26 }, { id: 'W8', from: 'J4.2', to: 'J5.2', cable: 'C2' }],
  cables: [{ id: 'C1', shield: true }, { id: 'C2', kind: 'coax' }], finished_cables: [{ id: 'FC1', ends: ['J3', 'J4'] }], labels: [{ id: 'L1', text: 'a', where: 'S1' }], mates: [{ from: 'J3', to: 'J1', pins: {} }],
} as unknown as Partial<Doc>)
/** Its terminals take only some insulation, and that of the wires is not given. */
const bare = normalize({ ...one, name: 'Bare', styles: [{ id: 'cs1', model: 'Housing', pincount: 4, terminals: [{ part: 'T', awg: [26, 24], od_mm: [0.5, 0.9] }] }],
  wires: one.wires.map((w, n) => ({ ...w, awg: n < 2 ? 26 : 24 })) } as unknown as Partial<Doc>)
const mated = normalize(load(fixture('tests/fixtures/editor/mate-finding.yaml')) as Partial<Doc>)

let p: Page
beforeAll(async () => { p = await openEditor([fresh, one, all, mated, bare]); await p.checked(); p.click(p.button('Problems', p.root.querySelector('.bottom'))) }, 90_000)
const list = () => p.root.querySelector('.bottom-body'), text = (e: FakeElement | null) => e?.textContent.replace(/\s+/g, ' ').trim() ?? ''
/** The parts of a line, one after the other. */
const parts = (e: FakeElement) => [text(e.querySelector('b')), text(e.querySelector('.go')), text(e.querySelector('.says')), text(e.querySelector('code.rule'))]
const heads = () => list().querySelectorAll('.cause button[aria-expanded]')
const entries = () => list().querySelectorAll('ul.issues li')
const entry = (words: string) => entries().find(e => text(e).includes(words))!
const go = (words: string) => entry(words).querySelector('button.go')
const cursor = () => (document.activeElement as unknown as FakeElement).getAttribute('data-sets')
const harness = async (n: number) => { p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[n]); p.click(p.button('Harnesses')); await p.checked() }
const undo = async () => { p.key('z', { ctrlKey: true }); await p.checked() }
const inspector = (open: boolean) => { if (!!p.root.querySelector('.right') !== open) p.key('i') }
const kabelschau = () => (window as unknown as { kabelschau: { execute: (id: string, args: unknown) => Promise<{ ok: boolean; code?: string; message?: string }> } }).kabelschau

describe('a new harness, with ten problems', () => {
  beforeEach(async () => { await harness(0); p.key('Escape') })

  it('says them in two lines, each with what is missing', () => {
    expect(heads().map(text)).toEqual(['Needed: gauge and colour of W1, W2, W3 and W4 9 problems'])
    expect(entries().map(parts)).toEqual([['warning', 'S1 Length is missing', expect.stringMatching(/^S1 has no length .* Confirm…$/), 'no-length']])
    expect(p.engine.report(fresh).issues.length).toBe(10)
    const tab = p.root.querySelectorAll('.bottom nav button').find(b => text(b).startsWith('Problems'))!
    expect([text(tab), tab.getAttribute('title')], 'the tab counts the lines, and says how many problems are in them').toEqual(['Problems2', expect.stringMatching(/: 10 problems, 2 to settle$/)])
    expect(list().querySelectorAll('h4').map(text), 'both keep it from being made, so there is nothing to tell apart').toEqual([])
  })
  it('opens a line to its problems, what keeps the harness from being made first, and closes it', () => {
    expect(heads()[0].getAttribute('aria-expanded')).toBe('false')
    p.click(heads()[0])
    expect(heads()[0].getAttribute('aria-expanded')).toBe('true')
    const mine = list().querySelectorAll('.cause ul.issues li')
    expect(mine.length).toBe(9)
    expect(parts(mine[0])).toEqual(['warning', 'W1 Gauge, colour or cable type is missing', expect.stringMatching(/^W1, W2, W3 and W4 have no gauge .* Confirm…$/), 'incomplete-wire'])
    expect(parts(mine[1])).toEqual(['warning', 'J1.1 Terminal cannot be chosen without the gauge', expect.stringMatching(/^the connector has several terminals/), 'terminal-needs-gauge'])
    p.click(heads()[0])
    expect(list().querySelectorAll('.cause li').length).toBe(0)
  })
  it('leads from a problem to the field that is missing, with the inspector open', () => {
    inspector(false)
    p.click(go('Length is missing'))
    expect([!!p.root.querySelector('.right'), cursor()]).toEqual([true, 'segment S1 length_mm'])
    p.click(heads()[0])
    p.click(go('J1.3'))
    expect(cursor()).toBe('wire W3 awg')
    p.click(entry('J2.4'))                                                       // anywhere on the line, as before
    expect(cursor()).toBe('wire W4 awg')
    p.click(heads()[0])
  })
  it('can be used with the keys: the lines are buttons, and none of them submits anything', () => {
    const all = [...heads(), ...entries().map(e => e.querySelector('button.go'))]
    expect(all.map(b => [b.nodeName, b.getAttribute('type')])).toEqual(all.map(() => ['BUTTON', 'button']))
  })
  it('stays open while one after the other is given, although the cause has another name then', async () => {
    p.click(heads()[0])
    p.click(go('J1.1'))
    const field = document.activeElement as unknown as FakeElement
    p.act(() => type(field, '26')); p.act(() => fire(field, 'keydown', { key: 'Enter' }))
    await p.until(() => entries().length === 9, 'the two terminals of W1 to be chosen')       // eight of the cause, and S1
    expect(heads().map(h => [text(h), h.getAttribute('aria-expanded')])).toEqual([['Needed: gauge of W2, W3 and W4; colour of W1, W2, W3 and W4 8 problems', 'true']])
    expect(list().querySelectorAll('.cause button.small').map(text).filter(t => t.startsWith('Give')), 'each for all that lack it').toEqual(['Give all 4 one colour…', 'Give all 3 one gauge…'])
    await undo()
    p.click(heads()[0])
  }, 20_000)
})

describe('one value for all', () => {
  beforeEach(async () => { await harness(0) })
  const form = () => list().querySelector('form'), fill = (i: number, value: string) => p.act(() => type(form().querySelectorAll('input')[i], value))

  it('is offered for what each problem of the cause needs, and comes with no value of its own', () => {
    expect(list().querySelectorAll('.cause button.small').map(text)).toEqual(['Give all 4 one gauge…'])        // the pins do not need a colour
    p.click(p.button('Give all 4 one gauge…'))
    expect([form().getAttribute('aria-label'), form().querySelector('input').value, form().querySelector('input').getAttribute('placeholder'), form().querySelector('button').hasAttribute('disabled')])
      .toEqual(['Gauge of 4 wires', '', 'e.g. UL1061 28', true])
    p.click(p.button('Cancel', form()))
    expect([form(), text(document.activeElement as unknown as FakeElement)], 'the keyboard is where it was').toEqual([null, 'Give all 4 one gauge…'])
  })
  it('is given in one step', async () => {
    p.click(p.button('Give all 4 one gauge…')); fill(0, '26')
    p.act(() => fire(form(), 'submit'))
    expect(p.stored().wires.map(w => w.awg)).toEqual([26, 26, 26, 26])
    await p.until(() => heads().length === 0, 'the terminals to be chosen')
    expect(entries().map(e => text(e.querySelector('strong'))).sort()).toEqual(['Gauge, colour or cable type is missing', 'Length is missing'])
    await undo()
    expect(p.stored().wires.map(w => w.awg)).toEqual([undefined, undefined, undefined, undefined])
  }, 20_000)
  it('takes a cross-section too', async () => {
    p.click(p.button('Give all 4 one gauge…'))
    fill(0, '0.14')                                                              // which may be either: said, and nothing is given
    p.act(() => fire(form(), 'submit'))
    expect([text(form().querySelector('[role="alert"]')), p.stored().wires.some(w => w.mm2 != null)]).toEqual(['0.14 may be a cross-section or a diameter. Write 0.14 mm² or OD 0.14 mm.', false])
    fill(0, '0.14 mm²')
    p.act(() => fire(form(), 'submit'))
    expect(p.stored().wires.map(w => [w.awg, w.mm2])).toEqual(Array(4).fill([undefined, 0.14]))
    await undo()
  }, 20_000)
  it('takes a type with it, and what is known of that', async () => {
    p.click(p.button('Give all 4 one gauge…')); fill(0, '3302 28')
    p.act(() => fire(form(), 'submit'))
    expect(p.stored().wires.map(w => [w.type, w.awg, w.od_mm])).toEqual(Array(4).fill(['UL3302', 28, 0.8]))
    await undo()
  }, 20_000)
  it('says so where the wires are of different gauges, for one insulation is seldom right for them all', async () => {
    p.click(p.button('Give all 4 one gauge…'))
    expect(text(form())).not.toMatch(/different/)                                // the control
    p.click(p.button('Cancel', form()))
    await harness(4)
    expect(heads().length).toBe(0)                                               // one problem that is of all four: offered on its line
    p.click(p.button('Give all 4 one insulation diameter…'))
    expect(text(form())).toMatch(/These wires are of different gauges: AWG 26, AWG 24\./)
    fill(0, '0.6')
    p.act(() => fire(form(), 'submit'))
    expect(p.stored().wires.map(w => w.od_mm)).toEqual([0.6, 0.6, 0.6, 0.6])
    await undo()
  }, 20_000)
})

describe('a design with one problem', () => {
  it('has it at once: no line to open, and no heading', async () => {
    await harness(1)
    expect(entries().map(e => text(e.querySelector('strong')))).toEqual(['Length is missing'])
    expect([list().querySelectorAll('.cause, h4').length, list().querySelectorAll('ul').length]).toEqual([0, 1])
    expect(list().querySelectorAll('button').map(text)).toEqual(['S1 Length is missing', 'Confirm…'])
  }, 20_000)
})

describe('a design with what must be given, and what is only to be looked at', () => {
  it('has the two apart, each under its heading, and what must be given first', async () => {
    await harness(4)
    const issues = p.engine.report(bare).issues, must = issues.filter(i => i.blocks), may = issues.filter(i => !i.blocks)
    expect([must.length > 0, may.length > 0]).toEqual([true, true])
    expect(list().querySelectorAll('h4').map(text)).toEqual(['Before it can be made', 'Also to look at'])
    expect(entries().map(e => text(e.querySelector('code.rule')))).toEqual([...must, ...may].map(i => i.code))
  }, 20_000)
})

describe('a finding', () => {
  beforeAll(() => harness(3), 30_000)

  it('of two connectors that contradict each other lights its way, as before', () => {
    p.click(go('over-voltage'))
    expect(text(p.root.querySelector('.focus-note'))).toMatch(/over-voltage on W1, W3/)
    p.key('Escape')
  })
  it('its form gives the keyboard back to its button, and once it is confirmed the tables have it', async () => {
    const waits = () => list().querySelectorAll('button.small').find(b => text(b) === 'Confirm…')!, holder = () => document.activeElement as unknown as FakeElement
    p.click(waits())
    expect(holder().getAttribute('aria-label')).toBe('Who confirms it')
    p.click(p.button('Cancel', list().querySelector('form')))
    expect(holder() === waits()).toBe(true)
    p.click(waits())
    const form = list().querySelector('form'), [by, why] = form.querySelectorAll('input')
    p.act(() => type(by, 'A. Tester')); p.act(() => type(why, 'As built.')); p.act(() => fire(form, 'submit'))
    await p.until(() => list().querySelector('ul[aria-label="Confirmed"]'), 'the confirmation')
    expect(text(holder())).toMatch(/^Problems/)
    p.click(p.button('Withdraw', list().querySelector('ul[aria-label="Confirmed"]')))
    await p.until(() => !list().querySelector('ul[aria-label="Confirmed"]') && waits(), 'the finding again')
  }, 20_000)
  it('is confirmed one at a time, by a person', async () => {
    const waits = list().querySelectorAll('button.small').filter(b => text(b) === 'Confirm…')
    expect(waits.length).toBeGreaterThan(0)
    const was = p.stored().confirmations?.length ?? 0
    p.click(waits[0])
    const form = list().querySelector('form'), [by, why] = form.querySelectorAll('input')
    expect(list().querySelectorAll('form').length).toBe(1)
    p.act(() => type(by, 'A. Tester')); p.act(() => type(why, 'As built.'))
    p.act(() => fire(form, 'submit'))
    await p.until(() => list().querySelector('ul[aria-label="Confirmed"]'), 'the confirmation')
    expect(p.stored().confirmations?.length).toBe(was + 1)
    expect(text(list().querySelector('ul[aria-label="Confirmed"] .says'))).toMatch(/Confirmed by A\. Tester on [0-9-]{10}: As built\. Withdraw$/)
    p.click(p.button('Withdraw', list().querySelector('ul[aria-label="Confirmed"]')))
    expect(p.stored().confirmations?.length ?? 0).toBe(was)
    await p.checked()
  }, 20_000)
})

describe('every field a problem can lead to', () => {
  const ID: Record<string, string> = { wire: 'W1', segment: 'S1', connector: 'J1', cable: 'C1', twist: 'T1', finished_cable: 'FC1', mate: 'J3-J1', splice: 'SP1', loose_end: 'LE1', label: 'L1' }
  const fields = Object.entries(FIELDS).flatMap(([kind, all]) => Object.entries(all).map(([field, said]) => [kind, field, typeof said === 'string'] as const))
  beforeAll(() => harness(2), 30_000)
  /** What only a coax has is given with one. */
  const of = (kind: string, field: string) => (`${kind} ${field}` === 'cable impedance_ohm' ? 'C2' : ID[kind])
  const reveal = (kind: string, field: string, id = of(kind, field)) => kabelschau().execute('view.reveal', { target: { kind, id }, field })

  it.each(fields.filter(f => f[2]))('%s %s is in the inspector, and the cursor goes there', async (kind, field) => {
    expect(ID[kind], 'the design of this test has one').toBeTruthy()
    expect(await reveal(kind, field)).toMatchObject({ ok: true })
    expect(cursor()).toBe(kind === 'wire' && WIRE_IS.includes(field) ? 'wire W1 awg' : sets(kind, of(kind, field), field))      // what a wire is, is one field
  })
  it.each(['type', 'od_mm', 'min_bend_mm', 'ohm_per_m', 'g_per_m', 'shield_ends'])('and with a coax, cable %s', async field => {
    expect(await reveal('cable', field, 'C2')).toMatchObject({ ok: true })
    expect(cursor()).toBe(`cable C2 ${field}`)
  })
  it('a wire that says its size in mm² has the cursor there', async () => {
    expect(await reveal('wire', 'awg', 'W2')).toMatchObject({ ok: true })
    expect(cursor()).toBe('wire W2 awg')
  })
  it.each(fields.filter(f => !f[2] && ID[f[0]]))('%s %s is not, and the command says why', async (kind, field) => {
    expect(await reveal(kind, field)).toMatchObject({ ok: false, code: 'no-field', message: expect.stringMatching(/\.$/) })
  })
  it('the control: a mark that is nowhere moves no cursor', async () => {
    await reveal('wire', 'awg')
    expect(p.root.querySelectorAll('[data-sets]').some(e => e.getAttribute('data-sets') === 'wire W1 between')).toBe(false)
  })
})

it('the list has no message of the engine that it changes', () => {
  // the list is text for a person; programs and saved confirmations go by the code, the message and the fingerprint
  expect(readFileSync(new URL('../../src/dock/Issues.tsx', import.meta.url), 'utf-8')).not.toMatch(/\.message\.(replace|slice|split)/)
})

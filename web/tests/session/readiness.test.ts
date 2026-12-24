// Before a package is made its dialog says what the design still lacks, in three lines, and each leads to its place: the
// problem, the net, the review. With the mouse and with keys alone.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { causesOf } from '../../src/causes'
import type { Readiness } from '../../src/model/report'
import { load } from '../../src/yamlRead'
import { type FakeElement, fire, type } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, fixture, openEditor } from './page'

const read = (path: string) => normalize(load(fixture(path)) as Partial<Doc>)
const demo = read('examples/picolock-demo/harness.yaml'), nets = read('tests/fixtures/editor/erc-through.yaml'), move = read('examples/move-iiia/harness.yaml')
/** Nothing in it yet; and one of each row whose place is not the parts list. */
const empty = normalize({ kabelschau: 5, name: 'Empty' } as Partial<Doc>)
const places = normalize({
  kabelschau: 5, name: 'Places', styles: [{ id: 'c', model: 'Ready cable', pincount: 2, prebuilt: true }],
  connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [600, 0] }, { id: 'J3', style: 'c', pos: [0, 400] }, { id: 'J4', style: 'c', pos: [600, 400] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }, { id: 'S2', between: ['J3', 'J4'], length_mm: 50 }] }, splices: [],
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 26, color: 'RD', part: 'R-26' }, { id: 'W2', from: 'J3.1', to: 'J4.1' }],
} as unknown as Partial<Doc>)

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => { p = await openEditor([demo, nets, move, empty, places]); h = hands(p); await p.checked() }, 90_000)
const text = (e: FakeElement | null | undefined) => e?.textContent.replace(/\s+/g, ' ').trim() ?? ''
const has = (sel: string) => !!p.root.querySelector(sel)
const harness = async (n: number) => { p.click(p.button('Harnesses')); p.click(p.root.querySelectorAll('.hl-pick')[n]); p.click(p.button('Harnesses')); await p.checked() }
/** After an edit: the check has begun, and has come back. */
const again = async () => { await p.until(() => /^Checking/.test(text(p.root.querySelector('.engine'))), 'the check to begin'); await p.checked() }
const NAME = 'Manufacturing package', box = () => dialogIn(p, NAME)!
const ask = () => { p.menu('Export', NAME); return box() }
const lines = () => (box().querySelector('.ready').childNodes as FakeElement[]).filter(e => e.nodeName === 'LI')
const said = () => lines().map(l => [text(l.querySelector('strong')), text(l.querySelector('.state'))])
const line = (name: string) => lines().find(l => text(l.querySelector('strong')) === name)!
const unfold = (name: string) => { p.click(line(name).querySelector('button')); return line(name) }
/** What unfolds under a line, each a way to something. */
const entries = (name: string) => line(name).querySelector('.more ul').querySelectorAll('button')
const form = () => p.root.querySelector('.bottom-body form.confirm')
const ready = (): Readiness => p.engine.report(p.stored()).readiness!
beforeEach(() => { for (let i = 0; i < 4; i++) p.key('Escape'); p.act(() => h.holder().blur()) })

describe('the three lines', () => {
  it('say of the demo that it may be made, that no net was judged, and nothing of part numbers', async () => {
    await harness(0); ask()
    expect(said()).toEqual([['May be made', 'Yes'], ['Nets', 'Not judged'], ['Review', 'Not reviewed']])
    expect(box().querySelector('[role="alert"]'), 'it is no draft').toBeNull()
    expect(p.button('Make the package', box())).toBeTruthy()
    expect([ready().to_order.lacking.length, ready().to_order.rows], 'a program can still ask for them').toEqual([11, 18])
  }, 20_000)
  it('say of one that may not be made how much is in the way, and it stays a draft', async () => {
    await harness(2); ask()
    expect(said()).toEqual([['May be made', 'No, 9 problems in the way'], ['Nets', 'Not judged'], ['Review', 'Not reviewed']])
    expect(text(box().querySelector('[role="alert"]'))).toMatch(/^The design is not ready to be made \(.*NOT FOR MANUFACTURE\.$/)
    expect(p.button('Make a draft', box())).toBeTruthy()
  }, 20_000)
  it('say how many nets could not be judged, and of how many', async () => {
    await harness(1); ask()
    expect(said()[1]).toEqual(['Nets', `2 of ${ready().nets.total} could not be judged`])
  }, 20_000)
  it('say of a design with nothing in it that there is nothing', async () => {
    await harness(3); ask()
    expect(said()).toEqual([['May be made', 'Yes'], ['Nets', 'None yet'], ['Review', 'Not reviewed']])
  }, 20_000)
  it('are folded at first, and count the problems as the tab does: by what is to be settled', async () => {
    await harness(2); ask()
    expect(lines().map(l => l.querySelectorAll('li').length)).toEqual([0, 0, 0])
    const causes = causesOf(p.engine.report(p.stored()).issues).filter(c => c.blocks)
    expect(said()[0][1]).toBe(`No, ${causes.length} problem${causes.length === 1 ? '' : 's'} in the way`)
    const made = unfold('May be made')
    expect(made.querySelector('button').getAttribute('aria-expanded')).toBe('true')
    expect(made.querySelector('.more ul').querySelectorAll('li').length).toBe(Math.min(8, causes.length))
  }, 20_000)
})

/** With the mouse; and with Tab and Enter from where the dialog leaves the keyboard. */
const WAYS: [string, (name: string, nth?: number) => void][] = [
  ['the mouse', (name, nth = 0) => { p.click(entries(name)[nth]) }],
  ['keys alone', (name, nth = 0) => { const to = entries(name)[nth]; h.tabTo(e => e === to); h.press('Enter') }],
]
describe.each(WAYS)('with %s', (how, take) => {
  const open = (name: string) => {
    ask()
    if (how === 'the mouse') return void unfold(name)
    h.tabTo(e => e === line(name).querySelector('button')); h.press('Enter')
    expect(line(name).querySelector('button').getAttribute('aria-expanded')).toBe('true')
  }

  it('a problem in the way leads to it, with the list of problems open', async () => {
    await harness(2); open('May be made')
    const first = p.engine.report(move).issues.find(i => i.blocks)!
    take('May be made')
    expect([has('[role="dialog"]'), text(p.root.querySelector('.bottom nav button.on'))]).toEqual([false, expect.stringMatching(/^Problems/)])
    expect(text(p.root.querySelector('.bottom-body')), 'it is in the list').toContain(first.message.slice(0, 40))
    expect(has('.right') || has('.focus-note'), 'and it is shown').toBe(true)
  }, 20_000)
  it('a net that could not be judged is lit in the harness, with the way to the System view', async () => {
    await harness(1); open('Nets')
    const net = ready().nets.undecided[0]
    expect(text(entries('Nets')[0])).toBe(net)
    take('Nets')
    expect([has('[role="dialog"]'), text(p.root.querySelector('.focus-note span'))]).toEqual([false, expect.stringMatching(new RegExp(`^${net}:`))])
    p.click(p.button('System', p.root.querySelector('.focus-note')))
    expect(has('.system-view')).toBe(true)
    p.click(p.button('Harness', p.root))
  }, 20_000)
  it('the review leads to the review, and back to where the dialog was opened from', async () => {
    await harness(0)
    const from = p.button('Export', p.root.querySelector('header.top'))
    p.act(() => from.focus()); ask()
    const to = line('Review').querySelector('button')
    if (how === 'the mouse') p.click(to); else { h.tabTo(e => e === to); h.press('Enter') }
    expect([!!box(), !!dialogIn(p, 'Review and release')]).toEqual([false, true])
    h.press('Escape')
    expect([has('[role="dialog"]'), h.holder() === from]).toEqual([false, true])
  }, 20_000)
})

describe('view.dock with a row', () => {
  const dock = (args: object) => (window as unknown as { kabelschau: { execute: (id: string, args: unknown) => Promise<unknown> } }).kabelschau.execute('view.dock', args)
  const bom = () => p.engine.report(p.stored()).bom
  it('opens the form of that row, and once more puts the cursor back in it', async () => {
    await harness(0)
    const row = bom().find(r => r.missing.includes('part'))!
    expect(await dock({ row: row.find })).toMatchObject({ ok: true, value: { table: 'parts-list' } })
    expect([form()?.getAttribute('aria-label'), h.at()]).toEqual([`Part number of ${row.item}`, 'Part number'])
    p.act(() => h.holder().blur())
    expect(await dock({ table: 'parts-list', row: row.find })).toMatchObject({ ok: true })
    expect(h.at()).toBe('Part number')
    p.click(p.button('Cancel', form()!))
    expect(form()).toBeNull()
  }, 20_000)
  it('is refused, and says why, where a number is not to be given there', async () => {
    await harness(0)
    const has = bom().find(r => r.part)!
    expect(await dock({ row: 99 })).toMatchObject({ ok: false, code: 'not-now', message: 'The bill of materials has no row 99.' })
    expect(await dock({ row: has.find })).toMatchObject({ ok: false, code: 'not-now', message: expect.stringContaining(`has the part number ${has.part}`) })
    await harness(4)
    const plain = bom().find(r => r.item === '2-pin connector')!
    expect(await dock({ row: plain.find })).toMatchObject({ ok: false, code: 'not-now', message: expect.stringContaining('is not given in the list') })
    expect(form()).toBeNull()
  }, 20_000)
})

it('the review says who reviewed it, and that it no longer holds once something is changed', async () => {
  await harness(0)
  ask(); p.click(line('Review').querySelector('button'))
  const at = dialogIn(p, 'Review and release')!, fields = at.querySelectorAll('form.rl-form input')
  expect(fields.length, 'the demo has a revision to be reviewed as').toBe(2)
  p.act(() => type(fields[0], 'A. Tester')); p.act(() => type(fields[1], 'As drawn.')); p.act(() => fire(at.querySelector('form.rl-form'), 'submit'))
  await p.until(() => /Reviewed by A\. Tester/.test(text(dialogIn(p, 'Review and release'))), 'the review')
  p.key('Escape'); ask()
  expect(said()[2]).toEqual(['Review', 'Reviewed by A. Tester'])
  p.key('Escape'); await (window as unknown as { kabelschau: { execute: (id: string, args: unknown) => Promise<unknown> } }).kabelschau.execute('segment.set', { id: 'S1', length_mm: 130 }); await again()
  ask()
  expect(said()[2]).toEqual(['Review', 'The review no longer holds: the design was changed'])
}, 20_000)

// The menus and what they open show what is asked for most. The rest is in groups that open where they stand, and
// explanations are asked for. This holds the numbers (docs/development-plan.md, "A simpler interface").
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { demoDoc } from '../../src/demo'
import { FakeElement, fire } from '../dom'
import { dialogIn } from './everyDialog'
import { hands } from './hands'
import { type Page, openEditor } from './page'

let p: Page, h: ReturnType<typeof hands>
const files: string[] = []
/** A design without a length, and with a wire on a pin that is not there. */
const wrong = () => normalize({ kabelschau: 4, name: 'Wrong', connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [600, 0] }],
  topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'] }] }, wires: [{ id: 'W1', from: 'J1.9', to: 'J2.1' }] } as unknown as Partial<Doc>)
beforeAll(async () => {
  p = await openEditor([demoDoc(), wrong()], { flags: { 'kabelschau.parts': '0' }, size: [1440, 900] })
  h = hands(p)
  vi.spyOn(URL, 'createObjectURL').mockImplementation(() => 'blob:1')
  const click = FakeElement.prototype.click
  FakeElement.prototype.click = function (this: FakeElement & { download?: string }) { if (this.download) files.push(this.download); else click.call(this) }
  await p.checked()
}, 60_000)
const $ = (sel: string) => p.root.querySelector(sel) as FakeElement | null, $$ = (sel: string) => p.root.querySelectorAll(sel) as FakeElement[]
const call = async (id: string, args: object = {}) => { const r = await (window as any).kabelschau.execute(id, args); p.act(() => {}); return r }
const words = (all: FakeElement[]) => all.map(e => e.textContent).join(' ').split(/\s+/).filter(Boolean).length
beforeEach(() => { files.length = 0; for (let i = 0; i < 3; i++) p.key('Escape') })

describe('a menu', () => {
  const lines = () => $$('header.top .popup [role="menuitem"]'), names = () => lines().map(e => e.querySelector('span').textContent)
  const open = (menu: string) => { p.act(() => p.button(menu, $('header.top')!).focus()); h.press('Enter') }
  const EXPORT = ['Manufacturing package (ZIP)…', 'Drawing…', 'Formboard…', 'Single files'], FILE = ['New harness', 'Open…', 'Harnesses from a list…', 'Save as YAML', 'Save all 2 harnesses (ZIP)', 'Review and release…', 'More']
  const SINGLE = ['Manufacturing drawing (SVG)', 'Print, or save as PDF…', 'Cut list (CSV)', 'Bill of materials (CSV)', 'Wire ends: terminals and strip lengths (CSV)', 'Labels to print (CSV)', 'Continuity test table (CSV)']
  afterEach(() => { p.key('Escape') })

  it.each([['Export', EXPORT], ['File', FILE]])('%s has few lines, and a group with the rest', (menu, has) => {
    open(menu)
    expect(names()).toEqual(has)
  })
  it('opens a group where it stands by a click, closes it by another, and has it closed the next time', () => {
    open('Export')
    p.click(lines()[3])
    expect([names(), lines()[3].getAttribute('aria-expanded'), $('header.top .popup [role="group"]')!.getAttribute('aria-label')]).toEqual([[...EXPORT, ...SINGLE], 'true', 'Single files'])
    p.click(lines()[3])
    expect([names(), lines()[3].getAttribute('aria-expanded')]).toEqual([EXPORT, 'false'])
    p.click(lines()[3]); h.press('Escape')
    open('Export')
    expect(names()).toEqual(EXPORT)
  })
  it('is gone through by keys with a group in it: Enter or the right arrow opens it, the left one closes it, Escape closes the menu', () => {
    open('Export')
    h.press('ArrowUp'); h.press('Enter')
    expect([names().length, h.holder() === lines()[3]]).toEqual([11, true])
    h.press('ArrowDown'); h.press('ArrowDown')
    expect(h.at()).toBe('Print, or save as PDF…')
    h.press('ArrowLeft')
    expect([names().length, h.holder() === lines()[3]]).toEqual([4, true])
    h.press('ArrowRight'); expect([names().length, h.at()]).toEqual([11, 'Single files'])
    h.press('ArrowRight'); expect(h.at()).toBe('Manufacturing drawing (SVG)')
    h.press('End'); expect(h.at()).toBe('Continuity test table (CSV)')
    h.press('ArrowDown'); expect(h.at()).toBe(EXPORT[0])
    h.press('ArrowRight'); h.press('ArrowLeft'); expect(h.at()).toBe(EXPORT[0])                 // on a line of no group they do nothing
    h.press('End'); h.press('Escape')
    expect([$('.popup'), h.holder() === p.button('Export')]).toEqual([null, true])
  })
  it('does what a line of a group says, and gives the keyboard back', () => {
    open('Export'); h.press('End'); h.press('ArrowRight')
    for (let i = 0; i < 3; i++) h.press('ArrowDown')
    h.press('Enter')
    expect([files, $('.popup'), h.holder() === p.button('Export')]).toEqual([['Pico_Lock_demo-cutlist.csv'], null, true])
  })
})

describe('the paper', () => {
  const box = (name: string) => dialogIn(p, name)!, papers = (name: string) => box(name).querySelectorAll('select').map(s => s.options.find(o => (o as unknown as { selected?: boolean }).selected)?.textContent)
  const choose = (name: string, nth: number, paper: string) => p.act(() => { const s = box(name).querySelectorAll('select')[nth] as any; s.value = paper; fire(s, 'change') })
  const kept = () => ['drawing', 'formboard'].map(of => localStorage.getItem(`kabelschau.paper.${of}`))

  it('is asked for in one small dialog, where Enter makes it on the usual one', async () => {
    p.menu('Export', 'Formboard…')
    expect([papers('Formboard'), h.at(), box('Formboard').querySelectorAll('button, select').length, box('Formboard').querySelector('.muted.help-text')]).toEqual([['A4'], 'Save (ZIP)', 4, null])
    h.press('Enter')
    expect([files, $('[role="dialog"]'), $('.toast')!.textContent]).toEqual([['Pico_Lock_demo-formboard-A4.zip'], null, expect.stringContaining('Print at 100 %')])
    p.menu('Export', 'Drawing…')
    expect(papers('Drawing')).toEqual(['A3'])
    h.press('Enter')
    await p.until(() => files.length > 1, 'the drawing')
    expect(files[1]).toMatch(/^Pico_Lock_demo-.*A3.*\.zip$/)
  }, 60_000)
  it('is kept once chosen, each for itself, and the package asks with the same', () => {
    p.menu('Export', 'Drawing…'); choose('Drawing', 0, 'A4'); p.key('Escape')
    expect(kept()).toEqual(['A4', null])
    p.menu('Export', 'Drawing…'); expect(papers('Drawing')).toEqual(['A4']); p.key('Escape')
    p.menu('Export', 'Manufacturing package'); expect(papers('Manufacturing package')).toEqual(['A4', 'A4'])
    choose('Manufacturing package', 0, 'A3'); choose('Manufacturing package', 1, 'A3'); p.key('Escape')
    p.menu('Export', 'Formboard…'); expect([papers('Formboard'), kept()]).toEqual([['A3'], ['A3', 'A3']])
  })
  it('is not asked for where there is nothing to make, and what is only a draft says so before it is made', async () => {
    await call('project.select', { id: 'h2' }); await p.checked()
    p.menu('Export', 'Formboard…')
    expect([$('[role="dialog"]'), $('.toast')!.textContent]).toEqual([null, 'A formboard needs at least one segment with a length.'])
    p.menu('Export', 'Drawing…')
    expect(box('Drawing').querySelector('[role="alert"]').textContent).toMatch(/^The design is not ready to be made \(.+\)\. Every sheet will say NOT FOR MANUFACTURE\.$/)
    expect(h.at()).toBe('Save a draft (ZIP)')
    p.key('Escape')
    await call('project.select', { id: 'h1' }); await p.checked()
  })
})

describe('a dialog', () => {
  /** The words that explain, in sight as it opens; and those its ? opens. */
  const explains = (name: string) => {
    const box = dialogIn(p, name)!, said = words(box.querySelectorAll('.assembly-scroll > p, footer .muted'))
    p.click(box.querySelector('header .help'))
    const asked = words(box.querySelectorAll('header .help-text'))
    p.click(box.querySelector('header .help'))
    return [said, asked > 15, box.querySelector('.help-text')]
  }
  it('explains when it is asked to: the package', () => {
    p.menu('Export', 'Manufacturing package')
    expect(explains('Manufacturing package')).toEqual([0, true, null])
    expect(dialogIn(p, 'Manufacturing package')!.querySelectorAll('.still-lacks .ready li .go')).toHaveLength(3)
  })
  it('explains when it is asked to: review and release, which says what is lost with the browser once there is something to lose', () => {
    p.menu('File', 'Review and release')
    expect(explains('Review and release')).toEqual([expect.any(Number), true, null])
    expect(words($$('.rl-states li'))).toBe(4)
    expect(words($$('.releases .muted'))).toBeLessThanOrEqual(5)
  })
})

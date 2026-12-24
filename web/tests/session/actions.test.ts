// Every button of the bars and every line of the menus gives a command of the catalogue, or is listed here with the
// command that does it for a program and the reason why the page does it itself. So a new button without one fails.
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { TABLE } from '../../src/commands/table'
import type { Table } from '../../src/commands/types'
import { type FakeElement, fire } from '../dom'
import { openEverything } from './everyDialog'
import type { Page } from './page'

/** What was called, once it is only noted, and answered with a refusal, so that the page stays as it is. */
let noted: string[] | null = null
vi.mock('../../src/commands/run', async original => {
  const real = await original<typeof import('../../src/commands/run')>()
  return { ...real, byPerson: (table: Table) => {
    const call = real.byPerson(table)
    return (...a: Parameters<typeof call>) => (noted ? (noted.push(a[1]), { ok: false, code: 'noted', message: '' }) : call(...a))
  } }
})

const SAVED = 'the browser saves or prints what is made; the command answers it', PAPER = 'the page asks for the paper first; the command takes it', ONE = 'about the one thing the menu is of, also among several that are selected'
/** By the button, without how many there are of something. */
const PAGE: Record<string, [command: string, why: string]> = {
  'Open…': ['project.open', 'only a person can choose a file; the command takes what is in one'],
  'Save as YAML': ['file.write-yaml', SAVED], 'Saved locally': ['file.write-yaml', SAVED], 'Save all # harnesses (ZIP)': ['file.write-all', SAVED], 'Save a WireViz copy…': ['file.write-wireviz', SAVED],
  'Drawing…': ['file.write-drawing', PAPER], 'Manufacturing drawing (SVG)': ['file.write-drawing', SAVED], 'Print, or save as PDF…': ['file.write-drawing', SAVED],
  'Formboard…': ['file.write-formboard', PAPER], 'Cut list (CSV)': ['file.write-table', SAVED], 'Bill of materials (CSV)': ['file.write-table', SAVED],
  'Wire ends: terminals and strip lengths (CSV)': ['file.write-table', SAVED], 'Labels to print (CSV)': ['file.write-table', SAVED], 'Continuity test table (CSV)': ['file.write-table', SAVED],
  'Fit connected group': ['view.fit', ONE], 'Set length…': ['segment.set', 'opens the field on the canvas that a person types it in; the command takes the length'], 'Name the signal…': ['view.reveal', ONE],
  'Clear': ['view.back', 'only what is lit; the command closes what is on top'],
}
const nameOf = (e: FakeElement) => (e.getAttribute('aria-label') ?? (e.querySelector('span') ?? e).textContent).trim().replace(/\d+/g, '#')

let p: Page
const seen = new Set<string>(), without: string[] = []
/** Presses a button, and notes what it calls. */
const press = (e: FakeElement) => {
  const name = nameOf(e)
  seen.add(name)
  if (Object.hasOwn(PAGE, name)) return
  noted = []
  try { p.click(e) } finally {
    if (!noted.length || noted.some(id => !Object.hasOwn(TABLE, id))) without.push(`${name}: ${noted.join() || 'nothing'}`)
    noted = null
  }
}
const within = (at: string, what = 'button') => p.root.querySelectorAll(at).flatMap(e => e.querySelectorAll(what)) as FakeElement[]
/** Every line of a menu, and of the groups in it, each after it was opened anew. A heading only opens its group. */
const lines = (open: () => void, at: string) => {
  const headings = () => within(at, '[aria-expanded]'), all = (): FakeElement[] => { if (!within(at).length) open(); return within(at) }
  all()
  const groups = headings().map(nameOf)
  let n = 0
  const go = (heading?: string) => {
    /** the lines of that group, or those of none, with it open */
    const now = () => {
      all()
      const h = headings().find(e => nameOf(e) === heading)
      if (h?.getAttribute('aria-expanded') === 'false') p.click(h)
      return heading ? within(at + ' [role="group"]') : all().filter(e => !headings().includes(e) && !e.closest('[role="group"]'))
    }
    const many = now().length
    for (let i = 0; i < many; i++) { press(now()[i]); p.act(() => { fire(document.body, 'pointerdown') }) }
    n += many
  }
  go()
  for (const heading of groups) go(heading)
  return n
}

beforeAll(async () => {
  p = await openEverything()
  await p.checked()
  // so that a step can be taken back, and one made again; something is copied, selected and lit
  const call = (id: string, args: object = {}) => (window as any).kabelschau.execute(id, args)
  await call('splice.add', { at: 'J8' }); await call('node.add', { at: { x: 900, y: 900 } }); await call('node.add', { at: { x: 1000, y: 900 } }); await call('project.undo')
  await call('view.select', { all: true }); p.key('c', { ctrlKey: true })
  await call('view.reveal', { target: { wires: ['W1'] } }); await call('view.select', { ids: ['J8'] })
  await p.checked()
  await p.until(() => p.button('Saved locally'))
}, 90_000)

describe('the buttons and menus', () => {
  it('of the bars give a command, or say here why not', () => {
    for (const at of ['header.top', 'nav.rail', '.status', '.focus-note']) {
      const all = within(at).filter(e => e.getAttribute('aria-haspopup') !== 'menu')
      expect([at, all.length > 1, all.filter(e => e.hasAttribute('disabled')).map(nameOf)]).toEqual([at, true, []])
      for (let i = 0; i < all.length; i++) press(within(at).filter(e => e.getAttribute('aria-haspopup') !== 'menu')[i])
    }
    for (const menu of ['File', 'Export']) expect(lines(() => p.click(p.button(menu, p.root.querySelector('header.top'))), 'header.top .popup')).toBeGreaterThan(9)
    expect(without.splice(0)).toEqual([])
  })
  it('of the canvas do too, on each kind of thing, on several and on none', async () => {
    const on: Record<string, string> = { connector: 'g.conn', node: 'g.node', run: 'g.seg', wire: 'g.wire', pin: '[data-pin]', splice: '[data-splice]', 'the empty canvas': 'svg.canvas' }
    const menu = (sel: string) => lines(() => p.act(() => { fire(p.root.querySelector(sel), 'contextmenu') }), '.popup.context')
    for (const [what, sel] of Object.entries(on)) expect([what, menu(sel) > 1]).toEqual([what, true])
    await (window as any).kabelschau.execute('view.select', { all: true })
    expect(menu('g.conn')).toBeGreaterThan(6)
    expect(without.splice(0)).toEqual([])
  }, 30_000)                                                                        // it presses every line of eight menus
  it('that are listed here are all there, and name a command', () => {
    expect(Object.keys(PAGE).filter(x => !seen.has(x))).toEqual([])
    expect(Object.values(PAGE).filter(([id, why]) => !Object.hasOwn(TABLE, id) || !why)).toEqual([])
  })
  it('would be found without one', () => {
    const button = document.createElement('button') as unknown as FakeElement
    button.textContent = 'Turn the harness inside out'
    p.root.querySelector('nav.rail').appendChild(button)
    press(button)
    expect(without.splice(0)).toEqual(['Turn the harness inside out: nothing'])
  })
})

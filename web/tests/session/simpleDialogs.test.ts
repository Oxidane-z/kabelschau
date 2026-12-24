// The dialogs about boards and imports show what a person has to decide and what may go wrong. What explains them is
// behind a ?, and what stays as it is is one line. This holds the numbers (docs/development-plan.md, "A simpler interface").
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type FakeElement, fire } from '../dom'
import { dialogIn, dialogsOf, openEverything } from './everyDialog'
import { type Page, fixture } from './page'

let p: Page
beforeAll(async () => { p = await openEverything(); await p.checked() }, 90_000)
beforeEach(() => { for (let i = 0; i < 5; i++) p.key('Escape'); expect(p.root.querySelector('[role="dialog"]')).toBeNull() })
/** The words that stand there to be read: not those of a list, a button or a table. */
const prose = (e: FakeElement): string => (['OPTION', 'OPTGROUP', 'BUTTON', 'TABLE'].includes(e.nodeName) ? '' : [...e.childNodes].map(c => (c.nodeType === 3 ? c.textContent : prose(c as FakeElement))).join(' '))
const words = (e: FakeElement) => prose(e).split(/\s+/).filter(Boolean).length
const labelled = (name: string, within: FakeElement) => within.findAll(e => e.getAttribute('aria-label') === name)[0]
const fold = (says: string, within: FakeElement) => within.querySelectorAll('button.fold').find(b => b.textContent === says)
const open = async (name: string, ready: (d: FakeElement) => unknown = () => true) => { await dialogsOf(p)[name](); await p.until(() => dialogIn(p, name) && ready(dialogIn(p, name)!), name); return dialogIn(p, name)! }

describe('as it opens', () => {
  // [the most words in sight, what they were before, what it explains when it is asked]
  it.each([
    ['Soldered wire ends', 12, 61, 'becomes a branch node', undefined],
    ['Files to open', 10, 19, 'Nothing is opened or changed yet', undefined],
    ['Update from boards', 95, 101, 'No wire is removed', (d: FakeElement) => d.textContent.includes('Sensor board')],
    ['Add a board', 120, 197, 'one step you can undo', (d: FakeElement) => fold('4 wires by the same net name', d)],
    ['Import a pin table', 12, 57, 'An empty cell changes nothing', undefined],
    ['Harnesses from a list', 28, 63, 'one step, which you can undo', undefined],
    ['WireViz copy', 38, 51, 'The design itself stays as it is', undefined],
  ] as const)('%s has at most %d words to be read, of %d before, and explains itself behind a ?', async (name, most, _, says, ready) => {
    const d = await open(name, ready)
    expect(words(d)).toBeLessThanOrEqual(most)
    expect(d.textContent).not.toContain(says)
    p.click(d.querySelector('header').querySelector('button.help'))
    expect(d.querySelector('.help-text').textContent).toContain(says)
  })
})

describe('what stays as it is', () => {
  it('a connector with no difference is a line, which opens what was compared', async () => {
    const d = await open('Update from boards', x => fold('1 connector with no change', x))
    expect(d.textContent).not.toContain('harness connector')
    p.click(fold('1 connector with no change', d))
    expect(d.textContent).toContain('J1')
    expect(d.textContent).toContain('no change')
    expect(d.textContent).toContain('Nothing has been changed.')
  })
  it('rows of a pin table that change nothing are a line, and those that do are in sight', async () => {
    const d = await open('Import a pin table')
    const id = p.stored().connectors[0].id, w = p.stored().wires.find(x => x.from.startsWith(`${id}.`))!, pin = w.from.split('.')[1]
    p.act(() => { const e = labelled('Pin table file', d); Object.assign(e, { files: [new File([`Pin;Signal\n${pin};${w.signal}\n`], 'pins.csv')] }); fire(e, 'change') })
    await p.until(() => labelled('Pins of', d))
    p.act(() => { const e = labelled('Pins of', d); e.value = id; fire(e, 'change') })
    await p.until(() => fold('1 row that changes nothing', d), 'the row')
    expect(labelled('Rows taken', d)).toBeUndefined()
    p.click(fold('1 row that changes nothing', d))
    expect(labelled('Rows that change nothing', d).querySelectorAll('tbody tr')).toHaveLength(1)
  })
})

describe('what a person has to know', () => {
  it('stays in sight: each difference, what it does to the wires, and what a review will still ask', async () => {
    p.choose({ name: 'fc-rev-c.kicad_pcb', data: fixture('tests/fixtures/kicad/fc-rev-c.kicad_pcb') })
    await p.until(() => p.button('Update from boards')); p.click(p.button('Update from boards'))
    await p.until(() => dialogIn(p, 'Update from boards')?.querySelector('.bu-changes'))
    const d = dialogIn(p, 'Update from boards')!
    for (const says of ['Check that it is the board to compare.', 'J1 is now J7', 'Fix the wiring: this cannot be confirmed.', 'Keep all']) expect(d.textContent).toContain(says)
    expect(fold('2 continuity tests on them', d)).toBeTruthy()
    expect(d.querySelectorAll('.bu-changes select').at(-1)!.value).not.toBe('accept')      // what a wire meets is not taken beforehand
  })
  it('nothing is ticked beforehand among the soldered ends', async () => {
    const d = await open('Soldered wire ends', x => x.querySelectorAll('label').length)
    expect(d.querySelectorAll('input').map(x => x.checked)).toEqual([false, false])
    expect(p.button('Make soldered wire ends', d).hasAttribute('disabled')).toBe(true)
  })
})

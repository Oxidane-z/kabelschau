// The dialogs that change the design: what each asks for goes in as one step by a command, what is refused is said
// in the dialog, and one that was closed before the answer came changes nothing.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { Doc } from '../../src/doc'
import { fire, type } from '../dom'
import { dialogIn, openEverything } from './everyDialog'
import { type Page, fixture } from './page'

let p: Page, first: Doc
beforeAll(async () => { p = await openEverything(); await p.checked(); first = p.stored() }, 90_000)
const undo = () => p.button('Undo'), can = () => !undo().hasAttribute('disabled')
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const board = async (file: string, then: string) => {
  p.choose({ name: file, data: fixture(`tests/fixtures/kicad/${file}`) })
  await p.until(() => dialogIn(p, 'Files to open'))
  p.click(p.button(then))
}
const labelled = (name: string, within = p.root) => within.findAll(e => e.getAttribute('aria-label') === name)[0]
const choose = (name: string, value: string) => p.act(() => { const e = labelled(name); e.value = value; fire(e, 'change') })
/** Undone once, nothing is left to undo, and the design is as it was. */
const oneStep = () => {
  const after = p.stored()
  p.click(undo())
  expect(can()).toBe(false)
  const { last: _, ...now } = p.stored(), { last: __, ...was } = first
  expect(now).toEqual(was)
  return after
}
const Soldered = () => dialogIn(p, 'Soldered wire ends')
const tick = async (id: string) => {
  p.menu('File', 'Soldered wire ends')
  await p.until(() => Soldered()?.querySelectorAll('label').length)
  const box = Soldered()!.querySelectorAll('label').find(l => l.textContent.trim() === id)!.querySelector('input')
  p.act(() => { box.checked = true; fire(box, 'click') })
}
const Table = () => dialogIn(p, 'Import a pin table'), PINS = 'Pin;Signal;Colour;To\n1;VBAT;red;J9.1\n7;X;;J9.1\n'
const table = async () => {
  p.menu('File', 'Import a pin table')
  p.act(() => { const e = labelled('Pin table file', Table()!); Object.assign(e, { files: [new File([PINS], 'pins.csv')] }); fire(e, 'change') })
  await p.until(() => labelled('Pins of', Table()!))
  choose('Pins of', 'J8')
  await p.until(() => labelled('Rows taken', Table()!))
}
beforeEach(() => { while (p.root.querySelector('[role="dialog"]')) p.key('Escape'); while (can()) p.click(undo()) })

describe('soldered wire ends', () => {
  it('are not made if the dialog is closed before the answer is there', async () => {
    await tick('J8')
    p.click(p.button('Make 1 soldered wire end')); p.key('Escape')
    expect(Soldered()).toBeUndefined()
    await tick('J9')                                                              // the engine has answered since
    expect(can()).toBe(false)
    expect(toast()).not.toContain('soldered')
  })
  it('are made in one step, and what was done is said', async () => {
    await tick('J8')
    p.click(p.button('Make 1 soldered wire end'))
    await p.until(() => !Soldered())
    expect(toast()).toBe('J8 is a soldered wire end now, and no longer in the bill of materials.')
    const d = oneStep()
    expect([d.connectors.some(c => c.id === 'J8'), d.loose_ends]).toEqual([false, [{ id: 'J8-1', at: 'J8', finish: 'soldered', goes_to: 'J8' }]])
  })
})

describe('a pin table', () => {
  it('is imported in one step, and what was left out is said', async () => {
    await table()
    p.click(p.button('Import', Table()))
    await p.until(() => !Table())
    expect(toast()).toBe('Imported pins.csv: 0 new wires, 1 changed. 1 row not taken.')
    expect(oneStep().wires.find(w => w.id === 'W8')).toMatchObject({ from: 'J8.1', to: 'J9.1', signal: 'VBAT' })
  })
})

describe('boards', () => {
  const Update = () => dialogIn(p, 'Update from boards'), Add = () => dialogIn(p, 'Add a board')
  it('that were revised: what is taken goes in as one step, by the comparison that was shown', async () => {
    await board('fc-rev-c.kicad_pcb', 'Update from boards')
    await p.until(() => p.button('Apply', Update()))
    p.click(p.button('Take all from the boards'))
    p.click(p.button('Apply', Update()))
    await p.until(() => !Update())
    expect(toast()).toMatch(/^Updated from the boards: \d changes? taken\.$/)
    expect(oneStep().devices!.flatMap(d => d.interfaces!.map(i => i.ref))).toContain('J7')
  })
  it('that are added: one step, and the new connector is selected', async () => {
    await board('sensor.kicad_pcb', 'Add to this harness')
    await p.until(() => labelled('Id of the new board', Add()))
    p.act(() => type(labelled('Id of the new board'), 'b2'))
    p.act(() => type(labelled('Length in mm'), '180'))
    await p.until(() => !p.button('Add board').hasAttribute('disabled'))
    p.click(p.button('Add board'))
    await p.until(() => !Add())
    expect(toast()).toMatch(/^Added b2-J1 on b2, \d wires\./)
    expect(p.root.querySelector('.inspector h3').textContent).toContain('b2-J1')
    const d = oneStep()
    expect([d.connectors.length, d.topology.segments.at(-1)]).toMatchObject([first.connectors.length + 1, { length_mm: 180 }])
  })
  it('that are refused: said in the dialog, which stays', async () => {
    await board('sensor.kicad_pcb', 'Add to this harness')
    await p.until(() => labelled('Id of the new board', Add()) && !p.button('Add board').hasAttribute('disabled'))
    p.act(() => type(labelled('Id of the new board'), 'fc'))                          // which is another board of the harness
    p.click(p.button('Add board'))
    await p.until(() => Add()!.querySelectorAll('[role="alert"]').length)
    expect([can(), p.button('Add board').hasAttribute('disabled')]).toEqual([false, false])
  })
})

describe('the routes that are found to be wrong', () => {
  it('are mended in one step, for those that are ticked', async () => {
    await p.checked()                                                             // the menu has it when the check is done
    p.menu('File', 'Review 1 cable route')
    const at = dialogIn(p, 'Review cable routes')!, go = at.querySelectorAll('button').at(-1)!
    p.click(go)
    await p.until(can)
    expect(toast()).toMatch(/^1 cable now follows its own run\. Check the cut list\.$/)
    oneStep()
  })
})

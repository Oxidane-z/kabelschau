// The first page, on the page: the ways to start and what each asks for, and a file that is dropped instead of chosen.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { emptyDoc } from '../../src/model/types'
import { type FakeElement, fire } from '../dom'
import { type Page, fixture, openEditor } from './page'

const bytes = (path: string) => new Uint8Array(readFileSync(fileURLToPath(new URL(`../../../tests/fixtures/${path}`, import.meta.url))))
const file = (path: string) => ({ name: path.split('/').at(-1)!, data: bytes(path) })
const design = { name: 'mine.yaml', data: fixture('tests/fixtures/formats/v2.yaml') }

let p: Page
beforeAll(async () => { p = await openEditor([emptyDoc()], { flags: { 'kabelschau.parts': '0' } }) }, 60_000)
const has = (sel: string) => !!p.root.querySelector(sel)
const way = (name: string) => p.root.querySelectorAll('.start button').find(b => (b.querySelector('strong')?.textContent ?? b.textContent) === name)!
const dialog = () => p.root.querySelectorAll('[role="dialog"]').find(d => d.getAttribute('aria-label') === 'Files to open')
const transfer = (files: { name: string; data: string | Uint8Array }[]) => ({ files: files.map(f => new File([f.data as BlobPart], f.name)), types: ['Files'], getData: () => '' })
const drop = (on: FakeElement, ...files: { name: string; data: string | Uint8Array }[]) => {
  let e: any
  p.act(() => { fire(on, 'dragover', { dataTransfer: transfer(files) }); e = fire(on, 'drop', { dataTransfer: transfer(files) }) })
  return e as { defaultPrevented: boolean }
}
/** The empty page again, whatever was opened. */
beforeEach(() => {
  p.key('Escape')
  while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true })
  if (has('.begun')) p.click(way('Other ways to start'))
  expect([has('.start section'), !!dialog()]).toEqual([true, false])
})

describe('the first page', () => {
  it('offers boards, an empty design and a file, in this order, then the example', () => {
    expect(p.root.querySelectorAll('.start button').map(b => b.querySelector('strong')?.textContent ?? b.textContent)).toEqual(['From boards', 'Empty design', 'Open a file', 'Load the demo'])
  })
  it('says which files, and that they can be dropped', () => {
    const says = (name: string) => way(name).querySelector('span').textContent
    for (const kind of ['KiCad', '.kicad_pcb', '.net', 'Altium', '.PcbDoc']) expect(says('From boards')).toContain(kind)
    for (const kind of ['Kabelschau', '.yaml', '.zip', 'WireViz', '.yml', 'Altium', '.WirDoc']) expect(says('Open a file')).toContain(kind)
    expect(p.root.querySelector('.start .drop').textContent).toMatch(/drop any of these files anywhere/i)
  })
  it('has a name and a description for each way, for who hears it', () => {
    const b = way('From boards'), of = (attr: string) => p.root.querySelectorAll('.start [id]').find(e => e.getAttribute('id') === b.getAttribute(attr))!
    expect(of('aria-labelledby').textContent).toBe('From boards')
    expect(of('aria-describedby').textContent).toContain('KiCad')
  })
  it('asks for the files of that way, and File > Open for all of them afterwards', () => {
    const field = p.root.querySelectorAll('input').find(i => i.type === 'file')!, all = field.getAttribute('accept')!, asked: string[] = []
    field.click = () => { asked.push(field.getAttribute('accept')!) }
    p.click(way('From boards')); p.click(way('Open a file')); p.menu('File', 'Open…')
    delete (field as { click?: unknown }).click
    expect(asked.map(a => [a.includes('.PcbDoc'), a.includes('.yaml')])).toEqual([[true, false], [false, true], [true, true]])
    // nothing is offered that the page's own field does not take
    for (const kind of asked.flatMap(a => a.split(','))) expect(all.split(',')).toContain(kind)
    expect(field.getAttribute('accept')).toBe(all)
  })
  it('gives way to an empty canvas, with the cursor in the search of the parts, and comes back', async () => {
    let marked = 0
    p.click(way('Empty design'))
    p.root.querySelector('.parts .search input').select = () => { marked++ }
    await p.until(() => marked)
    expect([has('.parts'), has('.start section'), p.root.querySelector('.begun').textContent.includes('Drag a connector')]).toEqual([true, false, true])
    p.click(way('Other ways to start'))
    expect([has('.start section'), document.activeElement === way('Empty design') as unknown]).toEqual([true, true])      // what was pressed is gone: the keyboard is where it began
    p.key('c')
  })
  it('loads the example', async () => { p.click(way('Load the demo')); await p.until(() => !has('.start')); expect([has('.start'), p.stored().connectors.length]).toEqual([false, 7]) })
})

describe('a file that is dropped does what a chosen one does', () => {
  /** What is open after it: the design, or the list of files and what is offered for them. */
  const outcome = async () => {
    await p.until(() => dialog() || !has('.start'))
    const d = dialog(), { name, connectors, wires } = p.stored()
    return d ? [d.querySelectorAll('tbody tr').map(r => r.textContent), d.querySelectorAll('button').map(b => b.textContent.trim())] : [name, connectors.length, wires.length]
  }
  const again = () => { p.key('Escape'); while (!p.button('Undo').hasAttribute('disabled')) p.key('z', { ctrlKey: true }) }

  it.each<[string, { name: string; data: string | Uint8Array }[], RegExp]>([
    ['a design', [design], /,[1-9]/],
    ['a WireViz file', [file('wireviz/mate.yml')], /WireViz harness/],                       // the engine of these tests has no PyYAML to open it with
    ['an Altium wiring diagram', [file('altium/loom.WirDoc')], /Ready to open/],
    ['two KiCad boards', [file('kicad/fc.kicad_pcb'), file('kicad/sensor.kicad_pcb')], /Board read.*Board read.*Plan a harness between boards/],
    ['two Altium boards', [file('altium/obc.PcbDoc'), file('altium/sensor.PcbDoc')], /Board read.*Board read.*Plan a harness between boards/],
    ['a schematic, which cannot be read', [file('altium/obc.SchDoc')], /Not supported yet.*Open the board/],
  ])('%s', async (_, files, says) => {
    p.choose(...files)
    const chosen = await outcome()
    again()
    expect(drop(p.root.querySelector('.stage'), ...files).defaultPrevented).toBe(true)
    expect(await outcome()).toEqual(chosen)
    expect(String(chosen)).toMatch(says)
  }, 20_000)

  it.each(['.start .way', '.start .drop', 'header.top input.docname', 'svg.canvas', '.right', '.bottom nav', '.rail'])('anywhere on the page: on %s', async on => {
    drop(p.root.querySelector(on), design)
    expect((await outcome())[1]).toBeGreaterThan(0)
  })
  it('and what is no file is left alone', () => {
    const e: any[] = []
    p.act(() => { for (const what of ['dragover', 'drop']) e.push(fire(p.root.querySelector('.start .way'), what, { dataTransfer: { files: [], types: ['text/plain'], getData: () => '' } })) })
    expect([e.map(x => x.defaultPrevented), has('.start section')]).toEqual([[false, false], true])
  })
})

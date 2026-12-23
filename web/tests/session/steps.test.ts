// What a person does on the page besides the inspector and the tables: each is one command, so one step to undo.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { emptyDoc } from '../../src/model/types'
import { PART_MIME } from '../../src/Parts'
import { BUILTIN } from '../../src/shelf'
import { type FakeElement, fire } from '../dom'
import { type Page, openEditor } from './page'

const small = (more: object = {}) => normalize({ kabelschau: 3, name: 'Small',
  connectors: [{ id: 'J1', pincount: 4, pos: [0, 0], exit: 'right' }, { id: 'J2', pincount: 4, pos: [600, 0], exit: 'left' }],
  topology: { nodes: [{ id: 'B1', pos: [300, 200] }], segments: [{ id: 'S1', between: ['J1', 'B1'], length_mm: 100 }, { id: 'S2', between: ['B1', 'J2'], length_mm: 100 }] },
  wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'A', color: 'RD', awg: 24 }], ...more } as Partial<Doc>)
const mine = { id: 'own-1', model: 'Own plug', pincount: 3 }

let p: Page, asked: string[] = [], yes = true
beforeAll(async () => {
  p = await openEditor([small(), { ...emptyDoc(), name: 'Fork', topology: { nodes: [{ id: 'B1', pos: [0, 0] }], segments: [] } }, small({ name: 'Third' })],
    { flags: { 'kabelschau.library.v1': JSON.stringify([mine]) } })
  Object.assign(window, { confirm: (what: string) => { asked.push(what); return yes } })
  await p.checked()
}, 90_000)
const undo = () => p.button('Undo'), can = () => !undo().hasAttribute('disabled')
beforeEach(() => { asked = []; yes = true; p.key('Escape'); while (can()) p.key('z', { ctrlKey: true }) })
const ask = (on: string, item: string) => { p.act(() => { fire(p.root.querySelector(on), 'contextmenu') }); p.click(p.button(item, p.root.querySelector('.popup.context'))) }
const toast = () => p.root.querySelector('.toast')?.textContent ?? ''
const title = () => p.root.querySelector('.inspector h3').textContent
/** What it changed, and that it was one step: undone once, nothing is left to undo and the design is as it was. */
const oneStep = async (what: () => unknown, done: () => unknown = () => can()) => {
  const before = p.stored()
  what()
  await p.until(done)
  const after = p.stored()
  p.click(undo())
  expect(can()).toBe(false)
  const { last: _, ...now } = p.stored(), { last: __, ...was } = before
  expect(now).toEqual(was)
  return after
}

describe('the menu of the canvas', () => {
  it('adds a splice, which is selected', async () => {
    const d = await oneStep(() => { ask('g.node[data-node="B1"]', 'Add splice here'); expect(title()).toContain('SP1') })
    expect(d.splices).toMatchObject([{ id: 'SP1', at: 'B1' }])
  })
  it('labels a run, and both ends of a wire in one step; an end that has a label gets no second one', async () => {
    expect((await oneStep(() => ask('g.seg[data-seg="S1"]', 'Add a label'))).labels).toMatchObject([{ where: 'S1' }])
    const wire = 'g.wire[data-wire="W1"]'
    expect((await oneStep(() => ask(wire, 'Label both ends'))).labels!.map(l => l.where)).toEqual(['W1.from', 'W1.to'])
    ask(wire, 'Label both ends'); ask(wire, 'Label both ends')
    expect(p.stored().labels).toHaveLength(2)
    expect(toast()).toMatch(/have a label already/)
  })
})

describe('a part put on the canvas', () => {
  const drop = (part: object) => p.act(() => { fire(p.root.querySelector('.stage'), 'drop', { clientX: 500, clientY: 300, dataTransfer: { files: [], types: [PART_MIME], getData: () => JSON.stringify(part) } }) })
  const plug = BUILTIN.find(b => b.url && !b.prebuilt)!, cable = BUILTIN.find(b => b.prebuilt)!
  it.each<[string, object, (d: Doc) => unknown, unknown]>([
    ['a branch node', { kind: 'node' }, d => d.topology.nodes.length, 2],
    ['a plain connector', { kind: 'plain', pins: 7 }, d => d.connectors.at(-1)!.pincount, 7],
    ['one of the catalogue, with its model', { kind: 'builtin', id: plug.id }, d => [d.connectors.length, d.styles.map(s => s.id)], [3, [plug.id]]],
    ['a finished cable, with both ends', { kind: 'builtin', id: cable.id }, d => [d.connectors.length, d.topology.segments.length], [4, 3]],
    ['one of your library', { kind: 'mine', id: 'own-1' }, d => [d.connectors.at(-1)!.style, d.styles], ['own-1', [mine]]],
  ])('%s, in one step', async (_, part, of, is) => { expect(of(await oneStep(() => drop(part)))).toEqual(is) })
  it('is selected, and one that is not there is said', async () => {
    drop({ kind: 'node' }); await p.until(can)
    expect(title()).toContain(p.stored().topology.nodes.at(-1)!.id)
    drop({ kind: 'mine', id: 'gone' }); await p.until(() => /could not be loaded/.test(toast()))
  })
})

describe('the list of harnesses', () => {
  const list = () => p.root.querySelector('.harnesses') as FakeElement, names = () => list().querySelectorAll('.hl-title').map(e => e.textContent)
  beforeEach(() => { if (!p.root.querySelector('.harnesses')) p.key('l') })
  it('asks before a harness with anything in it is deleted, and one with a branch node only is one', () => {
    yes = false
    p.click(p.button('Delete Fork', list()))
    expect([asked.length, names()]).toEqual([1, ['Small', 'Fork', 'Third']])
    expect(asked[0]).toMatch(/"Fork".*cannot be brought back/)
  })
  it('makes, copies and deletes one, and says what was deleted', async () => {
    p.click(p.button('New harness', list()))
    await p.until(() => names().length === 4)
    expect(names()).toEqual(['Small', 'Untitled harness', 'Fork', 'Third'])
    p.click(p.button('Delete Untitled harness', list()))
    await p.until(() => names().length === 3)
    expect([asked, toast()]).toEqual([[], 'Deleted "Untitled harness".'])         // nothing was in it to ask for
    p.click(p.button('Duplicate Third', list()))
    await p.until(() => names().length === 4)
    p.click(p.button('Delete Third copy', list()))
    await p.until(() => names().length === 3)
    expect(asked).toHaveLength(1)
    p.click(list().querySelectorAll('.hl-pick')[0])
  })
})

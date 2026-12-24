// The parts panel: what was used last and what is in the design come first, then the catalogue by kind, with RF coaxial
// at the end, closed until it is asked for. A search finds everything.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../../src/doc'
import { BUILTIN } from '../../src/shelf'
import { type FakeElement, fire, type } from '../dom'
import { hands } from './hands'
import { type Page, openEditor } from './page'

const model = (id: string) => { const { url: _u, iso: _i, ...s } = BUILTIN.find(b => b.id === id)!; return s }
/** Two connectors of the catalogue, and one model of the design's own. */
const bench = () => normalize({ kabelschau: 2, name: 'Bench', styles: [model('jst-ph-02'), model('jst-ph-03'), { id: 'own', model: 'Bench plug', pincount: 2 }],
  connectors: [{ id: 'J1', style: 'jst-ph-02', pincount: 2, pos: [0, 0] }, { id: 'J2', style: 'jst-ph-03', pincount: 3, pos: [600, 0] }] } as unknown as Partial<Doc>)
const KEY = 'kabelschau.lastparts.v1', kept = () => JSON.parse(localStorage.getItem(KEY)!)

let p: Page, h: ReturnType<typeof hands>
beforeAll(async () => {
  p = await openEditor([bench()], { flags: { [KEY]: '["no-longer-there","jst-ph-03","dupont-f-1x2"]', 'kabelschau.parts': '1' }, size: [1440, 900] })
  h = hands(p)
  await p.checked()
}, 60_000)
const panel = () => p.root.querySelector('.parts') as FakeElement
const section = (name: string, sel = '.fd-sec') => panel().querySelectorAll(sel).find(s => s.getAttribute('aria-label') === name && !s.hasAttribute('hidden')) as FakeElement
const sections = () => panel().querySelectorAll('.fd-sec').filter(s => !s.hasAttribute('hidden')).map(s => s.getAttribute('aria-label'))
const titles = (of: FakeElement) => of.querySelectorAll('.fd-item .fd-title').map(t => t.textContent)
const kinds = () => panel().querySelectorAll('.fd-cat').map(c => c.getAttribute('aria-label'))
const rf = () => section('RF coaxial', '.fd-cat'), families = (kind: FakeElement) => kind.querySelectorAll('.fd-fam').length
const find = (text: string) => { const field = panel().querySelector('.fd-search input'); p.act(() => { field.value = ''; type(field, text) }) }
const row = (title: string, within: FakeElement = panel()) => within.querySelectorAll('.fd-row').find(r => r.querySelector('.fd-title').textContent === title) as FakeElement
const reset = () => { const b = panel().querySelector('.fd-reset'); if (!b.hasAttribute('disabled')) p.click(b) }
const NAME = { ph2: model('jst-ph-02').model!, ph3: model('jst-ph-03').model!, dupont: model('dupont-f-1x2').model!, zh: model('jst-zh-02').model! }
beforeEach(reset)

describe('the parts panel', () => {
  it('has what was used last, what is in the design and the catalogue, in this order, and no model twice at the top', () => {
    expect(sections()).toEqual(['Basic parts', 'Used last', 'Others in this design', 'Catalogue'])
    expect([titles(section('Used last')), titles(section('Others in this design'))]).toEqual([[NAME.ph3, NAME.dupont], [NAME.ph2, 'Bench plug']])
  })
  it('has wire-to-board first, then D-Sub, and RF coaxial last, which is one line with its count', () => {
    expect(kinds()).toEqual(['Wire-to-board', 'D-Sub', 'Cable assemblies', 'RF coaxial'])
    expect(kinds().map(k => families(section(k!, '.fd-cat')))).toEqual([14, 2, 1, 0])
    const line = rf().querySelector('button')
    expect([rf().querySelectorAll('button').length, line.textContent, line.getAttribute('aria-expanded')]).toEqual([1, `RF coaxial${BUILTIN.filter(b => b.category === 'RF coaxial').length}`, 'false'])
  })
  it('opens RF coaxial by a click, and closes it by another', () => {
    p.click(rf().querySelector('button'))
    expect(families(rf())).toBe(10)
    p.click(rf().querySelector('button'))
    expect(families(rf())).toBe(0)
  })
  it('opens it by the keys as well, and goes back to its heading from a family', () => {
    const heading = () => rf().querySelector('button') as FakeElement
    p.act(() => panel().querySelector('.fd-row').focus())
    h.press('End'); expect(h.holder() === heading()).toBe(true)
    h.press('ArrowRight'); expect(families(rf())).toBe(10)
    h.press('ArrowDown'); h.press('ArrowDown')
    expect(h.holder().closest('.fd-fam')).not.toBe(null)
    h.press('ArrowLeft'); expect(h.holder() === heading()).toBe(true)
    h.press('ArrowLeft'); expect([families(rf()), h.holder() === heading()]).toEqual([0, true])
  })
  it('finds everything: a search opens RF coaxial where it finds something in it, and only for that search', () => {
    find('SMP')
    expect([sections(), kinds(), titles(rf()).length > 0]).toEqual([['Catalogue'], ['RF coaxial'], true])
    find('bench')
    expect([sections(), titles(panel())]).toEqual([['In this design'], ['Bench plug']])
    find('ph')
    expect(titles(section('In this design'))).toEqual(expect.arrayContaining([NAME.ph2, NAME.ph3]))
    reset()
    expect([families(rf()), sections()[1]]).toEqual([0, 'Used last'])
  })
  it('asks for no part number of a model that has none', () => {
    expect(row('Bench plug').textContent).toBe('Bench plugcustom2p')
    expect(panel().textContent).not.toMatch(/no part number/i)
  })
})

describe('a model that is put on the canvas', () => {
  const placed = () => p.stored().connectors.length
  it('is the first of those used last, however it came there, and is there the next time', async () => {
    const n = placed()
    find('JST ZH'); p.act(() => { fire(row(NAME.zh), 'keydown', { key: 'Enter' }) }); reset()
    await p.until(() => placed() === n + 1)
    expect(titles(section('Used last'))).toEqual([NAME.zh, NAME.ph3, NAME.dupont])
    const part = JSON.stringify({ kind: 'builtin', id: 'qwiic' })
    p.act(() => { fire(p.root.querySelector('.stage'), 'drop', { clientX: 400, clientY: 300, dataTransfer: { files: [], types: ['application/x-kabelschau-part'], getData: () => part } }) })
    await p.until(() => placed() === n + 2)
    expect([titles(section('Used last'))[0], kept()]).toEqual([model('qwiic').model, ['qwiic', 'jst-zh-02', 'no-longer-there', 'jst-ph-03', 'dupont-f-1x2']])
  })
  it('moves no row that is in sight: the pointer may be on it for a second one', async () => {
    const was = [titles(section('Used last')), titles(section('Others in this design'))], n = placed()
    p.click(p.button(`Add ${NAME.ph3}`, section('Used last'))); p.click(p.button(`Add ${NAME.ph2}`, section('Others in this design')))
    await p.until(() => placed() === n + 2)
    expect([titles(section('Used last')), titles(section('Others in this design'))]).toEqual(was)
    expect(kept().slice(0, 3)).toEqual(['jst-ph-02', 'jst-ph-03', 'qwiic'])                 // and the next time each is in its place
  })
  it('is not noted when it is a branch node or a plain connector', () => {
    const was = kept(), n = placed()
    p.click(p.button('Add Plain connector', panel()))
    expect([placed(), kept()]).toEqual([n + 1, was])
  })
})

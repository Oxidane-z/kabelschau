// The design as a whole, its models, what the calculations start from, and what is bought.
import { beforeAll, describe, expect, it } from 'vitest'
import { addFinished, removeFinished, setPart } from '../../src/bought'
import { execute } from '../../src/commands'
import { drawnFrom } from '../../src/model/face'
import { pinKey } from '../../src/model/geometry'
import { asFile, normalize } from '../../src/model/normalize'
import type { Doc, Style } from '../../src/model/types'
import { BUILTIN } from '../../src/shelf'
import { setAside } from '../../src/unread'
import { type TestEngine, startEngine } from '../engine'
import { did, freeze, harness, refuses, wireOf } from './help'

const doc = harness()
const model = (d: Doc, id: string) => d.styles.find(s => s.id === id)!

describe('the title block', () => {
  it('is changed in what is given; an empty text takes a value away', async () => {
    expect((await did(doc, 'design.rename', { name: ' Arm loom ' })).doc).toEqual({ ...doc, name: 'Arm loom' })
    const r = await did(doc, 'design.set', { part_number: 'H-1', revision: 'A', notes: ['Crimp first', 'Test all'] })
    expect(r.doc.meta).toEqual({ part_number: 'H-1', revision: 'A', notes: ['Crimp first', 'Test all'] })
    expect((await did(r.doc, 'design.set', { revision: '', notes: null })).doc.meta).toEqual({ part_number: 'H-1' })
    expect((await did(r.doc, 'design.set', { notes: [] })).doc.meta).toEqual({ part_number: 'H-1', revision: 'A' })
    const a = await did(doc, 'design.allowance', { per_end_mm: 10, percent: 2 })
    expect(a.doc.allowance).toEqual({ per_end_mm: 10, percent: 2 })
    expect((await did(a.doc, 'design.allowance', { percent: null })).doc.allowance).toEqual({ per_end_mm: 10 })
  })
  refuses('design.rename', doc, [['a blank name', { name: '  ' }, 'bad-arguments', 'name'], ['no name', {}, 'bad-arguments', 'name']])
  refuses('design.set', doc, [['nothing to change', {}, 'bad-arguments'], ['a field it does not know', { revison: 'A' }, 'bad-arguments', 'revison'], ['notes that are no list', { notes: 'x' }, 'bad-arguments', 'notes']])
  refuses('design.allowance', doc, [['less than nothing', { percent: -1 }, 'bad-arguments', 'percent'], ['nothing to change', {}, 'bad-arguments']])
})

describe('wires beside their run', () => {
  let real: TestEngine
  beforeAll(async () => { real = await startEngine() }, 60_000)
  const engine = { task: async (_: string, d: unknown) => real.report(d as Doc) as never }
  // W1 is named after the long run, and takes the short one
  const beside = harness({ topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }, { id: 'S2', between: ['J1', 'J2'], length_mm: 300 }, { id: 'S3', between: ['J2', 'J3'], length_mm: 50 }] },
    splices: [], loose_ends: [], labels: [], wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', cable: 'S2' }, { id: 'W2', from: 'J1.2', to: 'J2.2', cable: 'S1' }] })
  it('are listed, and sent along it', async () => {
    const list = await did(beside, 'design.route-fixes', {}, { engine })
    expect(list.same).toBe(true)
    expect(list.value).toEqual({ fixes: [{ run: 'S2', wires: ['W1'], current: ['S1'], currentMm: 100, runMm: 300 }] })
    const r = await did(beside, 'design.fix-routes', { runs: ['S2'] }, { engine })
    expect([r.value, wireOf(r.doc, 'W1').via, wireOf(r.doc, 'W2').via, r.notes]).toEqual([{ wires: ['W1'] }, ['S2'], undefined, ['Sent 1 wire along S2.']])
    expect(real.report(r.doc).routes.W1).toEqual(['S2'])
    expect((await did(r.doc, 'design.route-fixes', {}, { engine })).value).toEqual({ fixes: [] })
  })
  refuses('design.fix-routes', beside, [['a run that has none beside it', { runs: ['S1'] }, 'not-found', 'S1']], () => ({ engine }))
  refuses('design.fix-routes', doc, [['a design where none is', {}, 'no-match']], () => ({ engine }))
  refuses('design.fix-routes', beside, [['without the engine', {}, 'no-engine']])
  refuses('design.route-fixes', beside, [['without the engine', {}, 'no-engine']])
})

describe('what was kept and not used', () => {
  const kept = freeze(normalize({ kabelschau: 4, name: 'x', styles: [], connectors: [{ id: 'J1', pincount: 2 }], topology: { nodes: [], segments: [] }, splices: [], loose_ends: [{ id: 'LE1' }], wires: [], loads: ['J1.1', { amps: 2 }] }))
  it('is removed one by one', async () => {
    expect(setAside(kept).map(x => x.where)).toEqual(['loose_ends[0]', 'loads[0]'])
    expect(setAside((await did(kept, 'design.remove-unread', { where: 'loads[0]' })).doc).map(x => x.where)).toEqual(['loose_ends[0]'])
  })
  const twice = freeze(normalize({ kabelschau: 2, name: 'x', styles: [], connectors: [{ id: 'J1', pincount: 2, pos: 'left' }, { id: 'J1', pincount: 2, pos: 'right' }], topology: { nodes: [], segments: [] }, splices: [], wires: [] }))
  it('is told apart by what stands there', async () => {
    const [a, b] = setAside(twice)
    expect(a.where).toBe(b.where)
    expect(setAside((await did(twice, 'design.remove-unread', { where: a.where, says: b.says })).doc).map(x => x.says)).toEqual([a.says])
  })
  // three connectors with one id: two hold the very same, and one of them has other pins
  const alike = freeze(normalize({ kabelschau: 2, name: 'x', styles: [], connectors: [{ id: 'J1', pincount: 2, pos: 'left' }, { id: 'J1', pincount: 3, pos: 'left' }, { id: 'J1', pincount: 4, pos: 'right' }], topology: { nodes: [], segments: [] }, splices: [], wires: [] }))
  // each was laid out since, so the file has what was there beside its place
  const kinds = (d: Doc) => (asFile(d).connectors as { pincount: number; 'x-unread'?: { pos: string } }[]).flatMap(c => (c['x-unread'] ? [[c.pincount, c['x-unread'].pos]] : []))
  it('is one of those that say the very same: the first, or the one that is named', async () => {
    const [a, b, c] = setAside(alike), at = { where: a.where, says: a.whole }
    expect([a, b, c].map(x => [x.where, x.whole, x.nth])).toEqual([['J1: pos', '"left"', 1], ['J1: pos', '"left"', 2], ['J1: pos', '"right"', 1]])
    const first = await did(alike, 'design.remove-unread', at)
    expect([kinds(first.doc), first.value]).toEqual([[[3, 'left'], [4, 'right']], { alike: 1 }])
    const second = await did(alike, 'design.remove-unread', { ...at, nth: 2 })
    expect([kinds(second.doc), second.value]).toEqual([[[2, 'left'], [4, 'right']], { alike: 1 }])
    expect((await did(first.doc, 'design.remove-unread', at)).value).toEqual({ alike: 0 })
  })
  const long = 'x'.repeat(200), cut = freeze(normalize({ kabelschau: 2, name: 'x', styles: [], connectors: [{ id: 'J1', pincount: 2, pos: `${long}1` }, { id: 'J1', pincount: 3, pos: `${long}2` }], topology: { nodes: [], segments: [] }, splices: [], wires: [] }))
  it('is told apart beyond what is shown of it', async () => {
    const [a, b] = setAside(cut)
    expect(a.says).toBe(b.says)
    expect(kinds((await did(cut, 'design.remove-unread', { where: b.where, says: b.whole })).doc)).toEqual([[2, `${long}1`]])
    const r = await execute({ doc: cut }, 'design.remove-unread', { where: a.where, says: a.says })
    expect(r).toMatchObject({ ok: false, code: 'ambiguous', message: expect.stringContaining(b.whole) })
  })
  refuses('design.remove-unread', alike, [['to choose between two that differ, however many are alike', { where: 'J1: pos' }, 'ambiguous', 'J1: pos'], ['one more than there are', { where: 'J1: pos', says: '"left"', nth: 3 }, 'not-found', 'J1: pos'], ['none at all', { where: 'J1: pos', nth: 0 }, 'bad-arguments', 'nth']])
  refuses('design.remove-unread', kept, [['a place where nothing is kept', { where: 'wires[0]' }, 'not-found', 'wires[0]']])
  refuses('design.remove-unread', doc, [['a design that has none', { where: 'wires[0]' }, 'not-found', 'wires[0]']])
  refuses('design.remove-unread', twice, [['to choose between two', { where: setAside(twice)[0].where }, 'ambiguous', setAside(twice)[0].where]])
})

const PNG = 'data:image/png;base64,AAAA'
describe('a model', () => {
  it('without a picture is drawn from its rows, once it is said how its pins are counted', async () => {
    const r = await did(doc, 'style.add', { model: 'Own 2x4', pins: 8, rows: 2, counted: 'across', pitch_mm: 3 }), id = r.value.style, of = (d: Doc) => drawnFrom(model(d, id))
    expect([of(r.doc), model(r.doc, id).rows, model(r.doc, id).pitch_mm]).toEqual([{ pins: 8, rows: 2, counted: 'across', start: 'left' }, 2, 3])
    // what is not given stays as it is
    expect(of((await did(r.doc, 'style.set', { id, pins: 12 })).doc)).toEqual({ pins: 12, rows: 2, counted: 'across', start: 'left' })
    expect(of((await did(r.doc, 'style.set', { id, pin_1: 'right' })).doc)).toEqual({ pins: 8, rows: 2, counted: 'across', start: 'right' })
    expect(of((await did(r.doc, 'style.set', { id, counted: 'along' })).doc)).toMatchObject({ counted: 'along' })
    const row = model((await did(r.doc, 'style.set', { id, rows: 1 })).doc, id)
    expect([row.rows, row.image_size, row.pin_at, row.pincount]).toEqual([undefined, undefined, undefined, 8])
    const one = model((await did(r.doc, 'style.set', { id, pins: 1 })).doc, id)
    expect([one.rows, one.pin_at]).toEqual([undefined, undefined])
    const pictured = model((await did(r.doc, 'style.set', { id, picture: { data: PNG, width: 10, height: 10 } })).doc, id)
    expect([pictured.image, pictured.pin_at]).toEqual([PNG, {}])
    // the checks take it as any other model, and say nothing of its places
    expect((await did(r.doc, 'connector.add', { style: id })).value).toEqual({ connector: 'J4' })
  })
  refuses('style.add', doc, [['rows without how their pins are counted', { pins: 8, rows: 2 }, 'bad-arguments', 'counted'], ['more rows than pins', { pins: 3, rows: 4, counted: 'along' }, 'bad-arguments', 'rows'],
    ['more rows than it draws', { pins: 40, rows: 11, counted: 'along' }, 'bad-arguments', 'rows'], ['no pitch at all', { pitch_mm: 0 }, 'bad-arguments', 'pitch_mm']])
  refuses('style.set', harness({ styles: [{ id: 'cs1', model: 'Pico', pincount: 4, image: PNG, image_size: [10, 10] }] }), [['rows of a model with a picture', { id: 'cs1', rows: 2, counted: 'along' }, 'has-picture', 'rows']])
  it('is added with what is given, or as a new one of four pins', async () => {
    const plain = await did(doc, 'style.add', {}), id = plain.value.style
    expect(model(plain.doc, id)).toMatchObject({ model: 'New connector', pincount: 4 })
    const r = await did(doc, 'style.add', { model: 'Mine', pins: 6, maker: 'Me', part: 'P-1', exit: 'down', terminals: [{ part: 'T-1', awg: [26, 22], strip_mm: 2 }] })
    expect(model(r.doc, r.value.style)).toEqual({ id: r.value.style, model: 'Mine', pincount: 6, maker: 'Me', part: 'P-1', exit: 'down', terminals: [{ part: 'T-1', awg: [22, 26], strip_mm: 2 }] })
    expect((await did(r.doc, 'connector.add', { style: r.value.style })).value).toEqual({ connector: 'J4' })
  })
  it('is changed for every connector that has it', async () => {
    const old = harness({ styles: [{ id: 'cs1', model: 'Pico', pincount: 4, terminal: 'T-0', strip_mm: 3, image: PNG, image_size: [10, 10], pin_at: { 1: [0.5, 0.5] } }], connectors: [{ id: 'J1', style: 'cs1' }, ...doc.connectors.slice(1)] })
    const r = await did(old, 'style.set', { id: 'cs1', terminals: [{ part: 'T-1' }], prebuilt: false })
    expect(model(r.doc, 'cs1')).toEqual({ id: 'cs1', model: 'Pico', pincount: 4, terminals: [{ part: 'T-1' }], image: PNG, image_size: [10, 10], pin_at: { 1: [0.5, 0.5] } })
    expect((await did(old, 'style.set', { id: 'cs1', pins: 2 })).notes).toEqual(['W3 and W4 are on a pin the model no longer has.'])
    const drawn = await did(old, 'style.set', { id: 'cs1', picture: { data: 'data:image/jpeg;base64,BB', width: 640, height: 20 }, pin_marks: { 2: { x: 0.25, y: 1 } } })
    expect(model(drawn.doc, 'cs1')).toMatchObject({ image: 'data:image/jpeg;base64,BB', image_size: [640, 20], pin_at: { 2: [0.25, 1] } })
    expect(model((await did(drawn.doc, 'style.set', { id: 'cs1', pin_marks: { 2: null, 3: { x: 0, y: 0 } } })).doc, 'cs1').pin_at).toEqual({ 3: [0, 0] })
    const none = model((await did(drawn.doc, 'style.set', { id: 'cs1', picture: null })).doc, 'cs1')
    expect([none.image, none.image_size]).toEqual([undefined, undefined])
  })
  it('names its pins, and what is on them stays on its cavity', async () => {
    const used = harness({ connectors: [{ id: 'J1', style: 'cs1' }, ...doc.connectors.slice(1)] })
    const r = await did(used, 'style.pin-names', { id: 'cs1', pins: ['T', ' R ', 'S', 'N'] })
    const lettered = { ...r.doc, wires: r.doc.wires.map(w => ({ ...w, from: pinKey(r.doc, w.from) })) }
    expect(lettered.wires.map(w => w.from)).toEqual(['J1.T', 'J1.R', 'J1.S', 'J1.N', 'SP1'])
    expect(model(r.doc, 'cs1').pins).toEqual(['T', 'R', 'S', 'N'])
    const back = await did(lettered, 'style.pin-names', { id: 'cs1', pins: null })
    expect(back.doc.wires).toEqual(used.wires)
    expect(model(back.doc, 'cs1')).not.toHaveProperty('pins')
    // a mark by the name of the pin
    const pictured = { ...r.doc, styles: [{ ...model(r.doc, 'cs1'), image: PNG }] }
    expect(model((await did(pictured, 'style.set', { id: 'cs1', pin_marks: { S: { x: 0.1, y: 0.2 } } })).doc, 'cs1').pin_at).toEqual({ 3: [0.1, 0.2] })
  })
  it('has all the marks on its picture taken away at once, those beyond its pins too', async () => {
    const marked = harness({ styles: [{ id: 'cs1', model: 'Pico', pincount: 2, image: PNG, image_size: [10, 10], pin_at: { 1: [0.5, 0.5], 7: [0.1, 0.1] } }] })
    expect(model((await did(marked, 'style.set', { id: 'cs1', pin_marks: null })).doc, 'cs1')).toMatchObject({ image: PNG, pin_at: {} })
    expect((await did(doc, 'style.set', { id: 'cs1', pin_marks: null })).doc.styles).toEqual(doc.styles)
  })
  // as a file may have them: a field and a value the editor does not know
  const rows = [{ part: 'T-1', awg: '22', note: 'ours' }, { part: 'T-2', awg: [28, 32], strip_mm: 2, seal: 'S-2' }]
  const listing = harness({ styles: [{ id: 'cs1', model: 'Pico', pincount: 4, terminals: rows }, { id: 'cs2', pincount: 2, terminal: 'T-0', strip_mm: 3 }] })
  it('has one of its terminals changed, and the others stay as they are written', async () => {
    const r = await did(listing, 'style.terminal', { id: 'cs1', nth: 2, awg: [26, 24], seal: null, od_mm: [1.2, 0.8] })
    expect([model(r.doc, 'cs1').terminals, r.value]).toEqual([[rows[0], { part: 'T-2', awg: [24, 26], strip_mm: 2, od_mm: [0.8, 1.2] }], { nth: 2 }])
    expect(model((await did(listing, 'style.terminal', { id: 'cs1', nth: 1, part: ' T-9 ' })).doc, 'cs1').terminals![0]).toEqual({ part: 'T-9', awg: '22', note: 'ours' })
    const more = await did(listing, 'style.terminal', { id: 'cs1', part: 'T-3', awg: [30, 30] })
    expect([model(more.doc, 'cs1').terminals, more.value]).toEqual([[...rows, { part: 'T-3', awg: 30 }], { nth: 3 }])
  })
  it('has the one terminal for every gauge as the first of a list, once that is changed', async () => {
    expect(model((await did(listing, 'style.terminal', { id: 'cs2', nth: 1, awg: 24 })).doc, 'cs2')).toEqual({ id: 'cs2', pincount: 2, terminals: [{ part: 'T-0', strip_mm: 3, awg: 24 }] })
    expect(model((await did(listing, 'style.terminal-delete', { id: 'cs2', nth: 1 })).doc, 'cs2')).toEqual({ id: 'cs2', pincount: 2 })
  })
  it('has one taken from its list', async () => {
    const one = await did(listing, 'style.terminal-delete', { id: 'cs1', nth: 1 })
    expect(model(one.doc, 'cs1').terminals).toEqual([rows[1]])
    expect(model((await did(one.doc, 'style.terminal-delete', { id: 'cs1', nth: 1 })).doc, 'cs1')).not.toHaveProperty('terminals')
  })
  refuses('style.terminal', listing, [['a model that is not there', { id: 'cs9', part: 'T' }, 'not-found', 'cs9'], ['one more than are listed', { id: 'cs1', nth: 3, awg: 22 }, 'not-found', 'nth'], ['one more without a part number', { id: 'cs1', awg: 22 }, 'bad-arguments', 'part'],
    ['to leave one without a part number', { id: 'cs1', nth: 1, part: ' ' }, 'bad-arguments', 'part'], ['a range of three', { id: 'cs1', nth: 1, awg: [1, 2, 3] }, 'bad-arguments', 'awg'], ['a length below 0', { id: 'cs1', nth: 1, strip_mm: -1 }, 'bad-arguments', 'strip_mm']])
  refuses('style.terminal-delete', listing, [['one that is not listed', { id: 'cs1', nth: 3 }, 'not-found', 'nth'], ['a model that is not there', { id: 'cs9', nth: 1 }, 'not-found', 'cs9']])
  it('is deleted when no connector has it', async () => expect((await did(doc, 'style.delete', { id: 'cs1' })).doc.styles).toEqual([]))
  const finished = { ...doc, styles: [{ id: 'cs1', prebuilt: true, pincount: 4 }] }
  refuses('style.add', doc, [['too many pins', { pins: 201 }, 'bad-arguments', 'pins'], ['a terminal without a part number', { terminals: [{ awg: 22 }] }, 'bad-arguments', 'terminals[0].part'], ['a range of three', { terminals: [{ part: 'T', awg: [1, 2, 3] }] }, 'bad-arguments', 'terminals[0]']])
  refuses('style.set', finished, [
    ['one that is not there', { id: 'cs9', model: 'x' }, 'not-found', 'cs9'], ['a terminal on a finished cable', { id: 'cs1', terminals: [{ part: 'T' }] }, 'finished', 'terminals'], ['marks without a picture', { id: 'cs1', pin_marks: { 1: { x: 0, y: 0 } } }, 'no-picture', 'pin_marks'],
    ['a picture by its address', { id: 'cs1', picture: { data: 'https://example.com/x.png', width: 1, height: 1 } }, 'bad-arguments', 'picture.data'], ['a picture that is too big', { id: 'cs1', picture: { data: PNG, width: 641, height: 1 } }, 'bad-arguments', 'picture'],
    ['a mark on a pin it does not have', { id: 'cs1', picture: { data: PNG, width: 1, height: 1 }, pin_marks: { 5: { x: 0, y: 0 } } }, 'not-found', 'pin_marks.5'], ['a mark beside the picture', { id: 'cs1', picture: { data: PNG, width: 1, height: 1 }, pin_marks: { 1: { x: 1.1, y: 0 } } }, 'bad-arguments', 'pin_marks.1'],
  ])
  refuses('style.terminal', finished, [['one on a finished cable', { id: 'cs1', part: 'T' }, 'finished', 'cs1']])
  refuses('style.pin-names', doc, [['one that is not there', { id: 'cs9', pins: null }, 'not-found', 'cs9'], ['one name for two pins', { id: 'cs1', pins: ['A', 'A', 'B', 'C'] }, 'bad-pins', 'pins']])
  refuses('style.delete', harness({ connectors: [{ id: 'J1', style: 'cs1' }, ...doc.connectors.slice(1)] }), [['one that is in use', { id: 'cs1' }, 'in-use', 'cs1'], ['one that is not there', { id: 'cs9' }, 'not-found', 'cs9']])
})

describe('the library', () => {
  const pico = BUILTIN.find(b => b.part === '503764-0201')!
  it('gives a model of the catalogue, by its part number or id', async () => {
    const r = await did(doc, 'style.take', { catalogue: '503764-0201' })
    expect(r.value).toEqual({ style: pico.id })
    const { url: _, iso: __, ...whole } = pico
    expect(model(r.doc, pico.id)).toEqual(whole)
    expect(r.notes).toEqual([`${pico.model} is taken without its picture.`])
    expect(await did(r.doc, 'style.take', { catalogue: pico.id })).toMatchObject({ same: true, value: { style: pico.id } })
  })
  it('gives one given whole, and replaces the copy of the design only if told to', async () => {
    const mine: Style = { id: 'cs1', model: 'Pico', pincount: 4, part: 'P-1' }
    expect(await did(doc, 'style.take', { style: model(doc, 'cs1') })).toMatchObject({ same: true, value: { style: 'cs1' } })
    expect((await did(doc, 'style.take', { style: { ...mine, id: 'new' } })).doc.styles.map(s => s.id)).toEqual(['cs1', 'new'])
    expect(model((await did(doc, 'style.take', { style: mine, accept_loss: true })).doc, 'cs1')).toEqual(mine)
  })
  it('keeps the names of the pins if asked', async () => {
    const named = { ...doc, styles: [{ ...model(doc, 'cs1'), pins: ['A', 'B', 'C', 'D'] }] }, bare = { style: { id: 'cs1', model: 'Pico', pincount: 4, part: 'P-1' }, accept_loss: true }
    expect(model((await did(named, 'style.take', { ...bare, keep_names: true })).doc, 'cs1').pins).toEqual(['A', 'B', 'C', 'D'])
    expect(model((await did(named, 'style.take', bare)).doc, 'cs1').pins).toBeUndefined()
  })
  it('gives its figures for the terminals', async () => {
    const lacking = { ...doc, styles: [{ id: 'x', maker: pico.maker, part: pico.part, pincount: 2, terminals: [{ part: pico.terminals![0].part }] }, ...doc.styles] }
    const r = await did(lacking, 'style.catalogue-figures', {})
    expect(r.value).toEqual({ styles: ['x'] })
    expect(model(r.doc, 'x').terminals).toEqual(pico.terminals)
    expect(await did(r.doc, 'style.catalogue-figures', {})).toMatchObject({ same: true, value: { styles: [] } })
  })
  refuses('style.catalogue-figures', doc, [['what it does not know', { id: 'cs1' }, 'bad-arguments', 'id']])
  refuses('style.take', doc, [
    ['a part number it does not have', { catalogue: '503764' }, 'not-found', '503764'], ['a blank one', { catalogue: ' ' }, 'not-found'], ['neither', {}, 'bad-arguments', 'catalogue'], ['both', { catalogue: 'x', style: { id: 'x' } }, 'bad-arguments', 'style'],
    ['to replace a copy that differs unasked', { style: { id: 'cs1', pincount: 9 } }, 'would-lose', 'accept_loss']])
  it('does not choose between two makers with one part number', async () => {
    BUILTIN.push({ ...pico, id: 'twin' })
    try { await expect(did(doc, 'style.take', { catalogue: pico.part })).rejects.toThrow('refused with ambiguous') } finally { BUILTIN.pop() }
  })
})

describe('what the calculations start from', () => {
  const cored: Doc = { ...doc, cables: [{ id: 'C1', type: '2-core' }], wires: doc.wires.map(w => (w.id === 'W1' || w.id === 'W2' ? { ...w, cable: 'C1' } : w)) }
  it('is given for a wire or a cable, and taken away', async () => {
    const r = await did(doc, 'wire.figures', { id: 'W1', ohm_per_m: 0.053, g_per_m: 4 })
    expect(wireOf(r.doc, 'W1')).toMatchObject({ ohm_per_m: 0.053, g_per_m: 4 })
    expect(wireOf((await did(r.doc, 'wire.figures', { id: 'W1', g_per_m: null })).doc, 'W1')).not.toHaveProperty('g_per_m')
    expect(wireOf((await did(cored, 'wire.figures', { id: 'W1', ohm_per_m: 0.05, od_mm: 1.2, g_per_m: null })).doc, 'W1')).toMatchObject({ ohm_per_m: 0.05, od_mm: 1.2 })
    expect((await did(cored, 'cable.figures', { id: 'C1', od_mm: 5, min_bend_mm: 40 })).doc.cables).toEqual([{ id: 'C1', type: '2-core', od_mm: 5, min_bend_mm: 40 }])
  })
  it('is shared with the wires of its size that have none', async () => {
    const some = harness({ wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', awg: 22, od_mm: 1.6 }, { id: 'W2', from: 'J1.2', to: 'J2.2', awg: 22 }, { id: 'W3', from: 'J1.3', to: 'J2.3', awg: 22, od_mm: 1.3 }, { id: 'W4', from: 'J1.4', to: 'J2.4', awg: 24 }], labels: [], loose_ends: [] })
    const r = await did(some, 'wire.share-figures', { id: 'W1' })
    expect([r.value, r.doc.wires.map(w => w.od_mm), r.notes]).toEqual([{ wires: ['W2'] }, [1.6, 1.6, 1.3, undefined], ['Gave 1 more AWG 22 wire these figures, where they had none.']])
  })
  it('is a current through four pins', async () => {
    const r = await did(doc, 'load.add', { supply: ['J1.01', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 2, name: 'Fan' })
    expect([r.value, r.doc.loads]).toEqual([{ load: 'LD1' }, [{ id: 'LD1', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: 2, name: 'Fan' }]])
    const set = await did(r.doc, 'load.set', { id: 'LD1', amps: null, contact_ohm: 0.01, supply: ['J1.1', 'LE1'] })
    expect(set.doc.loads).toEqual([{ id: 'LD1', supply: ['J1.1', 'LE1'], return: ['J2.2', 'J1.2'], contact_ohm: 0.01, name: 'Fan' }])
    expect((await did(set.doc, 'load.delete', { id: 'LD1' })).doc.loads ?? []).toEqual([])
  })
  refuses('wire.figures', cored, [['a wire that is not there', { id: 'W9', od_mm: 1 }, 'not-found', 'W9'], ['a figure of 0', { id: 'W3', od_mm: 0 }, 'bad-arguments', 'od_mm'], ['of a core what is that of its cable', { id: 'W1', g_per_m: 4 }, 'is-core', 'g_per_m']])
  refuses('wire.figures', { ...cored, wires: cored.wires.map(w => (w.id === 'W1' ? { ...w, core: 's' } : w)) }, [['the diameter of a shield', { id: 'W1', od_mm: 1 }, 'is-core', 'od_mm']])
  refuses('cable.figures', cored, [['one no wire is in', { id: 'C9', od_mm: 1 }, 'not-found', 'C9']])
  refuses('wire.share-figures', cored, [['a wire that is not there', { id: 'W9' }, 'not-found', 'W9'], ['a core', { id: 'W1' }, 'is-core', 'W1'], ['one that has nothing the others lack', { id: 'W3' }, 'no-match', 'W3']])
  const loaded: Doc = { ...doc, loads: [{ id: 'LD1', supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'] }] }
  refuses('load.add', doc, [['three places', { supply: ['J1.1', 'J2.1', 'J3.1'], return: ['J2.2', 'J1.2'] }, 'bad-arguments', 'supply'], ['a pin that is not there', { supply: ['J1.9', 'J2.1'], return: ['J2.2', 'J1.2'] }, 'not-found', 'J1.9'],
    ['a pin without a wire', { supply: ['J1.1', 'J2.4'], return: ['J2.2', 'J1.2'] }, 'not-wired', 'supply'], ['a splice', { supply: ['J1.1', 'J2.1'], return: ['SP1', 'J1.2'] }, 'not-wired', 'return'], ['a leg back to where it starts', { supply: ['J1.1', 'J1.01'], return: ['J2.2', 'J1.2'] }, 'same-place', 'supply'],
    ['a current below 0', { supply: ['J1.1', 'J2.1'], return: ['J2.2', 'J1.2'], amps: -1 }, 'bad-arguments', 'amps']])
  refuses('load.set', loaded, [['one that is not there', { id: 'LD9', amps: 1 }, 'not-found', 'LD9'], ['a pin without a wire', { id: 'LD1', supply: ['J1.1', 'J2.4'] }, 'not-wired', 'supply'], ['a pin that is not there', { id: 'LD1', return: ['J2.2', 'J1.9'] }, 'not-found', 'J1.9']])
  it('can be mended one end at a time: an end that is left as it is is not judged again', async () => {
    // as a file has it: a pin without a wire, one of no connector, and one written another way
    const file = freeze(normalize({ ...doc, loads: [{ id: 'LD1', supply: ['J2.4', 'J9.1'], return: ['J2.02', 'J1.2'] }] }))
    const one = (await did(file, 'load.set', { id: 'LD1', supply: ['J1.1', 'J9.1'] })).doc
    expect(one.loads![0].supply).toEqual(['J1.1', 'J9.1'])
    expect((await did(one, 'load.set', { id: 'LD1', supply: ['J1.1', 'J2.1'] })).doc.loads![0].supply).toEqual(['J1.1', 'J2.1'])
    expect((await did(file, 'load.set', { id: 'LD1', return: ['J2.02', 'J1.3'] })).doc.loads![0].return).toEqual(['J2.02', 'J1.3'])
    expect(await execute({ doc: file }, 'load.set', { id: 'LD1', return: ['J2.02', 'J2.2'] })).toMatchObject({ ok: false, code: 'same-place', where: 'return' })
    expect(await execute({ doc: file }, 'load.set', { id: 'LD1', supply: ['J9.1', 'J1.1'] })).toMatchObject({ ok: false, code: 'not-found', where: 'J9.1' })
  })
  refuses('load.delete', loaded, [['one that is not there', { id: 'LD9' }, 'not-found', 'LD9']])
})

describe('what is bought', () => {
  it('is given its number, as the bill of materials does', async () => {
    const r = await did(doc, 'part.give', { kind: 'wire', ids: ['W1', 'W2'], maker: 'Me', part: 'P-1' })
    expect(r.doc.wires).toEqual((setPart(doc, { kind: 'wire', ids: ['W1', 'W2'], maker: 'Me', part: 'P-1' }) as { doc: Doc }).doc.wires)
    expect(wireOf((await did(r.doc, 'part.give', { kind: 'wire', ids: ['W1'], maker: null })).doc, 'W1')).toEqual({ ...wireOf(doc, 'W1'), part: 'P-1' })
  })
  it('is a finished cable, with its ends', async () => {
    const r = await did(doc, 'finished.add', { ends: ['J1', 'J2'], part: 'FC-9', length_mm: 300 })
    expect([r.value, r.doc.finished_cables]).toEqual([{ finished_cable: 'FC1' }, [{ id: 'FC1', ends: ['J1', 'J2'], part: 'FC-9', length_mm: 300 }]])
    const set = await did(r.doc, 'finished.set', { id: 'FC1', ends: ['J1', 'B1'], length_mm: null })
    expect(set.doc.finished_cables).toEqual([{ id: 'FC1', ends: ['J1', 'B1'], part: 'FC-9' }])
    const none = await did(set.doc, 'finished.delete', { id: 'FC1' })
    expect(none.doc).toEqual({ ...(removeFinished(set.doc, 'FC1') as { doc: Doc }).doc, last: { FC: 1 } })      // its number is not given again
    expect((await did(none.doc, 'finished.add', { ends: ['J1', 'J2'] })).value).toEqual({ finished_cable: 'FC2' })
  })
  const bought = (addFinished(doc, { ends: ['J1', 'J2'] }) as { doc: Doc }).doc
  refuses('part.give', doc, [['one that is not there', { kind: 'wire', ids: ['W9'], part: 'P' }, 'not-found'], ['neither maker nor number', { kind: 'wire', ids: ['W1'] }, 'bad-arguments'], ['a kind there is not', { kind: 'housing', ids: ['J1'], part: 'P' }, 'bad-arguments', 'kind']])
  refuses('finished.add', bought, [['an end that is not there', { ends: ['J1', 'J9'] }, 'unknown-node'], ['one end', { ends: ['J3'] }, 'bad-finished-cable'], ['a connector that is on another', { ends: ['J2', 'J3'] }, 'bad-finished-cable'], ['no length', { ends: ['J3', 'B1'], length_mm: 0 }, 'bad-arguments', 'length_mm']])
  refuses('finished.set', bought, [['one that is not there', { id: 'FC9', part: 'x' }, 'not-found'], ['one end', { id: 'FC1', ends: ['J1'] }, 'bad-finished-cable']])
  refuses('finished.delete', bought, [['one that is not there', { id: 'FC9' }, 'not-found']])
})

// Control for the whole set: help.ts freezes what a command is given, so an edit in place cannot pass unseen.
it('a frozen design throws where it is changed in place', () => {
  expect(() => { (doc.wires[0] as { awg?: number }).awg = 1 }).toThrow()
  expect(() => { doc.topology.segments.push({ id: 'S9', between: ['J1', 'J2'] } as never) }).toThrow()
})

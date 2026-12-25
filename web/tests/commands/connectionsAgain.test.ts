// Making harnesses again when the list or a board changes (docs/harnesses-from-a-list.md, sections 6 and 7), done to the
// design by connections.compare and connections.take. What is found, and what a person can answer, is tested case by
// case in tests/test_remaking.py; here is what then becomes of the harness, and that nothing a person did is lost.
import { beforeAll, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { byPerson } from '../../src/commands/run'
import { TABLE } from '../../src/commands/table'
import type { Engine } from '../../src/commands/types'
import type { Doc } from '../../src/model/types'
import { commitDoc, projectOf, undoDoc } from '../../src/project'
import { toYaml } from '../../src/store'
import { commandEngine } from './engine'
import { did, freeze, refuses, wireOf } from './help'
import { BY_HAND, FIRST, THEN, again, all, listed, made, updated } from './relisted'

let engine: Engine, first: Doc, hand: Doc
beforeAll(async () => {
  ({ engine } = await commandEngine())
  first = freeze(await made(engine))
  hand = freeze(await all(first, BY_HAND))
}, 60_000)

const compare = async (doc: Doc, args: object = {}) => (await did(doc, 'connections.compare', args, { engine })).value
/** What was found, by id: the state, and the three values. */
const found = async (doc: Doc, args: object = {}) => Object.fromEntries((await compare(doc, args)).changes.map((c: any) => [c.id, [c.state, c.made, c.design, c.list]]))
/** Compared, and taken in the same breath. */
const take = async (doc: Doc, list: object, more: object = { choose: true }) => did(doc, 'connections.take', { ...list, ...more, token: (await compare(doc, list)).token }, { engine })
const ends = (doc: Doc, ...ids: string[]) => ids.map(id => [wireOf(doc, id).from, wireOf(doc, id).to])
const ids = (doc: Doc) => doc.wires.map(w => w.id)
const row = (doc: Doc, id: string) => doc.connections!.rows!.find(r => r.id === id)
const run = (doc: Doc, id: string) => doc.topology.segments.find(s => s.id === id)
const undone = (before: Doc, after: Doc) => { const p = undoDoc(commitDoc(projectOf([['h', before]]), after)); return toYaml(p.hists.h.doc) }

describe('the example of the plan', () => {
  it('K01 with a green wire and 30 mm more keeps both, while the list changes the size and the board two pins', async () => {
    const mine = await all(first, [['wire.set', { id: 'W3', color: 'GN' }], ['segment.set', { id: 'S1', length_mm: 380 }]]), doc = await updated(mine, engine)
    const list = { text: listed({ K01: 'K01;main;J1;sensor-A;J1;loose;26;400;1.0;;;' }) }, of = (all_: object) => Object.fromEntries(Object.entries(all_).filter(([k]) => k.startsWith('K01')))
    expect(of(await found(doc, list))).toEqual({
      'K01:gauge': ['offered', '28 AWG, 0.95 mm', '28 AWG, 0.95 mm', '26 AWG, 1 mm'], 'K01:length': ['asked', '350 mm', '380 mm', '400 mm'],
      'K01:moved:W3': ['offered', '3-3 SDA', '3-3 SDA', '3-4 SDA'], 'K01:moved:W4': ['offered', '4-4 SCL', '4-4 SCL', '4-3 SCL'] })
    const r = await take(doc, list)
    expect(r.doc.wires.slice(0, 4).map(w => [w.id, w.awg, w.od_mm, w.color])).toEqual([['W1', 26, 1, 'RD'], ['W2', 26, 1, 'BK'], ['W3', 26, 1, 'GN'], ['W4', 26, 1, 'YE']])
    expect(ends(r.doc, 'W3', 'W4')).toEqual([['main-J1.3', 'sensor-A-J1.4'], ['main-J1.4', 'sensor-A-J1.3']])
    expect(run(r.doc, 'S1')!.length_mm).toBe(380)                                      // asked, and nobody answered
    expect(of(await found(r.doc, list))).toEqual({ 'K01:length': ['asked', '350 mm', '380 mm', '400 mm'] })
    expect(run((await take(r.doc, list, { choose: { 'K01:length': 'take' } })).doc, 'S1')!.length_mm).toBe(400)
    const kept = await take(r.doc, list, { choose: { 'K01:length': 'keep' } })
    expect([run(kept.doc, 'S1')!.length_mm, of(await found(kept.doc, list))]).toEqual([380, { 'K01:length': ['differs', '400 mm', '380 mm', '400 mm'] }])
  })
})

describe('a system of four boards and ten cables, changed in every way', () => {
  const list = { text: THEN, ...again, renamed: { K19: 'K09' } }
  it('keeps every change a person made, and one undo brings all of it back', async () => {
    const before = freeze(await updated(hand, engine)), v = await compare(before, list)
    expect(v.changes.map((c: any) => `${c.id} ${c.state}`)).toEqual(['K01:length asked', 'K01:gauge offered', 'K01:moved:W3 offered', 'K01:moved:W4 offered', 'K02:kind offered', 'K02:length asked',
      'K02:moved:W7 offered', 'K02:moved:W8 offered', 'K03:gauge differs', 'K04:gauge offered', 'K04:wire-out:W11 differs', 'K06:type differs', 'K07:remade offered', 'K08:ends offered', 'K10:ends asked', 'K05:gone asked'])
    const r = await did(before, 'connections.take', { ...list, token: v.token, choose: true, make: true, colours: true }, { engine }), { doc } = r
    expect(r.value).toMatchObject({ changed: v.changes.filter((c: any) => c.state === 'offered').map((c: any) => c.id), certain: [], waits: [], gone: ['K05'],
      made: [{ id: 'K07', connectors: ['main-J7', 'payload-J4'], wires: ['W30', 'W31'] }, { id: 'K11', connectors: ['main-J11', 'payload-J8'], wires: ['W32', 'W33'] }] })
    expect(r.notes.slice(0, 4)).toEqual(['11 lines: 0 certain, 0 wait, 11 made.', 'Made K07 and K11: 2 cables with 4 wires.', 'Took 9 changes of K01, K02, K04, K07 and K08.',
      '1 line is no longer in the list and stays until it is taken out: K05.'])
    // what a person did, cable by cable
    expect([wireOf(doc, 'W3').color, run(doc, 'S1')!.length_mm]).toEqual(['GN', 380])
    expect([run(doc, 'S2'), run(doc, 'S11'), run(doc, 'S12')]).toEqual([undefined, run(before, 'S11'), run(before, 'S12')])
    expect(wireOf(doc, 'W9')).toEqual(wireOf(before, 'W9'))
    expect(doc.wires.some(w => w.signal === 'FAULT')).toBe(false)
    expect(wireOf(doc, 'W14')).toEqual(wireOf(before, 'W14'))
    expect(doc.cables).toEqual(before.cables)
    expect(doc.connectors.find(c => c.id === 'main-J7')!.pos).toEqual(before.connectors.find(c => c.id === 'main-J7')!.pos)
    expect([wireOf(doc, 'W21').color, doc.connectors.find(c => c.id === 'sensor-B-J3')!.label]).toEqual(['WH', 'Radio'])
    expect(wireOf(doc, 'W29')).toEqual(wireOf(before, 'W29'))
    expect([wireOf(doc, 'W27'), wireOf(doc, 'W28')]).toEqual([wireOf(before, 'W27'), wireOf(before, 'W28')])
    expect(doc.labels).toEqual(before.labels)
    for (const c of before.connectors) expect(doc.connectors.find(x => x.id === c.id)!.pos).toEqual(c.pos)
    // and what the list and the boards wanted, where nobody had
    expect(doc.wires.filter(w => ['W1', 'W3', 'W12', 'W13'].includes(w.id)).map(w => [w.awg, w.od_mm])).toEqual(Array(4).fill([26, 1]))
    expect(new Set(['W5', 'W6', 'W7', 'W8'].map(id => wireOf(doc, id).twist)).size).toBe(1)
    expect(wireOf(doc, 'W5').twist).toBeTruthy()
    expect(ends(doc, 'W7', 'W8')).toEqual([['main-J2.3', 'sensor-B-J1.4'], ['main-J2.4', 'sensor-B-J1.3']])
    expect(doc.finished_cables).toEqual([expect.objectContaining({ ends: ['main-J7', 'payload-J4'], part: 'EX-7', length_mm: 180 })])
    expect(ends(doc, 'W21', 'W22', 'W23', 'W24').map(e => e[1])).toEqual(['sensor-B-J3.3', 'sensor-B-J3.4', 'sensor-B-J3.1', 'sensor-B-J3.2'])
    expect(doc.bindings!.find(b => b.connector === 'sensor-B-J3')!.interface).toBe('sensor-B-J4')
    expect(row(doc, 'K19')!.made!.wires.map(w => w.id)).toEqual(['W25', 'W26'])
    expect(ids(doc)).not.toEqual(expect.arrayContaining(['W11']))
    // what was not answered is there again, and nothing else
    const left = await compare(doc, { ...list, renamed: {} })
    expect(left.changes.map((c: any) => `${c.id} ${c.state}`)).toEqual(['K01:length asked', 'K02:length asked', 'K03:gauge differs', 'K04:wire-out:W11 differs', 'K06:type differs', 'K10:ends asked', 'K05:gone asked'])
    expect(undone(before, doc)).toBe(toYaml(before))
  }, 60_000)
  it('and is as the list has it where a person says so', async () => {
    const before = freeze(await updated(hand, engine)), choose = Object.fromEntries((await compare(before, list)).changes.flatMap((c: any) => (c.options.includes('take') ? [[c.id, 'take']] : [])))
    const { doc, notes } = await take(before, list, { choose, make: true, colours: true })
    expect(await found(doc, { ...list, renamed: {} })).toEqual({ 'K02:length': ['asked', '600 mm', '600 mm', '650 mm'] })             // nobody can say which run grew
    expect([run(doc, 'S1')!.length_mm, wireOf(doc, 'W9').awg, doc.cables![0].type, row(doc, 'K05'), run(doc, 'S5')]).toEqual([400, 26, 'RG178', undefined, undefined])
    expect(doc.wires.find(w => w.signal === 'FAULT')).toMatchObject({ from: 'main-J4.1', to: 'payload-J1.1', awg: 26, color: 'BU' })
    expect([wireOf(doc, 'W3').color, wireOf(doc, 'W9').color, wireOf(doc, 'W27').color]).toEqual(['GN', 'WH', 'TQ'])                  // of a colour the list says nothing
    expect(doc.bindings!.find(b => b.connector === 'payload-J6')!.interface).toBe('payload-J6-2')
    expect(notes.join(' ')).not.toMatch(/no longer in the list/)
    expect(undone(before, doc)).toBe(toYaml(before))
  }, 60_000)
  it('changes nothing where nothing changed, and nothing that is not chosen', async () => {
    expect(await found(first, { text: FIRST })).toEqual({})
    const none = await take(first, { text: FIRST })
    expect([none.same, none.value.changed, none.notes[0]]).toEqual([true, [], 'The list changes nothing. 10 lines: 0 certain, 0 wait, 10 made.'])
    const { doc, value } = await take(hand, { text: THEN }, { choose: { 'K04:gauge': 'take' } })
    expect([value.changed, value.made]).toEqual([['K04:gauge'], []])
    expect(doc.wires).toEqual(hand.wires.map(w => (['W12', 'W13'].includes(w.id) ? { ...w, awg: 26, od_mm: 1 } : w)))
    expect([doc.topology, doc.connectors, doc.labels]).toEqual([hand.topology, hand.connectors, hand.labels])
    const plain = await did(hand, 'connections.take', { text: THEN }, { engine })                    // and none at all without choose
    expect([plain.doc.wires, plain.value.changed]).toEqual([hand.wires, []])
  })
})

describe('what becomes of the harness', () => {
  it('a cable goes to a connector that has a plug: the run and the wires go there, and the plug that is left has nothing', async () => {
    const doc = await all(first, [['connector.add', { pins: 2 }], ['wire.add', { from: 'J1.1', to: 'sensor-B-J3.1', awg: 28, od_mm: 0.95 }], ['segment.add', { from: 'J1', to: 'sensor-B-J3', length_mm: 90 }]])
    const r = await take(doc, { text: listed({ K08: 'K08;main;J8;sensor-B;J4;loose;28;220;0.95;;;' }) })
    expect(r.value.changed).toEqual(['K08:ends'])
    expect(r.doc.topology.segments.find(s => s.id === 'S8')!.between).toEqual(['main-J8', 'sensor-B-J4'])
    expect(ends(r.doc, 'W21', 'W22', 'W23', 'W24').map(e => e[1])).toEqual(['sensor-B-J4.3', 'sensor-B-J4.4', 'sensor-B-J4.1', 'sensor-B-J4.2'])
    expect(r.doc.wires.find(w => w.from === 'J1.1')!.to).toBe('sensor-B-J3.1')
    expect(r.doc.connectors.find(c => c.id === 'sensor-B-J4')!.pos).toBeTruthy()
  })
  it('a plug that goes along says where it goes, as its name says where it was, until it is back there', async () => {
    const there = listed({ K08: 'K08;main;J8;sensor-B;J4;loose;28;220;0.95;;;' }), plug = (doc: Doc) => doc.connectors.find(c => c.id === 'sensor-B-J3')!
    const { doc } = await take(first, { text: there })
    expect([plug(doc).label, plug(first).label]).toEqual(['for sensor-B.J4', undefined])
    expect((await take(doc, { text: there })).same).toBe(true)
    expect(plug((await take(doc, { text: FIRST })).doc)).toEqual(plug(first))
  })
  it('a coax whose line went is taken out, and made again with new numbers when the line is back', async () => {
    const other = first.connectors.find(c => c.id === 'main-J6')!, r = await take(first, { text: listed({ K06: null }) }, { choose: { 'K06:gone': 'take' } })
    expect([r.doc.cables, r.doc.connectors.some(c => c.id === 'main-J6'), row(r.doc, 'K06')]).toEqual([undefined, false, undefined])
    const back = await did(r.doc, 'connections.take', { text: FIRST, settle: { K06: { from: other.style!, to: other.style! } }, make: true }, { engine })
    expect(back.doc.cables).toEqual([expect.objectContaining({ kind: 'coax', type: 'RG178' })])
    expect(back.value.made[0].wires).toEqual(['W29'])                                  // no number is used twice
  })
  it('a wire a person took out comes back with a new number, in the twist of its cable', async () => {
    const less = (await did(first, 'items.delete', { ids: ['W15'] })).doc, r = await take(less, { text: FIRST }, { choose: { 'K05:wire-out:W15': 'take' }, colours: true })
    expect(wireOf(r.doc, 'W29')).toMatchObject({ from: 'main-J5.2', to: 'payload-J2.2', signal: 'CANL', color: 'YE', twist: wireOf(first, 'W14').twist })
    expect(row(r.doc, 'K05')!.made!.wires.map(w => w.id)).toEqual(['W14', 'W29', 'W16', 'W17'])
  })
  it('separate again, only the twist goes', async () => {
    const { doc } = await take(first, { text: listed({ K05: 'K05;main;J5;payload;J2;loose;28;450;0.95;;;' }) })
    expect(doc.wires).toEqual(first.wires.map(({ twist: _, ...w }) => w))
  })
  it('a bought cable is as long as the list says, and of its part', async () => {
    const as = (part: string, mm: number) => ({ text: listed({ K07: `K07;main;J7;payload;J4;finished;;${mm};;${part};;` }) })
    const bought = (await take(first, as('EX-7', 180))).doc, r = await take(bought, as('EX-8', 200))
    expect(r.value.changed).toEqual(['K07:length', 'K07:type'])
    expect(r.doc.finished_cables).toEqual([expect.objectContaining({ part: 'EX-8', length_mm: 200 })])
    expect(r.doc.topology.segments.find(s => s.between.includes('main-J7'))!.length_mm).toBe(200)
    expect(await found(r.doc, as('EX-8', 200))).toEqual({})
  })
})

describe('what a person signed', () => {
  it('is counted where it would have to be signed again, and an edit of a program signs nothing', async () => {
    const by = byPerson(TABLE), sign = async (doc: Doc, id: string, args: object = {}) => (await by({ doc, engine }, id, { ...args, by: 'A. Person', why: 'right' }) as { doc: Doc }).doc
    const { value } = await did(first, 'issues.list', {}, { engine }), open = value.issues.filter((i: any) => i.person_can_confirm)
    expect(open.map((i: any) => i.where)).toEqual(expect.arrayContaining(['W21', 'W22']))              // TX and TX on one wire
    let signed = first
    for (const { fingerprint } of open) signed = await sign(signed, 'finding.confirm', { fingerprint })
    const text = listed({ K08: 'K08;main;J8;sensor-B;J4;loose;28;220;0.95;;;' })
    expect((await compare(signed, { text })).lapse).toEqual({ confirmations: 2, review: false })
    expect((await compare(signed, { text: FIRST })).lapse).toEqual({ confirmations: 0, review: false })
    const reviewed = await sign((await did(signed, 'design.set', { revision: 'A' })).doc, 'review.record')
    expect((await compare(reviewed, { text })).lapse).toEqual({ confirmations: 2, review: true })
    expect((await compare(reviewed, { text, choose: false })).lapse).toEqual({ confirmations: 0, review: false })
    expect(await execute({ doc: signed, engine }, 'review.record', { by: 'A. Person', why: 'right' })).toMatchObject({ ok: false, code: 'needs-person' })
  })
})

describe('one comparison, and what was chosen of it', () => {
  const list = { text: THEN }
  it('does nothing if the design, the list or the boards are others now', async () => {
    const { token } = await compare(hand, list), other = (await did(hand, 'wire.set', { id: 'W1', color: 'BN' })).doc
    const stale = { ok: false, code: 'stale-comparison' }, call = { ...list, token, choose: true }
    expect(await execute({ doc: other, engine }, 'connections.take', call)).toMatchObject(stale)
    expect(await execute({ doc: hand, engine }, 'connections.take', { ...call, text: FIRST })).toMatchObject(stale)
    expect(await execute({ doc: hand, engine }, 'connections.take', { ...call, ...again })).toMatchObject(stale)
    expect(await execute({ doc: hand, engine }, 'connections.take', call)).toMatchObject({ ok: true })
  })
  refuses('connections.take', () => hand, [
    ['a choice without the comparison it is of', { text: THEN, choose: true }, 'bad-arguments', 'token'],
    ['an answer that is none', { text: THEN, token: 't', choose: { 'K01:gauge': 'yes' } }, 'bad-arguments'],
  ], () => ({ engine }))
  it('refuses a change that is not there, or cannot be done', async () => {
    const { token } = await compare(hand, list), call = (choose: object) => execute({ doc: hand, engine }, 'connections.take', { ...list, token, choose })
    expect(await call({ 'K01:colour': 'take' })).toMatchObject({ ok: false, code: 'bad-choice' })
    expect(await call({ 'K02:length': 'take' })).toMatchObject({ ok: false, code: 'bad-choice' })
  })
})

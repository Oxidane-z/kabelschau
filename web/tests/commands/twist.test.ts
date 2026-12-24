// Wires twisted together, and the differential pairs among them.
import { beforeAll, describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import { fromYaml, toYaml } from '../../src/files'
import { type Doc, type Wire, emptyDoc } from '../../src/model/types'
import type { Engine } from '../../src/commands/types'
import { type TestEngine, startEngine } from '../engine'
import { text } from './engine'
import { did, freeze, harness, refuses } from './help'

const six = (more: Record<string, unknown> = {}, wires: Partial<Wire>[] = []): Doc => harness({ loose_ends: [], labels: [], splices: [],
  connectors: [{ id: 'J1', pincount: 6, pos: [0, 0] }, { id: 'J2', pincount: 6, pos: [600, 0] }, { id: 'J3', pincount: 2, pos: [600, 400] }],
  wires: [1, 2, 3, 4, 5, 6].map((n, i) => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}`, awg: 24, ...wires[i] })), ...more })
const doc = six()
const groups = (d: Doc) => { const all: Record<string, string> = {}; for (const w of d.wires) if (w.twist) all[w.twist] = `${all[w.twist] ? `${all[w.twist]} ` : ''}${w.id}`; return all }
const run = async (d: Doc, ...steps: [string, unknown][]) => { let r = { doc: d } as Awaited<ReturnType<typeof did>>; for (const [id, args] of steps) r = await did(r.doc, id, args); return r }
/** T1 of W1 and W2, a pair with a turn of 20 mm; T2 of W3, W4 and W5, of which nothing else is known. */
const twisted = six({ twists: [{ id: 'T1', pitch_mm: 20, pair: true }] }, [{ twist: 'T1' }, { twist: 'T1' }, { twist: 'T2' }, { twist: 'T2' }, { twist: 'T2' }])
/** C1 has W1 to W4, K1 is a coax with W5, and W6 is loose. */
const cabled = six({ cables: [{ id: 'C1', type: '4-core', cores: 4 }, { id: 'K1', kind: 'coax', type: 'RG316' }] }, [{ cable: 'C1' }, { cable: 'C1' }, { cable: 'C1' }, { cable: 'C1' }, { cable: 'K1' }])

describe('wires.twist', () => {
  it('makes a group, which has an entry only if more is said of it', async () => {
    const r = await did(doc, 'wires.twist', { ids: ['W2', 'W1', 'W2'] })
    expect([r.value, groups(r.doc), r.doc.twists, r.doc.kabelschau, r.notes]).toEqual([{ twist: 'T1', wires: ['W1', 'W2'] }, { T1: 'W1 W2' }, undefined, 5, []])
    const more = await did(r.doc, 'wires.twist', { ids: ['W3', 'W4'], pitch_mm: 25, pair: true })
    expect([more.value.twist, groups(more.doc), more.doc.twists]).toEqual(['T2', { T1: 'W1 W2', T2: 'W3 W4' }, [{ id: 'T2', pitch_mm: 25, pair: true }]])
    expect(toYaml(more.doc)).toContain('twists:\n  - {id: T2, pitch_mm: 25, pair: true}\n')
  })
  it('says so where they are twisted like that already', async () => {
    expect(await did(twisted, 'wires.twist', { ids: ['W2', 'W1'] })).toMatchObject({ same: true, value: { twist: 'T1', wires: ['W1', 'W2'] } })
    expect((await did(twisted, 'wires.twist', { ids: ['W3', 'W4', 'W5'], pitch_mm: 30 })).doc.twists).toEqual([{ id: 'T1', pitch_mm: 20, pair: true }, { id: 'T2', pitch_mm: 30 }])
  })
  it('takes wires that are in no group into the one the others are in, whole', async () => {
    const r = await did(twisted, 'wires.twist', { ids: ['W3', 'W6'] })
    expect([r.value, groups(r.doc)]).toEqual([{ twist: 'T2', wires: ['W3', 'W4', 'W5', 'W6'] }, { T1: 'W1 W2', T2: 'W3 W4 W5 W6' }])
    expect(r.notes).toEqual(['W6 is twisted with W3, W4 and W5 now, in T2.'])
    const third = await did(twisted, 'wires.twist', { ids: ['W1', 'W6'] })
    expect([groups(third.doc).T1, third.doc.twists]).toEqual(['W1 W2 W6', [{ id: 'T1', pitch_mm: 20 }]])
    expect(third.notes).toEqual(['W6 is twisted with W1 and W2 now, in T1.', 'T1 is no differential pair any more: it has 3 wires.'])
  })
  it('makes a new group of a pair, of some of a group, and of wires of two groups', async () => {
    const pair = await did(twisted, 'wires.twist', { ids: ['W1', 'W6'], pair: true })
    expect([pair.value.twist, groups(pair.doc), pair.doc.twists]).toEqual(['T3', { T3: 'W1 W6', T2: 'W3 W4 W5' }, [{ id: 'T3', pair: true }]])
    expect(pair.notes).toEqual(['Twist T1 of W1 and W2 is gone, with its turn of 20 mm.'])
    const some = await did(twisted, 'wires.twist', { ids: ['W3', 'W4'] })
    expect([groups(some.doc), some.notes]).toEqual([{ T1: 'W1 W2', T3: 'W3 W4' }, ['Twist T2 of W3, W4 and W5 is gone.']])
    const both = await did(twisted, 'wires.twist', { ids: ['W2', 'W3'] })
    expect([groups(both.doc), both.notes]).toEqual([{ T3: 'W2 W3', T2: 'W4 W5' }, ['Twist T1 of W1 and W2 is gone, with its turn of 20 mm.', 'W3 is in twist T2 no more.']])
  })
  it('twists cores within their cable, so that it holds two pairs', async () => {
    const r = await run(cabled, ['wires.twist', { ids: ['W1', 'W2'], pair: true }], ['wires.twist', { ids: ['W3', 'W4'], pair: true }])
    expect([groups(r.doc), r.doc.cables, r.doc.wires.slice(0, 4).map(w => w.cable)]).toEqual([{ T1: 'W1 W2', T2: 'W3 W4' }, cabled.cables, ['C1', 'C1', 'C1', 'C1']])
  })
  it('takes wires listed with a run for loose ones, as the format does', async () => {
    const listed = six({}, [{ cable: 'S1' }, {}, { cable: 'S2' }])
    expect(groups((await did(listed, 'wires.twist', { ids: ['W1', 'W2', 'W3'] })).doc)).toEqual({ T1: 'W1 W2 W3' })
  })
  it('gives the number of a group that went to no other', async () => {
    const r = await run(doc, ['wires.twist', { ids: ['W1', 'W2'] }], ['wires.untwist', { ids: ['W1'] }], ['wires.twist', { ids: ['W1', 'W2'] }])
    expect(r.value.twist).toBe('T2')
  })
  refuses('wires.twist', cabled, [
    ['one wire', { ids: ['W6'] }, 'too-few', 'ids'], ['one wire named twice', { ids: ['W6', 'W6'] }, 'too-few', 'ids'], ['a wire that is not there', { ids: ['W1', 'W9'] }, 'not-found', 'W9'],
    ['a core with a loose wire', { ids: ['W1', 'W6'] }, 'not-one-cable', 'W6'], ['the centre conductor of a coax', { ids: ['W5', 'W6'] }, 'is-coax', 'W5'],
    ['a pair of three', { ids: ['W1', 'W2', 'W3'], pair: true }, 'not-two', 'pair'], ['a turn of no length', { ids: ['W1', 'W2'], pitch_mm: 0 }, 'bad-arguments', 'pitch_mm']])
  refuses('wires.twist', six({ cables: [{ id: 'C1', shield: true }, { id: 'C2' }] }, [{ cable: 'C1' }, { cable: 'C1', core: 's' }, { cable: 'C2' }]), [
    ['a shield', { ids: ['W1', 'W2'] }, 'is-shield', 'W2'], ['cores of two cables', { ids: ['W1', 'W3'] }, 'not-one-cable', 'W3']])
})

describe('wires.untwist', () => {
  it('takes wires out, and a group with one left goes', async () => {
    const r = await did(twisted, 'wires.untwist', { ids: ['W4', 'W6'] })
    expect([r.value, groups(r.doc), r.notes]).toEqual([{ wires: ['W4'], gone: [] }, { T1: 'W1 W2', T2: 'W3 W5' }, []])
    const all = await did(r.doc, 'wires.untwist', { ids: ['W1', 'W3', 'W5'] })
    expect([all.value, groups(all.doc), all.doc.twists, all.doc.kabelschau]).toEqual([{ wires: ['W1', 'W3', 'W5'], gone: ['T1', 'T2'] }, {}, undefined, 2])
    expect(all.notes).toEqual(['Twist T1 of W1 and W2 is gone, with its turn of 20 mm.'])
    expect(await did(all.doc, 'wires.untwist', { ids: ['W1'] })).toMatchObject({ same: true, notes: ['W1 is twisted with nothing.'] })
  })
  refuses('wires.untwist', twisted, [['a wire that is not there', { ids: ['W9'] }, 'not-found', 'W9']])
})

describe('twist.set', () => {
  it('says how long a turn is, and that it is a pair, and takes both away', async () => {
    const r = await run(doc, ['wires.twist', { ids: ['W1', 'W2'] }], ['twist.set', { id: 'T1', pitch_mm: 18.5, pair: true }])
    expect(r.doc.twists).toEqual([{ id: 'T1', pitch_mm: 18.5, pair: true }])
    expect((await did(r.doc, 'twist.set', { id: 'T1', pitch_mm: null })).doc.twists).toEqual([{ id: 'T1', pair: true }])
    const bare = await run(r.doc, ['twist.set', { id: 'T1', pitch_mm: null, pair: false }])
    expect([bare.doc.twists, groups(bare.doc)]).toEqual([undefined, { T1: 'W1 W2' }])
    expect(await did(bare.doc, 'twist.set', { id: 'T1', pair: false })).toMatchObject({ same: true })
  })
  it('keeps what else a file says of it, and takes away one that no wire is in', async () => {
    const said = { ...twisted, twists: [{ id: 'T1', pair: true, hand: 'S' }, { id: 'T7', pitch_mm: 9 }] } as Doc
    expect((await did(said, 'twist.set', { id: 'T1', pair: false })).doc.twists![0]).toEqual({ id: 'T1', hand: 'S' })
    expect((await did(said, 'twist.set', { id: 'T7', pitch_mm: null })).doc.twists).toEqual([{ id: 'T1', pair: true, hand: 'S' }])
  })
  refuses('twist.set', twisted, [['one that is not there', { id: 'T9', pitch_mm: 5 }, 'not-found', 'T9'], ['nothing to change', { id: 'T1' }, 'bad-arguments'],
    ['a pair of three wires', { id: 'T2', pair: true }, 'not-two', 'pair'], ['a turn of no length', { id: 'T1', pitch_mm: -4 }, 'bad-arguments', 'pitch_mm']])
})

describe('a pair', () => {
  it('of loose wires is a twist, and they stay loose wire', async () => {
    const r = await did(doc, 'wire.pair', { id: 'W1', with: 'W2' })
    expect([r.value, groups(r.doc), r.doc.twists, r.doc.cables, r.doc.wires.some(w => w.cable)]).toEqual([{ twist: 'T1' }, { T1: 'W1 W2' }, [{ id: 'T1', pair: true }], undefined, false])
    expect(await did(r.doc, 'wire.pair', { id: 'W2', with: 'W1' })).toMatchObject({ same: true, value: { twist: 'T1' } })
    const apart = await did(r.doc, 'wire.unpair', { id: 'W2' })
    expect([groups(apart.doc), apart.doc.twists, apart.doc.wires]).toEqual([{}, undefined, doc.wires])
  })
  it('of two wires that are twisted already is that twist, with what is known of it', async () => {
    const r = await run(doc, ['wires.twist', { ids: ['W1', 'W2'], pitch_mm: 20 }], ['wire.pair', { id: 'W1', with: 'W2' }])
    expect(r.doc.twists).toEqual([{ id: 'T1', pitch_mm: 20, pair: true }])
  })
  it('of two cores is in their cable, which loses nothing', async () => {
    const r = await run(cabled, ['wire.pair', { id: 'W1', with: 'W2' }], ['wire.pair', { id: 'W3', with: 'W4' }])
    expect([groups(r.doc), r.doc.cables]).toEqual([{ T1: 'W1 W2', T2: 'W3 W4' }, cabled.cables])
    expect((await did(r.doc, 'wire.unpair', { id: 'W3' })).doc.cables).toEqual(cabled.cables)
  })
  it('of a core and a loose wire takes the core out of its cable, if told to', async () => {
    expect(await execute({ doc: cabled }, 'wire.pair', { id: 'W1', with: 'W6' })).toMatchObject({ code: 'would-lose', message: expect.stringContaining('To pair them, W1 would leave cable C1.') })
    const r = await did(cabled, 'wire.pair', { id: 'W1', with: 'W6', accept_loss: true })
    expect([groups(r.doc), r.doc.wires[0].cable, r.doc.cables!.map(c => c.id)]).toEqual([{ T1: 'W1 W6' }, undefined, ['C1', 'K1']])
  })
  it('of a wire that is in another leaves that one, and says who is left', async () => {
    const r = await did(twisted, 'wire.pair', { id: 'W2', with: 'W6' })
    expect([groups(r.doc), r.doc.twists, r.notes]).toEqual([{ T3: 'W2 W6', T2: 'W3 W4 W5' }, [{ id: 'T3', pair: true }], ['W1 is no longer paired.', 'Twist T1 of W1 and W2 is gone, with its turn of 20 mm.']])
  })
  it('that is a cable stays one, and is taken apart as before', async () => {
    const old = six({ cables: [{ id: 'C1', type: 'differential pair', pair: true }] }, [{ cable: 'C1' }, { cable: 'C1' }])
    expect(await did(old, 'wire.pair', { id: 'W1', with: 'W2' })).toMatchObject({ same: true, value: { cable: 'C1' } })
    const apart = await did(old, 'wire.unpair', { id: 'W1' })
    expect([apart.doc.cables ?? [], apart.doc.wires.some(w => w.cable)]).toEqual([[], false])
    const other = await did(old, 'wire.pair', { id: 'W2', with: 'W3' })
    expect([groups(other.doc), other.doc.cables ?? [], other.notes]).toEqual([{ T1: 'W2 W3' }, [], ['W1 is no longer paired.']])
  })
  refuses('wire.pair', cabled, [['the centre conductor of a coax', { id: 'W5', with: 'W6' }, 'is-coax', 'W5']])
})

describe('a group stays right', () => {
  it('when one of its wires is deleted', async () => {
    const r = await did(twisted, 'wire.delete', { id: 'W1' })
    expect([groups(r.doc), r.doc.twists, r.value.gone]).toEqual([{ T2: 'W3 W4 W5' }, undefined, { wires: ['W1'], twists: ['T1'] }])
    expect(r.notes).toEqual(['Also taken away: twist T1.'])
    const bare = await run(doc, ['wires.twist', { ids: ['W1', 'W2'] }], ['wire.delete', { id: 'W1' }])          // one that nothing else is said of
    expect([bare.value.gone.twists, bare.doc.wires[0].twist]).toEqual([['T1'], undefined])
  })
  const only = 'Only loose wires, or cores of one cable, can be twisted together. '
  it('when one of its wires goes into a cable or out of one, and says so', async () => {
    const r = await did({ ...twisted, cables: [{ id: 'C1', type: '2-core' }] }, 'wire.set', { id: 'W1', cable: 'C1' })
    expect([groups(r.doc), r.doc.twists, r.notes]).toEqual([{ T2: 'W3 W4 W5' }, undefined, [`${only}Twist T1 of W1 and W2 is gone, with its turn of 20 mm.`]])
    const some = await did({ ...twisted, cables: [{ id: 'C1', type: '2-core' }] }, 'wires.set', { ids: ['W3'], cable: 'C1' })
    expect([groups(some.doc).T2, some.value.changed, some.notes]).toEqual(['W4 W5', ['W3'], ['Changed 1 wire: W3.', `${only}W3 is in twist T2 no more.`]])
    const pairs = (await run(cabled, ['wire.pair', { id: 'W1', with: 'W2' }])).doc
    expect(groups((await did(pairs, 'wire.set', { id: 'W2', cable: null })).doc)).toEqual({})
  })
  it('but not when all of them go together', async () => {
    const r = await did(twisted, 'wires.set', { ids: ['W1', 'W2'], cable: 'C9' })
    expect([groups(r.doc), r.doc.twists]).toEqual([groups(twisted), twisted.twists])
  })
  it('and one that a file has wrong is left for the checks to say, whatever else is changed', async () => {
    const apart = freeze({ ...twisted, cables: [{ id: 'C1' }], wires: twisted.wires.map(w => (w.id === 'W1' ? { ...w, cable: 'C1' } : w)) })
    expect(groups((await did(apart, 'wire.set', { id: 'W2', awg: 26 })).doc)).toEqual(groups(apart))
    expect(groups((await did(apart, 'wire.set', { id: 'W2', cable: 'C1' })).doc)).toEqual(groups(apart))             // which puts it right
  })
  it('when a wire that ended loose goes on to a pin of a new cable', async () => {
    const loose = harness({ cables: [{ id: 'C1' }], wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', twist: 'T1' }, { id: 'W4', from: 'J1.4', to: 'LE1', twist: 'T1' }] })
    expect(groups((await did(loose, 'wire.add', { from: 'LE1', to: 'J2.2' })).doc)).toEqual({ T1: 'W1 W4' })
    const r = await did(loose, 'wire.add', { from: 'LE1', to: 'J2.2', cable: 'C1' })
    expect([groups(r.doc), r.notes.at(-1)]).toEqual([{}, `${only}Twist T1 of W1 and W4 is gone.`])
  })
  it('when connectors are wired another way: ends that move keep it, a wire that goes is said first', async () => {
    const moved = await did(six({ connectors: [{ id: 'J1', pincount: 6, pos: [0, 0] }, { id: 'J2', pincount: 6, pos: [600, 0] }] , topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }] }, twists: twisted.twists }, twisted.wires.map(w => ({ twist: w.twist }))), 'connector.connect', { from: 'J1', to: 'J2', mapping: 'reversed' })
    expect([moved.value.kind, groups(moved.doc), moved.doc.twists]).toEqual(['remap', groups(twisted), twisted.twists])
    const two = harness({ loose_ends: [], labels: [], splices: [], connectors: [{ id: 'J1', pincount: 2, pos: [0, 0] }, { id: 'J2', pincount: 2, pos: [600, 0] }], topology: { nodes: [], segments: [{ id: 'S1', between: ['J1', 'J2'], length_mm: 100 }] },
      wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1', twist: 'T1' }, { id: 'W2', from: 'J1.1', to: 'J2.2', twist: 'T1' }] })
    const plan = await did(two, 'connector.connect', { from: 'J1', to: 'J2', mapping: 'straight', dry_run: true })
    expect([plan.same, plan.value.removed, plan.value.doubts.at(-1)]).toEqual([true, ['W2'], 'W1 and W2 are twisted together no more: twist T1 goes.'])
    expect(groups((await did(two, 'connector.connect', { from: 'J1', to: 'J2', mapping: 'straight', accept_loss: true })).doc)).toEqual({})
  })
})

describe('with the engine', () => {
  let real: TestEngine
  beforeAll(async () => { real = await startEngine() }, 60_000)
  it('a pair of loose wires is wire in the parts list, and no cable; what is made has nothing wrong with it', async () => {
    const r = await did(doc, 'wire.pair', { id: 'W1', with: 'W2' }), report = real.report(r.doc)
    expect(report.twists).toEqual([{ twist: 'T1', wires: ['W1', 'W2'], pair: true, pitch_mm: null, cable: '', take_up_percent: null }])
    expect([report.cut_cables, report.issues.filter(i => /twist/.test(i.code ?? ''))]).toEqual([[], []])
    expect(report.bom).toEqual(real.report(doc).bom)                                    // the control: as before they were a pair
    expect(report.cut_list.map(x => x.wire)).toEqual(['W1', 'W2', 'W3', 'W4', 'W5', 'W6'])
  })
  it('refuses what the engine calls wrong, and takes what it does not', async () => {
    const wrong = (d: Doc) => real.report(d).issues.some(i => i.code === 'bad-twist')
    const put = (d: Doc, ids: string[], pair = false) => ({ ...d, ...(pair && { twists: [{ id: 'T1', pair }] }), wires: d.wires.map(w => (ids.includes(w.id) ? { ...w, twist: 'T1' } : w)) }) as Doc
    for (const [d, ids, pair] of [[cabled, ['W1', 'W6']], [cabled, ['W1', 'W2', 'W3'], ], [doc, ['W1', 'W2', 'W3'], true], [doc, ['W1', 'W2'], true], [six({}, [{ cable: 'S1' }]), ['W1', 'W2']]] as [Doc, string[], boolean?][])
      expect([ids, (await execute({ doc: d }, 'wires.twist', { ids, ...(pair && { pair }) })).ok]).toEqual([ids, !wrong(put(d, ids, pair))])
  })
  it('a group keeps its wires when a revised board moves one of them to another pin', async () => {
    const board = (name: string) => ({ name: `${name}.kicad_pcb`, text: text(`tests/fixtures/kicad/${name}.kicad_pcb`) })
    const engine: Engine = { task: async (op, data, file) => real.ask(op, data, file) as never }, boards = [board('fc-rev-c')]
    const made = await did(emptyDoc(), 'board.harness', { boards: ['fc', 'sensor'].map(board), ends: [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }], length_mm: 300 }, { engine })
    const both = await did(made.doc, 'wires.twist', { ids: made.doc.wires.map(w => w.id), pitch_mm: 30 })
    const { value } = await did(both.doc, 'board.compare', { boards }, { engine }), follow = value.changes.filter((c: { options: string[] }) => c.options.includes('follow')).map((c: { id: string }) => [c.id, 'follow'])
    const r = await did(both.doc, 'board.update', { boards, token: value.token, decisions: Object.fromEntries(follow) }, { engine })
    expect(r.doc.wires.map(w => w.from + w.to)).not.toEqual(both.doc.wires.map(w => w.from + w.to))
    expect([groups(r.doc), r.doc.twists]).toEqual([groups(both.doc), [{ id: 'T1', pitch_mm: 30 }]])
  })
  it('wires.set takes a group', async () => {
    expect((await did(twisted, 'wires.set', { where: { twist: 'T2' }, color: 'RD' })).value.wires).toEqual(['W3', 'W4', 'W5'])
  })
  it('is written and read again', () => expect(groups(fromYaml(toYaml(twisted)))).toEqual(groups(twisted)))
})

// Wires, one and many.
import { beforeAll, describe, expect, it } from 'vitest'
import type { Doc } from '../../src/model/types'
import { COLOR_NAMES, knownColor } from '../../src/model/colors'
import { patchWire } from '../../src/model/edit'
import { execute } from '../../src/commands'
import { pairingLoses } from '../../src/commands/wire'
import { type TestEngine, startEngine } from '../engine'
import { did, harness, refuses, wireOf } from './help'

const doc = harness()

describe('wire.set: a wire has one size', () => {
  it('takes the diameter over the insulation with the size, but not of a shield', async () => {
    const r = await did(doc, 'wires.set', { where: { all: true }, awg: 28, od_mm: 0.6 })
    for (const w of r.doc.wires) expect(w).toMatchObject({ awg: 28, od_mm: 0.6 })
    expect((await did(r.doc, 'wire.set', { id: 'W1', od_mm: null })).doc.wires[0]).not.toHaveProperty('od_mm')
    const shield = { ...doc, cables: [{ id: 'C9', shield: true }], wires: doc.wires.map(w => (w.id === 'W2' ? { ...w, cable: 'C9', core: 's' } : w)) } as Doc
    expect(await execute({ doc: shield }, 'wires.set', { where: { all: true }, od_mm: 0.6 })).toMatchObject({ ok: false, code: 'is-core', where: 'od_mm', details: { shields: ['W2'] } })
    expect(await execute({ doc: shield }, 'wire.set', { id: 'W2', od_mm: 0.6 })).toMatchObject({ ok: false, code: 'is-core' })
  })
  it('awg takes mm2 away and says so, and the other way round', async () => {
    const a = await did(doc, 'wire.set', { id: 'W2', awg: 20 })
    expect(wireOf(a.doc, 'W2')).toEqual({ id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'GND', awg: 20 })
    expect(a.notes).toEqual(['W2 was 0.5 mm²: that is gone, since a wire has one size.'])
    const b = await did(a.doc, 'wire.set', { id: 'W2', mm2: 0.75 })
    expect(wireOf(b.doc, 'W2')).toMatchObject({ mm2: 0.75 })
    expect(wireOf(b.doc, 'W2')).not.toHaveProperty('awg')
    expect(b.notes).toEqual(['W2 was AWG 20: that is gone, since a wire has one size.'])
  })
  it('says nothing where there was none, and takes neither for the other when one is cleared', async () => {
    expect((await did(doc, 'wire.set', { id: 'W3', awg: 24 })).notes).toEqual([])
    const r = await did(doc, 'wire.set', { id: 'W2', awg: null })
    expect(wireOf(r.doc, 'W2').mm2).toBe(0.5)
    expect(r.notes).toEqual([])
  })
  it('puts right a wire that a file gives both, and names the one that went', async () => {
    const both = patchWire(doc, 'W1', { mm2: 0.34 })
    expect((await did(both, 'wire.set', { id: 'W1', awg: 24 })).notes).toEqual([expect.stringContaining('W1 was 0.34 mm²')])
    expect((await did(both, 'wire.set', { id: 'W1', mm2: 0.5 })).notes).toEqual([expect.stringContaining('W1 was AWG 22')])
  })
  it('says what it named that is not there', async () => {
    expect((await did(doc, 'wire.set', { id: 'W1', via: ['B1', 'S9', 'B7'] })).notes).toEqual(['via names S9 and B7, which the design does not have.'])
    expect((await did(doc, 'wire.set', { id: 'W1', cable: 'C1' })).notes).toEqual([expect.stringContaining('Cable C1 is new')])
    expect((await did(doc, 'wire.set', { id: 'W1', cable: 'S1' })).notes).toEqual([])                  // a run: loose wires listed with it
  })
  it('takes a colour it does not know, and says which are known', async () => {
    for (const color of ['red', 'ZZTOP', 'GNYE', '/']) {
      const r = await did(doc, 'wire.set', { id: 'W1', color })
      expect(wireOf(r.doc, 'W1').color).toBe(color)
      expect(r.notes).toEqual([`${color} is no colour code that is known. Known are ${Object.keys(COLOR_NAMES).join(', ')}, two with a stroke between them as GN/YE, and a hex colour as #ff8000.`])
    }
    expect((await did(doc, 'wires.set', { ids: ['W1', 'W2'], color: 'red' })).notes[1]).toContain('red is no colour code')
    expect((await did(doc, 'wire.add', { from: 'J1.3', to: 'J3.2', color: 'red' })).notes).toEqual([expect.stringContaining('red is no colour code')])
    for (const color of ['BU', 'gn/ye', 'RD:WH', 'WH-BN', '#ff8000', null]) expect((await did(doc, 'wire.set', { id: 'W1', color })).notes).toEqual([])
  })
  it('takes a diameter the terminals do not take, and says what they take', async () => {
    const t = (part: string, awg: [number, number], od_mm?: [number, number]) => ({ part, awg, ...(od_mm && { od_mm }) })
    const with_ = (terminals: unknown[], more = {}) => harness({ styles: [{ id: 'cs1', model: 'Pico', pincount: 4, terminals }],
      connectors: doc.connectors.map(c => (c.id === 'J3' ? c : { ...c, style: 'cs1', pincount: undefined })), ...more })
    const notes = async (d: Doc, od_mm: number, id = 'W1', more = {}) => (await did(d, 'wire.set', { id, od_mm, ...more })).notes
    const both = with_([t('T-1', [24, 20], [1, 1.7])])
    expect(await notes(both, 1.9)).toEqual(['The terminals of J1 and J2 take insulation of 1 to 1.7 mm, not 1.9 mm.'])
    expect(await notes(both, 0.9)).toHaveLength(1)
    for (const od of [1, 1.5, 1.7]) expect(await notes(both, od)).toEqual([])
    expect((await did(both, 'wires.set', { ids: ['W1', 'W3'], od_mm: 1.9 })).notes).toEqual(['Changed 2 wires: W1 and W3.', 'The terminals of J1 and J2 take insulation of 1 to 1.7 mm, not 1.9 mm.'])
    expect((await did(both, 'wire.add', { from: 'J1.3', to: 'J3.2', awg: 22, od_mm: 1.9 })).notes).toEqual(['The terminals of J1 take insulation of 1 to 1.7 mm, not 1.9 mm.'])
    // two wires fill a terminal together: one of them alone is not too thin
    expect((await did(both, 'wire.add', { from: 'J1.1', to: 'J3.2', od_mm: 0.9 })).notes).toEqual([])
    // one of them takes it, or does not say; the one for this size decides; and one that is named, alone
    const two = with_([t('T-1', [24, 20], [1, 1.7]), t('T-2', [30, 26], [0, 1])])
    expect(await notes(two, 1.9)).toEqual(['The terminals of J1 and J2 take insulation of 1 to 1.7 mm, not 1.9 mm.'])
    expect(await notes(two, 1.2, 'W1', { awg: 28 })).toEqual(['The terminals of J1 and J2 take insulation of at most 1 mm, not 1.2 mm.'])
    expect(await notes(two, 1.9, 'W1', { awg: null })).toEqual(['The terminals of J1 and J2 take insulation of 1 to 1.7 mm or at most 1 mm, not 1.9 mm.'])
    expect(await notes(two, 1.2, 'W1', { awg: null })).toEqual([])
    expect(await notes(two, 1.2, 'W1', { from_terminal: 'T-2', to_terminal: 'T-9' })).toEqual(['The terminals of J1 take insulation of at most 1 mm, not 1.2 mm.'])
    expect(await notes(with_([t('T-1', [24, 20], [1, 1.7]), t('T-3', [24, 20])]), 1.9)).toEqual([])
    expect(await notes(with_([t('T-1', [24, 20], [1, 1.7])], { finished_cables: [{ id: 'FC1', ends: ['J1', 'J2'] }] }), 1.9)).toEqual([])
    expect([await notes(doc, 9), await notes(both, 9, 'W1', { awg: 10 })]).toEqual([[], []])           // none listed; none for this size
  })
  refuses('wire.set', doc, [
    ['both sizes', { id: 'W1', awg: 22, mm2: 0.34 }, 'bad-gauge', 'mm2'],
    ['a terminal where there is no pin', { id: 'W4', to_terminal: 'T-1' }, 'no-pin', 'to_terminal'],
  ])
})

describe('wire.add', () => {
  it('joins two pins, and takes on what is on them already', async () => {
    const r = await did(doc, 'wire.add', { from: 'J1.01', to: 'J3.2', color: 'BU' })
    expect(r.value).toEqual({ wire: 'W6' })
    expect(r.select).toEqual({ kind: 'wire', id: 'W6' })
    expect(wireOf(r.doc, 'W6')).toEqual({ id: 'W6', from: 'J1.1', to: 'J3.2', signal: 'VCC', color: 'BU', awg: 22 })
    expect(r.doc.topology).toEqual(doc.topology)                       // no new way through a harness that has its runs
    expect(wireOf((await did(doc, 'wire.add', { from: 'J1.1', to: 'J3.2', mm2: 1 })).doc, 'W6')).not.toHaveProperty('awg')
  })
  it('adds a run between two connectors that have none, and names it', async () => {
    const loose = harness({ topology: { nodes: [], segments: [] }, splices: [], loose_ends: [], labels: [], wires: [] })
    const r = await did(loose, 'wire.add', { from: 'J1.1', to: 'J2.1' })
    expect(r.value).toEqual({ wire: 'W1', segment: 'S1' })
    expect(r.doc.topology.segments).toEqual([{ id: 'S1', between: ['J1', 'J2'], length_mm: null }])
    expect(r.notes).toEqual(['Added segment S1: set its length.'])
  })
  it('adds none where one of the two has a run already, and says that the wire has no way', async () => {
    const more = harness({ connectors: [...doc.connectors, { id: 'J4', pincount: 2, pos: [0, 700], exit: 'right' }] })
    const r = await did(more, 'wire.add', { from: 'J4.1', to: 'J1.3' })
    expect([r.value, r.doc.topology]).toEqual([{ wire: 'W6' }, more.topology])
    expect(r.notes).toEqual(['No segments lead from J4 to J1 yet, so W6 has no way to go: add a segment.'])
    expect((await did(more, 'wire.add', { from: 'SP1', to: 'J4.1' })).notes).toEqual(['No segments lead from SP1 to J4 yet, so W6 has no way to go: add a segment.'])
    expect((await did(more, 'wire.add', { from: 'LE1', to: 'J4.1' })).notes).toEqual(['W4 now ends at J4.1, and is loose there no more.', 'Added segment S4: set its length.'])                          // from where it was loose
    expect((await did((await did(more, 'segment.add', { from: 'J4', to: 'B1' })).doc, 'wire.add', { from: 'J4.1', to: 'J1.3' })).notes).toEqual([])
  })
  it('takes a wire that ends loose on to the pin, whichever is named first', async () => {
    for (const [from, to] of [['J3.1', 'LE1'], ['LE1', 'J3.1']]) {
      const r = await did(doc, 'wire.add', { from, to, signal: 'EN' })
      expect(r.value).toEqual({ wire: 'W4', joined: 'LE1' })
      expect(wireOf(r.doc, 'W4')).toEqual({ id: 'W4', from: 'J1.4', to: 'J3.1', signal: 'EN' })
      expect(r.doc).not.toHaveProperty('loose_ends')
      expect(r.doc.wires).toHaveLength(5)
    }
  })
  it('goes on to a splice, and to a pin its model names', async () => {
    const named = harness({ styles: [{ id: 'cs1', pincount: 4, pins: ['A', 'B', 'C', 'D'] }], connectors: [...doc.connectors.slice(0, 2), { id: 'J3', style: 'cs1', pos: [600, 400] }], wires: [], loose_ends: [], labels: [] })
    expect(wireOf((await did(named, 'wire.add', { from: 'SP1', to: 'J3.3' })).doc, 'W1')).toEqual({ id: 'W1', from: 'SP1', to: 'J3.C' })
  })
  refuses('wire.add', doc, [
    ['a connector that is not there', { from: 'J9.1', to: 'J1.1' }, 'not-found', 'J9.1'],
    ['a pin that is not there', { from: 'J1.1', to: 'J3.3' }, 'not-found', 'J3.3'],
    ['a connector in place of its pin', { from: 'J1', to: 'J3.1' }, 'not-found', 'J1'],
    ['one place at both ends', { from: 'J1.1', to: 'J1.01' }, 'same-place'],
    ['two ends that are joined', { from: 'J2.1', to: 'J1.1' }, 'already-joined', 'W1'],
    ['both sizes', { from: 'J1.1', to: 'J3.2', awg: 22, mm2: 0.34 }, 'bad-gauge'],
    ['a terminal at a splice', { from: 'J1.1', to: 'SP1', to_terminal: 'T-1' }, 'no-pin', 'to_terminal'],
    ['a terminal at the pin of the wire it joins, named for its other end', { from: 'LE1', to: 'SP1', to_terminal: 'T-1' }, 'no-pin', 'to_terminal'],
  ])
  refuses('wire.add', harness({ loose_ends: [{ id: 'LE1', at: 'B1' }, { id: 'LE2', at: 'B1' }], wires: [{ id: 'W1', from: 'J1.1', to: 'LE1' }, { id: 'W2', from: 'J1.2', to: 'LE2' }], labels: [] }),
    [['two loose ends', { from: 'LE1', to: 'LE2' }, 'loose']])
})

describe('wire.detach', () => {
  it('leaves the end loose where it was, without the terminal named for it', async () => {
    const r = await did(patchWire(doc, 'W1', { to_terminal: 'T-1' }), 'wire.detach', { id: 'W1', end: 'to' })
    expect(r.value).toEqual({ loose: 'LE2' })
    expect(r.select).toEqual({ kind: 'loose', id: 'LE2' })
    expect(r.doc.loose_ends).toContainEqual({ id: 'LE2', at: 'J2' })
    expect(wireOf(r.doc, 'W1')).toEqual({ ...wireOf(doc, 'W1'), to: 'LE2' })
    expect(r.notes).toEqual([expect.stringContaining('T-1')])
  })
  it('changes nothing where it is loose already', async () =>
    expect(await did(doc, 'wire.detach', { id: 'W4', end: 'to' })).toMatchObject({ same: true, value: { loose: 'LE1' } }))
  refuses('wire.detach', { ...doc, wires: [...doc.wires, { id: 'W9', from: 'nowhere', to: 'J1.1' }] }, [
    ['a wire that is not there', { id: 'W8', end: 'to' }, 'not-found', 'W8'], ['another end', { id: 'W1', end: 'middle' }, 'bad-arguments', 'end'], ['an end that is nowhere', { id: 'W9', end: 'from' }, 'no-place']])
})

describe('wire.pair', () => {
  it('twists the two together as a pair, and wire.unpair takes it apart', async () => {
    const r = await did(doc, 'wire.pair', { id: 'W1', with: 'W2' })
    expect(r.value).toEqual({ twist: 'T1' })
    expect([r.doc.twists, r.doc.cables]).toEqual([[{ id: 'T1', pair: true }], undefined])
    expect(r.doc.wires.filter(w => w.twist === 'T1').map(w => w.id)).toEqual(['W1', 'W2'])
    expect(await did(r.doc, 'wire.pair', { id: 'W2', with: 'W1' })).toMatchObject({ same: true, value: { twist: 'T1' } })
    const apart = await did(r.doc, 'wire.unpair', { id: 'W2' })
    expect(apart.doc.wires).toEqual(doc.wires)
    expect(await did(doc, 'wire.unpair', { id: 'W1' })).toMatchObject({ same: true, notes: ['W1 is in no pair.'] })
  })
  const three = harness({ wires: [1, 2, 3].map(n => ({ id: `W${n}`, from: `J1.${n}`, to: `J2.${n}` })), labels: [], loose_ends: [] })
  it('says which wire is left without its other half', async () => {
    const r = await did((await did(three, 'wire.pair', { id: 'W1', with: 'W2' })).doc, 'wire.pair', { id: 'W2', with: 'W3' })
    expect(r.value).toEqual({ twist: 'T2' })
    expect(wireOf(r.doc, 'W1').twist).toBeUndefined()
    expect(r.notes).toEqual(['W1 is no longer paired.'])
  })
  const cored: Doc = { ...three, cables: [{ id: 'C1', type: '3-core', part: 'X' }], wires: three.wires.map(w => ({ ...w, cable: 'C1' })) }
  const shielded: Doc = { ...three, cables: [{ id: 'C1', type: 'RG', shield: true, pair: true }], wires: three.wires.map(w => (w.id === 'W3' ? w : { ...w, cable: 'C1' })) }
  const mixed = patchWire(cored, 'W3', { cable: undefined })
  it('leaves two cores in their cable, and takes one out of it for a loose wire only if told to', async () => {
    expect((await did(cored, 'wire.pair', { id: 'W1', with: 'W2' })).doc.wires.map(w => [w.cable, w.twist])).toEqual([['C1', 'T1'], ['C1', 'T1'], ['C1', undefined]])
    expect((await did(mixed, 'wire.pair', { id: 'W1', with: 'W3', accept_loss: true })).doc.wires.map(w => [w.cable, w.twist])).toEqual([[undefined, 'T1'], ['C1', undefined], [undefined, 'T1']])
  })
  it('drops what is said of a pair only if told to', async () => expect((await did(shielded, 'wire.unpair', { id: 'W1', accept_loss: true })).doc.cables).toEqual([]))
  it('says what is lost in words, as the inspector does before it asks for it', async () => {
    expect([pairingLoses(mixed, 'W1', 'W3'), pairingLoses(cored, 'W1', 'W2')]).toEqual(['To pair them, W1 would leave cable C1.', ''])
    const said = { ...shielded, cables: [{ ...shielded.cables![0], shield_ends: [{ to: 'J1.4' }], part: 'P', od_mm: 5 }] }
    expect(pairingLoses(said, 'W1')).toBe('With the pair, what is said of cable C1 (type, shield, ends of the shield, part number and diameter) would go.')
    expect(await execute({ doc: said }, 'wire.unpair', { id: 'W1' })).toMatchObject({ message: `${pairingLoses(said, 'W1')} Call it with accept_loss: true to do it.` })
    expect([pairingLoses(doc, 'W1', 'W2'), pairingLoses(doc, 'W1')]).toEqual(['', ''])
  })
  refuses('wire.pair', doc, [
    ['a wire that is not there', { id: 'W1', with: 'W9' }, 'not-found', 'W9'], ['a wire with itself', { id: 'W1', with: 'W1' }, 'same-place'],
    ['wires between other places', { id: 'W1', with: 'W3' }, 'not-beside', 'W3']])
  refuses('wire.pair', mixed, [['to take a core out of its cable', { id: 'W1', with: 'W3' }, 'would-lose', 'accept_loss']])
  refuses('wire.unpair', shielded, [['to lose what is said of the cable', { id: 'W1' }, 'would-lose', 'accept_loss'], ['a wire that is not there', { id: 'W9' }, 'not-found', 'W9']])
})

describe('wire.delete', () => {
  it('takes its labels and its loose end, says so, and gives its number to no other', async () => {
    const r = await did(doc, 'wire.delete', { id: 'W4' })
    expect(r.value).toEqual({ gone: { wires: ['W4'], loose_ends: ['LE1'] } })
    expect(r.select).toBeNull()
    expect(r.notes).toEqual(['Also taken away: loose end LE1.'])
    const last = await did(doc, 'wire.delete', { id: 'W5' })
    expect((await did(last.doc, 'wire.add', { from: 'J1.1', to: 'J3.2' })).value.wire).toBe('W6')
  })
  refuses('wire.delete', doc, [['a wire that is not there', { id: 'W9' }, 'not-found', 'W9']])
})

describe('wires.set', () => {
  it('gives those named one size and colour, in one step, and says which had another', async () => {
    const r = await did(doc, 'wires.set', { ids: ['W2', 'W1', 'W2'], awg: 22, color: 'RD' })
    expect(r.value).toEqual({ wires: ['W2', 'W1'], changed: ['W2'] })
    expect(wireOf(r.doc, 'W2')).toEqual({ id: 'W2', from: 'J1.2', to: 'J2.2', signal: 'GND', awg: 22, color: 'RD' })
    expect(r.notes).toEqual(['Changed 1 wire: W2.', 'The size W2 had before is gone, since a wire has one size.'])
    expect(r.doc.wires.filter(w => !['W1', 'W2'].includes(w.id))).toEqual(doc.wires.filter(w => !['W1', 'W2'].includes(w.id)))
  })
  it.each([
    ['all', { all: true }, ['W1', 'W2', 'W3', 'W4', 'W5']],
    ['a connector', { connector: 'J3' }, ['W3', 'W5']],
    ['a pin, however it is written', { pin: 'J1.02' }, ['W2']],
    ['a signal', { signal: 'GND' }, ['W2', 'W5']],
    ['no size at all', { has_none: ['size'] }, ['W3', 'W4', 'W5']],
    ['no awg', { has_none: ['awg'] }, ['W2', 'W3', 'W4', 'W5']],
    ['two fields that are both not given', { has_none: ['size', 'signal'] }, ['W3', 'W4']],
    ['a segment that is the only way', { segment: 'S1' }, ['W1', 'W2', 'W3', 'W4']],
    ['another', { segment: 'S3' }, ['W3', 'W5']],
    ['all of it at once', { connector: 'J3', signal: 'GND', segment: 'S3', has_none: ['color'] }, ['W5']],
  ])('picks by %s', async (_, where, wires) => expect((await did(doc, 'wires.set', { where, extra_mm: 5 })).value.wires).toEqual(wires))
  it('picks the cores of a cable', async () => {
    const cabled = patchWire(patchWire(doc, 'W1', { cable: 'C1' }), 'W3', { cable: 'C1' })
    expect((await did(cabled, 'wires.set', { where: { cable: 'C1' }, awg: 26 })).value.wires).toEqual(['W1', 'W3'])
  })
  it('counts the way over a segment and back, where via asks for it', async () => {
    const back = patchWire(harness({ wires: [{ id: 'W1', from: 'J1.1', to: 'J2.1' }], labels: [], loose_ends: [] }), 'W1', { via: ['J3'] })
    expect((await did(back, 'wires.set', { where: { segment: 'S3' }, awg: 26 })).value.wires).toEqual(['W1'])
  })
  it('changes nothing where they are like that already, and says so', async () =>
    expect(await did(doc, 'wires.set', { where: { signal: 'VCC' }, awg: 22 })).toMatchObject({ same: true, value: { wires: ['W1'], changed: [] }, notes: ['1 wire is like that already.'] }))
  const ring = harness({ topology: { nodes: [{ id: 'B1', pos: [300, 200] }], segments: [...doc.topology.segments, { id: 'S4', between: ['J1', 'J2'], length_mm: 250 }] } })
  refuses('wires.set', doc, [
    ['a filter that fits no wire', { where: { signal: 'CAN_H' }, awg: 22 }, 'no-match', 'where'],
    ['a wire that is not there', { ids: ['W1', 'W9'], awg: 22 }, 'not-found', 'W9'],
    ['ids and where', { ids: ['W1'], where: { all: true }, awg: 22 }, 'bad-arguments', 'where'],
    ['neither', { awg: 22, color: 'RD' }, 'bad-arguments', 'ids'],
    ['nothing to change', { ids: ['W1'], where: { all: true } }, 'bad-arguments'],
    ['a filter that says nothing', { where: {}, awg: 22 }, 'bad-arguments', 'where'],
    ['no wires named', { ids: [], awg: 22 }, 'bad-arguments', 'ids'],
    ['both sizes', { where: { all: true }, awg: 22, mm2: 0.34 }, 'bad-gauge', 'mm2'],
    ['a connector that is not there', { where: { connector: 'J9' }, awg: 22 }, 'not-found', 'J9'],
    ['a segment that is not there', { where: { segment: 'S9' }, awg: 22 }, 'not-found', 'S9'],
    ['a pin that is not there', { where: { pin: 'J3.9' }, awg: 22 }, 'not-found', 'J3.9'],
    ['a field it does not know', { where: { has_none: ['gauge'] }, awg: 22 }, 'bad-arguments', 'where.has_none[0]'],
  ])
  refuses('wires.set', { ...doc, wires: [] }, [['a design without wires', { where: { all: true }, awg: 22 }, 'no-match']])
  refuses('wires.set', doc, [['ids with nothing to change', { ids: ['W1'] }, 'bad-arguments']])
  refuses('wires.set', ring, [['to guess the way where there are two', { where: { segment: 'S1' }, awg: 22 }, 'needs-route', 'where.segment']])
  refuses('wires.set', doc, [['to say what is on one net', { where: { net: 'GND' }, awg: 22 }, 'needs-route', 'where.net']])

  describe('with the engine', () => {
    let real: TestEngine
    beforeAll(async () => { real = await startEngine() }, 60_000)
    const engine = { task: async (op: string, data: unknown) => { expect(op).toBe('report'); return real.report(data as Doc) as never } }
    it('wires.find knows the way, and gives the ids to wires.set', async () => {
      // by S4 it is 250 mm from J1 to J2, and by S1 and S2 300: only W3 and W4 take S1
      expect((await did(ring, 'wires.find', { where: { segment: 'S1' } }, { engine })).value).toEqual({ wires: ['W3', 'W4'] })
      expect((await did(ring, 'wires.find', { where: { segment: 'S4', has_none: ['mm2'] } }, { engine })).value).toEqual({ wires: ['W1'] })
    })
    it('what the design alone tells is what the engine finds', async () => {
      for (const s of doc.topology.segments.map(x => x.id)) {
        const alone = (await did(doc, 'wires.set', { where: { segment: s }, extra_mm: 1 })).value.wires
        expect(alone).toEqual((await did(doc, 'wires.find', { where: { segment: s } }, { engine })).value.wires)
      }
    })
    it('wires.find knows the nets, by their name or by what is on them', async () => {
      const mated = harness({ connectors: [...doc.connectors, { id: 'J4', pincount: 2, pos: [0, 700], exit: 'right' }], mates: [{ from: 'J3', to: 'J4', pins: { 2: '1' } }],
        wires: [...doc.wires, { id: 'W6', from: 'J4.1', to: 'SP1' }, { id: 'W7', from: 'J4.2', to: 'J2.4', signal: 'SCL' }] })
      const on = async (net: string, more = {}) => (await did(mated, 'wires.find', { where: { net, ...more } }, { engine })).value.wires
      expect(real.report(mated).nets.map(n => [n.name, n.wires])).toEqual([['VCC', ['W1']], ['GND', ['W2']], ['net-3', ['W3']], ['net-4', ['W4']], ['GND#2', ['W5', 'W6']], ['SCL', ['W7']]])
      expect([await on('GND'), await on('GND#2'), await on('J3.2'), await on('J4.01'), await on('SP1'), await on('LE1')]).toEqual([['W2'], ['W5', 'W6'], ['W5', 'W6'], ['W5', 'W6'], ['W5', 'W6'], ['W4']])
      expect(await on('J3.2', { has_none: ['signal'] })).toEqual(['W6'])
    })
    refuses('wires.find', doc, [['a net that is not there', { where: { net: 'CAN_H' } }, 'not-found', 'where.net'], ['a pin with no wire', { where: { net: 'J2.4' } }, 'no-match', 'where']], () => ({ engine }))
    it('the colours that are known are those of the engine', () => {
      const says = (color: string) => real.report({ ...doc, wires: [{ ...doc.wires[0], color }] } as Doc).issues.find(i => i.code === 'unknown-color')?.message
      expect(/known code \(([A-Z ]+)\)/.exec(says('red')!)![1].split(' ')).toEqual(Object.keys(COLOR_NAMES).sort())
      for (const c of ['red', 'GNYE', 'ZZTOP', '/', 'GN/YE', 'rd', 'RD:WH', 'WH-BN', '#1', ' BK ', 'BK/', 'constructor'])
        expect([c, knownColor(c)]).toEqual([c, says(c) === undefined])
    })
    it('what is said of a diameter is what the engine finds of it', async () => {
      const d = (from: string, od: number, awg: number, named?: string) => harness({ wires: [{ id: 'W1', from, to: 'J3.1', awg, od_mm: od + 1, ...(named && { from_terminal: named }) }], loose_ends: [], labels: [],
        connectors: doc.connectors.map(c => (c.id === 'J1' ? { ...c, style: 'cs1', pincount: undefined } : c)),
        styles: [{ id: 'cs1', model: 'Pico', pincount: 4, terminals: [{ part: 'T-1', awg: [24, 20], od_mm: [1, 1.7] }, { part: 'T-2', awg: [30, 24], od_mm: [0, 1] }] }] })
      for (const awg of [20, 24, 28]) for (const od of [0.5, 1, 1.3, 1.7, 2]) for (const named of [undefined, 'T-1', 'T-2']) {
        if (named && (named === 'T-1') !== (awg <= 24)) continue                 // for another size: that is said, and not the diameter
        const r = await did(d('J1.1', od, awg, named), 'wire.set', { id: 'W1', od_mm: od }), said = real.report(r.doc), found = said.issues.some(i => i.code === 'no-terminal-for-diameter') || [...said.release.blocking, ...said.release.review].some(f => f.rule === 'terminal-misfit')
        expect([awg, od, named, r.notes.length > 0]).toEqual([awg, od, named, found])
      }
    })
    it('a size changed by a command is never two', async () => {
      const codes = (d: Doc) => real.report(d).issues.map(i => i.code)
      expect(codes(patchWire(doc, 'W2', { awg: 20 }))).toContain('bad-gauge')          // as the edit alone leaves it
      expect(codes((await did(doc, 'wire.set', { id: 'W2', awg: 20 })).doc)).not.toContain('bad-gauge')
      expect(codes((await did(doc, 'wires.set', { where: { all: true }, awg: 20 })).doc)).not.toContain('bad-gauge')
    })
    refuses('wires.find', ring, [['a filter that fits no wire', { where: { signal: 'CAN_H' } }, 'no-match']], () => ({ engine }))
    refuses('wires.find', ring, [['without the engine', { where: { all: true } }, 'no-engine']])
  })
})

// wires.set-rows: several wires, each with values of its own, as a table or a paste into one gives them.
import { describe, expect, it } from 'vitest'
import { execute } from '../../src/commands'
import type { WrongCell } from '../../src/commands/rows'
import { fromYaml } from '../../src/files'
import { toCoax } from '../../src/model/coax'
import { patchWire } from '../../src/model/edit'
import type { Doc } from '../../src/model/types'
import { text } from './engine'
import { did, freeze, harness, refuses, wireOf } from './help'

const doc = harness(), SET = 'wires.set-rows'
const set = (d: Doc, ...rows: object[]) => did(d, SET, { rows })
/** Every cell a call is refused for, as `row field code`, and the answer. */
async function wrong(d: Doc, ...rows: object[]) {
  const r = await execute({ doc: freeze(d) }, SET, { rows })
  if (r.ok) throw new Error('it was done')
  expect(r.code).toBe('bad-rows')
  const cells = (r.details as { cells: WrongCell[] }).cells
  for (const c of cells) expect(c.message).toMatch(/^\S.*[.]$/)
  return { r, cells, short: cells.map(c => `${c.row} ${c.field} ${c.code}`) }
}

describe('rows of wires', () => {
  it('each get what their row says, in one step', async () => {
    const r = await set(doc, { id: 'W1', color: 'BK', awg: 24 }, { id: 'W3', signal: 'SDA', od_mm: 1.2, extra_mm: 5, via: ['B1'] }, { id: 'W2', signal: null, awg: 20 })
    expect(wireOf(r.doc, 'W1')).toEqual({ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'VCC', color: 'BK', awg: 24 })
    expect(wireOf(r.doc, 'W3')).toEqual({ id: 'W3', from: 'J1.3', to: 'J3.1', signal: 'SDA', od_mm: 1.2, extra_mm: 5, via: ['B1'] })
    expect(wireOf(r.doc, 'W2')).toEqual({ id: 'W2', from: 'J1.2', to: 'J2.2', awg: 20 })
    expect(r.value).toEqual({ wires: ['W1', 'W3', 'W2'], added: [], changed: ['W1', 'W3', 'W2'] })
    expect(r.notes).toEqual(['Changed 3 wires: W1, W3 and W2.', 'The size W2 had before is gone, since a wire has one size.'])
    expect(r.select).toBeUndefined()
  })
  it('that say what is there already change nothing', async () => {
    const r = await set(doc, { id: 'W1', from: 'J1.01', to: 'J2.1', color: 'RD' }, { id: 'W4', to: null })
    expect([r.same, r.value.changed, r.notes]).toEqual([true, [], ['Every wire is like that already.']])
  })
  it('with no id are new wires, by the same rules as one drawn', async () => {
    const r = await set(doc, { from: 'J2.3', to: 'J3.2', color: 'GN/YE', awg: 26 }, { id: 'W1', signal: 'V5' })
    expect(r.value).toEqual({ wires: ['W6', 'W1'], added: ['W6'], changed: ['W1'] })
    expect(wireOf(r.doc, 'W6')).toMatchObject({ from: 'J2.3', to: 'J3.2', color: 'GN/YE', awg: 26 })
    expect(r.notes[0]).toBe('Changed 1 wire: W1. Added 1 wire: W6.')
    // one to a loose end is the wire that ended there, as wire.add has it
    const joined = await set(doc, { from: 'J2.3', to: 'LE1', color: 'WH' })
    expect(joined.value).toEqual({ wires: ['W4'], added: [], changed: ['W4'] })
    expect([wireOf(joined.doc, 'W4').to, joined.doc.loose_ends]).toEqual(['J2.3', undefined])
  })
  it('take what is not given where wire.add takes it', async () => {
    const r = await set(doc, { from: 'J1.2', to: 'J2.3' }), one = await did(doc, 'wire.add', { from: 'J1.2', to: 'J2.3' })
    expect(wireOf(r.doc, 'W6')).toEqual(wireOf(one.doc, 'W6'))
    expect(wireOf(r.doc, 'W6').signal).toBe('GND')
  })
  it('between connectors with no segment yet get one, once', async () => {
    const bare = { ...doc, wires: [], topology: { nodes: [], segments: [] }, splices: [], loose_ends: [], labels: [] }
    const r = await set(bare, { from: 'J1.1', to: 'J2.1' }, { from: 'J1.2', to: 'J2.2' })
    expect(r.doc.topology.segments.map(s => s.between)).toEqual([['J1', 'J2']])
    expect(r.value.added).toEqual(['W1', 'W2'])
  })
  it('can be tried first', async () => {
    const r = await did(doc, SET, { rows: [{ id: 'W1', color: 'BK' }, { from: 'J2.3', to: 'J3.2' }], dry_run: true })
    expect([r.same, r.value]).toEqual([true, { wires: ['W1', 'W6'], added: ['W6'], changed: ['W1'] }])
  })
  it('put into one cable together stay twisted', async () => {
    const twisted = (await did(doc, 'wires.twist', { ids: ['W1', 'W2'], pitch_mm: 20 })).doc
    const both = await set(twisted, { id: 'W1', cable: 'C1', color: 'RD' }, { id: 'W2', cable: 'C1', color: 'BK' })
    expect([wireOf(both.doc, 'W1').twist, wireOf(both.doc, 'W2').twist, both.doc.twists]).toEqual(['T1', 'T1', [{ id: 'T1', pitch_mm: 20 }]])
    expect((await set(twisted, { id: 'W1', cable: 'C1' })).notes.join(' ')).toContain('Twist T1 of W1 and W2 is gone')
  })
  it('say what wire.set says of them', async () => {
    const r = await set(doc, { id: 'W1', color: 'mauve' }, { id: 'W2', color: 'mauve', cable: 'C7' })
    expect(r.notes.slice(1)).toEqual([expect.stringContaining('mauve is no colour code that is known.'), 'Cable C7 is new: say what it is by its type or part number.'])
  })
})

describe('an end', () => {
  const named = patchWire(patchWire(doc, 'W1', { from_terminal: 'T-1', to_terminal: 'T-2' }), 'W2', { to_terminal: 'T-3' })
  it('on another pin of its connector keeps its label and its terminal', async () => {
    const r = await set(named, { id: 'W1', from: 'J1.2' }, { id: 'W2', from: 'J1.1' })                    // two that change places
    expect(wireOf(r.doc, 'W1')).toEqual({ ...wireOf(named, 'W1'), from: 'J1.2' })
    expect(wireOf(r.doc, 'W2')).toEqual({ ...wireOf(named, 'W2'), from: 'J1.1' })
    expect([r.doc.labels, r.doc.topology]).toEqual([named.labels, named.topology])
  })
  it('on another connector is what it is after wire.detach and wire.add', async () => {
    const r = await set(named, { id: 'W1', to: 'J3.2' }), off = await did(named, 'wire.detach', { id: 'W1', end: 'to' }), on = await did(off.doc, 'wire.add', { from: off.value.loose, to: 'J3.2' })
    const { last: _, ...both } = on.doc                                 // but for the number of the loose end there was in between
    expect(r.doc).toEqual(both)
    expect(r.doc.labels).toEqual(named.labels)
    expect(r.notes).toEqual(['The terminal T-2 named for W1.to is gone.'])
  })
  it('both of them at once, the wire turned round', async () => {
    const r = await set(doc, { id: 'W1', from: 'J2.1', to: 'J1.1' })
    expect(wireOf(r.doc, 'W1')).toMatchObject({ from: 'J2.1', to: 'J1.1' })
    expect(r.doc.loose_ends).toEqual(doc.loose_ends)
  })
  it('taken away is loose where it was', async () => {
    const r = await set(named, { id: 'W1', to: '' })
    expect([wireOf(r.doc, 'W1').to, r.doc.loose_ends]).toEqual(['LE2', [{ id: 'LE1', at: 'B1' }, { id: 'LE2', at: 'J2' }]])
    expect(r.notes).toEqual(['W1 ends loose at J2 now, as LE2.', 'The terminal T-2 named for W1.to is gone.'])
  })
  it('that was loose goes to a pin or a splice, and the loose end is gone', async () => {
    expect((await set(doc, { id: 'W4', to: 'SP1' })).doc.loose_ends).toBeUndefined()
    const far = { ...doc, connectors: [...doc.connectors, { id: 'J4', pincount: 1, pos: [900, 0] as [number, number] }] }, r = await set(far, { id: 'W4', to: 'J4.1' })
    expect(r.doc.topology.segments.at(-1)).toMatchObject({ between: ['B1', 'J4'] })
    expect(r.notes).toEqual(['Added segment S4: set its length.'])
  })
  it('takes the shield on its pin with it', async () => {
    const shield = fromYaml(text('tests/fixtures/editor/shield-follow.yaml'))
    const r = await set(shield, { id: 'W1', from: 'fc-J1.4' }, { id: 'W4', from: 'fc-J1.1' })
    expect(r.doc.cables![0].shield_ends).toEqual([{ to: 'fc-J1.1' }])
    expect(r.notes).toContain('The shield of C1 went with its wire from fc-J1.4 to fc-J1.1.')
    // off that connector it stays, as it does when the end is detached
    expect((await set(shield, { id: 'W4', from: null })).doc.cables![0].shield_ends).toEqual([{ to: 'fc-J1.4' }])
  })
  it('of a wire of a finished cable moves as any other', async () => {
    const r = await set(fromYaml(text('tests/fixtures/editor/finished-cable.yaml')), { id: 'W5', to: 'B1.3' })
    expect(wireOf(r.doc, 'W5')).toMatchObject({ from: 'A2.4', to: 'B1.3', awg: 24, color: 'RD' })
  })
})

describe('what is refused', () => {
  it('is every cell that is wrong, and nothing is done', async () => {
    const { r, cells, short } = await wrong(doc, { id: 'W1', from: 'J1.9', to: 'J7.1', color: 'BK' }, { id: 'W99', signal: 'x' }, { id: 'W2', awg: 24, mm2: 0.5 }, { from: 'J2.3' }, { from: 'J1.1', to: 'J2.9' }, { id: 'W2', signal: 'y' })
    expect(short).toEqual(['0 from not-found', '0 to not-found', '1 id not-found', '2 mm2 bad-gauge', '3 to bad-arguments', '4 to not-found', '5 id bad-arguments'])
    expect(cells[0]).toEqual({ row: 0, wire: 'W1', field: 'from', code: 'not-found', message: 'J1 has no pin 9. Its pins are 1, 2, 3 and 4.' })
    expect(r).toMatchObject({ where: 'rows[0].from', message: '7 cells are wrong, so nothing is changed. The first: J1 has no pin 9. Its pins are 1, 2, 3 and 4.' })
    expect(r).not.toHaveProperty('doc')
  })
  it('has a row whose other end would do', async () => {
    expect((await wrong(doc, { id: 'W1', from: 'J2.1', to: 'J9.1' }, { from: 'J1.1', to: 'J2.1' })).short).toEqual(['0 to not-found'])
  })
  it('is said by itself where it is one', async () => {
    expect((await wrong(doc, { id: 'W1', from: 'J9.1' })).r.message).toBe('There is no pin, splice or loose end J9.1. A pin is written with its connector, as J1.3.')
  })
  it('has two ends on one place, or two wires between two', async () => {
    expect((await wrong(doc, { id: 'W1', to: 'J1.1' })).short).toEqual(['0 to same-place'])
    expect((await wrong(doc, { id: 'W1', from: 'J1.2', to: 'J2.2' })).short).toEqual(['0 to already-joined'])
    expect((await wrong(doc, { id: 'W1', from: 'J1.3', to: 'J2.3' }, { id: 'W2', from: 'J1.3', to: 'J2.3' })).short).toEqual(['1 to already-joined'])
    expect((await wrong(doc, { from: 'J1.1', to: 'J2.1' })).short).toEqual(['0 to already-joined'])
    // where the one that was there leaves in the same step, the place is free
    expect((await set(doc, { id: 'W1', to: 'J2.3' }, { from: 'J1.1', to: 'J2.1' })).value.added).toEqual(['W6'])
  })
  it('has two wires joined at a loose end', async () => {
    expect((await wrong(doc, { id: 'W1', to: 'LE1' })).short).toEqual(['0 to loose'])
    const free = { ...doc, loose_ends: [...doc.loose_ends!, { id: 'LE2', at: 'J2' }] }
    expect(wireOf((await set(free, { id: 'W1', to: 'LE2' })).doc, 'W1').to).toBe('LE2')
    expect((await wrong(free, { id: 'W1', to: 'LE2' }, { id: 'W2', to: 'LE2' })).short).toEqual(['1 to loose'])
  })
  it('is what a coax or a shield does not have, as with wire.set', async () => {
    const coax = toCoax(doc, 'W3', 'C1', 'RG316')
    const { cells, short } = await wrong(coax, { id: 'W3', color: 'RD', awg: 24, od_mm: 2 }, { id: 'W1', cable: 'C1' }, { id: 'W2', awg: 24 })
    expect(short).toEqual(['0 color is-coax', '0 awg is-coax', '0 od_mm is-coax', '1 cable is-coax'])
    expect(cells[1].message).toBe('W3 is the centre conductor of coax C1, with no gauge of its own: the type or the part number of the cable says what it is. Leave awg out, or make it loose first, with wire.uncoax.')
    expect((await wrong(coax, { id: 'W3', cable: null })).short).toEqual(['0 cable is-coax'])
    expect((await set(coax, { id: 'W3', signal: 'RF', extra_mm: 3, color: null })).value.changed).toEqual(['W3'])
    const drain = { ...doc, cables: [{ id: 'C1', shield: true }], wires: doc.wires.map(w => (w.id === 'W1' ? { ...w, cable: 'C1', core: 's' as const } : w)) }
    expect((await wrong(drain, { id: 'W1', od_mm: 2 })).short).toEqual(['0 od_mm is-core'])
  })
  refuses(SET, doc, [['no rows', { rows: [] }, 'bad-arguments', 'rows'], ['a number that is none', { rows: [{ id: 'W1', awg: 'AWG 24' }] }, 'bad-arguments', 'rows[0].awg'],
    ['what is no field of it', { rows: [{ id: 'W1', part: 'X' }] }, 'bad-arguments', 'rows[0].part']])
})

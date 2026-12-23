// The commands for boards, with the real engine: what is read of them, a harness between two, a third
// board, and a board that was revised.
import { beforeAll, describe, expect, it } from 'vitest'
import { COMMANDS, execute, executeAll } from '../../src/commands'
import type { Context, Engine } from '../../src/commands/types'
import { type Doc, emptyDoc } from '../../src/model/types'
import { projectOf } from '../../src/project'
import { commandEngine, text } from './engine'

let engine: Engine
const kicad = (name: string) => ({ name: `${name}.kicad_pcb`, text: text(`tests/fixtures/kicad/${name}.kicad_pcb`) })
const fc = kicad('fc'), sensor = kicad('sensor')
const run = async <T = any>(id: string, args: object, doc: Doc = emptyDoc(), more: Partial<Context> = {}) => await execute({ doc, engine, ...more }, id, args) as { ok: boolean; code?: string; message: string; where?: string; doc?: Doc; value: T; notes?: string[]; details?: any }
const pcb = [fc, sensor], ends = [{ board: 0, ref: 'J1' }, { board: 1, ref: 'J1' }]
beforeAll(async () => { ({ engine } = await commandEngine()) }, 60_000)

describe('boards', () => {
  it('are read into their connectors, with the pins, and the housings that mate them', async () => {
    const { value } = await run('board.list', { boards: pcb })
    expect(value.boards.map((b: any) => [b.board, b.name, b.connectors.length > 0])).toEqual([[0, 'fc', true], [1, 'sensor', true]])
    const j1 = value.boards[0].connectors.find((c: any) => c.ref === 'J1')
    expect(j1.pins[0]).toMatchObject({ pin: '1', state: 'net' })
    expect(j1.housings[0]).toMatchObject({ id: expect.any(String), why: expect.arrayContaining(['pitch 1.00 mm']) })
  })
  it('may be given as file.read answered them', async () => {
    const read = await run('file.read', fc)
    expect(read.value).toMatchObject({ format: 'kicad-pcb', board: { name: 'fc' } })
    const again = await run('board.list', { boards: [{ board: read.value.board }] })
    expect(again.value.boards).toEqual((await run('board.list', { boards: [fc] })).value.boards)
  })
  it('that are none are refused, with which one', async () => {
    expect(await run('board.list', { boards: [fc, { name: 'a.yaml', text: 'kabelschau: 2\nname: A\n' }] })).toMatchObject({ ok: false, code: 'not-a-board', where: 'boards[1]' })
    expect(await run('board.list', { boards: [{ name: 'a' }] })).toMatchObject({ code: 'bad-arguments', where: 'boards[0].text' })
    expect(await run('board.list', { boards: [{ board: { name: 'x' } }] })).toMatchObject({ code: 'bad-arguments', where: 'boards[0].board' })
    expect(await run('board.list', { boards: pcb }, emptyDoc(), { engine: undefined })).toMatchObject({ code: 'no-engine' })
  })
  it('have wires proposed between them by the names of their nets, each with why', async () => {
    const { value } = await run('board.propose', { boards: pcb, a: ends[0], b: ends[1] })
    expect(value.wires.length).toBeGreaterThan(1)
    for (const w of value.wires) expect(w).toMatchObject({ from: expect.any(String), to: expect.any(String), net: expect.any(String), basis: expect.any(String) })
    expect(value.sizes.length).toBeGreaterThan(0)
    expect(value.insulation_mm).toEqual([[0.4, 0.8]])                                                           // both housings' terminals take it
    expect(await run('board.propose', { boards: pcb, a: { board: 0, ref: 'J99' }, b: ends[1] })).toMatchObject({ code: 'not-found', where: 'a.ref', details: { connectors: expect.arrayContaining(['J1']) } })
    expect(await run('board.propose', { boards: pcb, a: { connector: 'X9' }, b: ends[1] })).toMatchObject({ code: 'not-found', where: 'a' })
  })
})

describe('a harness between boards', () => {
  it('has the wires proposed and what is given; the answer says what is left open', async () => {
    const { value: { wires, sizes } } = await run('board.propose', { boards: pcb, a: ends[0], b: ends[1] })
    const bare = await run('board.harness', { boards: pcb, ends })
    expect(bare.doc!.wires).toHaveLength(wires.length)
    expect(bare.value.missing).toEqual(['the length', expect.stringContaining('gauge'), expect.stringContaining('colour'), 'the insulation diameter'])
    expect(bare.doc!.topology.segments[0].length_mm ?? null).toBeNull()                                        // never made up
    const whole = await run('board.harness', { boards: pcb, ends, length_mm: 300, awg: sizes[0], od_mm: 0.6, colours: true, name: 'Loom' })
    expect(whole.value).toEqual({ wires: wires.length, missing: [], name: 'Loom' })
    expect(whole.doc!.topology.segments[0].length_mm).toBe(300)
    for (const w of whole.doc!.wires) expect(w).toMatchObject({ awg: sizes[0], od_mm: 0.6, color: expect.any(String) })
    expect(await run('board.harness', { boards: pcb, ends, awg: sizes[0], od_mm: 1.5 })).toMatchObject({ code: 'no-terminal-for-diameter', message: expect.stringContaining('0.4 to 0.8 mm') })
    expect(whole.doc!.devices).toHaveLength(2)
    expect(whole.doc!.bindings).toHaveLength(2)
  })
  it('has just the wires a call names, each with its own gauge and colour', async () => {
    const { value: { wires: [w], sizes } } = await run('board.propose', { boards: pcb, a: ends[0], b: ends[1] })
    const r = await run('board.harness', { boards: pcb, ends, awg: sizes[0], wires: [{ from: w.from, to: w.to, color: 'VT', awg: sizes.at(-1) }] })
    expect(r.doc!.wires).toMatchObject([{ color: 'VT', awg: sizes.at(-1) }])
    // what was proposed can be given back as it is
    expect((await run('board.harness', { boards: pcb, ends, wires: [{ ...w, color: 'VT' }] })).doc!.wires).toMatchObject([{ color: 'VT' }])
    expect(await run('board.harness', { boards: pcb, ends, wires: [{ from: '99', to: w.to }] })).toMatchObject({ code: 'not-found', where: 'wires[0].from' })
    expect(await run('board.harness', { boards: pcb, ends, wires: [w, w].map(({ from, to }) => ({ from, to })) })).toMatchObject({ code: 'pin-taken', where: 'wires[1]' })
    expect(await run('board.harness', { boards: pcb, ends, awg: 4 })).toMatchObject({ code: 'unfit-gauge', details: { sizes } })
    expect(await run('board.harness', { boards: pcb, ends: [...ends, ends[0]] })).toMatchObject({ code: 'bad-arguments', where: 'ends' })
    expect(await run('board.harness', { boards: pcb, ends: [{ ...ends[0], housing: 'none-such' }, ends[1]] })).toMatchObject({ code: 'not-found' })
  })
  it('goes beside what is open where there are several, and is refused where there is no room for it', async () => {
    const { doc } = await run('board.harness', { boards: pcb, ends })
    expect(await run('board.harness', { boards: pcb, ends }, doc)).toMatchObject({ code: 'no-project' })
    let p = projectOf([['a', doc!]])
    const r = await run('board.harness', { boards: pcb, ends, name: 'Second' }, doc, { project: { now: () => p, update: f => (p = f(p)) } })
    expect(r).not.toHaveProperty('doc')
    expect(p.order).toHaveLength(2)
    expect([p.current, p.hists[p.current].doc.name]).toEqual([r.value.harness, 'Second'])
    expect(p.hists.a.doc).toBe(doc)
  })
  it('is not made as one of several calls: it may open another harness', async () => {
    expect(await executeAll({ doc: emptyDoc(), engine }, [{ id: 'board.harness', args: { boards: pcb, ends } }])).toMatchObject({ code: 'not-in-batch', call: 0 })
  })
})

describe('a board added to a harness', () => {
  it('is wired to the connector whose nets fit best, on a run of its own', async () => {
    const { doc } = await run('board.harness', { boards: pcb, ends, length_mm: 300 })
    const before = structuredClone(doc!)
    const r = await run('board.add', { boards: [sensor], end: ends[0], length_mm: 120, colours: true }, doc)
    expect(r).toMatchObject({ ok: true, value: { device: 'sensor-2', missing: [expect.stringContaining('gauge'), 'the insulation diameter'] }, select: { kind: 'connector' } })
    expect(r.doc!.connectors).toHaveLength(3)
    expect(r.doc!.topology.segments.find(s => s.id === r.value.run)).toMatchObject({ length_mm: 120 })
    expect(r.doc!.wires).toHaveLength(doc!.wires.length + r.value.wires.length)
    expect(doc).toEqual(before)
    const known = await run('board.add', { boards: [sensor], end: ends[0], length_mm: 120, od_mm: 0.6 }, doc)
    expect(known.doc!.wires.filter(w => known.value.wires.includes(w.id)).map(w => w.od_mm)).toEqual(known.value.wires.map(() => 0.6))
    expect(await run('board.add', { boards: [sensor], end: ends[0], to: 'X77' }, doc)).toMatchObject({ code: 'not-found', where: 'to' })
    expect(await run('board.add', { boards: [sensor], end: ends[0], at: 'N77' }, doc)).toMatchObject({ code: 'not-found', where: 'at' })
    expect(await run('board.add', { boards: [sensor], end: { ...ends[0], device: 'fc' } }, doc)).toMatchObject({ code: 'other-board', where: 'end.device' })
    expect(await run('board.add', { boards: [sensor], end: ends[0] })).toMatchObject({ code: 'nothing-to-add-to' })
  })
})

describe('a board that was revised', () => {
  it('is compared first, and then taken over as decided, by the token of that comparison', async () => {
    const { doc } = await run('board.harness', { boards: pcb, ends, length_mm: 300 })
    const boards = [kicad('fc-rev-c')], { value } = await run('board.compare', { boards }, doc)
    expect(value).toMatchObject({ token: expect.any(String), ready: true })
    expect(value).not.toHaveProperty('boards')
    expect(value.changes.length).toBeGreaterThan(0)
    const moved = value.changes.find((c: any) => c.options.includes('follow'))
    const r = await run('board.update', { boards, token: value.token, decisions: { [moved.id]: 'follow' } }, doc)
    expect(r.value.applied).toContain(moved.id)
    expect(r.doc).not.toEqual(doc)
    expect(await run('board.update', { boards, token: 'another' }, doc)).toMatchObject({ code: 'stale-comparison' })
    expect(await run('board.update', { boards, token: value.token, decisions: { nothing: 'keep' } }, doc)).toMatchObject({ code: 'bad-decision' })
    expect(await run('board.update', { boards }, doc)).toMatchObject({ code: 'bad-arguments', where: 'token' })
    // the comparison is of the design as it was: a change to it makes the token old
    expect(await run('board.update', { boards, token: value.token }, { ...doc!, name: 'x', wires: doc!.wires.slice(1) })).toMatchObject({ code: 'stale-comparison' })
  })
})

it('every board command is there', () => { expect(Object.keys(COMMANDS).filter(id => id.startsWith('board.'))).toEqual(['board.list', 'board.propose', 'board.harness', 'board.add', 'board.compare', 'board.update']) })

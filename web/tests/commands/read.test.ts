import { beforeAll, describe, expect, it } from 'vitest'
import { COMMANDS, execute, executeAll } from '../../src/commands'
import type { Engine } from '../../src/commands/types'
import { fromYaml } from '../../src/files'
import { asFile } from '../../src/model/normalize'
import { namedIn, search } from '../../src/model/search'
import type { TestEngine } from '../engine'
import { commandEngine, text } from './engine'

let engine: Engine, python: TestEngine
const doc = fromYaml(text('tests/fixtures/editor/package-fc.yaml'))
const run = async (id: string, args: object = {}, d = doc) => await execute({ doc: d, engine }, id, args) as any
beforeAll(async () => { ({ engine, python } = await commandEngine()) }, 60_000)

describe('the design', () => {
  it('is answered in the form of its file, all of it or the sections asked for', async () => {
    expect((await run('design.get', { pictures: true })).value.design).toEqual(JSON.parse(JSON.stringify(asFile(doc))))
    const some = (await run('design.get', { sections: ['wires', 'nothing'] })).value.design
    expect(some).toEqual({ wires: doc.wires })
    // a section that is not there is named, with those that are: it may be written wrongly
    expect((await run('design.get', { sections: ['wires', 'nets'] })).notes).toEqual([expect.stringMatching(/^Not in this design: nets\. It has .*\bconnectors, .*\bwires\b/)])
    expect((await run('design.get', { sections: ['wires'] })).notes).toBeUndefined()
    const withPicture = { ...doc, styles: [{ id: 'p', image: 'data:image/png;base64,AAAA' }] }
    expect((await run('design.get', {}, withPicture)).value.design.styles).toEqual([{ id: 'p' }])
  })
  it('is a copy: what a program does with the answer changes no design', async () => {
    const before = structuredClone(doc), { value } = await run('design.get')
    value.design.wires[0].signal = 'CHANGED'
    value.design.connectors.length = 0
    const { value: { found } } = await run('find', { text: doc.wires[0].id })
    found[0].item.signal = 'CHANGED'
    expect(doc).toEqual(before)
  })
  it('may be read when it is released, and between the edits of several calls', async () => {
    expect(await execute({ doc, released: 'A' }, 'design.get', {})).toMatchObject({ ok: true })
    const id = doc.wires[0].id, r = await executeAll({ doc }, [{ id: 'wire.set', args: { id, signal: 'NEW' } }, { id: 'find', args: { text: 'NEW', kinds: ['signal'] } }]) as any
    expect(r.value[1].found).toMatchObject([{ kind: 'signal', id: 'NEW', wires: [id] }])
  })
})

describe('the report', () => {
  it('is the engine\'s, all of it or the sections asked for', async () => {
    const all = python.report(doc)
    expect((await run('report.get')).value.report).toEqual(all)
    expect((await run('report.get', { sections: ['bom', 'cut_list'] })).value.report).toEqual({ bom: all.bom, cut_list: all.cut_list })
    expect(await run('report.get', { sections: ['prices'] })).toMatchObject({ code: 'bad-arguments', where: 'sections[0]' })
    // every section the engine answers can be asked for by name
    expect(COMMANDS['report.get'].args.properties.sections.items!.enum).toEqual(expect.arrayContaining(Object.keys(all)))
  })
  it('has its issues listed, by level, code and item, with where the design stands', async () => {
    const d = { ...doc, wires: doc.wires.map((w, i) => (i ? w : { ...w, awg: undefined, mm2: undefined, color: undefined })) }, w = d.wires[0].id
    const all = (await run('issues.list', {}, d)).value, report = python.report(d)
    expect(all.issues).toHaveLength(report.issues.length)
    expect([all.errors, all.warnings]).toEqual(['error', 'warning'].map(l => report.issues.filter(i => i.level === l).length))
    expect(all.state).toBe(report.release!.state)
    const mine = (await run('issues.list', { where: w }, d)).value.issues
    expect(mine.length).toBeGreaterThan(0)
    for (const i of mine) expect([i.where.split('.')[0], ...(i.wires ?? [])]).toContain(w)
    expect((await run('issues.list', { level: 'error' }, d)).value.issues.every((i: any) => i.level === 'error')).toBe(true)
    expect((await run('issues.list', { code: mine[0].code }, d)).value.issues.every((i: any) => i.code === mine[0].code)).toBe(true)
  })
})

describe('the electrical rules', () => {
  it('say of how many nets they can say nothing, which is no issue', async () => {
    const open = async (d: typeof doc) => (await run('issues.list', { level: 'error' }, d)).value.nets_not_judged
    const nets = (await run('report.get', { sections: ['system'] })).value.report.system.nets
    expect(await open(doc)).toBe(nets.filter((n: any) => n.erc.state === 'not-enough-data').length)
    const bare = { ...doc, devices: doc.devices!.map(d => ({ ...d, interfaces: d.interfaces.map(i => ({ ...i, pins: i.pins.map(({ pin, net }) => ({ pin, net })) })) })) } as typeof doc
    expect(await open(bare)).toBe(nets.length)
    expect(await open({ ...doc, devices: [], bindings: [] })).toBe(0)             // no board, no pin declared: the rules have nothing to look at
  })
})

describe('find', () => {
  const find = async (what: string, more: object = {}) => (await run('find', { text: what, ...more })).value
  it('answers what is called exactly that first, then what starts with it, then what has it in it', async () => {
    const wires = { ...doc, wires: ['W12', 'W1', 'W2', 'XW1'].map(id => ({ ...doc.wires[0], id, signal: 'S' })) }
    expect((await run('find', { text: 'w1', kinds: ['wire'] }, wires)).value.found.map((f: any) => f.id)).toEqual(['W1', 'W12', 'XW1'])
  })
  it('knows connectors, wires, cables, signals, parts, runs, splices and boards', async () => {
    const c = doc.connectors[0], w = doc.wires.find(x => x.signal)!, s = doc.topology.segments[0], d = doc.devices![0], style = doc.styles.find(x => x.part)!
    expect((await find(c.id, { kinds: ['connector'] })).found[0]).toMatchObject({ kind: 'connector', id: c.id, item: { id: c.id } })
    expect((await find(w.signal!, { kinds: ['wire'] })).found.map((f: any) => f.id)).toContain(w.id)
    expect((await find(w.signal!, { kinds: ['signal'] })).found[0]).toMatchObject({ id: w.signal, wires: expect.arrayContaining([w.id]) })
    expect((await find(s.id, { kinds: ['segment'] })).found[0].id).toBe(s.id)
    expect((await find(d.id, { kinds: ['board'] })).found[0].id).toBe(d.id)
    expect((await find(style.part!, { kinds: ['part'] })).found[0]).toMatchObject({ kind: 'part', id: style.part, used_by: expect.any(Array) })
    const cabled = { ...doc, cables: [{ id: 'C9', type: 'LiYCY' }], splices: [{ id: 'SP1', at: 'N1', label: 'ground' }] }
    expect((await run('find', { text: 'liycy' }, cabled)).value.found[0]).toMatchObject({ kind: 'cable', id: 'C9' })
    expect((await run('find', { text: 'ground', kinds: ['splice'] }, cabled)).value.found[0].id).toBe('SP1')
  })
  it('has a whole word before the start of one, and that before the middle of one', async () => {
    const labelled = { ...doc, connectors: [['A', 'overcan'], ['B', 'main canbus'], ['C', 'main CAN']].map(([id, label]) => ({ ...doc.connectors[0], id, label })) }
    expect((await run('find', { text: 'can', kinds: ['connector'] }, labelled)).value.found.map((f: any) => f.id)).toEqual(['C', 'B', 'A'])
  })
  it('knows branch nodes, loose ends, labels and finished cables too', async () => {
    const more = { ...doc, topology: { ...doc.topology, nodes: [{ id: 'N9', pos: [0, 0] as [number, number] }] }, loose_ends: [{ id: 'LE1', at: 'N9', goes_to: 'chassis stud' }], labels: [{ id: 'L1', text: 'to the hub', where: doc.wires[0].id }], finished_cables: [{ id: 'FC1', ends: [doc.connectors[0].id, doc.connectors[1].id], part: 'PATCH-9' }] }
    for (const [text, kind, id] of [['n9', 'node', 'N9'], ['stud', 'loose', 'LE1'], ['the hub', 'label', 'L1'], ['patch-9', 'finished-cable', 'FC1']])
      expect((await run('find', { text, kinds: [kind] }, more)).value.found[0]).toMatchObject({ kind, id })
  })
  it('finds and orders as the search of the editor does: both ask the same function', async () => {
    for (const text of ['j1', 'gnd', '1', '.', 'jst']) {
      const { found, total } = await find(text, { limit: 1000 }), hits = search(namedIn(doc), text)
      expect([total, found.map((f: any) => [f.kind, f.id])]).toEqual([hits.length, hits.map(h => [h.found.kind, h.found.id])])
      expect(total).toBeGreaterThan(0)
    }
  })
  it('answers as many as asked for, and says how many there are', async () => {
    const r = await find('.', { limit: 2 })
    expect(r.found).toHaveLength(2)
    expect(r.total).toBeGreaterThan(2)
    expect(await find('no such thing')).toEqual({ found: [], total: 0 })
  })
})

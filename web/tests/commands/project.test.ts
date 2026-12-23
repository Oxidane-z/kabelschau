// The harnesses side by side, as commands: what a script in Node holds is what the editor holds (project.ts).
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { execute, executeAll } from '../../src/commands'
import { isBlank } from '../../src/commands/project'
import type { Context, Engine } from '../../src/commands/types'
import { fromYaml, toYaml } from '../../src/files'
import { emptyDoc } from '../../src/model/types'
import { type Project, addDoc, commitDoc, projectOf } from '../../src/project'
import { isBlank as storeIsBlank } from '../../src/store'
import { commandEngine, text } from './engine'

let engine: Engine, p: Project
const cable = fromYaml(text('tests/fixtures/editor/finished-cable.yaml')), joints = fromYaml(text('tests/fixtures/editor/joints.yaml'))
const project = { now: () => p, update: (f: (p: Project) => Project) => (p = f(p)) }
const run = async (id: string, args: object = {}, more: Partial<Context> = {}) => await execute({ doc: p.hists[p.current].doc, engine, project, ...more }, id, args) as any
const names = () => p.order.map(id => p.hists[id].doc.name)
beforeAll(async () => { ({ engine } = await commandEngine()) }, 60_000)
beforeEach(() => { p = projectOf([['a', cable], ['b', joints]], 'a') })

describe('the list of harnesses', () => {
  it('is answered in its order, with which one is open', async () => {
    expect((await run('project.list')).value.harnesses).toMatchObject([{ id: 'a', name: cable.name, connectors: cable.connectors.length, open: true }, { id: 'b', wires: joints.wires.length, open: false }])
  })
  it('is changed one step at a time', async () => {
    expect((await run('project.select', { id: 'b' })).value).toEqual({ harness: 'b', name: joints.name })
    expect((await run('project.rename', { id: 'a', name: 'First' })).value.harness).toBe('b')
    expect(names()).toEqual(['First', joints.name])
    expect((await run('project.duplicate', { id: 'a' })).value.name).toBe('First copy')
    expect(names()).toEqual(['First', 'First copy', joints.name])
    expect((await run('project.move', { id: 'b', to: 'a' })).value.harnesses.map((h: any) => h.name)).toEqual([joints.name, 'First', 'First copy'])
    const made = await run('project.new', { name: 'Empty' })
    expect(p.hists[made.value.harness].doc).toMatchObject({ name: 'Empty', connectors: [], styles: p.hists.a.doc.styles })
  })
  it('loses a harness that has something in it only where that is accepted', async () => {
    const before = p
    expect(await run('project.delete', { id: 'b' })).toMatchObject({ code: 'would-lose', where: 'b', message: expect.stringContaining(joints.name) })
    expect(p).toBe(before)
    expect(await run('project.delete', { id: 'b', accept_loss: true })).toMatchObject({ ok: true })
    expect(p.order).toEqual(['a'])
    const { value } = await run('project.new')
    expect(await run('project.delete', { id: value.harness })).toMatchObject({ ok: true })                      // nothing in it to lose
  })
  it('is undone and redone, a step at a time', async () => {
    expect(await run('project.undo')).toMatchObject({ code: 'nothing-to-undo' })
    p = commitDoc(p, { ...cable, name: 'Changed' })
    expect((await run('project.undo')).value.name).toBe(cable.name)
    expect(await run('project.redo', {}, { released: 'A' })).toMatchObject({ code: 'released' })
    expect((await run('project.redo')).value.name).toBe('Changed')
    expect(await run('project.redo')).toMatchObject({ code: 'nothing-to-redo' })
  })
  it('refuses a harness that is not there, and all of it where there is only one design', async () => {
    const calls: [string, object][] = [['project.select', { id: 'z' }], ['project.rename', { id: 'z', name: 'n' }], ['project.duplicate', { id: 'z' }], ['project.move', { id: 'a', to: 'z' }], ['project.delete', { id: 'z' }]]
    for (const [id, args] of calls) expect(await run(id, args), id).toMatchObject({ code: 'not-found', where: 'z' })
    for (const [id, args] of [...calls, ['project.list', {}], ['project.new', {}], ['project.undo', {}], ['project.redo', {}], ['project.split', {}], ['project.summary', {}], ['file.write-all', {}]] as [string, object][])
      expect(await run(id, args, { project: undefined }), id).toMatchObject({ code: 'no-project' })
  })
  it('says a design is empty as the store does', () => {
    for (const d of [emptyDoc(), cable, { ...emptyDoc(), unread: [] }, { ...emptyDoc(), wires: cable.wires }]) expect(isBlank(d)).toBe(storeIsBlank(d))
  })
})

describe('a design opened', () => {
  const open = (args: object, more?: Partial<Context>) => run('project.open', args, more)
  it('goes beside the open one, or in its place where that is empty', async () => {
    const r = await open({ text: toYaml(joints) })
    expect(r.value).toMatchObject({ format: 'kabelschau-3', left_out: [] })
    expect(p.order).toHaveLength(3)
    expect(p.current).toBe(r.value.harness)
    p = projectOf([['e', emptyDoc()]])
    expect((await open({ text: toYaml(joints) })).value.harness).toBe('e')
    expect(p.hists.e.doc).toEqual(fromYaml(toYaml(joints)))
    expect(p.hists.e.past).toHaveLength(1)                                                                     // one step to undo
  })
  it('is answered where there is no list, and only an empty design to replace', async () => {
    const r = await open({ text: toYaml(joints) }, { project: undefined, doc: emptyDoc() })
    expect(r.doc).toEqual(fromYaml(toYaml(joints)))
    expect(await open({ text: toYaml(joints) }, { project: undefined })).toMatchObject({ code: 'no-project' })
  })
  it('may be given as data, as design.get answers it', async () => {
    const { value: { design } } = await run('design.get', {}, { doc: joints })
    await open({ design })
    expect(toYaml(p.hists[p.current].doc).split('\n').slice(2)).toEqual(toYaml(joints).split('\n').slice(2))    // but for its name, which is taken
    expect(await open({ design: { connectors: { X1: { type: 'JST' } }, cables: {}, connections: [] } })).toMatchObject({ code: 'bad-arguments', where: 'design' })
    expect(await open({ design, text: 'x' })).toMatchObject({ code: 'bad-arguments', where: 'design' })
  })
  it('is refused for a file that is none, with why', async () => {
    const before = p
    expect(await open({ name: 'fc.kicad_pcb', text: text('tests/fixtures/kicad/fc.kicad_pcb') })).toMatchObject({ code: 'not-a-design', message: expect.stringContaining('board.harness') })
    expect(await open({ text: text('tests/fixtures/formats/v5.yaml').replace(/kabelschau: *\d+/, 'kabelschau: 99') })).toMatchObject({ ok: false })
    expect(await open({ text: text('tests/fixtures/formats/broken.yaml') })).toMatchObject({ ok: false, details: { issues: [expect.anything()] } })
    expect(await open({})).toMatchObject({ code: 'bad-arguments' })
    expect(await open({ base64: '%%%' })).toMatchObject({ code: 'bad-arguments', where: 'base64' })
    expect(p).toBe(before)
  })
  it('of the first format is converted', async () => {
    const r = await open({ text: text('tests/fixtures/formats/v1.yaml'), name: 'old.yaml' })
    expect(r).toMatchObject({ ok: true, value: { format: 'kabelschau-1' } })
    expect(p.hists[p.current].doc.wires.length).toBeGreaterThan(0)
    expect(await open({ text: text('tests/fixtures/formats/v1.yaml') }, { engine: undefined })).toMatchObject({ code: 'no-engine' })
  })
  it('of another program is opened with what that leaves out only where it is accepted', async () => {
    const issues = [{ level: 'warning', code: 'left-out', where: 'W1', message: 'The note of W1 is left out.', refs: [] }]
    const fake: Engine = { task: async op => (op === 'import-wireviz' ? { document: JSON.parse(JSON.stringify(joints)), issues } : null) as never }
    const wireviz = { text: text('tests/fixtures/wireviz/mate.yml'), name: 'mate.yml' }
    expect(await open(wireviz, { engine: fake })).toMatchObject({ code: 'would-lose', details: { left_out: issues } })
    expect(p.order).toHaveLength(2)
    expect(await open({ ...wireviz, accept_loss: true }, { engine: fake })).toMatchObject({ ok: true, value: { left_out: ['The note of W1 is left out.'] } })
    expect(p.order).toHaveLength(3)
    // an Altium wiring diagram, by the real engine
    const loom = await open({ base64: (await import('./engine')).base64('tests/fixtures/altium/loom.WirDoc'), name: 'loom.WirDoc', accept_loss: true })
    expect(loom).toMatchObject({ ok: true, value: { format: 'altium-wiring' } })
  })
})

describe('a system split into its networks', () => {
  const system = fromYaml(text('examples/move-iiia/harness.yaml')), networks = new Set(system.topology.segments.map(s => s.network).filter(Boolean))
  it('is several harnesses beside it, summed up together, and against the design they were split from', async () => {
    p = projectOf([['s', system]])
    const r = await run('project.split')
    expect(r.value.harnesses).toHaveLength(networks.size)
    expect(p.order).toHaveLength(networks.size + 1)
    expect(p.hists.s.doc).toBe(system)
    expect(p.current).toBe(r.value.harnesses[0].id)
    const s = await run('project.summary')
    expect(s.value.networks.map((n: any) => n.network).sort()).toEqual([...networks].sort())
    expect(s.value.missing).toEqual([])
    expect(s.value).toHaveProperty('diff')
    expect(await run('project.split')).toMatchObject({ code: 'split-already' })
    const cuts = await run('file.write-assembly-cut-list')
    if (s.value.formal) expect(cuts.value.text.split('\n')[0]).toMatch(/^network,wire/)
    else expect(cuts).toMatchObject({ code: 'not-ready' })
    expect(await run('project.delete', { id: 's', accept_loss: true })).toMatchObject({ ok: true })
    expect((await run('project.summary')).value).not.toHaveProperty('diff')
  })
  it('is refused where there is one network', async () => {
    expect(await run('project.split')).toMatchObject({ code: 'one-network' })
    expect(await run('project.summary')).toMatchObject({ code: 'no-networks' })
  })
  it('opens nothing where not all of them can be kept', async () => {
    const two = { ...joints, name: 'Two', topology: { ...joints.topology, segments: joints.topology.segments.map((s, i) => ({ ...s, network: i % 2 ? 'B' : 'A' })) } }
    p = addDoc(p, two)
    const before = p, full = { ...project, addAll: () => { throw new Error('Insufficient browser storage') } }
    const fake: Engine = { task: async () => [joints, joints] as never }
    expect(await run('project.split', {}, { engine: fake, project: full })).toMatchObject({ code: 'failed', message: 'Insufficient browser storage' })
    expect(p).toBe(before)
  })
})

it('no command that moves between harnesses is one of several calls', async () => {
  for (const id of ['project.undo', 'project.new', 'file.read']) expect(await executeAll({ doc: cable, engine, project }, [{ id, args: id === 'file.read' ? { text: 'x' } : {} }]), id).toMatchObject({ code: 'not-in-batch' })
})

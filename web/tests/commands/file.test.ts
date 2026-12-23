// Files read and written by the commands: they answer what is in the file, and save nothing.
import { beforeAll, describe, expect, it } from 'vitest'
import { catalogue, execute } from '../../src/commands'
import { bare } from '../../src/commands/bridge'
import type { Context, Engine } from '../../src/commands/types'
import { fromYaml, toYaml } from '../../src/files'
import type { Report } from '../../src/model/report'
import { type Doc, emptyDoc } from '../../src/model/types'
import { verifyPackage } from '../../src/package'
import { projectOf } from '../../src/project'
import { forEngine } from '../../src/store'
import { unzip } from '../../src/zip'
import type { TestEngine } from '../engine'
import { base64, commandEngine, root, text } from './engine'
import { readFileSync, readdirSync } from 'node:fs'

let engine: Engine, python: TestEngine, ready: Doc
const run = async (id: string, args: object = {}, doc: Doc = emptyDoc(), more: Partial<Context> = {}) => await execute({ doc, engine, ...more }, id, args) as any
const bytes = (value: { base64: string }) => new Uint8Array(Buffer.from(value.base64, 'base64'))
const files = (value: { base64: string }) => unzip(bytes(value)).map(f => f.name)
const draft = fromYaml(text('tests/fixtures/editor/malformed.yaml')), joints = fromYaml(text('tests/fixtures/editor/joints.yaml'))
beforeAll(async () => {
  ({ engine, python } = await commandEngine())
  ready = fromYaml(text('tests/fixtures/editor/release.yaml'))
  expect(python.report(ready).release).toMatchObject({ formal: true })
  expect(python.report(draft).release).toMatchObject({ formal: false })
}, 60_000)

it('the engine says the same of a design as its file has it and in the form the editor gives', () => {
  // where a file has a place that is none (`pos: left`), only the editor's form has the editor's fingerprint: hence Engine.form
  for (const f of readdirSync(root('tests/fixtures/editor')).filter(f => f.endsWith('.yaml'))) {
    const doc = fromYaml(readFileSync(root(`tests/fixtures/editor/${f}`), 'utf8')), form = (d: Doc) => JSON.parse(forEngine(d)) as unknown
    const said = (e: Engine) => python.call<Report>('Design(a[0]).report()', bare(e, doc))
    expect(said({ ...engine, form }), f).toEqual(python.report(doc))
    if (!f.startsWith('malformed')) expect(said(engine), f).toEqual(python.report(doc))
  }
})

describe('a file read', () => {
  it('is answered as a design or as a board, by what is in it and not by its name', async () => {
    expect((await run('file.read', { text: toYaml(joints), name: 'x.kicad_pcb' })).value).toMatchObject({ format: 'kabelschau-3', design: { name: joints.name } })
    expect((await run('file.read', { base64: base64('tests/fixtures/kicad/sensor.net'), name: 'sensor.net' })).value).toMatchObject({ format: 'kicad-netlist', board: { name: 'sensor' } })
    expect((await run('file.read', { base64: base64('tests/fixtures/altium/sensor.PcbDoc'), name: 'sensor.PcbDoc' })).value).toMatchObject({ format: 'altium-pcb', board: { name: 'sensor' } })
    expect((await run('file.read', { base64: base64('tests/fixtures/altium/loom.WirDoc'), name: 'loom.WirDoc' })).value).toMatchObject({ format: 'altium-wiring', design: { connectors: expect.any(Array) } })
  })
  it('that is of no use is refused with what it is', async () => {
    expect(await run('file.read', { base64: base64('tests/fixtures/altium/obc.SchDoc'), name: 'obc.SchDoc' })).toMatchObject({ ok: false, message: expect.stringContaining('obc.SchDoc') })
    expect(await run('file.read', { text: text('tests/fixtures/formats/board.kicad_sch') })).toMatchObject({ ok: false, details: { issues: [{ message: expect.any(String) }] } })
    expect(await run('file.read', { base64: Buffer.from('PK\x03\x04 nothing').toString('base64') })).toMatchObject({ ok: false })
    expect(await run('file.read', { text: 'a', base64: 'YQ==' })).toMatchObject({ code: 'bad-arguments' })
    expect(await run('file.read', { base64: base64('tests/fixtures/altium/sensor.PcbDoc') }, emptyDoc(), { engine: undefined })).toMatchObject({ code: 'no-engine' })
  })
  it('is data: what looks like a command or a script in it is only text', async () => {
    const calls: string[] = [], evil = { ...joints, name: '<img src=x onerror=alert(1)>', extra: { commands: [{ id: 'project.delete', args: { id: 'a', accept_loss: true } }], __proto__: { polluted: true } } } as Doc
    let p = projectOf([['a', joints]])
    const project = { now: () => p, update: (f: (q: typeof p) => typeof p) => { calls.push('update'); return (p = f(p)) } }
    const r = await run('file.read', { text: toYaml(evil) + '\nconstructor: {prototype: {polluted: true}}\n' }, joints, { project })
    expect(r).toMatchObject({ ok: true, value: { design: { name: evil.name, commands: [{ id: 'project.delete' }] } } })
    expect(calls).toEqual([])
    expect(p.order).toEqual(['a'])
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined()
    expect(await run('file.read', { text: '!!js/function "function () { throw 1 }"' })).toMatchObject({ ok: false })
  })
})

describe('a file written', () => {
  it('as YAML is the one the editor saves', async () => {
    expect((await run('file.write-yaml', {}, joints)).value).toEqual({ name: `${joints.name.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '')}.yaml`, type: 'text/yaml', text: toYaml(joints) })
    const p = projectOf([['a', joints], ['b', draft]]), all = await run('file.write-all', {}, joints, { project: { now: () => p, update: () => p } })
    expect(all.value).toMatchObject({ harnesses: 2, type: 'application/zip' })
    expect(files(all.value)).toHaveLength(2)
  })
  it('as a table is refused while the design may not be made', async () => {
    const cut = await run('file.write-table', { table: 'cut_list' }, ready)
    expect(cut.value).toMatchObject({ type: 'text/csv', rows: ready.wires.length })
    expect(cut.value.text.trimEnd().split('\n')).toHaveLength(ready.wires.length + 1)
    const no = await run('file.write-table', { table: 'cut_list' }, draft), found = (await run('issues.list', {}, draft)).value.issues
    expect(no).toMatchObject({ code: 'not-ready', message: expect.stringContaining('issues.list') })
    // what stands in the way, and nothing else, as the engine says it: with what each lacks
    expect(no.details.issues.length).toBeGreaterThan(0)
    expect(no.details.issues.map((i: { message: string }) => i.message)).toEqual(found.filter((i: { blocks: boolean }) => i.blocks).map((i: { message: string }) => i.message))
    const colourless = { ...ready, wires: ready.wires.map((w, i) => { const { color: _, ...rest } = w; return i ? w : rest }) }, lacks = await run('file.write-table', { table: 'cut_list' }, colourless)
    expect(lacks).toMatchObject({ code: 'not-ready', details: { issues: [{ code: 'incomplete-wire', where: ready.wires[0].id, message: expect.stringContaining('colour') }] } })
    const { report } = (await run('report.get', { sections: ['cut_list', 'bom', 'ends', 'labels', 'test_table'] }, colourless)).value
    expect(Object.keys(report).sort()).toEqual(['bom', 'cut_list', 'ends', 'labels', 'test_table'])                     // as the description says, for a draft too
    expect(report.cut_list).toHaveLength(ready.wires.length)
    expect(await run('file.write-table', { table: 'none' }, ready)).toMatchObject({ code: 'bad-arguments', where: 'table' })
  })
  it('as a drawing is sheets in a ZIP file or one SVG, and a draft says so', async () => {
    const sheets = await run('file.write-drawing', { paper: 'A4' }, ready)
    expect(sheets.value.draft).toBe(false)
    expect(files(sheets.value).filter(f => f.endsWith('.pdf'))).toHaveLength(1)
    const svg = await run('file.write-drawing', { form: 'svg' }, draft)
    expect(svg.value).toMatchObject({ type: 'image/svg+xml', draft: true, name: expect.stringMatching(/-drawing-draft\.svg$/), text: expect.stringMatching(/^<svg/) })
    expect(svg.notes).toEqual([expect.stringContaining('NOT FOR MANUFACTURE')])
  })
  it('as a formboard needs a length', async () => {
    const r = await run('file.write-formboard', { paper: 'A3' }, ready)
    expect(r.value).toMatchObject({ sheets: expect.any(Number), not_to_scale: [], name: expect.stringMatching(/-formboard-A3\.zip$/) })
    expect(files(r.value)).toHaveLength(r.value.sheets + 1)
    const none = { ...ready, topology: { ...ready.topology, segments: ready.topology.segments.map(({ length_mm: _, ...s }) => s) } }
    expect(await run('file.write-formboard', {}, none)).toMatchObject({ code: 'no-length' })
  })
  it('as a package can be read again, and says what changed against an earlier one', async () => {
    const r = await run('file.write-package', {}, ready)
    expect(r.value).toMatchObject({ formal: true, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) })
    expect((await verifyPackage(bytes(r.value))).problems).toEqual([])
    const read = await run('file.read', { base64: r.value.base64 })
    expect(read.value).toMatchObject({ format: 'package', package: { problems: [] }, design: { name: ready.name } })
    const next = await run('file.write-package', { previous: { base64: r.value.base64 } }, { ...ready, meta: { ...ready.meta, revision: 'Z' } })
    expect(next.value.files.map((f: { name: string }) => f.name)).toContain('Changes.pdf')
    expect(await run('file.write-package', { previous: { text: text('tests/fixtures/kicad/fc.net') } }, ready)).toMatchObject({ code: 'not-a-design', where: 'previous' })
    expect((await run('file.write-package', {}, draft))).toMatchObject({ value: { formal: false }, notes: expect.arrayContaining([expect.stringContaining('NOT FOR MANUFACTURE')]) })
  }, 30_000)
  it('as a WireViz copy asks before it leaves anything out, and for the size of a mixed cable', async () => {
    const loss = [{ level: 'warning', code: 'left-out', where: 'S1', message: 'WireViz has no runs.' }], mixed = [{ cable: 'C1', sizes: [{ gauge: '24 AWG', wires: ['W1'] }, { gauge: '28 AWG', wires: ['W2'] }] }]
    let sent: any, answer: object = { text: 'connectors: {}\n', complete: false, issues: loss, mixed: [] }
    const fake: Engine = { task: async <T>(op: string, data: unknown) => (op === 'report' ? engine.task<T>(op, data) : (sent = data, answer as T)) }
    const write = (args: object, doc = ready) => run('file.write-wireviz', args, doc, { engine: fake })
    expect(await write({})).toMatchObject({ code: 'would-lose', details: { left_out: loss } })
    expect(await write({ accept_loss: true })).toMatchObject({ ok: true, value: { type: 'text/yaml', text: 'connectors: {}\n', left_out: ['WireViz has no runs.'] } })
    answer = { text: null, complete: false, issues: [{ level: 'error', code: 'mixed-gauge', where: 'C1', message: 'C1 has wires of two sizes.' }], mixed }
    expect(await write({})).toMatchObject({ code: 'mixed-gauge', where: 'C1', details: { mixed } })
    await write({ gauges: { C1: '24 AWG' }, accept_loss: true })
    expect(sent).toMatchObject({ gauges: { C1: '24 AWG' }, accept_loss: true })
    const broken = { ...ready, wires: ready.wires.map((w, i) => (i ? w : { ...w, from: 'NOPE.1' })) }
    expect(await write({ accept_loss: true }, broken)).toMatchObject({ code: 'has-errors' })
  })
  it('is described with all that is answered', async () => {
    const p = projectOf([['a', ready]]), one = { ...ready, assembly: { id: 's', name: 'S', network: 'N', networks: ['N'] } }
    const fake: Engine = { task: async <T>(op: string, data: unknown) => (op === 'export-wireviz' ? { text: 'connectors: {}\n', complete: true, issues: [], mixed: [] } as T : engine.task<T>(op, data)) }
    const calls: [string, object, Doc?][] = [['file.read', { text: toYaml(joints) }], ['file.read', { base64: base64('tests/fixtures/kicad/sensor.net') }], ['file.write-yaml', {}], ['file.write-all', {}], ['file.write-wireviz', { accept_loss: true }], ['file.write-drawing', {}],
      ['file.write-drawing', { form: 'svg' }], ['file.write-table', { table: 'bom' }], ['file.write-assembly-cut-list', {}, one], ['file.write-formboard', {}], ['file.write-package', {}]]
    expect(new Set(calls.map(([id]) => id))).toEqual(new Set(catalogue().map(c => c.id).filter(id => id.startsWith('file.'))))
    for (const [id, args, doc = ready] of calls) {
      const r = await run(id, args, doc, { engine: fake, project: { now: () => (doc === one ? projectOf([['a', one]]) : p), update: () => p } }), { description } = catalogue().find(c => c.id === id)!.args
      expect(r, `${id}: ${r.message}`).toMatchObject({ ok: true })
      expect([id, Object.keys(r.value).filter(k => !new RegExp(`["{ ]${k}[",:} ]`).test(description!))]).toEqual([id, []])
    }
  }, 30_000)
  it('needs the engine, and the arguments of a program are checked', async () => {
    for (const id of ['file.write-drawing', 'file.write-formboard', 'file.write-package', 'file.write-wireviz']) {
      expect(await run(id, {}, ready, { engine: undefined }), id).toMatchObject({ code: 'no-engine' })
      expect(await run(id, { paper: 'B5' }, ready), id).toMatchObject({ code: 'bad-arguments' })
    }
  })
})

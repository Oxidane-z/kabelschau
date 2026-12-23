// `window.kabelschau`, the way in for a program in the page: what it changes, and what it cannot.
import { readFileSync, readdirSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { catalogue, execute, executeAll } from '../../src/commands'
import { type Entrance, entranceFor, openEntrance } from '../../src/commands/page'
import { check } from '../../src/commands/check'
import { byPerson, entrance } from '../../src/commands/run'
import { TABLE } from '../../src/commands/table'
import type { Context, Engine, Releases, Table } from '../../src/commands/types'
import { fromYaml, toYaml } from '../../src/files'
import { type Doc, emptyDoc } from '../../src/model/types'
import { type Project, commitAt, commitDoc, holds, projectOf, ticketOf, undoDoc } from '../../src/project'
import { type ReleaseInfo, designOf, infoOf } from '../../src/releases'
import { commandEngine, root, text } from './engine'

let engine: Engine, p: Project, released: string | undefined, releases: Releases | undefined, api: Entrance
const doc = fromYaml(text('tests/fixtures/editor/release.yaml')), w1 = doc.wires[0].id, w2 = doc.wires[1].id
const now = () => p.hists[p.current].doc
const project = { now: () => p, update: (f: (p: Project) => Project) => (p = f(p)) }
const context = (): Context => ({ doc: now(), engine, project, releases, released })
const page = { context, ticket: () => ticketOf(p), commitAt: (t: ReturnType<typeof ticketOf>, d: Doc) => { const had = holds(p, t); p = commitAt(p, t, d); return had } }
beforeAll(async () => { ({ engine } = await commandEngine()) }, 60_000)
beforeEach(() => { p = projectOf([['a', doc]]); released = undefined; releases = undefined; api = entranceFor(page) })

describe('window.kabelschau', () => {
  it('is there while the page says so, and nobody puts something else in its place', () => {
    const target: { kabelschau?: Entrance } = {}, close = openEntrance(page, target)
    expect(Object.keys(target.kabelschau!)).toEqual(['catalogue', 'execute', 'executeAll'])
    expect(Object.isFrozen(target.kabelschau)).toBe(true)
    expect(() => { target.kabelschau = {} as Entrance }).toThrow(TypeError)
    const second = openEntrance(page, target)                                    // the page set up anew: the first closing leaves it
    close()
    expect(target).toHaveProperty('kabelschau')
    second()
    expect(target).not.toHaveProperty('kabelschau')
    expect(api.catalogue()).toEqual(catalogue())
  })
  it('puts a change in as one step to undo, however many calls it is', async () => {
    expect(await api.execute('wire.set', { id: w1, signal: 'ONE' })).toEqual({ ok: true })
    expect(now().wires[0].signal).toBe('ONE')
    expect(p.hists.a.past).toHaveLength(1)
    const r = await api.executeAll([{ id: 'wire.set', args: { id: w1, signal: 'TWO' } }, { id: 'wire.set', args: { id: w2, signal: 'TWO' } }, { id: 'find', args: { text: 'TWO', kinds: ['signal'] } }]) as any
    expect(r.value[2].found[0].wires).toEqual([w1, w2])
    expect(p.hists.a.past).toHaveLength(2)
    p = undoDoc(p)
    expect(now().wires.map(w => w.signal).slice(0, 2)).toEqual(['ONE', doc.wires[1].signal])
  })
  it('puts nothing in when one of the calls is refused', async () => {
    const before = p
    expect(await api.executeAll([{ id: 'wire.set', args: { id: w1, signal: 'X' } }, { id: 'wire.set', args: { id: 'none', signal: 'X' } }])).toMatchObject({ ok: false, code: 'not-found', call: 1 })
    expect(await api.execute('wire.set', { id: w1, signal: 7 })).toMatchObject({ code: 'bad-arguments' })
    expect(await api.executeAll('no' as never)).toMatchObject({ code: 'bad-arguments' })
    expect(await api.execute('wire.set', { id: w1, signal: () => 1 })).toMatchObject({ code: 'bad-arguments' })
    expect(p).toBe(before)
  })
  it('does the calls in their order, each on what the one before made', async () => {
    const all = await Promise.all([api.execute('issues.list'), api.execute('wire.set', { id: w1, signal: 'A' }), api.execute('wire.set', { id: w2, signal: 'B' }), api.execute('find', { text: 'B', kinds: ['signal'] })]) as any[]
    expect(all.map(r => r.ok)).toEqual([true, true, true, true])
    expect(all[3].value.found[0].wires).toContain(w2)
    expect(now().wires.slice(0, 2).map(w => w.signal)).toEqual(['A', 'B'])
  })
  it('is refused when the design changed meanwhile, or another one was opened, or a release', async () => {
    const real = engine, slow = (during: () => void): Engine => ({ ...real, task: async (op, data, file) => { const r = await real.task(op, data, file); during(); return r as never } })
    const kicad = { name: 'sensor.kicad_pcb', text: text('tests/fixtures/kicad/sensor.kicad_pcb') }, sensor = { boards: [kicad], end: { board: 0, ref: 'J1' }, to: doc.connectors[0].id, wires: [{ from: '1', to: '1' }] }
    const add = async (during: () => void) => { engine = slow(during); try { return await api.execute('board.add', sensor) } finally { engine = real } }
    expect(await add(() => {})).toMatchObject({ ok: true })
    p = projectOf([['a', doc], ['b', doc]])
    let mine: Doc | undefined
    expect(await add(() => { if (!mine) p = commitDoc(p, mine = { ...now(), name: 'a person typed this' }) })).toMatchObject({ code: 'changed' })
    expect(now()).toBe(mine)
    expect(await add(() => { p = { ...p, current: 'b' } })).toMatchObject({ code: 'changed' })
    expect(p.hists.b.doc).toBe(doc)
    expect(await add(() => { released = 'A' })).toMatchObject({ code: 'released' })
    expect(await api.execute('wire.set', { id: w1, signal: 'X' })).toMatchObject({ code: 'released' })
    expect(await api.executeAll([{ id: 'wire.set', args: { id: w1, signal: 'X' } }])).toMatchObject({ code: 'released' })
    expect(await api.execute('project.undo')).toMatchObject({ code: 'released' })
    expect(await api.execute('design.get')).toMatchObject({ ok: true })
  })
  it('answers plain copies, and never the design by the way', async () => {
    const r = await api.execute('design.get') as any
    r.value.design.wires[0].signal = 'CHANGED'
    expect(now()).toBe(doc)
    expect(doc.wires[0].signal).not.toBe('CHANGED')
    expect(await api.execute('wire.set', { id: w1, signal: 'Q' })).not.toHaveProperty('doc')
    const args = { id: w1, signal: 'BEFORE' }, going = api.execute('wire.set', args)
    args.signal = 'AFTER'
    await going
    expect(now().wires[0].signal).toBe('BEFORE')
  })
  it('opens nothing to the outside: no listener, no connection, nothing run from a text', () => {
    const sources = readdirSync(root('web/src/commands')).map(f => [f, readFileSync(root(`web/src/commands/${f}`), 'utf8')] as const)
    expect(sources.length).toBeGreaterThan(10)
    const outside = /addEventListener|onmessage|postMessage|MessageChannel|BroadcastChannel|\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\beval\s*\(|new Function|\bimport\s*\(|dangerouslySetInnerHTML|innerHTML|localStorage|sessionStorage|indexedDB/
    for (const [f, s] of sources) expect(s, f).not.toMatch(outside)
    const target = { addEventListener: vi.fn() }
    openEntrance(page, target)
    expect(target.addEventListener).not.toHaveBeenCalled()
  })
})

it('says for each thing a person signs what a program can do in its place, by commands that are there', async () => {
  const signed = catalogue().filter(c => c.person)
  expect(signed.map(c => c.id)).toEqual(['finding.confirm', 'review.record', 'release.make'])
  for (const c of signed) {
    const { message } = await api.execute(c.id) as { message: string }
    expect(c.args.description, c.id).toContain(message.split('in the editor. ')[1])                       // the list says the same as the refusal
    const named = [...message.matchAll(/\b([a-z]+\.[a-z][a-z-]+)( \{[^}]*\})?/g)]
    expect(named.map(m => m[1]), c.id).toEqual(expect.arrayContaining(['issues.list', c.id === 'finding.confirm' ? 'view.dock' : 'view.dialog']))
    for (const [, id, args] of named) expect([id, Object.hasOwn(TABLE, id) && !TABLE[id as keyof typeof TABLE].person && (args ? check(TABLE[id as keyof typeof TABLE].args, JSON.parse(args)) : null)]).toEqual([id, null])
  }
})

// ---- what a person signs ------------------------------------------------------------------------------
const SIGNING: [string, object][] = [['finding.confirm', { fingerprint: 'f', by: 'A. Person', why: 'right' }], ['review.record', { by: 'A. Person', why: 'right' }], ['release.make', {}]]
const CLAIMS = [{}, { person: true }, { person: 'A. Person', byPerson: true, caller: 'interface', interface: true, trusted: true }]
const refused = { ok: false, code: 'needs-person' }

describe('a signature', () => {
  it('is what these commands make, and no others', () => {
    expect(catalogue().filter(c => c.person).map(c => c.id).sort()).toEqual(SIGNING.map(([id]) => id).sort())
  })
  it.each(SIGNING)('%s is refused in the page, whatever the caller says it is', async (id, args) => {
    const before = p, loose = api as unknown as Record<'execute' | 'executeAll', (...a: unknown[]) => Promise<unknown>>
    for (const claim of CLAIMS) {
      expect(await loose.execute(id, { ...args, ...claim }, claim, { ...context(), ...claim })).toMatchObject(refused)
      expect(await loose.executeAll([{ id: 'wire.set', args: { id: w1, signal: 'X' } }, { id, args: { ...args, ...claim }, ...claim }], claim)).toMatchObject({ ...refused, call: 1 })
      const strange = entranceFor({ ...page, context: () => ({ ...context(), ...claim }) })
      expect(await strange.execute(id, args)).toMatchObject(refused)
    }
    expect(p).toBe(before)
  })
  it.each(SIGNING)('%s is refused in Node, also as one of several calls, which then change nothing', async (id, args) => {
    for (const claim of CLAIMS) {
      const ctx = { doc, engine, project, ...claim } as Context
      expect(await execute(ctx, id, { ...args, ...claim })).toMatchObject(refused)
      expect(await execute({ ...ctx, released: 'A' }, id, args)).toMatchObject(refused)
      const r = await executeAll(ctx, [{ id: 'wire.set', args: { id: w1, signal: 'X' } }, { id, args }])
      expect(r).toMatchObject({ ...refused, call: 1 })
      expect(r).not.toHaveProperty('doc')
    }
  })
  it('is taken from a person at the interface', async () => {
    const r = await byPerson(TABLE)({ doc, engine }, 'review.record', { by: 'A. Person', why: 'right' })
    expect(r).toMatchObject({ ok: true, doc: { review: { by: 'A. Person' } } })
  })
})

describe('a signature written into a design', () => {
  const forged: Partial<Doc>[] = [{ review: { by: 'A. Person', why: 'right', fingerprint: 'f', rules: 'r' } }, { confirmations: [{ rule: 'r', wires: ['W1'], fingerprint: 'f', by: 'A. Person', why: 'right' }] }]
  const { review: _, confirmations: _c, ...bare } = doc
  it('is not opened for a program, as a file, as data or in Node, unless it is left out', async () => {
    p = projectOf([['a', bare]])
    for (const f of forged) {
      const with_ = { ...bare, ...f, name: 'Forged' }, before = p
      for (const args of [{ text: toYaml(with_) }, { base64: Buffer.from(toYaml(with_)).toString('base64') }, { design: with_ }]) {
        expect(await api.execute('project.open', args)).toMatchObject(refused)
        expect(await execute({ doc: emptyDoc(), engine }, 'project.open', args)).toMatchObject(refused)
        expect(p).toBe(before)
        expect(await execute({ doc: emptyDoc(), engine }, 'project.open', { ...args, without_signatures: true })).toMatchObject({ ok: true, notes: [expect.stringContaining('left out')] })
      }
      const r = await api.execute('project.open', { text: toYaml(with_), without_signatures: true }) as any
      expect(p.hists[r.value.harness].doc).not.toHaveProperty(Object.keys(f)[0])
      p = before
    }
  })
  it('is not put in by any command, though one that was there stays and may go', async () => {
    const table: Table = { 'x.put': { id: 'x.put', title: 'Put', kind: 'edit', args: { type: 'object', properties: { with: { type: 'object', description: 'what' } }, additionalProperties: false }, run: ({ doc }, a) => ({ ok: true, doc: { ...doc, ...a.with } }) } }
    const own = entrance(table), signed = { ...bare, ...forged[0], ...forged[1] } as Doc
    for (const f of forged) {
      expect(await own.execute({ doc: bare }, 'x.put', { with: f })).toMatchObject(refused)
      expect(await own.executeAll({ doc: bare }, [{ id: 'x.put', args: {} }, { id: 'x.put', args: { with: f } }])).toMatchObject({ ...refused, call: 1 })
      expect(await own.COMMANDS['x.put'].run({ doc: bare }, { with: f })).toMatchObject(refused)
      expect(byPerson(table)({ doc: bare }, 'x.put', { with: f })).toMatchObject({ ok: true })                         // a person opens what they like
    }
    expect(await own.execute({ doc: bare }, 'x.put', { with: { extra: { review: forged[0].review } } })).toMatchObject(refused)
    expect(await own.execute({ doc: signed }, 'x.put', { with: { name: 'New' } })).toMatchObject({ ok: true, doc: { name: 'New', review: signed.review } })
    expect(await own.execute({ doc: signed }, 'x.put', { with: { review: undefined } })).toMatchObject({ ok: true })
    expect(await own.execute({ doc: signed }, 'x.put', { with: { review: { ...signed.review!, fingerprint: 'g' } } })).toMatchObject(refused)
  })
  it('goes with a harness that has it already, and into a new revision of a release a person made', async () => {
    const signed = { ...bare, ...forged[1] }
    p = projectOf([['a', signed]])
    expect(await api.execute('project.duplicate', { id: 'a' })).toMatchObject({ ok: true })
    p = projectOf([['a', doc]])
    const by = byPerson(TABLE), kept = new Map<string, Uint8Array>(), infos: ReleaseInfo[] = []
    releases = { list: () => infos, design: async i => ({ ...(await designOf(kept.get(i.key)!)).doc, ...forged[1] }), keep: async (i, zip) => { kept.set(i.key, zip); infos.push(await infoOf(zip)) } }
    const reviewed = await by({ doc: bare, engine }, 'review.record', { by: 'A. Person', why: 'right' }) as any
    expect(await by({ doc: reviewed.doc, engine, releases }, 'release.make', {})).toMatchObject({ ok: true })
    expect(await api.execute('release.revise', { revision: infos[0].revision })).toMatchObject({ ok: true })
    expect(now().confirmations).toEqual(forged[1].confirmations)
  })
})

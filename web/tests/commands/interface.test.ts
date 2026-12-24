// The interface's own way to the commands: what it does with an answer, and that its buttons, keys and
// fields go that way.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Table } from '../../src/commands/types'
import { addConnector, addSegment, addWire, rotate } from '../../src/model/edit'
import { type Doc, emptyDoc } from '../../src/model/types'
import * as P from '../../src/project'
import { type How, runner } from '../../src/session/run'
import { type FakeElement, fire, openPage, type } from '../dom'

const calls: [string, unknown][] = []
vi.mock('../../src/commands/run', async original => {
  const real = await original<typeof import('../../src/commands/run')>()
  return { ...real, byPerson: (table: Table) => { const call = real.byPerson(table); return (...a: Parameters<typeof call>) => { calls.push([a[1], a[2]]); return call(...a) } } }
})
beforeEach(() => { calls.length = 0 })

const design = (): Doc => {
  let [d] = addConnector(emptyDoc(), [0, 0], { pincount: 2 });
  [d] = addConnector(d, [400, 0], { pincount: 2 });
  [d] = addSegment(d, 'J1', 'J2');
  [d] = addWire(d, 'J1.1', 'J2.1')
  return d
}

describe('what a command answers', () => {
  const args = { type: 'object', properties: {}, additionalProperties: false } as const
  let answer: () => void = () => {}
  const table: Table = {
    'x.new': { id: 'x.new', title: 'New', kind: 'edit', args, run: ({ doc }) => { const [d, id] = addConnector(doc, [0, 0], { pincount: 1 }); return { ok: true, doc: d, select: { kind: 'connector', id }, notes: ['Added', 'one.'] } } },
    'x.late': { id: 'x.late', title: 'Late', kind: 'engine', args, run: ({ doc }) => new Promise(ok => { answer = () => ok({ ok: true, doc: { ...doc, name: 'late' } }) }) },
    'x.sign': { id: 'x.sign', title: 'Sign', kind: 'edit', person: true, args, run: ({ doc }) => ({ ok: true, doc: { ...doc, name: 'signed' } }) },
  }
  const open = (more = {}) => {
    let p = P.projectOf([['a', design()]])
    const said: string[] = [], selected: unknown[] = [], at = p.current
    const store = {
      now: () => p.hists[p.current].doc, ticket: () => P.ticketOf(p),
      commit: (c: P.Change) => { if (p.hists[at]) p = P.commitDoc(p, typeof c === 'function' ? c(p.hists[at].doc) : c, at) },
      commitAt: (t: P.Ticket, d: Doc) => { const holds = P.holds(p, t); p = P.commitAt(p, t, d); return holds },
    }
    const run = runner(store, { say: s => said.push(s), select: s => selected.push(s) }, { engine: { task: async () => null as never }, ...more }, table as never) as unknown as (id: string, args: object, how?: How) => unknown
    return { run, said, selected, doc: store.now, steps: () => p.hists.a?.past.length, change: (f: (p: P.Project) => P.Project) => { p = f(p) } }
  }
  it('is put in as one step, selected and said, at once', () => {
    const o = open()
    expect(o.run('x.new', {})).toMatchObject({ ok: true })
    expect([o.doc().connectors.length, o.steps(), o.selected, o.said]).toEqual([3, 1, [{ kind: 'connector', id: 'J3' }], ['Added one.']])
  })
  it('starts from the design as it is by then, not as it was drawn', () => {
    const o = open()
    o.change(p => P.commitDoc(p, { ...o.doc(), name: 'meanwhile' }))
    o.run('x.new', {})
    expect(o.doc()).toMatchObject({ name: 'meanwhile', connectors: { length: 3 } })
  })
  it('is said if it is a refusal, and makes no step', () => {
    const o = open()
    expect(o.run('x.new', { a: 1 })).toMatchObject({ ok: false, code: 'bad-arguments' })
    expect([o.steps(), o.said.length]).toEqual([0, 1])
  })
  it('comes late: put in if the design is as it was, else refused', async () => {
    const o = open(), first = o.run('x.late', {}) as Promise<unknown>
    answer()
    expect(await first).toMatchObject({ ok: true })
    expect([o.doc().name, o.steps()]).toEqual(['late', 1])
    const second = o.run('x.late', {}) as Promise<unknown>
    o.run('x.new', {})
    answer()
    expect(await second).toMatchObject({ ok: false, code: 'changed' })
    expect([o.steps(), o.said[1]]).toEqual([2, 'Not changed: the harness changed while this was being worked out. Do it again.'])
  })
  it('is not put in once what asked for it is gone, as a dialog that was closed', async () => {
    let there = true
    const o = open(), before = o.doc(), late = () => o.run('x.late', {}, { still: () => there }) as Promise<unknown>
    const first = late()
    there = false; answer()
    expect(await first).toMatchObject({ ok: false, code: 'changed' })
    expect([o.doc() === before, o.steps(), o.said]).toEqual([true, 0, []])
    there = true
    const second = late()
    answer(); await second
    expect(o.doc().name).toBe('late')
  })
  it('is said by the one who asked, if that is wished: it is put in and selected all the same', () => {
    const o = open()
    o.run('x.new', { a: 1 }, { quiet: true }); o.run('x.new', {}, { quiet: true })
    expect([o.said, o.steps(), o.selected.length]).toEqual([[], 1, 1])
  })
  it('changes no released revision, and no harness that is gone', () => {
    const o = open({ released: 'B' })
    expect(o.run('x.new', {})).toMatchObject({ ok: false, code: 'released' })
    expect([o.steps(), o.said]).toEqual([0, ['Revision B is released and cannot be changed. Make a new revision of it.']])
    const gone = open()
    gone.change(p => P.removeDoc(p, 'a'))
    expect(gone.run('x.new', {})).toMatchObject({ ok: false, code: 'not-open' })
    expect(gone.said).toEqual([])
  })
  it('may be a statement a person signs: only here', () => {
    const o = open()
    expect(o.run('x.sign', {})).toMatchObject({ ok: true })
    expect(o.doc().name).toBe('signed')
  })
})

describe('the editor', () => {
  let root: FakeElement, act: (step: () => void) => void, kept: () => Doc
  const key = (k: string, more = {}) => act(() => { fire(document.body, 'keydown', { key: k, ...more }) })
  const click = (e: FakeElement) => act(() => { fire(e, 'click') })
  const button = (text: string) => root.querySelectorAll('button').find(b => b.textContent.startsWith(text))!
  const field = (label: string) => root.querySelectorAll('.inspector label').find(l => l.textContent.startsWith(label))!.querySelector('input')
  const pick = (sel: string) => act(() => { const e = root.querySelector(sel); fire(e, 'pointerdown'); fire(e, 'pointerup') })
  beforeAll(async () => {
    const page = openPage()
    root = page.root
    const { draftOf } = await import('../../src/persist'), { load } = await import('../../src/yamlRead')
    page.storage.setItem('kabelschau.harness.h1', draftOf(design()))
    page.storage.setItem('kabelschau.project.v1', JSON.stringify({ order: ['h1'], current: 'h1' }))
    kept = () => { act(() => { fire(window, 'pagehide') }); const text = page.storage.getItem('kabelschau.harness.h1')!; return (text.startsWith('{') ? JSON.parse(text) : load(text)) as Doc }
    act = (await import('react-dom')).flushSync
    const { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { App } = await import('../../src/App')
    act(() => createRoot(root as unknown as Element).render(createElement(App)))
  }, 60_000)

  it('turns a connector by its key, its buttons and its menu, each one step', () => {
    pick('g.conn')
    key('r'); key('R', { shiftKey: true })
    for (const name of ['Rotate clockwise', 'Rotate anticlockwise']) click(root.querySelectorAll('.inspector button').find(b => b.getAttribute('aria-label') === name)!)
    expect(calls).toEqual([[ 'connector.rotate', { id: 'J1', back: false }], ['connector.rotate', { id: 'J1', back: true }], ['connector.rotate', { id: 'J1' }], ['connector.rotate', { id: 'J1', back: true }]])
    act(() => { fire(root.querySelector('g.conn'), 'contextmenu') })
    click(button('Rotate clockwise'))
    expect(calls).toHaveLength(5)
    expect(kept().connectors[0].exit).toBe(rotate(rotate(rotate(design(), 'J1'), 'J1', true), 'J1').connectors[0].exit)
  })

  it('puts what is typed about a wire into the design, once the field is left', () => {
    pick('g.conn')
    click(root.querySelector('.wire-line'))                 // no engine here, so the canvas draws no wire to pick
    act(() => type(field('Signal'), 'CAN_H'))
    expect(calls).toEqual([])
    act(() => field('Signal').blur())
    act(() => type(field('Wire'), '24')); act(() => field('Wire').blur())
    act(() => type(field('Via'), 'S1, B2')); act(() => field('Via').blur())
    click(root.querySelectorAll('.swatch').find(b => b.textContent === 'GN')!)
    expect(calls).toEqual([['wire.set', { id: 'W1', signal: 'CAN_H' }], ['wire.set', { id: 'W1', awg: 24 }], ['wire.set', { id: 'W1', via: ['S1', 'B2'] }], ['wire.set', { id: 'W1', color: 'GN' }]])
    expect(kept().wires[0]).toMatchObject({ signal: 'CAN_H', awg: 24, via: ['S1', 'B2'], color: 'GN' })
    key('z', { ctrlKey: true }); key('z', { ctrlKey: true }); key('z', { ctrlKey: true })
    expect(kept().wires[0]).toEqual({ ...design().wires[0], signal: 'CAN_H' })
  })
})

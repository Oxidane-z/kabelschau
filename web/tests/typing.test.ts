// The whole editor on the largest example, in a page without a browser: what is typed is kept, and an
// edit works out again only what it changed. Times differ from machine to machine, so the work is counted.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { type FakeElement, fire, openPage, type } from './dom'

vi.mock('../src/routing', async original => {
  const real = await original<typeof import('../src/routing')>()
  return { ...real, crossings: vi.fn(real.crossings), joinRuns: vi.fn(real.joinRuns), sleeveHits: vi.fn(real.sleeveHits) }
})
vi.mock('../src/lanes', async original => {
  const real = await original<typeof import('../src/lanes')>()
  return { ...real, laneOrder: vi.fn(real.laneOrder) }
})

let root: FakeElement, act: (step: () => void) => void, report: Record<string, unknown>
let work: () => Record<string, number>
const answers: string[] = []
const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
/** Waits for something the page does later, however busy the computer is; what is not there in the end fails where it is looked for. */
const until = async (there: () => boolean) => { for (let n = 0; n < 1200 && !there(); n++) await wait(50) }
const idle = async () => { await wait(500); vi.clearAllMocks() }

beforeAll(async () => {
  const page = openPage((m, reply) => { if (m.seq > 0) { answers.push(m.doc); reply({ seq: m.seq, report: structuredClone(report) }) } })
  root = page.root
  const { load } = await import('../src/yamlRead')
  const { normalize } = await import('../src/doc')
  const { draftOf } = await import('../src/persist')
  const { startEngine } = await import('./engine')
  const doc = normalize(load(readFileSync(fileURLToPath(new URL('../../examples/move-iiia/harness.yaml', import.meta.url)), 'utf8')))
  report = (await startEngine()).report(doc) as unknown as Record<string, unknown>
  page.storage.setItem('kabelschau.harness.h1', draftOf(doc))
  page.storage.setItem('kabelschau.project.v1', JSON.stringify({ order: ['h1'], current: 'h1' }))
  const { flushSync } = await import('react-dom')
  const { createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { App } = await import('../src/App')
  const routing = await import('../src/routing'), lanes = await import('../src/lanes')
  const count = (f: unknown) => (f as ReturnType<typeof vi.fn>).mock.calls.length
  work = () => ({ wires: count(routing.joinRuns), crossings: count(routing.crossings), clearance: count(routing.sleeveHits), lanes: count(lanes.laneOrder) })
  act = flushSync
  flushSync(() => createRoot(root as unknown as Element).render(createElement(App)))
  await until(() => root.querySelectorAll('[data-wire]').length > 0 && answers.length > 0)       // drawn, and checked once
}, 120000)
beforeEach(idle)

const NOTHING = { wires: 0, crossings: 0, clearance: 0, lanes: 0 }
const name = () => root.querySelector('input.docname')
const button = (title: string) => root.querySelectorAll('button').find(b => (b.getAttribute('title') ?? '').startsWith(title))!

describe('typing on a large design', { timeout: 90000 }, () => {
  it('draws it: 241 wires between 99 connectors', () => {
    expect(new Set(root.querySelectorAll('[data-wire]').map(e => e.getAttribute('data-wire'))).size).toBe(241)
    expect(root.querySelectorAll('g.conn').length).toBe(99)
  })

  it('a new name is one step, and lays no line again: not when it is typed, not when the check comes back', async () => {
    const before = root.querySelector('svg.canvas').html, sent = answers.length
    act(() => type(name(), 'Flight harness'))
    expect(name().value).toBe('Flight harness')
    act(() => name().blur())
    await until(() => answers.length > sent)
    await wait(500)                                            // the answer is taken in, and no second one is asked for
    expect(answers.length).toBe(sent + 1)
    expect(JSON.parse(answers[sent]).name).toBe('Flight harness')
    expect(work()).toEqual(NOTHING)
    expect(root.querySelector('svg.canvas').html).toBe(before)
    act(() => { fire(document.body, 'keydown', { key: 'z', ctrlKey: true }) })
    expect(name().value).toBe('MOVE-IIIa')
  })

  it('a new length lays no line again either', async () => {
    const sent = answers.length
    act(() => { fire(root.querySelector('g.seg-label'), 'pointerdown') })
    const length = root.querySelector('.inspector input')
    await idle()
    act(() => type(length, '1234'))
    act(() => length.blur())
    await until(() => answers.length > sent)
    await wait(500)
    expect(JSON.parse(answers[answers.length - 1]).topology.segments.some((s: { length_mm: number }) => s.length_mm === 1234)).toBe(true)
    expect(work()).toEqual(NOTHING)
  })

  it('moving a connector does: the control', async () => {
    const conn = root.querySelector('g.conn')
    act(() => { fire(conn, 'pointerdown'); fire(conn, 'pointerup') })
    await idle()
    act(() => { fire(document.body, 'keydown', { key: 'ArrowRight' }) })
    expect(work()).toMatchObject({ crossings: 1, lanes: 1 })
  })

  it('going into the name and out again changes nothing: what was undone can still be done again', async () => {
    const was = name().value
    act(() => type(name(), 'Second name'))
    act(() => name().blur())
    act(() => { fire(document.body, 'keydown', { key: 'z', ctrlKey: true }) })
    expect(name().value).toBe(was)
    act(() => name().focus())
    act(() => name().blur())
    expect(button('Redo').hasAttribute('disabled')).toBe(false)
    act(() => { fire(document.body, 'keydown', { key: 'y', ctrlKey: true }) })
    expect(name().value).toBe('Second name')
  })
})

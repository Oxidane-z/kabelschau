// The System view's one side panel: what it lists, what it says of a design with and without boards,
// which board or pin it shows, and the room it leaves the diagram. The arithmetic alone, then mounted in
// a page without a browser on a harness between two boards, with the engine's own graph.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Doc, normalize } from '../src/doc'
import { type SystemGraph, closedNow } from '../src/system'
import { LISTS, back, beside, found, listsOf, overview, pageOf, pickable, pinsOf } from '../src/systemview/panel'
import { type FakeElement, fire, openPage, type } from './dom'

const file = (path: string) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')
let root: FakeElement, act: (step: () => void) => void, g: SystemGraph, stored: () => Doc

beforeAll(async () => {
  let doc: Doc
  const page = openPage((m, reply) => { if (m.seq > 0) reply({ seq: m.seq, report: structuredClone(report(m)) }) })
  root = page.root
  const { load } = await import('../src/yamlRead')
  const { draftOf } = await import('../src/persist')
  const { startEngine } = await import('./engine')
  const engine = await startEngine()
  const report = (_: unknown) => engine.report(stored())
  doc = normalize(load(file('../../tests/fixtures/editor/erc-declared.yaml')))
  g = engine.report(doc).system as SystemGraph
  page.storage.setItem('kabelschau.harness.h1', draftOf(doc))
  page.storage.setItem('kabelschau.project.v1', JSON.stringify({ order: ['h1'], current: 'h1' }))
  stored = () => { const d = JSON.parse(page.storage.getItem('kabelschau.harness.h1')!); return d.doc ?? d }
  const { createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { App } = await import('../src/App')
  act = (await import('react-dom')).flushSync
  act(() => createRoot(root as unknown as Element).render(createElement(App)))
}, 120000)

/** Connectors, each in a network ('' for none), with no board. */
const bare = (connectors: Record<string, string>): SystemGraph => ({
  devices: [], nodes: [], edges: [], copper: [], tests: [], issues: [], links: [],
  nets: [{ name: 'GND', nodes: ['A.1'], pins: ['A.1', 'B.1'], splices: [], wires: ['W1'], mates: [], shields: [], signals: [], devices: [], board_pins: [] }],
  connectors: Object.entries(connectors).map(([id, network]) => ({ id, device: null, interface: null, network: network || null })),
  networks: [...new Set(Object.values(connectors))].filter(Boolean).map(name => ({ name, segments: [], nodes: [], splices: [], wires: [], devices: [], connectors: Object.keys(connectors).filter(c => connectors[c] === name) })),
})

describe('what the side panel says and lists', () => {
  it('without boards it says why connectors are shown, and counts no boards', () => {
    expect(overview(bare({ A: 'n', B: 'm' }))).toBe('Connectors are shown because no boards are linked: 2 connectors, 0 connections.')
    expect(overview(bare({ A: '' }))).toBe('Connectors are shown because no boards are linked: 1 connector, 0 connections.')
    expect(overview(bare({}))).toBe('No boards are linked, and there are no connectors yet.')
    for (const x of [bare({ A: 'n' }), bare({})]) expect(overview(x)).not.toMatch(/\b0 boards/)
  })

  it('with boards it counts them, and the connectors on none only if there are any', () => {
    expect(overview(g)).toBe('2 boards, 1 connector on no board, 3 connections.')
    expect(overview({ ...g, connectors: g.connectors.filter(c => c.device) })).toBe('2 boards, 3 connections.')
  })

  it('has one list at a time: networks first where there are any, and no list the design has nothing for', () => {
    expect(listsOf(bare({ A: 'n', B: 'm' }))).toEqual(['networks', 'nets'])
    expect(listsOf(g)).toEqual(['nets', 'links'])
    expect(listsOf(bare({ A: '' }))).toEqual(['nets'])
    expect(Object.keys(LISTS).sort()).toEqual(['links', 'nets', 'networks'])
  })

  it('finds a network by a connector in it, a connection by a net on it, a net by a board', () => {
    const x = bare({ J1: 'Battery', J2: 'Battery', K7: 'Solar' })
    expect(found(x, 'networks', 'sol').map(r => r.key)).toEqual(['network:Solar'])
    expect(found(x, 'networks', 'j2').map(r => r.key)).toEqual(['network:Battery'])
    expect(found(x, 'networks', ' ').map(r => [r.name, r.detail])).toEqual([['Battery', '2 connectors · 0 wires'], ['Solar', '1 connector · 0 wires']])
    expect(found(x, 'nets', 'B')).toHaveLength(1)                            // a net by a connector on it
    expect(found(x, 'nets', '1')).toEqual([])                                // but not by a pin's number
    expect(found(g, 'links', 'I2C_SDA').map(r => r.name)).toEqual(['fc – sensor'])
    expect(found(g, 'nets', 'SENSOR').map(r => r.name)).toContain('I2C_SDA')
  })

  it('shows the board or the pin that was picked, and its list for all else', () => {
    expect(pageOf(g, 'device:fc')).toEqual({ box: 'device:fc' })
    expect(pageOf(g, 'pin:fc-J1.3')).toEqual({ box: 'device:fc', pin: 'fc-J1.3' })
    expect(pageOf(g, 'pin:X1.1')).toEqual({ box: 'connector:X1', pin: 'X1.1' })
    for (const key of ['net:GND', 'network:n', 'link:x', 'device:gone', 'pin:gone.1', 'supply-to-ground W1', undefined]) expect(pageOf(g, key), String(key)).toEqual({})
    expect([back({ box: 'device:fc', pin: 'fc-J1.3' }), back({ box: 'device:fc' }), back({})]).toEqual([{ box: 'device:fc' }, {}, {}])
  })

  it('goes from pin to pin of one box, and no further than its ends', () => {
    expect(pinsOf(g, 'device:fc').map(n => n.id)).toEqual(['fc-J1.1', 'fc-J1.2', 'fc-J1.3', 'fc-J1.4'])
    expect(pinsOf(g, 'connector:X1').map(n => n.id)).toEqual(['X1.1', 'X1.2'])
    expect(beside(g, { box: 'device:fc', pin: 'fc-J1.1' })).toEqual([undefined, 'fc-J1.2'])
    expect(beside(g, { box: 'device:fc', pin: 'fc-J1.4' })).toEqual(['fc-J1.3', undefined])
  })

  it('everything that is listed or drawn can be picked', () => {
    const keys = new Set(pickable(g).map(x => x.key))
    expect([...listsOf(g).flatMap(l => found(g, l, '').map(r => r.key)), 'device:fc', 'device:sensor', 'connector:X1', 'pin:fc-J1.1'].filter(k => !keys.has(k))).toEqual([])
    expect(pickable(g).find(x => x.key === 'pin:fc-J1.3')!.label).toBe('fc pin 3')
  })

  it('a network is closed as it is at first until the person opens or closes it', () => {
    const many = bare(Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`J${i}`, i % 2 ? 'a' : 'b']))), doc = normalize({ kabelschau: 3, name: 'x' })
    expect([...closedNow(doc, many, {})].sort()).toEqual(['a', 'b'])
    expect([...closedNow(doc, many, { a: true })]).toEqual(['b'])
    expect([...closedNow(doc, bare({ A: 'a', B: 'b' }), { b: false })]).toEqual(['b'])
  })
})

describe('the room the panel leaves', () => {
  // the stylesheet's own numbers; the tools take 48 px beside it, and the list of harnesses 268 where it is open
  const css = file('../src/systemview/systemview.css')
  const wide = Number(/\.sys-panel \{[^}]*\bwidth: (\d+)px/.exec(css)![1]), below = Number(/@container system \(max-width: (\d+)px\)/.exec(css)![1])
  it('is at least half the window for the diagram, from 1024 px up, with the list of harnesses open or not', () => {
    for (let w = 1024; w <= 2600; w++) for (const list of [0, 268]) {
      const room = w - 48 - list, diagram = room <= below ? room : room - wide      // the panel goes below the diagram where there is less
      expect(diagram, `${w} px, list ${list}`).toBeGreaterThanOrEqual(w / 2)
    }
    expect(1024 - 48, 'and beside it at 1024 px').toBeGreaterThan(below)
  })
  it('takes the place of the inspector and the parts, which are of the harness', () => {
    expect(css).toMatch(/\.app\.with-inspector:has\(\.system-view\) \{ --inspector: 0px; \}/)
    expect(css).toMatch(/\.app\.with-parts:has\(\.system-view\):not\(:has\(\.harnesses\)\) \{ --parts: 0px; \}/)
  })
})

describe('the side panel on the page', () => {
  const panel = () => root.querySelector('aside.sys-panel') as FakeElement
  const one = (sel: string) => root.querySelector(sel) as FakeElement
  const button = (name: string) => panel().querySelectorAll('button').find(b => (b.getAttribute('aria-label') ?? b.textContent) === name)!
  const click = (e: FakeElement, init = {}) => act(() => { fire(e, 'click', init) })
  const box = (key: string, init = {}) => { const b = one(`g.sys-box[data-box="${key}"]`); act(() => { fire(b, 'pointerdown', init); fire(b, 'pointerup', init) }) }
  const row = (pin: string) => panel().querySelector(`tr[data-node="${pin}"]`) as FakeElement
  const form = () => panel().querySelector('form')?.getAttribute('aria-label') ?? null
  const field = (name: string) => panel().querySelectorAll('input').find(i => i.getAttribute('aria-label') === name)!
  const lists = () => panel().querySelectorAll('ul').map(u => u.getAttribute('aria-label'))
  const key = (k: string) => act(() => { fire(window, 'keydown', { key: k, target: root }) })
  const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
  const doc = globalThis as unknown as { document: { activeElement: FakeElement } }

  it('opens with one list, which another replaces', async () => {
    await wait(300)
    act(() => { fire(root.querySelectorAll('button').find(b => b.textContent === 'System')!, 'click') })
    expect(root.querySelectorAll('aside.sys-panel')).toHaveLength(1)
    expect(lists()).toEqual(['Nets'])
    expect(panel().querySelector('.sys-tabs button[aria-pressed="true"]').textContent).toBe('Nets 4')
    click(panel().querySelectorAll('.sys-tabs button')[1])
    expect(lists()).toEqual(['Connections'])
    expect(panel().textContent).toContain('2 boards, 1 connector on no board, 3 connections.')
  })

  it('a list is filtered as it is typed, and another starts with everything', () => {
    type(field('Filter connections'), 'x1')
    expect(panel().querySelectorAll('ul button').map(b => b.textContent.split(' ')[0])).toEqual(['X1', 'X1'])
    click(panel().querySelectorAll('.sys-tabs button')[0])
    expect(panel().querySelectorAll('ul button')).toHaveLength(4)
  })

  it('a net picked stays in its list, and what it is stands below', () => {
    click(panel().querySelectorAll('ul button').find(b => b.textContent.startsWith('GND'))!)
    expect(lists()).toEqual(['Nets'])
    expect(panel().querySelector('.sys-picked').textContent).toContain('net GND3 wires')
  })

  it('a board shows its pins instead of the list, a pin its data instead of the board, and back again', () => {
    box('device:fc')
    expect(lists()).toEqual([])
    expect(panel().querySelectorAll('table').map(t => t.getAttribute('aria-label'))).toEqual(['Pins of fc-J1'])
    click(row('fc-J1.3'))
    expect(panel().querySelectorAll('table')).toHaveLength(0)
    expect(form()).toBe('Electrical data of fc J1 pin 3')
    expect(doc.document.activeElement.textContent).toBe('fc')                // the way back is what the keyboard is on
    click(button('Next pin'))
    expect(form()).toBe('Electrical data of fc J1 pin 4')
    expect(button('Next pin').getAttribute('aria-disabled')).toBe('true')      // and keeps the keyboard, for Escape
    expect(panel().querySelector('.sys-picked').textContent).toContain('fc pin 4')
    click(button('Back to fc'))
    expect(form()).toBe(null)
    expect(doc.document.activeElement.getAttribute('data-node')).toBe('fc-J1.4')      // on the pin it was
    click(button('Back to nets'))
    expect(lists()).toEqual(['Nets'])
    expect(panel().querySelector('.sys-picked').textContent).toContain('fc pin 4')     // still picked, to add to
  })

  it('Ctrl-click on pins adds them and stays on the board', () => {
    box('device:fc')
    click(row('fc-J1.1'))
    click(button('Back to fc'))
    click(row('fc-J1.2'), { ctrlKey: true })
    expect(form()).toBe(null)
    expect(panel().querySelector('.sys-picked').textContent).toContain('fc pin 1, fc pin 2')
    expect(['fc-J1.1', 'fc-J1.2', 'fc-J1.3'].map(p => row(p).getAttribute('class'))).toEqual(['on', 'on', ''])
  })

  it('Escape closes what is shown and picks nothing', () => {
    box('device:sensor')
    click(row('sensor-J1.4'))
    expect(form()).toBe('Electrical data of sensor J1 pin 4')
    key('Escape')
    expect(form()).toBe(null)
    expect(lists()).toEqual(['Nets'])
    expect(panel().querySelector('.sys-picked')).toBe(null)
    expect(root.querySelectorAll('g.sys-box.selected, g.sys-box.hot')).toHaveLength(0)
    click(panel().querySelectorAll('ul button')[0])                          // and a net picked then is shown in its list
    expect(lists()).toEqual(['Nets'])
    click(button('Clear'))
    expect(panel().querySelector('.sys-picked')).toBe(null)
  })

  it('a value typed for a pin is its own, though another pin is shown next; a half range waits for it', async () => {
    box('device:fc')
    click(row('fc-J1.1'))
    type(field('Domain'), 'MAIN')
    act(() => { fire(button('Next pin'), 'pointerdown') })                   // as a press anywhere else commits it
    click(button('Next pin'))
    await wait(700)
    const pins = () => stored().devices![0].interfaces[0].pins!.map(p => p.domain)
    expect(pins()[0]).toBe('MAIN')
    expect(pins()[1]).not.toBe('MAIN')
    type(field('Highest volts'), 'abc')
    act(() => { fire(button('Previous pin'), 'pointerdown') })
    click(button('Previous pin')); click(button('Next pin'))
    expect(panel().querySelector('[role="alert"]').textContent).toContain('“abc” is not a number of volts.')
  })

  it('shows again what was picked, after a look at the harness', () => {
    act(() => { fire(root.querySelectorAll('button').find(b => b.textContent === 'Harness')!, 'click') })
    act(() => { fire(root.querySelectorAll('button').find(b => b.textContent === 'System')!, 'click') })
    expect(form()).toBe('Electrical data of fc J1 pin 2')
  })

  it('offers to add a board where the design has none, and only there', async () => {
    const { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { SystemView } = await import('../src/SystemView')
    let asked = 0
    const shown = (system: SystemGraph) => {
      const at = root.ownerDocument.createElement('div'), none = () => {}
      act(() => createRoot(at).render(createElement(SystemView, { id: 'other', keys: { current: null }, doc: normalize({ kabelschau: 3, name: 'x' }), report: { system } as never, engine: {} as never,
        focus: null, setFocus: none, live: none, checkpoint: none, run: none as never, harness: none, manufacture: none, addBoard: () => { asked++ } })))
      return at.querySelectorAll('button').find((b: FakeElement) => b.textContent === 'Add a board…')
    }
    act(() => { fire(shown(bare({ A: '', B: '' })), 'click') })
    expect(asked).toBe(1)
    expect(shown(g)).toBeUndefined()
  })
})

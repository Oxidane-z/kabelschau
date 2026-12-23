// Where the System view draws things, as geometry: boxes that do not overlap, lines that pass behind
// none, networks to open and close, and the zoom. On MOVE-IIIa with the engine's own graph, and mounted
// in a page without a browser.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { type Doc, type Pos, normalize } from '../src/doc'
import { type Layout, type SystemGraph, behind, boxes, closedAtFirst, fitted, layout, lineText, lines, placesOf, rect } from '../src/system'
import { type FakeElement, fire, openPage } from './dom'

let root: FakeElement, act: (step: () => void) => void, move: Doc, g: SystemGraph, stored: () => Doc

beforeAll(async () => {
  let report: unknown
  const page = openPage((m, reply) => { if (m.seq > 0) reply({ seq: m.seq, report: structuredClone(report) }) })
  root = page.root
  const { load } = await import('../src/yamlRead')
  const { draftOf } = await import('../src/persist')
  const { startEngine } = await import('./engine')
  move = normalize(load(readFileSync(fileURLToPath(new URL('../../examples/move-iiia/harness.yaml', import.meta.url)), 'utf8')))
  report = (await startEngine()).report(move)
  g = (report as { system: SystemGraph }).system
  page.storage.setItem('kabelschau.harness.h1', draftOf(move))
  page.storage.setItem('kabelschau.project.v1', JSON.stringify({ order: ['h1'], current: 'h1' }))
  stored = () => { const d = JSON.parse(page.storage.getItem('kabelschau.harness.h1')!); return d.doc ?? d }
  const { createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { App } = await import('../src/App')
  act = (await import('react-dom')).flushSync
  act(() => createRoot(root as unknown as Element).render(createElement(App)))
}, 120000)

/** What is drawn as a box: those of the open networks, and each closed network. */
const solid = (l: Layout) => [...l.boxes.filter(b => !b.hidden), ...l.groups.filter(x => !x.open)].map(rect)
const overlaps = (l: Layout) => solid(l).flatMap((a, i, all) => all.slice(i + 1).filter(b => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1])).length
const hidden = (g: SystemGraph, l: Layout) => lines(g, l).filter(x => solid(l).some(b => behind(x.path, b))).length

/** Connectors, each in a network ('' for none), and lines between them. */
const net = (connectors: Record<string, string>, links: string[]): SystemGraph => ({
  devices: [], nodes: [], edges: [], copper: [], nets: [], tests: [], issues: [],
  connectors: Object.entries(connectors).map(([id, network]) => ({ id, device: null, interface: null, network: network || null })),
  networks: [...new Set(Object.values(connectors))].filter(Boolean).map(name => ({ name, segments: [], nodes: [], splices: [], wires: [], devices: [], connectors: Object.keys(connectors).filter(c => connectors[c] === name) })),
  links: links.map((l, i) => ({ id: l, between: l.split('-').map(connector => ({ connector })) as SystemGraph['links'][number]['between'], interfaces: [], connectors: [], nets: [], wires: [`W${i + 1}`], mates: [] })),
})
const empty = normalize({ kabelschau: 3, name: 'x' }), at = (connectors: Record<string, Pos>): Doc => ({ ...empty, system_view: { connectors } })

describe('the layout of the System view', () => {
  it('MOVE-IIIa, all open: 99 boxes and 54 lines, none over or behind another box, wider than high', () => {
    const l = layout(move, g), all = [...solid(l), ...l.groups.map(rect)]
    expect([l.boxes.length, lines(g, l).length, l.groups.length]).toEqual([99, 54, 7])
    expect(overlaps(l)).toBe(0)
    expect(hidden(g, l)).toBe(0)
    const w = Math.max(...all.map(b => b[2])), h = Math.max(...all.map(b => b[3]))
    expect(w).toBeGreaterThan(h)                                             // it was 490 wide and 3828 high
    expect(h).toBeLessThan(1400)
    // the same measure finds what is wrong with boxes in one column and lines from middle to middle
    const column = { groups: [], boxes: l.boxes.map((b, i) => ({ ...b, pos: [40, 40 + i * 64] as Pos })) }, mid = new Map(column.boxes.map(b => [b.id, [b.pos[0] + b.w / 2, b.pos[1] + b.h / 2] as Pos]))
    expect(g.links.filter(x => { const ends = x.between.map(p => ('connector' in p ? p.connector : p.device))
      return column.boxes.some(b => !ends.includes(b.id) && behind(ends.map(e => mid.get(e)!), rect(b))) }).length).toBeGreaterThan(5)
  })

  it('MOVE-IIIa opens as its seven networks, and one opened shows its own boxes', () => {
    const closed = closedAtFirst(move, g)
    expect(closed).toEqual(['BP', 'Battery', 'CDH', 'PL SB', 'SUS', 'Solar panel Y+', 'Solar panel Y-'])
    const l = layout(move, g, new Set(closed))
    expect([solid(l).length, l.groups.filter(x => !x.open).length, overlaps(l)]).toEqual([7, 7, 0])
    expect(lines(g, l)).toEqual([])                                          // no wire leaves a network
    const one = layout(move, g, new Set(closed.filter(n => n !== 'Battery')))
    expect(one.boxes.filter(b => !b.hidden).every(b => b.network === 'Battery')).toBe(true)
    expect([solid(one).length, lines(g, one).length, overlaps(one), hidden(g, one)]).toEqual([6 + 6, 3, 0, 0])
  })

  it('a few boxes are all shown at first, and one network, or none, has no frame', () => {
    const two = net({ A: 'n', B: 'n', C: 'm' }, ['A-B'])
    expect(closedAtFirst(empty, two)).toEqual([])
    expect(layout(empty, two).groups.map(x => [x.name, x.open])).toEqual([['m', true], ['n', true]])
    expect(layout(empty, net({ A: 'n', B: 'n' }, ['A-B'])).groups).toEqual([])
    expect(layout(empty, net({ A: '', B: '' }, ['A-B'])).groups).toEqual([])
  })

  it('a line goes round a box that stands in its way, and straight where none does', () => {
    const three = net({ A: '', B: '', C: '' }, ['A-C']), way = (b: Pos) => { const l = layout(at({ A: [0, 0], B: b, C: [600, 0] }), three); return { path: lines(three, l)[0].path, hidden: hidden(three, l) } }
    expect(way([300, 200])).toEqual({ path: [[150, 18], [600, 18]], hidden: 0 })
    const round = way([300, 0])
    expect(round.hidden).toBe(0)
    expect(round.path.length).toBeGreaterThan(2)
    expect([round.path[0], round.path.at(-1)].map(p => p![1])).toEqual([18, 18])
  })

  it('where the person has put a box it stays, whatever else is there; the others keep clear of it', () => {
    const g = net({ A: '', B: '', C: '', D: '' }, ['A-B', 'B-C']), free = boxes(empty, g).find(b => b.id === 'B')!.pos
    const l = layout(at({ D: free, C: [free[0] + 10, free[1] + 40] }), g), pos = Object.fromEntries(l.boxes.map(b => [b.id, b.pos]))
    expect([pos.D, pos.C]).toEqual([free, [free[0] + 10, free[1] + 40]])
    expect(overlaps(l)).toBe(0)
    const both = layout(at({ A: [5, 5], B: [20, 20] }), g)                   // laid over each other by the person: theirs to choose
    expect(both.boxes.slice(0, 2).map(b => b.pos)).toEqual([[5, 5], [20, 20]])
  })

  it('a closed network joins what is outside it with one line, and is not written to the design', () => {
    const g = net({ A: 'n', B: 'n', C: 'm', D: 'm' }, ['A-B', 'A-C', 'B-C', 'C-D']), l = layout(empty, g, new Set(['n']))
    expect(lines(g, l).map(x => [x.links.map(y => y.id), x.wires, lineText(x)])).toEqual([[['A-C', 'B-C'], ['W2', 'W3'], '2 wires'], [['C-D'], ['W4'], '1 wire']])
    expect(hidden(g, l)).toBe(0)
    expect(Object.keys(placesOf(l.boxes, 'connector:C', [900, 7]).connectors)).toEqual(['C', 'D'])
    const was = layout(at({ A: [1000, 1000] }), g, new Set(['n']))           // one the person placed before keeps its place
    expect(placesOf(was.boxes, 'connector:C', [900, 7]).connectors).toMatchObject({ A: { x: 1000, y: 1000 }, C: { x: 900, y: 7 } })
  })

  it('a network with a box the person placed starts open', () => {
    const doc = { ...move, system_view: { connectors: { CELL: [0, 0] as Pos } } }
    expect(closedAtFirst(doc, g)).toEqual(closedAtFirst(move, g).filter(n => n !== 'Battery'))
  })

  it('shows everything, or one network, within the room there is, and nothing larger than life', () => {
    const l = layout(move, g), inside = (all: { pos: Pos; w: number; h: number }[], network?: string) => {
      const v = fitted(l, 900, 700, network)
      return [v.k, all.map(rect).every(([x, y, r, b]) => x * v.k + v.tx >= 0 && y * v.k + v.ty >= 0 && r * v.k + v.tx <= 900 && b * v.k + v.ty <= 660)]
    }
    const [k, whole] = inside([...l.boxes, ...l.groups])
    expect(whole).toBe(true)
    expect(k).toBeLessThan(1)
    expect(inside(l.groups.filter(x => x.name === 'Battery'), 'Battery')).toEqual([1, true])
  })
})

describe('the System view on the page', () => {
  const view = () => root.querySelector('.system-view'), svg = () => root.querySelector('.system-svg')
  const boxesDrawn = () => root.querySelectorAll('g.sys-box').length
  const labelled = (label: string) => root.querySelectorAll('[aria-label]').find(e => e.getAttribute('aria-label') === label)!
  const click = (label: string) => act(() => { fire(labelled(label), 'click') })
  const mode = (name: string) => act(() => { fire(root.querySelectorAll('button').find(b => b.textContent === name), 'click') })
  const zoom = () => /translate\((\S+) (\S+)\) scale\((\S+)\)/.exec(svg().childNodes[0].getAttribute('transform'))!.slice(1).map(Number)
  const wait = (ms: number) => new Promise(ok => setTimeout(ok, ms))
  const drag = async (target: FakeElement, from: Pos, to: Pos) => {
    act(() => { fire(target, 'pointerdown', { clientX: from[0], clientY: from[1], buttons: 1 }) })
    fire(target, 'pointermove', { clientX: to[0], clientY: to[1], buttons: 1 })
    await wait(30)                                                           // React draws a move, or a turn of the wheel, a moment later
    act(() => { fire(target, 'pointerup', { clientX: to[0], clientY: to[1] }) })
    act(() => { fire(target, 'click') })                                     // as a browser sends it after every press
  }
  const wheel = async (deltaY: number, [clientX, clientY]: Pos) => { fire(svg(), 'wheel', { deltaY, clientX, clientY }); await wait(30) }
  const undo = () => root.querySelectorAll('button').find(b => (b.getAttribute('title') ?? '').startsWith('Undo'))!

  it('opens closed, opens a network, and shows it again after a look at the harness; the design is unchanged', async () => {
    await wait(300)
    mode('System')
    expect(root.querySelectorAll('g.sys-net').length).toBe(7)
    expect(boxesDrawn()).toBe(0)
    click('Open network Battery')
    expect(boxesDrawn()).toBe(6)
    mode('Harness'); mode('System')
    expect(boxesDrawn()).toBe(6)
    click('Close network Battery')
    expect(boxesDrawn()).toBe(0)
    await wait(600)
    expect(stored().system_view).toBeUndefined()
    expect(undo().hasAttribute('disabled')).toBe(true)
  })

  it('a click on a closed network picks its wires, as in the list beside it', () => {
    click('Network Solar panel Y+')
    expect(view().textContent).toContain('network Solar panel Y+8 wires')
    expect(labelled('Network Solar panel Y+').parentNode.getAttribute('class')).toContain('hot')
    expect(labelled('Network BP').parentNode.getAttribute('class')).not.toContain('hot')
  })

  it('says that no boards are linked, and lists the networks, one list at a time', () => {
    act(() => { fire(window, 'keydown', { key: 'Escape', target: root }) })
    expect(view().textContent).toContain('Connectors are shown because no boards are linked: 99 connectors, 54 connections.')
    expect(view().textContent).not.toMatch(/\b0 boards/)
    const lists = () => view().querySelectorAll('ul').map((u: FakeElement) => [u.getAttribute('aria-label'), u.childNodes.length])
    expect(lists()).toEqual([['Networks', 7]])
    act(() => { fire(view().querySelectorAll('.sys-tabs button')[2], 'click') })
    expect(lists()).toEqual([['Connections', 54]])
    click('Network Battery')                                                 // picked in the diagram: its list comes back
    expect(lists()).toEqual([['Networks', 7]])
  })

  it('every network opens and closes at once, and one by the keyboard, which stays on it', () => {
    const all = (text: string) => act(() => { fire(view().querySelectorAll('button').find((b: FakeElement) => b.textContent === text), 'click') })
    all('Open all networks')
    expect(boxesDrawn()).toBe(99)
    all('Close all networks')
    expect(boxesDrawn()).toBe(0)
    act(() => { fire(labelled('Open network Battery'), 'keydown', { key: 'Enter' }) })
    expect(boxesDrawn()).toBe(6)
    expect(root.ownerDocument.activeElement.getAttribute('aria-label')).toBe('Close network Battery')
    act(() => { fire(labelled('Close network Battery'), 'keydown', { key: ' ' }) })
    expect(boxesDrawn()).toBe(0)
    act(() => { fire(window, 'keydown', { key: 'f', target: root }) })
  })

  it('zooms about the pointer, by the buttons and by the keys, and shows everything again', async () => {
    const [tx, ty, k] = zoom(), under = [(200 - tx) / k, (100 - ty) / k]
    await wheel(-100, [200, 100])
    const [x, y, larger] = zoom()
    expect(larger).toBeCloseTo(k * 1.1)
    expect([(200 - x) / larger, (100 - y) / larger].map(Math.round)).toEqual(under.map(Math.round))
    click('Zoom out')
    expect(zoom()[2]).toBeCloseTo(k * 1.1 / 1.25)
    act(() => { fire(window, 'keydown', { key: '0', ctrlKey: true, target: root }) })
    expect(zoom()[2]).toBe(1)
    act(() => { fire(window, 'keydown', { key: 'f', target: root }) })
    expect(zoom()).toEqual([tx, ty, k])
  })

  it('empty space dragged moves the view alone; a box dragged goes as far as the pointer at any zoom', async () => {
    const [tx, ty, k] = zoom()
    await drag(labelled('Network BP'), [10, 10], [70, 40])
    expect(zoom()).toEqual([tx + 60, ty + 30, k])
    expect(view().textContent).not.toContain('network BP')                   // dragged by it, not picked
    await wait(600)
    expect(stored().system_view).toBeUndefined()
    click('Open network Battery')
    await wheel(100, [0, 0])
    const box = root.querySelector('g.sys-box[data-box="connector:CELL"]'), where = () => /translate\((\S+) (\S+)\)/.exec(box.getAttribute('transform'))!.slice(1).map(Number)
    const from = where(), [, , now] = zoom()
    expect(now).toBeLessThan(1)
    await drag(box, [300, 300], [350, 420])
    expect(where()).toEqual([Math.round(from[0] + 50 / now), Math.round(from[1] + 120 / now)])
    expect(zoom()[2]).toBe(now)                                              // the view stays while things move in it
    await wait(600)
    expect(Object.keys(stored().system_view!.connectors!)).toHaveLength(6)   // what is closed is given no place
    act(() => { fire(undo(), 'click') })
    expect(where()).toEqual(from)
    expect(undo().hasAttribute('disabled')).toBe(true)                       // the whole drag was one step

    // a drag that is given up, as when the pen leaves the tablet, was only drawn
    act(() => { fire(box, 'pointerdown', { clientX: 300, clientY: 300, buttons: 1 }) })
    fire(box, 'pointermove', { clientX: 350, clientY: 420, buttons: 1 })
    await wait(30)
    expect(where()).not.toEqual(from)
    act(() => { fire(box, 'pointercancel') })
    expect(where()).toEqual(from)
    expect(undo().hasAttribute('disabled')).toBe(true)
    await wait(600)
    expect(stored().system_view).toBeUndefined()
  })
})

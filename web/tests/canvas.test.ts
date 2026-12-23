// The canvas in a page without a browser: what the pointer does there, and what is drawn again for it.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import * as D from '../src/doc'
import type { View } from '../src/Canvas'
import { load } from '../src/yamlRead'
import { type FakeElement, fire, openPage } from './dom'
import { type TestEngine, startEngine } from './engine'

interface State { doc: D.Doc; report: D.Report | null; sel: D.Sel; multi: string[]; view: View; tool: 'select' | 'hand'; [more: string]: unknown }
let engine: TestEngine
let open: (doc: D.Doc, more?: Partial<State>) => ReturnType<typeof stage>
let stage: (doc: D.Doc, more: Partial<State>) => {
  now: State; said: string[]; el: FakeElement
  put: (more: Partial<State>) => void
  send: (type: string, on: string | null, x?: number, y?: number, more?: object) => void
  drag: (from: string | null, to: [number, number], onto?: string | null, more?: object) => void
}
beforeAll(async () => {
  engine = await startEngine()
  openPage()
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const { act, createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { Canvas } = await import('../src/Canvas')
  stage = (doc, more) => {
    const el = document.createElement('div') as unknown as FakeElement, said: string[] = []
    document.body.appendChild(el as unknown as Node)
    const root = createRoot(el as unknown as Element), no = () => {}
    const now: State = { doc, report: engine.report(doc), sel: null, multi: [], view: { tx: 0, ty: 0, k: 1 }, tool: 'select', ...more }
    const draw = () => act(() => root.render(createElement(Canvas, {
      loading: false, panKey: false, showPins: false, ...now, onMenu: no, onOpen: no, checkpoint: no, say: m => said.push(m),
      setSel: sel => put({ sel, multi: [] }), setMulti: multi => put({ multi, sel: null }), setView: view => put({ view }),
      commit: doc => put({ doc, report: engine.report(doc) }), live: doc => put({ doc }),
    })))
    // what a listener asks for is drawn once it is done, as React does
    let waiting: Partial<State> | null = null, busy = false
    const put = (more: Partial<State>) => { waiting = { ...waiting, ...more }; if (!busy) settle() }
    const settle = () => { while (waiting) { Object.assign(now, waiting); waiting = null; draw() } }
    const find = (on: string | null) => on ? el.querySelector(on) : el.querySelector('svg.canvas')
    const send = (type: string, on: string | null, clientX = 0, clientY = 0, more = {}) => {
      Object.assign(document, { elementFromPoint: () => find(on) })
      busy = true
      act(() => { fire(type === 'pointermove' || type === 'pointerup' ? find(null) : find(on), type, { clientX, clientY, ...more }) })
      busy = false
      settle()
    }
    draw()
    return {
      now, said, el, put, send,
      drag: (from, [x, y], onto = null, more = {}) => {
        send('pointerdown', from, 100, 100, more)
        send('pointermove', onto, (100 + x) / 2, (100 + y) / 2, more)
        send('pointermove', onto, x, y, more)
        send('pointerup', onto, x, y, more)
      },
    }
  }
  open = (doc, more = {}) => stage(doc, more)
}, 120000)

const read = (path: string) => D.normalize(load(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')) as D.Doc)
const demo = () => read('examples/branch-demo/harness.yaml')
const conn = (id: string) => `g.conn[data-node="${id}"]`, pin = (key: string) => `g.pin-dot[data-pin="${key}"]`, grip = (id: string) => `g.handle[data-handle="${id}"]`

describe('what is drawn again', () => {
  /** A design that counts how often the colour of a wire is asked for: once at least for each wire drawn. */
  const counted = () => {
    const doc = demo(), count = { wires: 0 }
    const wires = doc.wires.map(({ color, ...w }) => Object.defineProperty(w, 'color', { enumerable: true, get: () => { count.wires++; return color } }) as D.Wire)
    return { doc: { ...doc, wires }, count }
  }
  it('no wire on a pan, a zoom step or a pointer move', () => {
    const { doc, count } = counted(), s = open(doc)
    expect(count.wires).toBeGreaterThanOrEqual(doc.wires.length)
    const nothing = (what: string, step: () => void) => { count.wires = 0; step(); expect(count.wires, what).toBe(0) }
    nothing('pan', () => s.put({ view: { tx: 40, ty: -25, k: 1 } }))
    nothing('zoom in', () => s.send('wheel', null, 200, 100, { deltaY: -1 }))
    nothing('zoom out', () => s.send('wheel', null, 200, 100, { deltaY: 1 }))
    nothing('a frame drawn round parts', () => { s.send('pointerdown', null, 5, 5); s.send('pointermove', null, 60, 60); s.send('pointermove', null, 90, 90) })
    s.send('pointerup', null, 5, 5)
    s.send('pointerdown', pin(D.pinKey(doc, doc.wires[0].from)), 100, 100)
    nothing('a wire pulled out of a pin', () => { s.send('pointermove', null, 160, 160); s.send('pointermove', null, 200, 220) })
  })
  it('and each of them when one is picked', () => {
    const { doc, count } = counted(), s = open(doc)
    count.wires = 0
    s.put({ sel: { kind: 'wire', id: doc.wires[0].id } })
    expect(count.wires).toBeGreaterThanOrEqual(doc.wires.length)
    expect(s.el.querySelectorAll('.wires .wire.selected').length).toBeGreaterThan(0)
  })
})

describe('the pointer', () => {
  it('picks a connector, adds another with Shift, and moves both', () => {
    const doc = demo(), [a, b] = doc.connectors, s = open(doc)
    s.send('pointerdown', conn(a.id)); s.send('pointerup', conn(a.id))
    expect(s.now.sel).toEqual({ kind: 'connector', id: a.id })
    s.send('pointerdown', conn(b.id), 0, 0, { shiftKey: true }); s.send('pointerup', conn(b.id), 0, 0, { shiftKey: true })
    expect(s.now.multi).toEqual([a.id, b.id])
    s.drag(conn(a.id), [130, 80])
    const at = (id: string) => s.now.doc.connectors.find(c => c.id === id)!.pos!
    expect(at(a.id)).toEqual([a.pos![0] + 30, a.pos![1] - 20])
    expect(at(b.id)).toEqual([b.pos![0] + 30, b.pos![1] - 20])
  })
  it('picks what lies in a frame, and nothing with a click on open canvas', () => {
    const s = open(demo())
    s.send('pointerdown', null, -2000, -2000); s.send('pointermove', null, 5000, 5000); s.send('pointerup', null, 5000, 5000)
    expect(s.now.multi).toEqual([...s.now.doc.connectors, ...s.now.doc.topology.nodes].map(x => x.id))
    s.send('pointerdown', null, 5, 5); s.send('pointerup', null, 5, 5)
    expect(s.now).toMatchObject({ sel: null, multi: [] })
  })
  it('joins two pins by a wire, once', () => {
    const doc = demo(), [a, b] = [doc.connectors[0], doc.connectors[1]].map(c => `${c.id}.${D.pinsOf(doc, c)[0]}`)
    const s = open({ ...doc, wires: doc.wires.filter(w => ![w.from, w.to].some(e => e === a || e === b)) }), had = s.now.doc.wires.length
    s.drag(pin(a), [200, 200], pin(b))
    expect(s.now.doc.wires.at(-1)).toMatchObject({ from: a, to: b })
    expect(s.now.sel).toEqual({ kind: 'wire', id: s.now.doc.wires.at(-1)!.id })
    s.drag(pin(a), [200, 200], pin(b))
    expect(s.now.doc.wires.length).toBe(had + 1)
    expect(s.said).toContain('Those two ends are already joined by a wire.')
  })
  it('leaves a wire let go on open canvas loose there', () => {
    const doc = demo(), a = `${doc.connectors[0].id}.${D.pinsOf(doc, doc.connectors[0])[0]}`, s = open(doc)
    s.drag(pin(a), [400, 900])
    expect(s.now.doc.loose_ends).toHaveLength(1)
    expect(s.now.sel).toEqual({ kind: 'loose', id: s.now.doc.loose_ends![0].id })
  })
  it('runs a segment from the grip of one part to another, or to a new branch point', () => {
    const doc = demo(), [a, b] = doc.connectors, s = open(doc)
    s.drag(grip(a.id), [300, 300], conn(b.id))
    expect(s.now.doc.topology.segments.at(-1)!.between).toEqual([a.id, b.id])
    s.drag(grip(a.id), [300, 900])
    expect(s.now.doc.topology.nodes.at(-1)!.pos).toEqual([300, 900])
    expect(s.now.sel).toEqual({ kind: 'node', id: s.now.doc.topology.nodes.at(-1)!.id })
  })
  it('pans with the hand, and zooms about the pointer', () => {
    const doc = demo(), s = open(doc, { tool: 'hand' })
    s.drag(conn(doc.connectors[0].id), [130, 80])
    expect(s.now.view).toEqual({ tx: 30, ty: -20, k: 1 })
    expect(s.now.doc).toBe(doc)
    s.send('wheel', null, 230, 180, { deltaY: -1 })
    const { tx, ty, k } = s.now.view
    expect(k).toBeCloseTo(1.1)
    expect([(230 - tx) / k, (180 - ty) / k].map(Math.round)).toEqual([200, 200])
  })
})

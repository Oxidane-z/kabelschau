// The canvas in a page without a browser: what the pointer does there, and what is drawn again for it.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import * as D from '../src/doc'
import type { View } from '../src/Canvas'
import { mono, sans } from '../src/canvas/cut'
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
    const doc = demo(), count = { wires: 0, of: new Set<string>() }
    const wires = doc.wires.map(({ color, ...w }) => Object.defineProperty(w, 'color', { enumerable: true, get: () => { count.wires++; count.of.add(w.id); return color } }) as D.Wire)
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
  it('and by a step of the keyboard only the one wire it comes to, a second time on top', () => {
    const { doc, count } = counted(), s = open(doc), canvas = s.el.querySelector('svg.canvas') as FakeElement
    const drawn = () => canvas.childNodes.filter((g: FakeElement) => g.getAttribute?.('aria-hidden')).map((g: FakeElement) => g.html).join(), before = drawn()
    expect(canvas.childNodes.filter((g: FakeElement) => g.getAttribute?.('aria-hidden'))).toHaveLength(2)
    const step = (key: string) => { count.of.clear(); s.send('keydown', null, 0, 0, { key }); return [...count.of] }
    s.send('focusin', null); canvas.focus()
    expect(s.el.querySelectorAll('.ring')).toHaveLength(1)
    expect(doc.connectors.flatMap(() => step('ArrowDown'))).toEqual([])
    const at = () => s.el.querySelector('.ring').getAttribute('aria-label') as string
    step('Home'); step('ArrowRight')
    let wires = 0
    for (let i = 0; i < 12; i++) { const read = step('ArrowDown'), id = /^Wire (\w+)/.exec(at())?.[1]; expect(read).toEqual(id ? [id] : []); if (id) wires++ }
    expect(wires).toBeGreaterThan(1)
    expect(s.el.querySelectorAll('.ring')).toHaveLength(1)
    expect(drawn()).toBe(before)
  })
  it('and leaves what is written readable: the lengths and pins are over the ring, a name is in it or beside it', () => {
    const was = demo(), doc = { ...was, connectors: was.connectors.map((c, i) => (i ? c : { ...c, exit: 'up' as const })) }       // one with its name to the left
    const s = open(doc), canvas = s.el.querySelector('svg.canvas') as FakeElement
    s.send('focusin', null); canvas.focus()
    const all = s.el.querySelectorAll('.wires, .ring, .seg-label, .pin-dot').map(e => /\b(wires|ring|seg-label|pin-dot)\b/.exec(e.getAttribute('class')!)![1])
    expect(all.filter((c, i) => c !== all[i - 1])).toEqual(['wires', 'ring', 'seg-label', 'pin-dot'])
    const seen = new Set<boolean>()
    for (const c of doc.connectors) {
      s.send('keydown', null, 0, 0, { key: 'Home' })
      for (let i = 0; i < 20 && !s.el.querySelector('.ring').getAttribute('aria-label')!.startsWith(`Connector ${c.id},`); i++) s.send('keydown', null, 0, 0, { key: 'ArrowDown' })
      const [x, y] = /^M(\S+),(\S+) h/.exec(s.el.querySelector('.ring-line').getAttribute('d')!)!.slice(1).map(Number)
      const tag = s.el.querySelector(`${conn(c.id)} .conn-tag`), above = tag.getAttribute('text-anchor') === 'middle'
      seen.add(above)
      expect(above ? Number(tag.getAttribute('y')) - 13 - y : x - Number(tag.getAttribute('x')), c.id).toBeGreaterThan(5)
    }
    expect(seen.size).toBe(2)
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

describe('texts with no room for all of them', () => {
  const LONG = 'N-type jack, straight, bulkhead, IP67, crimp, RG142/RG223/RG400', HDRM = 'HDRM solar panel DEDRA X+'
  /** Connectors in a row, `apart` from each other, with these names. */
  const row = (names: string[], apart: number, more: object = {}) => D.normalize({
    connectors: names.map((label, i) => ({ id: `J${i + 1}`, label, pincount: 3, pos: [i * apart, 0], exit: 'right' })), styles: [], topology: { nodes: [], segments: [] }, splices: [], wires: [], ...more,
  } as unknown as D.Doc)
  const name = (s: ReturnType<typeof open>, id: string) => s.el.querySelector(`${conn(id)} .conn-tag`).childNodes[1].textContent as string
  const title = (s: ReturnType<typeof open>, on: string) => s.el.querySelector(on).childNodes.find((n: FakeElement) => n.nodeName === 'title')?.textContent as string | undefined
  const zoom = (k: number) => ({ view: { tx: 0, ty: 0, k } })

  it('a name is cut at a word with a sign, and is there in full under the pointer', () => {
    const s = open(row([LONG, 'Fan', LONG], 60))
    expect(name(s, 'J1')).toBe('N-type jack, straight …')
    expect(title(s, conn('J1'))).toBe(`J1 ${LONG}`)
    expect([name(s, 'J2'), title(s, conn('J2'))]).toEqual(['Fan', undefined])
    const under = (id: string) => s.el.querySelector(`${conn(id)} .conn-tag`).style.pointerEvents
    expect([under('J1'), under('J2')]).toEqual(['auto', undefined])
  })
  it('goes on as far as there is room beside it', () => {
    const near = open(row(['A', HDRM, 'B'], 60)), far = open(row(['A', HDRM, 'B'], 240))
    expect(name(near, 'J2')).toMatch(/…$/)
    expect(name(far, 'J2')).toBe(HDRM)
    expect(title(far, conn('J2'))).toBeUndefined()
    const runs = far.now.doc
    far.put({ doc: { ...runs, topology: { nodes: [{ id: 'N1', pos: [300, -300] }, { id: 'N2', pos: [300, 300] }], segments: [{ id: 'S1', between: ['N1', 'N2'] }] } } as D.Doc })
    expect(name(far, 'J2'), 'a run in the way').toMatch(/…$/)
  })
  it('goes on where the canvas is empty, but not out of a wide drawing', () => {
    expect(name(open(row([LONG], 0)), 'J1')).toBe(LONG)
    const s = open(row([LONG, LONG, 'A', LONG], 1000))
    expect(['J1', 'J2', 'J4'].map(id => name(s, id))).toEqual(['N-type jack, straight …', LONG, 'N-type jack, straight …'])
  })
  it('a connector with no name has only its id', () => {
    const s = open(row([''], 0), { showPins: true })
    expect(s.el.querySelector(`${conn('J1')} .conn-tag`).textContent).toBe('J1')
    expect(s.el.querySelector('.panel-title').textContent).toBe('J1')
  })
  it('two long names beside each other do not meet', () => {
    const s = open(row([LONG, LONG, LONG, LONG], 300)), at = (id: string) => Number(s.el.querySelector(`${conn(id)} .conn-tag`).getAttribute('x'))
    const half = (id: string) => (sans(name(s, id)) * 13 + mono(id) * 12 + 6) / 2
    expect(name(s, 'J2').length).toBeGreaterThan(22)
    expect(at('J2') + half('J2')).toBeLessThan(at('J3') - half('J3'))
  })
  it('never shows less than the 22 letters it always had', () => {
    const s = open(row(['MOLEX PICO-LOCK 504050', 'WWWWWWWWWWWWWWWWWWWWWW'], 50))
    expect([name(s, 'J1'), name(s, 'J2')]).toEqual(['MOLEX PICO-LOCK 504050', 'WWWWWWWWWWWWWWWWWWWWWW'])
  })
  it('more of it is there zoomed in, in letters no smaller than at 100 %', () => {
    const s = open(row([LONG, 'Fan', LONG], 60))
    const seen = [0.4, 1, 1.35, 2, 3].map(k => { s.put(zoom(k)); return name(s, 'J1') })
    expect(seen[0]).toBe(seen[1])
    expect(seen.slice(1)).toEqual(['N-type jack, straight …', 'N-type jack, straight …', 'N-type jack, straight, bulkhead, IP67, crimp …', LONG])
    const size = (id: string) => (s.el.querySelector(`${conn(id)} .conn-tag`).childNodes[1] as FakeElement).style.fontSize as string | undefined
    expect(parseFloat(size('J1')!) * 3).toBeGreaterThanOrEqual(1)
    expect(size('J2')).toBeFalsy()
    s.put(zoom(1.35))
    expect(size('J1'), 'no smaller letters where they show no more').toBeFalsy()
  })
  it('in a pin table: the signal, where the wires go, and the name', () => {
    const wires = [{ id: 'W1', from: 'J1.1', to: 'J2.1', signal: 'MOTOR_TEMP_SENSE_POSITIVE' }, { id: 'W2', from: 'J1.2', to: 'J2.2' }, { id: 'W3', from: 'J1.2', to: 'J2.3' }, { id: 'W4', from: 'J1.3', to: 'J2.3', signal: 'GND' }]
    const s = open(row([LONG, 'Fan'], 900, { wires }), { showPins: true, ...zoom(1) })
    const cell = (key: string, what: string) => s.el.querySelector(`g.pin[data-pin="${key}"] .pin-${what}`).textContent as string
    expect(s.el.querySelector('.panel-title').textContent).toMatch(/^J1N-type jack.*…$/)
    expect(s.el.querySelector('.panel-bg').textContent).toBe(`J1 ${LONG}`)
    expect(cell('J1.1', 'sig')).toBe('MOTOR_TEMP_…')
    expect(cell('J1.1', 'peer')).toBe('J2.1')
    expect(title(s, 'g.pin[data-pin="J1.1"]')).toBe('MOTOR_TEMP_SENSE_POSITIVE · J2.1')
    expect([cell('J1.2', 'peer'), title(s, 'g.pin[data-pin="J1.2"]')]).toEqual(['J2.2 J2.3', undefined])
    expect([cell('J1.3', 'sig'), cell('J1.3', 'peer')]).toEqual(['GND', 'J2.3'])
    // a pin so full of wires that nothing else has room there says so, and no more
    const full = open(row([LONG, 'Fan'], 900, { wires: Array.from({ length: 14 }, (_, i) => ({ id: `W${i}`, from: 'J1.1', to: `J2.${i % 3 + 1}` })) }), { showPins: true, ...zoom(1) })
    expect(['sig', 'peer'].map(x => full.el.querySelector(`g.pin[data-pin="J1.1"] .pin-${x}`).textContent)).toEqual(['', '…'])
    s.put(zoom(2.5))
    expect(cell('J1.1', 'sig')).toBe('MOTOR_TEMP_SENSE_POSITIVE')
    expect(title(s, 'g.pin[data-pin="J1.1"]')).toBeUndefined()
  })
})

// The canvas keeps what an edit leaves alone. So whatever is edited, and in whatever order, it must show
// what a canvas opened on the same design shows.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import * as D from '../src/doc'
import { carry } from '../src/keep'
import { load } from '../src/yamlRead'
import { type FakeElement, openPage } from './dom'
import { type TestEngine, startEngine } from './engine'

let engine: TestEngine
let mount: () => { show: (doc: D.Doc, report: D.Report | null, more?: object) => string; close: () => void }
beforeAll(async () => {
  engine = await startEngine()
  openPage()
  const { flushSync } = await import('react-dom')
  const { createElement } = await import('react')
  const { createRoot } = await import('react-dom/client')
  const { Canvas } = await import('../src/Canvas')
  const no = () => {}
  mount = () => {
    const el = document.createElement('div')
    document.body.appendChild(el)
    const root = createRoot(el)
    return {
      show: (doc, report, more = {}) => {
        flushSync(() => root.render(createElement(Canvas, { doc, report, loading: false, sel: null, setSel: no, multi: [], setMulti: no, tool: 'select', panKey: false,
          onMenu: no, onOpen: no, showPins: false, view: { tx: 0, ty: 0, k: 1 }, setView: no, say: no, run: no as never, ...more })))
        return (el as unknown as FakeElement).html
      },
      close: () => { flushSync(() => root.unmount()); el.parentNode!.removeChild(el) },
    }
  }
}, 120000)

const read = (path: string) => D.normalize(load(readFileSync(fileURLToPath(new URL(`../../${path}`, import.meta.url)), 'utf8')) as D.Doc)
const first = (d: D.Doc) => ({ c: d.connectors[0].id, far: d.connectors[d.connectors.length - 1].id, s: d.topology.segments[0].id, w: d.wires[0].id })

/** One edit of each part of a design that the canvas draws, or does not. */
const EDITS: [string, (d: D.Doc) => D.Doc][] = [
  ['a name', d => ({ ...d, name: 'Another' })],
  ['a length', d => ({ ...d, topology: { ...d.topology, segments: d.topology.segments.map(s => ({ ...s, length_mm: 777 })) } })],
  ['a colour and a signal', d => D.patchWire(d, first(d).w, { color: 'PK', signal: 'NEW' })],
  ['a connector moved', d => D.moveBy(d, [first(d).c], 45, -70)],
  ['another moved', d => D.moveBy(d, [first(d).far], -30, 90)],
  ['one turned', d => D.rotate(d, first(d).c)],
  ['a fold', d => D.setFold(d, first(d).s)],
  ['no fold', d => D.setFold(d, first(d).s, null)],
  ['a branch point moved', d => ({ ...d, topology: { ...d.topology, nodes: d.topology.nodes.map(n => ({ ...n, pos: [(n.pos?.[0] ?? 0) + 25, (n.pos?.[1] ?? 0) + 40] as D.Pos })) } })],
  ['more pins', d => ({ ...d, connectors: d.connectors.map(c => (c.id === first(d).c && !c.style ? { ...c, pincount: 9 } : c)) })],
  ['a wire gone', d => D.remove(d, { kind: 'wire', id: first(d).w })],
  ['cables renamed in type', d => ({ ...d, cables: d.cables?.map(c => ({ ...c, type: 'other' })) })],
  ['a wire in no cable', d => ({ ...d, wires: d.wires.map(({ cable: _, ...w }) => w) })],
  ['two wires twisted', d => ({ ...d, wires: d.wires.map((w, i) => (i < 2 ? { ...w, twist: 'T1' } : w)) })],
  ['one of them moved', d => D.moveBy(d, [first(d).far], 20, 15)],
  ['a coaxial cable', d => ({ ...d, cables: [...d.cables ?? [], { id: 'KX', kind: 'coax', type: 'RG316' }], wires: d.wires.map((w, i) => (i === 2 ? { ...w, cable: 'KX' } : w)) })],
  ['a mate', d => ({ ...d, mates: [...d.mates ?? [], { from: first(d).c, to: first(d).far }] })],
]

describe('an edited canvas shows what a new one shows', () => {
  it.each(['examples/branch-demo/harness.yaml', 'examples/picolock-demo/harness.yaml', 'tests/fixtures/editor/joints.yaml', 'tests/fixtures/editor/shield-follow.yaml', 'tests/fixtures/editor/mate-finding.yaml'])('%s', path => {
    const fresh = (...args: Parameters<ReturnType<typeof mount>['show']>) => { const m = mount(), html = m.show(...args); m.close(); return html }
    const kept = mount()
    let doc = read(path), report: D.Report | null = null, moved = 0
    expect(kept.show(doc, null)).toBe(fresh(doc, null))
    report = engine.report(doc)
    let was = kept.show(doc, report)
    expect(was).toBe(fresh(doc, report))
    for (const [what, edit] of EDITS) {
      doc = edit(doc)
      // at once, with the report of a moment ago, and again when the new one is there
      expect(kept.show(doc, report), what).toBe(fresh(doc, report))
      report = carry(report, engine.report(doc))                 // as the store hands it on
      const now = kept.show(doc, report)
      expect(now, `${what}, checked`).toBe(fresh(doc, report))
      if (now !== was) moved++
      was = now
    }
    expect(moved).toBeGreaterThan(5)
    kept.close()
  }, 60000)                                                    // seconds of work, which a busy computer takes longer for
})

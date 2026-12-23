// The whole editor mounted in a page without a browser (tests/dom.ts), with the real checking engine behind it,
// and the few things a person does there: press a key, click, choose a file.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Doc } from '../../src/doc'
import { FakeElement, fire, openPage } from '../dom'
import { type TestEngine, startEngine } from '../engine'

export const fixture = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf-8')
const KICAD = '__import__("kabelschau.kicad", fromlist=["x"])', ASSEMBLY = '__import__("kabelschau.assembly", fromlist=["x"])'
/** What engine.worker.ts does for the dialogs opened here. */
const DOES: Record<string, string> = {
  summary: `${ASSEMBLY}.summarize(a[0])`,
  soldered: '__import__("kabelschau.soldered", fromlist=["x"]).candidates(a[0]["doc"])',
  'kicad read': `${KICAD}.read_board(a[0]["text"], a[0]["name"])`,
  'kicad propose': `${KICAD}.propose_wires(a[0]["a"], a[0]["b"])`,
  'kicad plan': `(lambda k, p: (lambda got: dict(got, parts=[[{"count": k.electrical_count(q), "housings": k.housings(q, p["styles"]) if q["pins"] else []} for q in b["parts"]] for b in got["boards"]]))(k.combine(p["boards"])))(${KICAD}, a[0])`,
  'kicad compare': `(lambda k, p: (lambda got: (lambda out: dict(out, boards=got["boards"], issues=got["issues"] + out["issues"]))(k.compare(p["doc"], got["boards"], p.get("links"), p["styles"])))(k.combine(p["boards"])))(${KICAD}, a[0])`,
}

export interface Page {
  root: FakeElement; engine: TestEngine
  act: (step: () => void) => void
  key: (key: string, more?: Record<string, unknown>) => { defaultPrevented: boolean }
  click: (e: FakeElement | undefined, more?: object) => void
  /** the button (or other element) with this text at its start, or this label */ button: (name: string, within?: FakeElement) => FakeElement
  menu: (menu: string, item: string) => void
  choose: (...files: { name: string; data: string | Uint8Array }[]) => void
  until: (ready: () => unknown, what?: string) => Promise<void>
  /** the open harness as it is kept */ stored: () => Doc
  /** the window becomes this large */ resize: (to: readonly [number, number]) => void
  /** the check has come back */ checked: () => Promise<void>
}

/** Where the parts of the page are in a window of this size, by what is open: the rules of styles/topbar.css,
 *  canvas.css, dock.css, narrow.css and systemview.css. */
function rectOf(root: FakeElement, e: FakeElement, [W, H]: readonly [number, number]): [number, number, number, number] | null {
  const is = (c: string) => (e.getAttribute('class') ?? '').split(' ').includes(c), has = (sel: string) => !!root.querySelector(sel)
  const phone = W <= 720, top = phone ? 48 : 54, rail = phone ? 40 : 48, dock = 44, system = has('.system-view')
  const parts = has('.parts') && !(system && !has('.harnesses')) ? 268 : 0, inspector = has('.app.with-inspector') && !system && !(W <= 960 && has('.app.with-parts')) ? 286 : 0
  const left = rail + (phone ? 0 : parts), right = W - (phone ? 0 : inspector)
  if (is('stage') || is('canvas')) return [left, top, right, H - dock]
  if (is('bottom')) return [left, is('open') ? H - Math.min(295, H * 0.44) : H - dock, right, H]
  if (is('right')) return inspector ? [W - (phone ? 268 : inspector), top, W, H] : [0, 0, 0, 0]
  if (is('parts')) return parts ? [rail, top, rail + parts, H] : [0, 0, 0, 0]
  return null
}
/** Puts the parts of the page at their places, and tells who watches the size of one when it changes. */
function layOut(root: FakeElement, size: readonly [number, number]): (to?: readonly [number, number]) => void {
  const plain = FakeElement.prototype.getBoundingClientRect, watched = new Set<{ e: FakeElement; fn: () => void; was: string }>()
  let window_ = size
  FakeElement.prototype.getBoundingClientRect = function (this: FakeElement) {
    const r = rectOf(root, this, window_)
    return r ? { left: r[0], top: r[1], x: r[0], y: r[1], right: r[2], bottom: r[3], width: r[2] - r[0], height: r[3] - r[1] } : plain.call(this)
  }
  const sizeOf = (e: FakeElement) => { const { width, height } = e.getBoundingClientRect(); return `${width} ${height}` }
  Object.assign(globalThis, { innerWidth: size[0], innerHeight: size[1], ResizeObserver: class {
    fn: () => void; constructor(fn: () => void) { this.fn = fn }
    observe(e: FakeElement) { watched.add({ e, fn: this.fn, was: sizeOf(e) }); this.fn() }
    disconnect() { for (const w of watched) if (w.fn === this.fn) watched.delete(w) }
  } })
  return (to = window_) => {
    window_ = to
    Object.assign(globalThis, { innerWidth: to[0], innerHeight: to[1] })
    for (const w of watched) { const now = sizeOf(w.e); if (now !== w.was) { w.was = now; w.fn() } }
  }
}

/** The editor, opened on these harnesses (the first is on the canvas). `answers` replaces what the engine says.
 *  With `size` the page has a window of that size and is laid out in it; else every part is 900 by 700. */
export async function openEditor(docs: Doc[], { flags = {}, answers = {}, size }: { flags?: Record<string, string>; answers?: Record<string, unknown>; size?: readonly [number, number] } = {}): Promise<Page> {
  const engine = await startEngine()
  const page = openPage((m, reply) => {
    const data = JSON.parse(m.doc)
    if (!m.op) return reply({ seq: m.seq, report: engine.call('Design(a[0]).report()', data) })
    const op = m.op === 'kicad' ? `kicad ${data.action}` : m.op
    try { reply({ result: m.seq, data: JSON.stringify(op in answers ? answers[op] : engine.call(DOES[op], data)) }) } catch (e) { reply({ result: m.seq, error: String(e) }) }
  }, w => w.onmessage({ data: { ready: true } }))
  const { root, storage } = page
  // a field that has the keyboard is asked for what is marked in it when another key comes
  Object.assign(globalThis, { getSelection: () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }) })
  const { draftOf } = await import('../../src/persist')
  docs.forEach((d, i) => storage.setItem(`kabelschau.harness.h${i + 1}`, draftOf(d)))
  storage.setItem('kabelschau.project.v1', JSON.stringify({ order: docs.map((_, i) => `h${i + 1}`), current: 'h1' }))
  for (const [k, v] of Object.entries(flags)) storage.setItem(k, v)
  const flush = (await import('react-dom')).flushSync, resize = size ? layOut(root, size) : () => {}
  const act = (step: () => void) => { flush(step); flush(() => resize()) }
  const { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { App } = await import('../../src/App')
  act(() => createRoot(root as unknown as Element).render(createElement(App)))

  const key: Page['key'] = (k, { target = document.body, ...more } = {}) => { let e: any; act(() => { e = fire(target, 'keydown', { key: k, ...more }) }); return e }
  const click: Page['click'] = (e, more = {}) => { if (!e) throw new Error('nothing to click'); act(() => { fire(e, 'click', more) }) }
  const button: Page['button'] = (name, within = root) => within.querySelectorAll('button').find(b => b.getAttribute('aria-label') === name || b.textContent.trim().startsWith(name))!
  const until: Page['until'] = async (ready, what = String(ready)) => {
    for (let i = 0; i < 400 && !ready(); i++) await new Promise(ok => setTimeout(ok, 5))
    if (!ready()) throw new Error(`still waiting: ${what}`)
  }
  return {
    root, engine, act, key, click, button, until, resize: to => flush(() => resize(to)),
    menu: (menu, item) => {
      click(button(menu, root.querySelector('header.top')))
      click(button(item, root.querySelector('header.top .popup')))
    },
    choose: (...files) => act(() => {
      const input = root.querySelector('header.top').querySelector('input[type="file"]') ?? root.querySelectorAll('input').find(i => i.type === 'file')
      Object.assign(input, { files: files.map(f => new File([f.data as BlobPart], f.name)) })
      fire(input, 'change')
    }),
    stored: () => { act(() => { fire(window, 'pagehide') }); const d = JSON.parse(storage.getItem(`kabelschau.harness.${JSON.parse(storage.getItem('kabelschau.project.v1')!).current}`)!); return d.doc ?? d },
    checked: () => until(() => /^Check(ed| errors)$/.test(root.querySelector('.engine').textContent), 'the check'),
  }
}

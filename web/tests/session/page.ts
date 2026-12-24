// The whole editor mounted in a page without a browser (tests/dom.ts), with the real checking engine behind it,
// and the few things a person does there: press a key, click, choose a file.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { afterAll, expect } from 'vitest'
import type { Doc } from '../../src/doc'
import { FakeElement, fire, openPage } from '../dom'
import { type TestEngine, startEngine } from '../engine'

// What React says is wrong with the page: two things beside each other with one key are drawn twice, or not at all.
const wrong = new Set<string>(), say = console.error
console.error = (...a: unknown[]) => { if (/same key|unique "key"/.test(String(a[0]))) wrong.add(a.map(String).join(' ').slice(0, 300)); say(...a) }
afterAll(() => { expect([...wrong], 'React finds a key given twice, or none').toEqual([]) })

export const fixture = (path: string) => readFileSync(fileURLToPath(new URL(`../../../${path}`, import.meta.url)), 'utf-8')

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
  const phone = W <= 720, top = phone ? 48 : 54, rail = phone ? 40 : 48, system = has('.system-view')
  const dock = Number.parseFloat((root.querySelector('.app')?.style as unknown as Record<string, string> | undefined)?.['--dock'] ?? '44')      // dock/Dock.tsx sets it
  const parts = has('.parts') && !(system && !has('.harnesses')) ? 268 : 0, inspector = has('.app.with-inspector') && !system ? 286 : 0
  const left = rail + (phone ? 0 : parts), right = W - (phone ? 0 : inspector)
  if (is('stage') || is('canvas')) return [left, top, right, H - dock]
  if (is('bottom')) return [left, H - dock, right, H]
  if (is('right')) return inspector ? [W - (phone ? 268 : inspector), top, W, H] : [0, 0, 0, 0]
  if (is('parts')) return parts ? [rail, top, rail + parts, H] : [0, 0, 0, 0]
  return null
}
/** Puts the parts of the page at their places, and tells who watches the size of one when it changes. */
function layOut(root: FakeElement, size: readonly [number, number], tell: () => void): (to?: readonly [number, number]) => void {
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
    if (to[0] !== innerWidth || to[1] !== innerHeight) { Object.assign(globalThis, { innerWidth: to[0], innerHeight: to[1] }); tell() }
    for (const w of watched) { const now = sizeOf(w.e); if (now !== w.was) { w.was = now; w.fn() } }
  }
}

/** The editor, opened on these harnesses (the first is on the canvas). `answers` replaces what the engine says.
 *  With `size` the page has a window of that size and is laid out in it; else every part is 900 by 700. */
export async function openEditor(docs: Doc[], { flags = {}, answers = {}, size }: { flags?: Record<string, string>; answers?: Record<string, unknown>; size?: readonly [number, number] } = {}): Promise<Page> {
  const engine = await startEngine()
  const page = openPage((m, reply) => {
    const data = JSON.parse(m.doc)
    if (!m.op) return reply({ seq: m.seq, report: engine.ask('report', data) })
    try { reply({ result: m.seq, data: JSON.stringify(m.op in answers ? answers[m.op] : engine.ask(m.op, data, m.file)) }) } catch (e) { reply({ result: m.seq, error: String(e) }) }
  }, w => w.onmessage({ data: { ready: true } }))
  const { root, storage } = page
  // a field that has the keyboard is asked for what is marked in it when another key comes
  Object.assign(globalThis, { getSelection: () => ({ anchorNode: null, anchorOffset: 0, focusNode: null, focusOffset: 0 }) })
  const { draftOf } = await import('../../src/persist')
  docs.forEach((d, i) => storage.setItem(`kabelschau.harness.h${i + 1}`, draftOf(d)))
  storage.setItem('kabelschau.project.v1', JSON.stringify({ order: docs.map((_, i) => `h${i + 1}`), current: 'h1' }))
  for (const [k, v] of Object.entries(flags)) storage.setItem(k, v)
  const flush = (await import('react-dom')).flushSync, resize = size ? layOut(root, size, () => flush(() => { fire(window, 'resize') })) : () => {}
  const act = (step: () => void) => { flush(step); flush(() => resize()) }
  const { createElement } = await import('react'), { createRoot } = await import('react-dom/client'), { App } = await import('../../src/App')
  act(() => createRoot(root as unknown as Element).render(createElement(App)))

  const key: Page['key'] = (k, { target = document.body, ...more } = {}) => { let e: any; act(() => { e = fire(target, 'keydown', { key: k, ...more }) }); return e }
  const click: Page['click'] = (e, more = {}) => { if (!e) throw new Error('nothing to click'); act(() => { fire(e, 'click', more) }) }
  const button: Page['button'] = (name, within = root) => within.querySelectorAll('button').find(b => b.getAttribute('aria-label') === name || b.textContent.trim().startsWith(name))!
  const until: Page['until'] = async (ready, what = String(ready)) => {
    for (let i = 0; i < 400 && !ready(); i++) await new Promise(ok => setTimeout(ok, 5))
    if (!ready()) throw new Error(`still waiting: ${what}`)
    await new Promise(ok => setTimeout(ok))                    // and what React puts off until the page is drawn: the keys hear of a dialog then
  }
  return {
    root, engine, act, key, click, button, until, resize: to => flush(() => resize(to)),
    menu: (menu, item) => {
      click(button(menu, root.querySelector('header.top')))
      const popup = () => root.querySelector('header.top .popup')
      // it may be in a group, as a person finds it: one after the other is opened
      for (const heading of popup().querySelectorAll('button[aria-expanded="false"]').map(b => b.textContent)) if (!button(item, popup())) click(button(heading, popup()))
      click(button(item, popup()))
    },
    choose: (...files) => act(() => {
      const input = root.querySelector('header.top').querySelector('input[type="file"]') ?? root.querySelectorAll('input').find(i => i.type === 'file')
      Object.assign(input, { files: files.map(f => new File([f.data as BlobPart], f.name)) })
      fire(input, 'change')
    }),
    stored: () => { act(() => { fire(window, 'pagehide') }); const d = JSON.parse(storage.getItem(`kabelschau.harness.${JSON.parse(storage.getItem('kabelschau.project.v1')!).current}`)!); return d.doc ?? d },
    checked: async () => {
      await new Promise(ok => setTimeout(ok))                    // right after a change the page still says what the check before it found
      await until(() => /^Check(ed| errors)$/.test(root.querySelector('.engine').textContent), 'the check')
    },
  }
}

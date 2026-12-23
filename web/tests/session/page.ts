// The whole editor mounted in a page without a browser (tests/dom.ts), with the real checking engine behind it,
// and the few things a person does there: press a key, click, choose a file.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Doc } from '../../src/doc'
import { type FakeElement, fire, openPage } from '../dom'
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
  /** the check has come back */ checked: () => Promise<void>
}

/** The editor, opened on these harnesses (the first is on the canvas). `answers` replaces what the engine says. */
export async function openEditor(docs: Doc[], { flags = {}, answers = {} }: { flags?: Record<string, string>; answers?: Record<string, unknown> } = {}): Promise<Page> {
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
  const act = (await import('react-dom')).flushSync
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
    root, engine, act, key, click, button, until,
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

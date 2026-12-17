import { useEffect, useRef, useState } from 'react'
import { demoDoc } from './demo'
import { Canvas, type Tool, type View } from './Canvas'
import { Bottom, Inspector } from './Panels'
import { Library } from './Library'
import { BUILTIN, fromBuiltin, loadLibrary, saveLibrary, withStyle } from './shelf'
import { type Doc, type Pos, type Sel, PANEL_HEAD, PANEL_W, ROW, addConnector, addNode, bodySize, emptyDoc, footprint, remove, rotate } from './doc'
import { download, fromYaml, slug, toYaml, useDocStore, useEngine } from './store'

const CUT_COLS = ['wire', 'signal', 'color', 'awg', 'cable', 'from', 'to', 'length_mm', 'cut_mm', 'route'] as const

export function App() {
  const store = useDocStore()
  const { doc } = store
  const engine = useEngine(doc)
  const [sel, setSel] = useState<Sel>(null)
  const [tool, setTool] = useState<Tool>('select')
  const [view, setView] = useState<View>({ tx: 80, ty: 80, k: 1 })
  const [pins, setPins] = useState(4)
  const [model, setModel] = useState('')           // library model for the next connector; '' = plain
  const [library, setLibrary] = useState(false)
  const [toast, setToast] = useState('')
  const [showPins, setShowPins] = useState(true)
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('kabelplot.theme')
    return saved === 'dark' || saved === 'light' ? saved : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    localStorage.setItem('kabelplot.theme', theme)
  }, [theme])
  const [mine, setMineState] = useState(loadLibrary)   // connector models kept for every design
  const setMine = (list: typeof mine) => {
    setMineState(list)
    if (!saveLibrary(list)) say('Your library is too big for this browser to keep. Export it to a file, or remove some pictures.')
  }
  // Choosing a model that is on a shelf rather than in the design brings it into the design first.
  const pickModel = async (value: string) => {
    const [shelf, sid] = value.includes(':') ? value.split(/:(.*)/) : ['', value]
    if (shelf === 'mine') { const s = mine.find(x => x.id === sid); if (s) store.commit(withStyle(doc, s)) }
    if (shelf === 'builtin') { const b = BUILTIN.find(x => x.id === sid); if (b) store.commit(withStyle(doc, await fromBuiltin(b))) }
    setModel(sid)
  }
  const stage = useRef<HTMLDivElement>(null)
  const file = useRef<HTMLInputElement>(null)

  const say = (msg: string) => setToast(msg)
  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(''), 3500)
    return () => clearTimeout(t)
  }, [toast])

  const boxes = (d: Doc) => [
    ...d.connectors.map(c => footprint(d, c)),
    ...d.topology.nodes.map(n => { const [x, y] = n.pos ?? [0, 0]; return [x - 30, y - 45, x + 60, y + 35] }),
  ]

  // A new w x h item goes at the free spot nearest the middle of the screen, so it never hides
  // under (or on top of) something already placed. Returns the item's top-left corner.
  const spot = (w: number, h: number): Pos => {
    const r = stage.current!.getBoundingClientRect()
    const cx = (r.width / 2 - view.tx) / view.k - w / 2, cy = (r.height / 2 - view.ty) / view.k - h / 2
    const taken = boxes(doc), gap = 24
    const free = (x: number, y: number) =>
      taken.every(b => x + w + gap <= b[0] || x >= b[2] + gap || y + h + gap <= b[1] || y >= b[3] + gap)
    for (let ring = 0; ring < 40; ring++) {
      for (let i = -ring; i <= ring; i++) for (let j = -ring; j <= ring; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== ring) continue
        const x = cx + i * 60, y = cy + j * 60
        if (free(x, y)) return [Math.round(x), Math.round(y)]
      }
    }
    return [Math.round(cx), Math.round(cy)]
  }

  // Scale and centre the view so the whole harness is on screen.
  const fit = (d: Doc = doc) => {
    const r = stage.current!.getBoundingClientRect()
    const all = boxes(d)
    if (!all.length) return setView({ tx: 80, ty: 80, k: 1 })
    const x0 = Math.min(...all.map(b => b[0])), y0 = Math.min(...all.map(b => b[1]))
    const x1 = Math.max(...all.map(b => b[2])), y1 = Math.max(...all.map(b => b[3]))
    // keep clear of the floating toolbar (top), inspector (right) and dock (bottom)
    const L = 30, T = 84, R = Math.min(340, r.width * 0.4), B = 70
    const w = r.width - L - R, h = r.height - T - B
    const k = Math.min(1.25, Math.max(0.2, Math.min(w / (x1 - x0), h / (y1 - y0))))
    setView({ k, tx: L + w / 2 - ((x0 + x1) / 2) * k, ty: T + h / 2 - ((y0 + y1) / 2) * k })
  }

  const style = doc.styles.find(s => s.id === model)
  const addConn = () => {
    const n = style ? Number(style.pincount ?? 1) : pins
    // room for the body, the wires leaving its top, and its pin table underneath
    const body = bodySize(style, n, 'up'), w = Math.max(body.w, PANEL_W), top = 56
    const [x, y] = spot(w, top + body.h + 18 + PANEL_HEAD + n * ROW + 6)
    const [d, id] = addConnector(doc, [Math.round(x + (w - body.w) / 2), y + top], style ? { style: style.id } : { pincount: pins })
    store.commit(d)
    setSel({ kind: 'connector', id })
  }

  const replaceDoc = (next: Doc) => { store.commit(next); setSel(null); fit(next) }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = library || ['INPUT', 'SELECT', 'TEXTAREA'].includes((e.target as HTMLElement).tagName)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? store.redo() : store.undo() }
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); store.redo() }
      else if (typing) return
      else if ((e.key === 'Delete' || e.key === 'Backspace') && sel) { store.commit(remove(doc, sel)); setSel(null) }
      else if (e.key === 'Escape') { setTool('select'); setSel(null) }
      else if (e.key.toLowerCase() === 'r' && sel?.kind === 'connector') store.commit(rotate(doc, sel.id, e.shiftKey))
      else if (e.key.toLowerCase() === 'p') setTool('segment')
      else if (e.key.toLowerCase() === 'v') setTool('select')
      else if (e.key.toLowerCase() === 'f') fit()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const onImport = async (f: File | undefined) => {
    if (!f) return
    try {
      replaceDoc(fromYaml(await f.text()))
    } catch (err) {
      say(`Could not read ${f.name}: ${err instanceof Error ? err.message.split('\n')[0] : err}`)
    }
  }

  const exportCsv = () => {
    if (!engine.report) return say('The cut list is not ready yet.')
    const cell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
    const rows = engine.report.cut_list.map(r => CUT_COLS.map(c => cell(r[c])).join(','))
    download(`${slug(doc.name)}-cutlist.csv`, [CUT_COLS.join(','), ...rows].join('\n') + '\n', 'text/csv')
  }

  // The manufacturing drawing: saved as an SVG file, or opened in a new tab to print (or save as PDF).
  const drawing = async (print: boolean) => {
    if (engine.state !== 'ready') return say(engine.state === 'failed' ? 'The drawing needs the checking engine, which could not start.' : 'The engine is still starting; try again in a moment.')
    const tab = print ? window.open('', '_blank') : null      // opened now, while the click still allows it
    try {
      const svg = await engine.draw(doc)
      if (!print) return download(`${slug(doc.name)}-drawing.svg`, svg, 'image/svg+xml')
      if (!tab) return say('The browser blocked the print window. Allow pop-ups for this page, or save the SVG instead.')
      tab.document.write(`<!doctype html><title>${doc.name.replace(/[<&]/g, '')}</title><style>@page{margin:8mm}body{margin:0}svg{width:100%;height:auto}</style>${svg}`)
      tab.document.close()
      tab.focus()
      tab.print()
    } catch (err) {
      tab?.close()
      say(`Could not make the drawing: ${err instanceof Error ? err.message.split('\n').pop() : err}`)
    }
  }

  return (
    <div className="app">
      <header className="bar">
        <strong className="brand">KabelPlot</strong>
        <div className="group">
          <button className={tool === 'select' ? 'on' : ''} onClick={() => setTool('select')} title="Select and move (V)">Select</button>
          <button className={tool === 'segment' ? 'on' : ''} onClick={() => setTool('segment')} title="Plot a run: drag from one connector or branch node to another (P)">Plot</button>
        </div>
        <div className="group">
          <button onClick={addConn}>+ Connector</button>
          <select value={style ? style.id : ''} onChange={e => void pickModel(e.target.value)} aria-label="Model of the next connector" title="Model of the next connector">
            <option value="">Plain</option>
            {doc.styles.length > 0 && <optgroup label="In this design">{doc.styles.map(s => <option key={s.id} value={s.id}>{s.model || s.id}</option>)}</optgroup>}
            {mine.some(s => !doc.styles.some(d => d.id === s.id)) && <optgroup label="My library">{mine.filter(s => !doc.styles.some(d => d.id === s.id)).map(s => <option key={s.id} value={`mine:${s.id}`}>{s.model || s.id}</option>)}</optgroup>}
            <optgroup label="Built in">{BUILTIN.filter(b => !doc.styles.some(d => d.id === b.id)).map(b => <option key={b.id} value={`builtin:${b.id}`}>{b.model}</option>)}</optgroup>
          </select>
          {!style && (
            <label className="pins" title="Pins on the next connector">
              <input type="number" min={1} max={200} value={pins}
                     onChange={e => setPins(Math.max(1, Math.min(200, Math.floor(Number(e.target.value)) || 1)))} /> pins
            </label>
          )}
          <button onClick={() => setLibrary(true)} title="Connector models, their pictures and pin positions">Library…</button>
          <button onClick={() => { const [x, y] = spot(60, 60); const [d, id] = addNode(doc, [x + 30, y + 30]); store.commit(d); setSel({ kind: 'node', id }) }}>+ Branch node</button>
        </div>
        <div className="group">
          <button disabled={!store.canUndo} onClick={store.undo} title="Undo (Ctrl+Z)">Undo</button>
          <button disabled={!store.canRedo} onClick={store.redo} title="Redo (Ctrl+Shift+Z)">Redo</button>
          <button onClick={() => fit()} title="Show the whole harness (F)">Fit</button>
          <button className={showPins ? 'on' : ''} onClick={() => setShowPins(!showPins)} aria-pressed={showPins}
                  title="Show every connector's pin table, or only the selected one's">Pin tables</button>
          <button onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'} title="Switch between the light and the dark look">{theme === 'dark' ? 'Light' : 'Dark'}</button>
        </div>
        <input ref={file} type="file" accept=".yaml,.yml" hidden
               onChange={e => { void onImport(e.target.files?.[0]); e.target.value = '' }} />
      </header>

      <div className="stage" ref={stage}>
        <Canvas doc={doc} report={engine.report} sel={sel} setSel={setSel} tool={tool} showPins={showPins}
                view={view} setView={setView} commit={store.commit} live={store.live}
                checkpoint={store.checkpoint} say={say} />
        {tool === 'segment' && <div className="mode">Plot: drag from one connector or branch node to another to run a segment between them. Esc to finish.</div>}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>

      <div className="right">
        <div className="group">
          <button onClick={() => replaceDoc({ ...emptyDoc(), styles: doc.styles })} title="Start an empty design; the connector library is kept">New</button>
          <button onClick={() => replaceDoc(demoDoc())}>Demo</button>
          <button onClick={() => file.current?.click()}>Open…</button>
          <button onClick={() => download(`${slug(doc.name)}.yaml`, toYaml(doc), 'text/yaml')} title="Save the design as a YAML file">Save</button>
          <button onClick={exportCsv} title="The cut list as a spreadsheet">CSV</button>
          <button onClick={() => void drawing(false)} title="Manufacturing drawing: dimensioned layout, pin tables and cut list (SVG)">Drawing</button>
          <button onClick={() => void drawing(true)} title="Open the drawing to print it, or save it as PDF">Print</button>
        </div>
        <Inspector doc={doc} sel={sel} report={engine.report} commit={store.commit} setSel={setSel} say={say} />
      </div>
      <Bottom doc={doc} report={engine.report} setSel={setSel} engine={engine} stale={engine.stale} />
      {library && <Library doc={doc} commit={store.commit} onClose={() => setLibrary(false)} say={say} mine={mine} setMine={setMine} />}
    </div>
  )
}

import { useCallback, useEffect, useRef, useState } from 'react'
import yaml from 'js-yaml'
import { type Doc, type Report, emptyDoc, normalize } from './doc'

// The project was first called KabelPlot: carry over what a browser kept under that name
// (the old copy is left where it is).
for (const k of ['design.v2', 'library.v1', 'theme', 'pintables', 'parts']) {
  try {
    const old = localStorage.getItem(`kabelplot.${k}`)
    if (old != null && localStorage.getItem(`kabelschau.${k}`) == null) localStorage.setItem(`kabelschau.${k}`, old)
  } catch { /* storage unavailable */ }
}

const KEY = 'kabelschau.design.v2'
const LIMIT = 200

function initial(): Doc {
  try {
    const saved = localStorage.getItem(KEY)
    if (saved) return normalize(JSON.parse(saved))
  } catch { /* a corrupt autosave is not worth failing to start over */ }
  return emptyDoc()
}

/** The document with undo/redo and autosave. `commit` records history; `live` does not (used while
 *  dragging, after one `checkpoint` at the start of the drag). */
export function useDocStore() {
  const [hist, setHist] = useState(() => ({ past: [] as Doc[], doc: initial(), future: [] as Doc[] }))

  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'failed'>('saving')
  useEffect(() => {
    setSaveState('saving')
    const save = () => {
      try {
        localStorage.setItem(KEY, JSON.stringify(hist.doc))
        setSaveState('saved')
      } catch { setSaveState('failed') }
    }
    const t = setTimeout(save, 300)
    window.addEventListener('pagehide', save)
    return () => { clearTimeout(t); window.removeEventListener('pagehide', save) }
  }, [hist.doc])

  const commit = useCallback((doc: Doc) =>
    setHist(h => (doc === h.doc ? h : { past: [...h.past, h.doc].slice(-LIMIT), doc, future: [] })), [])
  const checkpoint = useCallback(() =>
    setHist(h => ({ past: [...h.past, h.doc].slice(-LIMIT), doc: h.doc, future: [] })), [])
  const live = useCallback((doc: Doc) => setHist(h => ({ ...h, doc })), [])
  const undo = useCallback(() => setHist(h =>
    h.past.length ? { past: h.past.slice(0, -1), doc: h.past[h.past.length - 1], future: [h.doc, ...h.future] } : h), [])
  const redo = useCallback(() => setHist(h =>
    h.future.length ? { past: [...h.past, h.doc], doc: h.future[0], future: h.future.slice(1) } : h), [])

  return { doc: hist.doc, saveState, commit, checkpoint, live, undo, redo, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0 }
}

export type EngineState = 'loading' | 'ready' | 'failed'

/** Analyse the document with the Python engine (in a worker). The report lags the document by a
 *  moment; `stale` is true while a newer document is still being analysed. */
export function useEngine(doc: Doc) {
  const worker = useRef<Worker | null>(null)
  const seq = useRef(0)
  const drawSeq = useRef(0)
  const [state, setState] = useState<EngineState>('loading')
  const [error, setError] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [stale, setStale] = useState(true)
  const drawings = useRef(new Map<number, { ok: (svg: string) => void; fail: (e: Error) => void }>())

  useEffect(() => {
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = e => {
      const m = e.data
      if (m.drawn !== undefined) {
        const d = drawings.current.get(m.drawn)
        drawings.current.delete(m.drawn)
        if (m.svg) d?.ok(m.svg); else d?.fail(new Error(m.error))
      }
      else if (m.ready) setState('ready')
      else if (m.fatal) { setState('failed'); setError(m.fatal) }
      else if (m.seq === seq.current) {
        if (m.report) { setReport(m.report); setError('') }
        else { setReport(null); setError(m.error) }
        setStale(false)
      }
    }
    w.onerror = e => { setState('failed'); setError(e.message || 'engine worker failed to start') }
    return () => w.terminate()
  }, [])

  // Moving or turning a part only changes the canvas. Do not send a new graph on every pointer event.
  const input = forEngine(doc)
  useEffect(() => {
    const id = ++seq.current
    setStale(true)
    const t = setTimeout(() => worker.current?.postMessage({ seq: id, doc: input }), 100)
    return () => clearTimeout(t)
  }, [input])

  /** The manufacturing drawing of a document, as SVG text (drawn by the Python code). */
  const draw = useCallback((d: Doc) => new Promise<string>((ok, fail) => {
    const id = --drawSeq.current
    drawings.current.set(id, { ok, fail })
    worker.current?.postMessage({ seq: id, doc: forEngine(d), draw: new Date().toISOString().slice(0, 10) })
  }), [])

  return { state, error, report, stale, draw }
}

/** The document as the engine needs it: without the pictures, which it ignores and which are large. */
const forEngine = (doc: Doc): string =>
  JSON.stringify({
    ...doc,
    styles: doc.styles.map(({ image: _i, pin_at: _p, ...s }) => s),
    connectors: doc.connectors.map(({ pos, exit, rot, ...c }) => c),
    topology: { nodes: doc.topology.nodes.map(({ pos, ...n }) => n), segments: doc.topology.segments.map(({ fold, ...s }) => s) },
  })

// ---- files -----------------------------------------------------------------------------------
/** YAML in the documented layout: one compact line per item, sections in the documented order. */
export function toYaml(doc: Doc): string {
  const part = (key: keyof Doc, flowLevel: number) =>
    yaml.dump({ [key]: doc[key] }, { flowLevel, lineWidth: 160, noRefs: true })
  return [part('kabelschau', -1), part('name', -1), part('styles', 2), part('connectors', 2),
          part('topology', 3), part('splices', 2), ...(doc.cables?.length ? [part('cables', 2)] : []),
          ...(doc.allowance && Object.keys(doc.allowance).length ? [part('allowance', 2)] : []), part('wires', 2)].join('')
}

export const fromYaml = (text: string): Doc => normalize(yaml.load(text))

export function download(name: string, text: string, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

export const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'harness'

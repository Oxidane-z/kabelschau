import { useCallback, useEffect, useRef, useState } from 'react'
import yaml from 'js-yaml'
import { type Doc, type Report, emptyDoc, normalize } from './doc'

const KEY = 'kabelplot.design.v2'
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

  useEffect(() => {
    const t = setTimeout(() => localStorage.setItem(KEY, JSON.stringify(hist.doc)), 300)
    return () => clearTimeout(t)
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

  return { doc: hist.doc, commit, checkpoint, live, undo, redo, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0 }
}

export type EngineState = 'loading' | 'ready' | 'failed'

/** Analyse the document with the Python engine (in a worker). The report lags the document by a
 *  moment; `stale` is true while a newer document is still being analysed. */
export function useEngine(doc: Doc) {
  const worker = useRef<Worker | null>(null)
  const seq = useRef(0)
  const [state, setState] = useState<EngineState>('loading')
  const [error, setError] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [stale, setStale] = useState(true)

  useEffect(() => {
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = e => {
      const m = e.data
      if (m.ready) setState('ready')
      else if (m.fatal) { setState('failed'); setError(m.fatal) }
      else if (m.seq === seq.current) {
        if (m.report) { setReport(m.report); setError('') } else setError(m.error)
        setStale(false)
      }
    }
    w.onerror = e => { setState('failed'); setError(e.message || 'engine worker failed to start') }
    return () => w.terminate()
  }, [])

  useEffect(() => {
    setStale(true)
    const t = setTimeout(() => worker.current?.postMessage({ seq: ++seq.current, doc: JSON.stringify(doc) }), 120)
    return () => clearTimeout(t)
  }, [doc])

  return { state, error, report, stale }
}

// ---- files -----------------------------------------------------------------------------------
/** YAML in the documented layout: one compact line per item, sections in the documented order. */
export function toYaml(doc: Doc): string {
  const part = (key: keyof Doc, flowLevel: number) =>
    yaml.dump({ [key]: doc[key] }, { flowLevel, lineWidth: 160, noRefs: true })
  return [part('kabelplot', -1), part('name', -1), part('styles', 2), part('connectors', 2),
          part('topology', 3), part('splices', 2), part('wires', 2)].join('')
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

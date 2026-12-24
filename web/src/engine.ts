import { useEffect, useRef, useState } from 'react'
import { type Doc, formatOf } from './model/types'
import type { Changes, Operation, WirevizExport } from './model/operations.generated'
import type { Report } from './model/report'
import { putBack } from './unread'
import { carry } from './keep'
import { outdated } from './newer'
import type { DrawingOptions, DrawingSheet } from './drawingSheets'

// The editor's way to the Python engine: the worker it runs in, and what is sent to it.

export type EngineState = 'loading' | 'ready' | 'failed'

/** Analyse the document with the Python engine (in a worker). The report lags the document by a
 *  moment; `stale` is true while a newer document is still being analysed. */
export function useEngine(doc: Doc, save: () => boolean = () => true) {
  const worker = useRef<Worker | null>(null)
  const seq = useRef(0)
  const requestId = useRef(0)
  const [state, setState] = useState<EngineState>('loading')
  const [error, setError] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [stale, setStale] = useState(true)
  const pending = useRef(new Map<number, { ok: (data: string) => void; fail: (e: Error) => void }>())
  const down = useRef(false)                               // `state` as it is now: work that goes on after the engine failed still has the page of before
  const [stopped, setStopped] = useState(false)            // it had started, and failed later
  const [starts, setStarts] = useState(0)                  // how often it was started again
  const [newer, setNewer] = useState(false)                // this page's engine is gone from the server: a newer build is there

  useEffect(() => {
    let here = true, ran = false
    down.current = false
    /** Nobody waits any longer for an answer that this engine will not give. */
    const letGo = () => {
      for (const d of pending.current.values()) d.fail(new Error('Engine unavailable'))
      pending.current.clear()
    }
    const failed = (why: string) => {
      down.current = true
      setState('failed'); setError(why); setStopped(ran)
      letGo()
      void outdated().then(yes => { if (here) setNewer(yes) })
    }
    const w = new Worker(new URL('./engine.worker.ts', import.meta.url), { type: 'module' })
    worker.current = w
    w.onmessage = e => {
      const m = e.data
      if (m.result !== undefined) {
        const d = pending.current.get(m.result)
        pending.current.delete(m.result)
        if (m.data) d?.ok(m.data); else d?.fail(new Error(m.error))
      }
      else if (m.ready) { ran = true; setState('ready') }
      else if (m.fatal) failed(m.fatal)
      else if (m.seq === seq.current) {
        if (m.report) { setReport(was => carry(was, m.report)); setError('') }
        else { setReport(null); setError(m.error) }
        setStale(false)
      }
    }
    w.onerror = e => failed(e.message || 'engine worker failed to start')
    return () => { here = false; w.terminate(); letGo() }
  }, [starts])
  /** Start the engine again, or, where only a newer page has one, that page: with the work written first. */
  const again = () => {
    if (newer) { if (save()) location.reload(); return }
    setState('loading'); setError(''); setStarts(n => n + 1)
  }

  // Moving or turning a part only changes the canvas. Do not send a new graph on every pointer event.
  const input = forEngine(doc)
  useEffect(() => {
    const id = ++seq.current
    setStale(true)
    const t = setTimeout(() => worker.current?.postMessage({ seq: id, doc: input }), 100)
    return () => clearTimeout(t)
  }, [input, starts])

  const request = (doc: string, op: Operation, file?: Uint8Array) => new Promise<string>((ok, fail) => {
    if (!worker.current || down.current) return fail(new Error('Engine unavailable'))
    const id = --requestId.current
    pending.current.set(id, { ok, fail })
    worker.current.postMessage({ seq: id, doc, op, file })
  })
  const drawn = async <T>(op: 'draw' | 'sheets', d: Doc, { date = new Date().toISOString().slice(0, 10), paper = 'A3', releases = [] }: DrawingOptions): Promise<T> =>
    JSON.parse(await request(`{"doc":${forEngine(d)},${JSON.stringify({ date, paper, releases }).slice(1)}`, op))
  /** The manufacturing drawing (src/kabelschau/drawing.py): on sheets of paper, or all of them in one SVG. */
  const sheets = (d: Doc, options: DrawingOptions = {}) => drawn<DrawingSheet[]>('sheets', d, options)
  const draw = (d: Doc, options: DrawingOptions = {}) => drawn<string>('draw', d, options)
  /** Ask the engine for one of the things it does. What each takes and gives is in `Operations`, which is made from
   *  the one table of them (src/kabelschau/bridge.py). */
  const task = async <T>(op: Operation, data: unknown, /** a file that is not text, as it is */ file?: Uint8Array): Promise<T> =>
    JSON.parse(await request(JSON.stringify(data), op, file))
  /** The design as a WireViz file (src/kabelschau/wireviz.py export_wireviz), with what it leaves out. A cable
   *  whose wires differ in size is written only with a size chosen for it in `gauges`, and the loss accepted. */
  const exportWireviz = async (d: Doc, gauges?: Record<string, string>): Promise<WirevizExport> =>
    JSON.parse(await request(`{"doc":${forEngine(d)}${gauges ? `,"gauges":${JSON.stringify(gauges)},"accept_loss":true` : ''}}`, 'export-wireviz'))

  /** What `after` changes against `before` (src/kabelschau/changes.py). */
  const changes = async (before: Doc, after: Doc): Promise<Changes> =>
    JSON.parse(await request(`{"before":${forEngine(before)},"after":${forEngine(after)}}`, 'changes'))

  return { state, stopped, error, newer, again, report, stale, draw, sheets, task, exportWireviz, changes }
}

/** The document as the engine needs it: without the pictures, which it ignores and which are large,
 *  and without where things are drawn, so that moving them asks nothing of it. */
export const forEngine = ({ extra, system_view: _view, last: _last, unread, ...doc }: Doc): string => {
  const file = putBack({
    ...extra,
    ...doc,
    styles: doc.styles.map(({ image: _i, pin_at: _p, ...s }) => s),
    connectors: doc.connectors.map(({ pos, exit, rot, ...c }) => c),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(({ pos, ...n }) => n), segments: doc.topology.segments.map(({ fold, ...s }) => s) },
  }, unread?.filter(u => u.at !== 'system_view'))
  return JSON.stringify({ ...file, kabelschau: formatOf(file) })
}

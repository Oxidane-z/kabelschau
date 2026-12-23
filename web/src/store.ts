import { useCallback, useEffect, useRef, useState } from 'react'
import { type Doc, type Report, asFile, formatOf, normalize } from './doc'
import { load } from './yamlRead'
import { dump } from './yamlWrite'
import { putBack } from './unread'
import { commitFields, watchFields } from './Field'
import { carry } from './keep'
import { outdated } from './newer'
import { keeper, storage } from './persist'
import type { Changes } from './documents'
import type { DrawingOptions, DrawingSheet } from './drawingSheets'
import type { WirevizExport } from './ImportReport'
import { type Change, type Project, type Ticket, addDoc, checkpointDoc, commitDoc, duplicateDoc, edit, holds, moveDoc, redoDoc, removeDoc, renameDoc, selectDoc, ticketOf, undoDoc } from './project'

export { draftOf, fromDraft } from './persist'

/** `unsaved`: the browser could not write it. */
export interface HarnessInfo { id: string; name: string; revision: string; connectors: number; wires: number; unsaved?: boolean }

/** A design with nothing in it yet: opening a file puts the file in its place. */
export const isBlank = (d: Doc) => !d.connectors.length && !d.topology.nodes.length && !d.wires.length && !d.unread

/** The harnesses with undo/redo and autosave; one of them is open. `commit` records history; `live`
 *  does not (used while dragging, after one `checkpoint` at the start of the drag). Work handed to
 *  the engine takes a `ticket`, and what comes back is put in with `commitAt`, which refuses it if
 *  the harness is no longer open or has changed since.
 *
 *  The project is kept in a ref that every change goes through at once, and React is told after:
 *  a change made in a callback, such as an engine's reply, always starts from the latest state,
 *  and can say whether it was made. */
export function useDocStore() {
  const [kept] = useState(() => keeper(storage('localStorage'), storage('sessionStorage')))
  const [project, setProject] = useState(kept.start)
  const latest = useRef(project)
  const update = useCallback((change: (p: Project) => Project): Project => {
    const next = change(latest.current)
    if (next !== latest.current) { latest.current = next; setProject(next) }
    return next
  }, [])
  const hist = project.hists[project.current]

  // The browser's storage, shared with other tabs (persist.ts): shortly after a change, at once when
  // another harness is opened, made or deleted, when another tab has written, and when the page goes.
  const [trouble, setTrouble] = useState(kept.trouble)
  const settle = useCallback((leaving?: boolean) => {
    // what is typed and not in the design yet was changed here too
    if (leaving || kept.news(latest.current.current)) commitFields()
    update(p => kept.settle(p, leaving))
    setTrouble(kept.trouble())
  }, [kept, update])
  useEffect(() => { const t = setTimeout(settle, 300); return () => clearTimeout(t) }, [project, settle])
  useEffect(() => settle(), [project.order, project.current, settle])
  useEffect(() => {
    const leave = () => settle(true), look = () => settle()
    const changed = (e: StorageEvent) => { if (e.storageArea === storage('localStorage')) settle() }
    window.addEventListener('pagehide', leave)
    window.addEventListener('pageshow', look)
    window.addEventListener('storage', changed)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.removeEventListener('pagehide', leave)
      window.removeEventListener('pageshow', look)
      window.removeEventListener('storage', changed)
      document.removeEventListener('visibilitychange', look)
    }
  }, [settle])
  // what could not be written is lost with the page: the browser asks first
  const unsaved = trouble.failed.length > 0
  useEffect(() => {
    if (!unsaved) return
    const ask = (e: BeforeUnloadEvent) => e.preventDefault()
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [unsaved])
  const saveState = trouble.failed.includes(project.current) ? 'failed' : kept.saved(project.current, hist.doc) ? 'saved' : 'saving'
  /** Everything written now, what is still being typed too; false if the browser could not. */
  const save = useCallback((): boolean => { commitFields(); settle(); return !kept.trouble().failed.length }, [kept, settle])
  const dismiss = (id: number) => { kept.dismiss(id); setTrouble(kept.trouble()) }
  const destroy = (key: string) => { kept.destroy(key); setTrouble(kept.trouble()) }

  /** One step in the open harness. Given how to change it, that is done to the harness that was open when
   *  `commit` was taken: what was typed into a field goes to its own harness, open by then or not. */
  const commit = useCallback((change: Change) => {
    update(p => typeof change !== 'function' ? commitDoc(p, change)
      : p.hists[project.current] ? commitDoc(p, change(p.hists[project.current].doc), project.current) : p)
  }, [update, project.current])
  /** The open harness as it is at this moment, which may be newer than the `doc` last drawn. */
  const now = useCallback(() => latest.current.hists[latest.current.current].doc, [])
  useEffect(watchFields, [])
  const checkpoint = useCallback(() => { update(checkpointDoc) }, [update])
  const live = useCallback((doc: Doc) => { update(p => edit(p, h => (doc === h.doc ? h : { ...h, doc }))) }, [update])
  const undo = useCallback(() => { update(undoDoc) }, [update])
  const redo = useCallback(() => { update(redoDoc) }, [update])
  /** The open harness, to hand to the engine. */
  const ticket = useCallback((): Ticket => ticketOf(latest.current), [])
  /** What the engine made of the harness `t` was taken from, as one step; false, and nothing
   *  changed, if that harness is no longer open as it was. */
  const commitAt = useCallback((t: Ticket, doc: Doc): boolean => {
    if (!holds(latest.current, t)) return false
    update(p => commitDoc(p, doc, t.harness))
    return true
  }, [update])
  /** A design from outside, in place of the open harness if that is blank, else as a new one.
   *  True if it took the open harness's place. */
  const place = useCallback((doc: Doc): boolean => {
    let replaced = false
    update(p => {
      replaced = isBlank(p.hists[p.current].doc)
      return replaced ? commitDoc(p, doc) : addDoc(p, doc)
    })
    return replaced
  }, [update])

  const harnesses: HarnessInfo[] = project.order.map(id => {
    const d = project.hists[id].doc
    return { id, name: d.name, revision: String(d.meta?.revision ?? '').trim(), connectors: d.connectors.length, wires: d.wires.length,
      unsaved: trouble.failed.includes(id) }
  })
  const select = useCallback((id: string) => { update(p => selectDoc(p, id)) }, [update])
  const add = useCallback((doc: Doc) => { update(p => addDoc(p, doc)) }, [update])
  /** Several designs at once, all written or none added. */
  const addBatch = (docs: Doc[]) => {
    if (!docs.length) return
    let next = latest.current
    const ids = docs.map(doc => (next = addDoc(next, doc)).current)
    if (!kept.putAll(ids.map(id => [id, next.hists[id].doc]))) throw new Error('Insufficient browser storage for these networks.')
    update(() => selectDoc(next, ids[0]))
  }
  const members = hist.doc.assembly ? project.order.flatMap(id => {
    const doc = project.hists[id].doc
    return doc.assembly?.id === hist.doc.assembly!.id ? [{ id, doc }] : []
  }) : []
  const duplicate = useCallback((id: string) => { update(p => duplicateDoc(p, id)) }, [update])
  const move = useCallback((id: string, to: string) => { update(p => moveDoc(p, id, to)) }, [update])
  const rename = useCallback((id: string, name: string) => { update(p => renameDoc(p, id, name)) }, [update])
  const discard = useCallback((id: string) => { update(p => removeDoc(p, id)) }, [update])

  return { doc: hist.doc, now, save, saveState, trouble, dismiss, destroy, get: (id: string): Doc | undefined => project.hists[id]?.doc, commit, checkpoint, live, undo, redo, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0,
           ticket, commitAt, place,
           harnesses, all: project.order.map(id => project.hists[id].doc), current: project.current, select, add, addBatch, members, duplicate, move, rename, discard }
}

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
  const [starts, setStarts] = useState(0)                  // how often it was started again
  const [newer, setNewer] = useState(false)                // this page's engine is gone from the server: a newer build is there

  useEffect(() => {
    let here = true
    const failed = (why: string) => {
      setState('failed'); setError(why)
      for (const d of pending.current.values()) d.fail(new Error('Engine unavailable'))
      pending.current.clear()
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
      else if (m.ready) setState('ready')
      else if (m.fatal) failed(m.fatal)
      else if (m.seq === seq.current) {
        if (m.report) { setReport(was => carry(was, m.report)); setError('') }
        else { setReport(null); setError(m.error) }
        setStale(false)
      }
    }
    w.onerror = e => failed(e.message || 'engine worker failed to start')
    return () => { here = false; w.terminate() }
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

  const request = (doc: string, op: string, file?: Uint8Array) => new Promise<string>((ok, fail) => {
    if (!worker.current || state === 'failed') return fail(new Error('Engine unavailable'))
    const id = --requestId.current
    pending.current.set(id, { ok, fail })
    worker.current.postMessage({ seq: id, doc, op, file })
  })
  const drawn = async <T>(op: 'draw' | 'sheets', d: Doc, { date = new Date().toISOString().slice(0, 10), paper = 'A3', releases = [] }: DrawingOptions): Promise<T> =>
    JSON.parse(await request(`{"doc":${forEngine(d)},${JSON.stringify({ date, paper, releases }).slice(1)}`, op))
  /** The manufacturing drawing (src/kabelschau/drawing.py): on sheets of paper, or all of them in one SVG. */
  const sheets = (d: Doc, options: DrawingOptions = {}) => drawn<DrawingSheet[]>('sheets', d, options)
  const draw = (d: Doc, options: DrawingOptions = {}) => drawn<string>('draw', d, options)
  const task = async <T>(op: 'convert' | 'split' | 'summary' | 'compare' | 'import-wireviz' | 'kicad' | 'soldered'
    | 'report' | 'review' | 'new-revision' | 'difference' | 'pin-table', data: unknown, /** a file that is not text, as it is */ file?: Uint8Array): Promise<T> =>
    JSON.parse(await request(JSON.stringify(data), op, file))
  /** The design as a WireViz file (src/kabelschau/wireviz.py export_wireviz), with what it leaves out. A cable
   *  whose wires differ in size is written only with a size chosen for it in `gauges`, and the loss accepted. */
  const exportWireviz = async (d: Doc, gauges?: Record<string, string>): Promise<WirevizExport> =>
    JSON.parse(await request(`{"doc":${forEngine(d)}${gauges ? `,"gauges":${JSON.stringify(gauges)},"accept_loss":true` : ''}}`, 'export-wireviz'))

  /** What `after` changes against `before` (src/kabelschau/changes.py). */
  const changes = async (before: Doc, after: Doc): Promise<Changes> =>
    JSON.parse(await request(`{"before":${forEngine(before)},"after":${forEngine(after)}}`, 'changes'))

  return { state, error, newer, again, report, stale, draw, sheets, task, exportWireviz, changes }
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

// ---- files -----------------------------------------------------------------------------------
/** The sections in the documented order, each with the depth from which it is written inline: one compact
 *  line per item, per board pin (devices) and per box of the System view. Those marked are always written. */
const SECTIONS: [keyof Doc, number, 'always'?][] = [['name', -1, 'always'], ['meta', 2], ['assembly', 2], ['styles', 2, 'always'],
  ['connectors', 2, 'always'], ['topology', 3, 'always'], ['splices', 2, 'always'], ['loose_ends', 2], ['cables', 2], ['finished_cables', 2], ['allowance', 2], ['parts', 2],
  ['wires', 2, 'always'], ['mates', 2], ['labels', 2], ['loads', 2], ['devices', 6], ['bindings', 2], ['system_view', 3], ['confirmations', 2],
  ['review', 3], ['parent', 2]]

/** YAML in the documented layout. */
export function toYaml(doc: Doc): string {
  const file = asFile(doc)
  const kept = (key: string) => doc.unread?.some(u => u.at === key && u.index == null)      // `bindings: {}` too, as it was
  const parts = SECTIONS.filter(([key, , always]) => always || kept(key) || !(file[key] == null || (typeof file[key] === 'object' && !Object.keys(file[key]!).length)))
  const other = Object.keys(doc.extra ?? {}).length ? dump(doc.extra, 3) : ''
  return [dump({ kabelschau: file.kabelschau }, -1), ...parts.map(([key, level]) => dump({ [key]: file[key] }, level)), other].join('')
}

export const fromYaml = (text: string): Doc => normalize(load(text))

export function download(name: string, text: string | Uint8Array, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text as BlobPart], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

/** Every harness as a YAML file in one archive. The projects of an assembly share a folder, named as
 *  the command line names them, so `kabelschau summary <folder>` reads it once unpacked. */
export function archiveFiles(docs: Doc[]): { name: string; text: string }[] {
  const used = new Set<string>()
  return docs.map(doc => {
    const base = (doc.assembly ? slug(doc.assembly.name) + '/' : '') + projectStem(doc)
    let name = base + '.yaml'
    for (let i = 2; used.has(name); i++) name = `${base}_${i}.yaml`
    used.add(name)
    return { name, text: toYaml(doc) }
  })
}

export const slug = (s: string) => s.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'harness'

/** Match CLI numbering even for distinct names with the same slug, such as Y+ and Y-. */
export function projectStem(doc: Doc): string {
  const index = doc.assembly?.networks.indexOf(doc.assembly.network) ?? -1
  return (index < 0 ? '' : String(index + 1).padStart(2, '0') + '-') + slug(doc.name)
}

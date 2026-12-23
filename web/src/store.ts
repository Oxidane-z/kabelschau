import { useCallback, useEffect, useRef, useState } from 'react'
import { type Doc, type Report, asFile, formatOf, normalize } from './doc'
import { load } from './yamlRead'
import { dump } from './yamlWrite'
import { watchFields } from './Field'
import type { WirevizExport } from './ImportReport'
import { type Change, type Project, type Ticket, addDoc, checkpointDoc, commitDoc, duplicateDoc, edit, holds, moveDoc,
         newId, projectOf, redoDoc, removeDoc, renameDoc, selectDoc, ticketOf, undoDoc } from './project'

// The project was first called KabelPlot: carry over what a browser kept under that name
// (the old copy is left where it is).
for (const k of ['design.v2', 'library.v1', 'theme', 'pintables', 'parts']) {
  try {
    const old = localStorage.getItem(`kabelplot.${k}`)
    if (old != null && localStorage.getItem(`kabelschau.${k}`) == null) localStorage.setItem(`kabelschau.${k}`, old)
  } catch { /* storage unavailable */ }
}

const LEGACY = 'kabelschau.design.v2'          // the one design the editor kept before it held several
const PROJECT = 'kabelschau.project.v1'       // which harnesses there are, in order, and the one that is open
const docKey = (id: string) => `kabelschau.harness.${id}`
const DRAFT = '$draft'        // marks a draft kept as the design's file is
const LAST = '$last'          // the numbers ids had that are no longer there (Doc.last), which no file has

const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** A harness as the browser keeps it: as its file has it (see `asFile`), so that reading it back
 *  puts every section where it was, and marked as such. */
export const draftOf = (doc: Doc): string =>
  JSON.stringify({ [DRAFT]: 1, ...(doc.last ? { [LAST]: doc.last } : {}), ...asFile(doc) })
/** A harness from what the browser kept. A draft kept before drafts were files has the editor's own
 *  shape, the sections it does not know under `extra`, and one level further down for every time it
 *  was read back: they are put back at the top. (Limit: a file whose only such section was itself
 *  called `extra` and held a mapping comes back with that mapping's keys at the top.) */
export function fromDraft(text: string): Doc {
  const raw = JSON.parse(text) as unknown
  if (!plain(raw)) return normalize(raw)
  const { [DRAFT]: mark, [LAST]: last, ...kept } = raw
  if (plain(last)) return { ...normalize(kept), last: last as Doc['last'] }
  if (mark != null || !plain(kept.extra)) return normalize(kept)
  const { extra: own, ...known } = kept
  let extra = own as Record<string, unknown>
  while (Object.keys(extra).length === 1 && plain(extra.extra)) extra = extra.extra
  return normalize({ ...extra, ...known })
}

function initial(): Project {
  const read = (key: string): Doc | null => {
    try {
      const saved = localStorage.getItem(key)
      return saved ? fromDraft(saved) : null
    } catch { return null }     // a corrupt autosave is not worth failing to start over
  }
  try {
    const saved = JSON.parse(localStorage.getItem(PROJECT) ?? 'null') as { order?: unknown; current?: unknown } | null
    const ids = Array.isArray(saved?.order) ? saved.order.map(String) : []
    const docs = ids.map(id => [id, read(docKey(id))] as const).filter((e): e is [string, Doc] => !!e[1])
    if (docs.length) return projectOf(docs, String(saved?.current ?? ''))
  } catch { /* start from the single design, or empty */ }
  const old = read(LEGACY)
  return projectOf(old ? [[newId(), old]] : [])
}

export interface HarnessInfo { id: string; name: string; connectors: number; wires: number }

/** A design with nothing in it yet: opening a file puts the file in its place. */
export const isBlank = (d: Doc) => !d.connectors.length && !d.topology.nodes.length && !d.wires.length

/** The harnesses with undo/redo and autosave; one of them is open. `commit` records history; `live`
 *  does not (used while dragging, after one `checkpoint` at the start of the drag). Work handed to
 *  the engine takes a `ticket`, and what comes back is put in with `commitAt`, which refuses it if
 *  the harness is no longer open or has changed since.
 *
 *  The project is kept in a ref that every change goes through at once, and React is told after:
 *  a change made in a callback, such as an engine's reply, always starts from the latest state,
 *  and can say whether it was made. */
export function useDocStore() {
  const [project, setProject] = useState(initial)
  const latest = useRef(project)
  const update = useCallback((change: (p: Project) => Project): Project => {
    const next = change(latest.current)
    if (next !== latest.current) { latest.current = next; setProject(next) }
    return next
  }, [])
  const hist = project.hists[project.current]

  const [saveState, setSaveState] = useState<'saving' | 'saved' | 'failed'>('saving')
  const write = (id: string, doc: Doc): boolean => {
    try { localStorage.setItem(docKey(id), draftOf(doc)); return true } catch { return false }
  }
  useEffect(() => {
    setSaveState('saving')
    const id = project.current
    const save = () => setSaveState(write(id, hist.doc) ? 'saved' : 'failed')
    const t = setTimeout(save, 300)
    window.addEventListener('pagehide', save)
    return () => { clearTimeout(t); window.removeEventListener('pagehide', save) }
  }, [project.current, hist.doc])
  // going over to another harness: what was open is written at once, not left to the timer above
  useEffect(() => {
    const id = project.current
    return () => { const h = latest.current.hists[id]; if (h) write(id, h.doc) }
  }, [project.current])
  useEffect(() => {
    try { localStorage.setItem(PROJECT, JSON.stringify({ order: project.order, current: project.current })) } catch { /* shown by the save state */ }
  }, [project.order, project.current])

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
    return { id, name: d.name, connectors: d.connectors.length, wires: d.wires.length }
  })
  const select = useCallback((id: string) => { update(p => selectDoc(p, id)) }, [update])
  const add = useCallback((doc: Doc) => { update(p => addDoc(p, doc)) }, [update])
  // Persist every child, including projects never selected. Roll back an incomplete batch.
  const addBatch = (docs: Doc[]) => {
    let next = latest.current
    const ids: string[] = []
    try {
      for (const doc of docs) {
        next = addDoc(next, doc)
        const id = next.current
        if (!write(id, next.hists[id].doc)) throw new Error('Insufficient browser storage for these networks.')
        ids.push(id)
      }
      if (!ids.length) return
      next = selectDoc(next, ids[0])
      localStorage.setItem(PROJECT, JSON.stringify({ order: next.order, current: next.current }))
    } catch (error) {
      for (const id of ids) localStorage.removeItem(docKey(id))
      throw error
    }
    update(() => next)
  }
  const members = hist.doc.assembly ? project.order.flatMap(id => {
    const doc = project.hists[id].doc
    return doc.assembly?.id === hist.doc.assembly!.id ? [{ id, doc }] : []
  }) : []
  const duplicate = useCallback((id: string) => { update(p => duplicateDoc(p, id)) }, [update])
  const move = useCallback((id: string, to: string) => { update(p => moveDoc(p, id, to)) }, [update])
  const rename = useCallback((id: string, name: string) => { update(p => renameDoc(p, id, name)) }, [update])
  const discard = useCallback((id: string) => {
    update(p => removeDoc(p, id))
    try { localStorage.removeItem(docKey(id)) } catch { /* nothing to remove */ }
  }, [update])

  return { doc: hist.doc, now, saveState, commit, checkpoint, live, undo, redo, canUndo: hist.past.length > 0, canRedo: hist.future.length > 0,
           ticket, commitAt, place,
           harnesses, all: project.order.map(id => project.hists[id].doc), current: project.current, select, add, addBatch, members, duplicate, move, rename, discard }
}

export type EngineState = 'loading' | 'ready' | 'failed'

/** Analyse the document with the Python engine (in a worker). The report lags the document by a
 *  moment; `stale` is true while a newer document is still being analysed. */
export function useEngine(doc: Doc) {
  const worker = useRef<Worker | null>(null)
  const seq = useRef(0)
  const requestId = useRef(0)
  const [state, setState] = useState<EngineState>('loading')
  const [error, setError] = useState('')
  const [report, setReport] = useState<Report | null>(null)
  const [stale, setStale] = useState(true)
  const pending = useRef(new Map<number, { ok: (data: string) => void; fail: (e: Error) => void }>())

  useEffect(() => {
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
      else if (m.fatal) { setState('failed'); setError(m.fatal) }
      else if (m.seq === seq.current) {
        if (m.report) { setReport(m.report); setError('') }
        else { setReport(null); setError(m.error) }
        setStale(false)
      }
    }
    w.onerror = e => {
      setState('failed'); setError(e.message || 'engine worker failed to start')
      for (const d of pending.current.values()) d.fail(new Error('Engine unavailable'))
      pending.current.clear()
    }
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

  const request = (doc: string, op?: string) => new Promise<string>((ok, fail) => {
    if (!worker.current || state === 'failed') return fail(new Error('Engine unavailable'))
    const id = --requestId.current
    pending.current.set(id, { ok, fail })
    worker.current.postMessage({ seq: id, doc, op, draw: op ? undefined : new Date().toISOString().slice(0, 10) })
  })
  const draw = (d: Doc) => request(forEngine(d))
  const task = async <T>(op: 'convert' | 'split' | 'summary' | 'compare' | 'import-wireviz' | 'kicad', data: unknown): Promise<T> =>
    JSON.parse(await request(JSON.stringify(data), op))
  /** The design as a WireViz file (src/kabelschau/wireviz.py export_wireviz), with what it leaves out. A cable
   *  whose wires differ in size is written only with a size chosen for it in `gauges`, and the loss accepted. */
  const exportWireviz = async (d: Doc, gauges?: Record<string, string>): Promise<WirevizExport> =>
    JSON.parse(await request(`{"doc":${forEngine(d)}${gauges ? `,"gauges":${JSON.stringify(gauges)},"accept_loss":true` : ''}}`, 'export-wireviz'))

  return { state, error, report, stale, draw, task, exportWireviz }
}

/** The document as the engine needs it: without the pictures, which it ignores and which are large,
 *  and without where things are drawn, so that moving them asks nothing of it. */
export const forEngine = ({ extra, system_view: _view, last: _last, ...doc }: Doc): string =>
  JSON.stringify({
    ...extra,
    ...doc,
    styles: doc.styles.map(({ image: _i, pin_at: _p, ...s }) => s),
    connectors: doc.connectors.map(({ pos, exit, rot, ...c }) => c),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(({ pos, ...n }) => n), segments: doc.topology.segments.map(({ fold, ...s }) => s) },
  })

// ---- files -----------------------------------------------------------------------------------
/** YAML in the documented layout: one compact line per item, sections in the documented order. */
export function toYaml(doc: Doc): string {
  const part = (key: keyof Doc, flowLevel: number) => dump({ [key]: doc[key] }, flowLevel)
  const meta = doc.meta && Object.keys(doc.meta).length ? [part('meta', 2)] : []
  const version = dump({ kabelschau: formatOf(doc) }, -1)
  return [version, part('name', -1), ...meta, ...(doc.assembly ? [part('assembly', 2)] : []),
          part('styles', 2), part('connectors', 2),
          part('topology', 3), part('splices', 2), ...(doc.cables?.length ? [part('cables', 2)] : []),
          ...(doc.allowance && Object.keys(doc.allowance).length ? [part('allowance', 2)] : []),
          ...(doc.parts?.length ? [part('parts', 2)] : []), part('wires', 2),
          ...(doc.mates?.length ? [part('mates', 2)] : []),
          ...(doc.labels?.length ? [part('labels', 2)] : []),
          // one line per board pin and per binding
          ...(doc.devices?.length ? [part('devices', 6)] : []), ...(doc.bindings?.length ? [part('bindings', 2)] : []),
          // one line per box of the System view
          ...(doc.system_view ? [part('system_view', 3)] : []),
          ...(doc.confirmations?.length ? [part('confirmations', 2)] : []),
          ...(doc.extra && Object.keys(doc.extra).length
            ? [dump(doc.extra, 3)] : [])].join('')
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

import { useCallback, useEffect, useRef, useState } from 'react'
import { type Doc, asFile, normalize } from './doc'
import { load } from './yamlRead'
import { dump } from './yamlWrite'
import { keeper, storage } from './persist'
import { commitFields, watchFields } from './typing'
import { type Change, type Project, type Ticket, addDoc, checkpointDoc, commitDoc, duplicateDoc, edit, holds, moveDoc, redoDoc, removeDoc, renameDoc, selectDoc, ticketOf, undoDoc } from './project'

export { draftOf, fromDraft } from './persist'
export { type EngineState, forEngine, useEngine } from './engine'
export { archiveFiles, fromYaml, projectStem, slug, toYaml } from './files'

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

// ---- files -----------------------------------------------------------------------------------
export function download(name: string, text: string | Uint8Array, type = 'text/plain') {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([text as BlobPart], { type }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

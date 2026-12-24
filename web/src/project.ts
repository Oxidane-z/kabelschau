// Several harnesses kept side by side in the editor. Each is a design of its own, with its own
// undo history; one of them is the one being worked on. Nothing here touches storage.
import { type Doc, type Style, emptyDoc } from './doc'
import { retire } from './ids'

/** `rev` counts every change to the history: an edit, an undo, a redo, a rename. */
export interface Hist { past: Doc[]; doc: Doc; future: Doc[]; rev?: number }
/** A change to a design: the new one, or how to make it from the design as it is by then. */
export type Change = Doc | ((doc: Doc) => Doc)
/** `opened` counts every time another harness is opened. */
export interface Project { order: string[]; current: string; hists: Record<string, Hist>; opened?: number }

/** A design with nothing in it yet: opening a file puts the file in its place. */
export const isBlank = (d: Doc) => !d.connectors.length && !d.topology.nodes.length && !d.wires.length && !d.connections && !d.unread

const LIMIT = 200

export const newId = (): string => 'h' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

const fresh = (doc: Doc): Hist => ({ past: [], doc, future: [] })

export const projectOf = (docs: [string, Doc][], current?: string): Project => {
  const list: [string, Doc][] = docs.length ? docs : [[newId(), emptyDoc()]]
  return {
    order: list.map(([id]) => id),
    current: list.some(([id]) => id === current) ? current! : list[0][0],
    hists: Object.fromEntries(list.map(([id, doc]) => [id, fresh(doc)])),
  }
}

/** A name no other harness has: "Name", then "Name 2", "Name 3"… Another revision of a design keeps its
 *  name: `revision` is looked at only among harnesses of the same one. */
export function uniqueName(p: Project, name: string, except?: string, revision?: string): string {
  const rev = (r?: unknown) => String(r ?? '').trim().toLowerCase()
  const taken = new Set(p.order.filter(id => id !== except && rev(p.hists[id].doc.meta?.revision) === rev(revision)).map(id => p.hists[id].doc.name))
  if (!taken.has(name)) return name
  const base = name.replace(/ \d+$/, '')
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`
}

/** Add a harness after the current one, and go to it. */
export function addDoc(p: Project, doc: Doc, id = newId()): Project {
  const at = p.order.indexOf(p.current) + 1
  const named = { ...doc, name: uniqueName(p, doc.name || 'Untitled harness', undefined, doc.meta?.revision) }
  return { order: [...p.order.slice(0, at), id, ...p.order.slice(at)], current: id, hists: { ...p.hists, [id]: fresh(named) },
           opened: (p.opened ?? 0) + 1 }
}

export function duplicateDoc(p: Project, id: string, copy = newId()): Project {
  const h = p.hists[id]
  if (!h) return p
  // a copy is a design of its own: not the one reviewed, nor a revision of the release that one was made from
  const { assembly: _a, review: _r, parent: _p, ...doc } = h.doc
  return addDoc({ ...p, current: id }, { ...doc, name: `${doc.name} copy` }, copy)
}

/** Take a harness out. The editor always has one open: removing the last leaves an empty one. */
export function removeDoc(p: Project, id: string): Project {
  if (!p.hists[id]) return p
  const i = p.order.indexOf(id), order = p.order.filter(x => x !== id)
  const { [id]: _, ...hists } = p.hists
  if (!order.length) return { ...projectOf([]), opened: (p.opened ?? 0) + 1 }
  return p.current === id ? { order, hists, current: order[Math.min(i, order.length - 1)], opened: (p.opened ?? 0) + 1 }
    : { ...p, order, hists }
}

export const selectDoc = (p: Project, id: string): Project =>
  (p.hists[id] && id !== p.current ? { ...p, current: id, opened: (p.opened ?? 0) + 1 } : p)

/** Move a harness to where another one is in the list. */
export function moveDoc(p: Project, id: string, to: string): Project {
  const from = p.order.indexOf(id), at = p.order.indexOf(to)
  if (from < 0 || at < 0 || from === at) return p
  const order = p.order.filter(x => x !== id)
  order.splice(at, 0, id)
  return { ...p, order }
}

/** Change the history of one harness (by default the current one). */
export function edit(p: Project, change: (h: Hist) => Hist, id = p.current): Project {
  const h = p.hists[id], next = h && change(h)
  return !h || next === h ? p : { ...p, hists: { ...p.hists, [id]: { ...next, rev: (h.rev ?? 0) + 1 } } }
}

/** Whether two designs say the same: a field that is not given is the same as one that is empty. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b || (a ?? null) === (b ?? null)) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false
  const x = a as Record<string, unknown>, y = b as Record<string, unknown>
  return Object.keys(x).every(k => same(x[k], y[k])) && Object.keys(y).every(k => k in x || y[k] == null)
}

/** The design as the new state of a harness: one step that undo takes back, or none if it says what
 *  the harness says already, so that undo never seems to do nothing. */
export const commitDoc = (p: Project, doc: Doc, id = p.current): Project =>
  edit(p, h => (same(doc, h.doc) ? h : { past: [...h.past, h.doc].slice(-LIMIT), doc: retire(h.doc, doc), future: [] }), id)
export const undoDoc = (p: Project): Project => edit(p, h =>
  (h.past.length ? { past: h.past.slice(0, -1), doc: h.past[h.past.length - 1], future: [h.doc, ...h.future] } : h))
export const redoDoc = (p: Project): Project => edit(p, h =>
  (h.future.length ? { past: [...h.past, h.doc], doc: h.future[0], future: h.future.slice(1) } : h))
export const renameDoc = (p: Project, id: string, name: string): Project => edit(p, h =>
  (name === h.doc.name ? h : { past: [...h.past, h.doc].slice(-LIMIT), doc: { ...h.doc, name }, future: [] }), id)

/** Models of the open harness as they are by now, in place of those they were, wherever those are in its history.
 *  That is no step: a design keeps a copy of each built-in model, and nobody changed it by bringing the copy up to
 *  date. So there is nothing to take back, and no step back or on leads to the old copy again. */
export const renewModels = (p: Project, fresh: ReadonlyMap<Style, Style>): Project => edit(p, h => {
  const now = (d: Doc): Doc => (d.styles.some(s => fresh.has(s)) ? { ...d, styles: d.styles.map(s => fresh.get(s) ?? s) } : d)
  const next = { ...h, past: h.past.map(now), doc: now(h.doc), future: h.future.map(now) }
  return next.doc === h.doc && next.past.every((d, i) => d === h.past[i]) && next.future.every((d, i) => d === h.future[i]) ? h : next
})

// ---- what another tab did (persist.ts) ----
/** A harness made in another tab: as it is there, and not gone to. */
export const joinDoc = (p: Project, id: string, doc: Doc): Project =>
  ({ ...p, order: [...p.order, id], hists: { ...p.hists, [id]: fresh(doc) } })
/** A harness as another tab changed it, as one step; `again` if the last step came from there too, whose
 *  place this one takes: undo goes back to what was here before. */
export const takeDoc = (p: Project, id: string, doc: Doc, again: boolean): Project =>
  commitDoc(again && p.hists[id].past.length ? edit(p, h => ({ past: h.past.slice(0, -1), doc: h.past[h.past.length - 1], future: [] }), id) : p, doc, id)
/** A harness changed here and in another tab: `theirs` keeps its id, by which other tabs know it, and
 *  what is here goes on under an id of its own, given too, with its history and, beside theirs, another
 *  name. It is the one that stays open. Without `theirs` nothing is put under the old id. */
export function splitDoc(p: Project, id: string, theirs: Doc | null, own = newId()): [Project, string] {
  const { [id]: h, ...others } = p.hists, was = h.doc.name
  const hists = theirs ? { ...others, [id]: fresh(theirs) } : others
  const order = p.order.flatMap(x => (x !== id ? [x] : theirs ? [id, own] : [own]))
  const name = theirs ? uniqueName({ ...p, order: order.filter(x => x !== own), hists }, `${was.replace(/ \(conflicting copy\)( \d+)?$/, '')} (conflicting copy)`) : was
  const named = (d: Doc): Doc => (d.name === was ? { ...d, name } : d)
  return [{ order, current: p.current === id ? own : p.current, opened: (p.opened ?? 0) + 1,
            hists: { ...hists, [own]: { ...h, past: h.past.map(named), doc: named(h.doc), future: h.future.map(named) } } }, own]
}

/** The open harness as it is when work on it is handed to the engine. */
export interface Ticket { harness: string; rev: number; opened: number; doc: Doc }
export const ticketOf = (p: Project): Ticket =>
  ({ harness: p.current, rev: p.hists[p.current].rev ?? 0, opened: p.opened ?? 0, doc: p.hists[p.current].doc })

/** What the engine made of a harness, as one step of it, but only while that harness is open and as
 *  it was: not if another harness has been opened since (even if this one was then opened again), or
 *  this one was changed, undone, redone or deleted. Otherwise the project as it is. */
export function commitAt(p: Project, t: Ticket, doc: Doc): Project {
  return holds(p, t) ? commitDoc(p, doc, t.harness) : p
}
/** Whether the harness a ticket was taken from is still open, and as it was. */
export function holds(p: Project, t: Ticket): boolean {
  const h = p.hists[t.harness]
  return !!h && p.current === t.harness && (p.opened ?? 0) === t.opened && (h.rev ?? 0) === t.rev
}

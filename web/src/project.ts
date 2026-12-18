// Several harnesses kept side by side in the editor. Each is a design of its own, with its own
// undo history; one of them is the one being worked on. Nothing here touches storage.
import { type Doc, emptyDoc } from './doc'

export interface Hist { past: Doc[]; doc: Doc; future: Doc[] }
export interface Project { order: string[]; current: string; hists: Record<string, Hist> }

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

/** A name no other harness has: "Name", then "Name 2", "Name 3"… */
export function uniqueName(p: Project, name: string, except?: string): string {
  const taken = new Set(p.order.filter(id => id !== except).map(id => p.hists[id].doc.name))
  if (!taken.has(name)) return name
  const base = name.replace(/ \d+$/, '')
  for (let i = 2; ; i++) if (!taken.has(`${base} ${i}`)) return `${base} ${i}`
}

/** Add a harness after the current one, and go to it. */
export function addDoc(p: Project, doc: Doc, id = newId()): Project {
  const at = p.order.indexOf(p.current) + 1
  const named = { ...doc, name: uniqueName(p, doc.name || 'Untitled harness') }
  return { order: [...p.order.slice(0, at), id, ...p.order.slice(at)], current: id, hists: { ...p.hists, [id]: fresh(named) } }
}

export function duplicateDoc(p: Project, id: string, copy = newId()): Project {
  const h = p.hists[id]
  if (!h) return p
  const { assembly: _, ...doc } = h.doc
  return addDoc({ ...p, current: id }, { ...doc, name: `${doc.name} copy` }, copy)
}

/** Take a harness out. The editor always has one open: removing the last leaves an empty one. */
export function removeDoc(p: Project, id: string): Project {
  if (!p.hists[id]) return p
  const i = p.order.indexOf(id), order = p.order.filter(x => x !== id)
  const { [id]: _, ...hists } = p.hists
  if (!order.length) return projectOf([])
  return { order, hists, current: p.current === id ? order[Math.min(i, order.length - 1)] : p.current }
}

export const selectDoc = (p: Project, id: string): Project => (p.hists[id] ? { ...p, current: id } : p)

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
  return !h || next === h ? p : { ...p, hists: { ...p.hists, [id]: next } }
}

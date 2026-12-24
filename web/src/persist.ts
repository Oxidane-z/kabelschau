// What this browser keeps of the harnesses, shared by every tab that has the editor open. Each harness is
// one entry of its own, and the entries say which harnesses there are; the index only gives their order.
//
// A tab knows of each harness the text it last read or wrote. That text is the version: if the browser
// has another by now, another tab wrote it. And it says what was changed here: only that is ever written,
// never a harness because the tab closes, or because another one was changed. `settle` is the one place
// where the two meet. (Limit: a browser has no lock on this storage, so two tabs that write the same
// harness within the same millisecond still go by who is last.)
import { type Doc, asFile, emptyDoc, normalize } from './doc'
import { detectData } from './fileFormat'
import { type Project, joinDoc, newId, projectOf, removeDoc, splitDoc, takeDoc } from './project'

// The project was first called KabelPlot: carry over what a browser kept under that name
// (the old copy is left where it is).
for (const k of ['design.v2', 'library.v1', 'theme', 'pintables', 'parts']) {
  try {
    const old = localStorage.getItem(`kabelplot.${k}`)
    if (old != null && localStorage.getItem(`kabelschau.${k}`) == null) localStorage.setItem(`kabelschau.${k}`, old)
  } catch { /* storage unavailable */ }
}

const LEGACY = 'kabelschau.design.v2'          // the one design the editor kept before it held several
const PROJECT = 'kabelschau.project.v1'       // the order of the harnesses, and the one last opened
const HARNESS = 'kabelschau.harness.'
const OPEN = 'kabelschau.open'                // the harness open in this tab, kept for this tab alone
const DRAFT = '$draft'        // marks a draft kept as the design's file is
const LAST = '$last'          // the numbers ids had that are no longer there (Doc.last), which no file has

class NewerFormat extends Error { constructor(message: string, readonly format: string) { super(message) } }
const plain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
/** A harness as the browser keeps it: as its file has it (see `asFile`), so that reading it back
 *  puts every section where it was, and marked as such. */
export const draftOf = (doc: Doc): string =>
  JSON.stringify({ [DRAFT]: 1, ...(doc.last ? { [LAST]: doc.last } : {}), ...asFile(doc) })
/** A harness from what the browser kept. A draft kept before drafts were files has the editor's own
 *  shape, the sections it does not know under `extra`, and one level further down for every time it
 *  was read back: they are put back at the top. (Limit: a file whose only such section was itself
 *  called `extra` and held a mapping comes back with that mapping's keys at the top.)
 *  One of a format this editor does not know is refused, as its file is: a newer editor kept it, before an
 *  earlier one was published again. Read here, it would be written with a lower number, which other editors
 *  and the command line then open without a word about what they do not know in it. */
export function fromDraft(text: string): Doc {
  const raw = JSON.parse(text) as unknown
  if (!plain(raw)) throw new Error('Not a design.')
  const { [DRAFT]: mark, [LAST]: last, ...kept } = raw
  const unknown = detectData(kept).issues.find(i => i.code === 'unknown-version')
  if (unknown) throw new NewerFormat(unknown.message, String(kept.kabelschau))
  if (plain(last)) return { ...normalize(kept), last: last as Doc['last'] }
  if (mark != null || !plain(kept.extra)) return normalize(kept)
  const { extra: own, ...known } = kept
  let extra = own as Record<string, unknown>
  while (Object.keys(extra).length === 1 && plain(extra.extra)) extra = extra.extra
  return normalize({ ...extra, ...known })
}

/** Something a person has to know about, until they put it away. */
export interface Note { id: number; text: string }
/** What is not as it should be: harnesses that could not be written, entries that cannot be read, and notes. */
export interface Trouble { failed: string[]; damaged: { key: string; text: string; /** the format it says it has, where this editor does not know that */ newer?: string }[]; notes: Note[] }
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>

/** `lead`, with what only `other` has put after what it follows there; of both, only what is in `ids`. */
function merged(lead: string[], other: string[], ids: Set<string>): string[] {
  const out = [...new Set(lead)].filter(id => ids.has(id))
  other.forEach((id, i) => {
    if (ids.has(id) && !out.includes(id)) out.splice(out.indexOf(other.slice(0, i).reverse().find(x => out.includes(x)) ?? '') + 1, 0, id)
  })
  return out
}

/** The tab's side of the storage. `box` is null where the browser gives none: nothing is then saved, and
 *  that is shown. Nothing is written before the first `settle`. */
export function keeper(box: Box | null, tab: Box | null) {
  /** Of each harness, what this tab last read or wrote, and the design that is. `old`: kept in an earlier form, to be written anew. */
  const seen = new Map<string, { text: string; doc: Doc; old?: boolean }>()
  /** Of a harness changed elsewhere, the design last taken from there: the next one takes its place in the undo history. */
  const taken = new Map<string, Doc>()
  const damaged = new Map<string, { text: string; newer?: string }>(), failed = new Set<string>(), deleted = new Set<string>()
  let notes: Note[] = [], count = 0
  let order: string[] = [], current = ''                     // as of the last settle
  /** What this tab changed that the index does not have yet: the order of what was there, the open one, which there are. */
  const mine = { order: false, current: false, set: false }

  const get = (key: string): string | null => { try { return box?.getItem(key) ?? null } catch { return null } }
  const set = (key: string, text: string): boolean => { try { box!.setItem(key, text); return true } catch { return false } }
  const drop = (key: string) => { try { box?.removeItem(key) } catch { /* it stays, and comes back */ } }
  const stored = (): string[] => {
    try { return Array.from({ length: box?.length ?? 0 }, (_, i) => box!.key(i) ?? '').filter(k => k.startsWith(HARNESS)).map(k => k.slice(HARNESS.length)) }
    catch { return [] }
  }
  const index = (): { order: string[]; current?: string } => {
    try {
      const raw = JSON.parse(get(PROJECT) ?? 'null') as { order?: unknown; current?: unknown } | null
      return { order: Array.isArray(raw?.order) ? raw.order.map(String) : [], ...(raw?.current ? { current: String(raw.current) } : {}) }
    } catch { return { order: [] } }
  }
  const note = (text: string) => { notes = [...notes, { id: ++count, text }] }
  /** The design in an entry, or null, and the entry is reported, if it cannot be read. */
  const read = (key: string, text: string): Doc | null => {
    try { const doc = fromDraft(text); damaged.delete(key); return doc } catch (e) { damaged.set(key, { text, ...(e instanceof NewerFormat && { newer: e.format }) }); return null }
  }
  const adopt = (id: string, text: string): Doc | null => {
    const doc = read(HARNESS + id, text)
    if (doc) seen.set(id, { text, doc, old: !text.startsWith(`{"${DRAFT}"`) })
    return doc
  }
  const edited = (id: string, doc: Doc): boolean => {
    const s = seen.get(id)
    if (!s || (s.doc !== doc && draftOf(doc) !== s.text)) return true
    s.doc = doc
    return false
  }
  const put = (id: string, doc: Doc): boolean => {
    const text = draftOf(doc)
    if (!set(HARNESS + id, text)) { failed.add(id); return false }
    if (!seen.has(id)) mine.set = true
    seen.set(id, { text, doc })
    failed.delete(id)
    return true
  }

  const found = stored(), at = index(), legacy = get(LEGACY)
  const docs = merged(at.order, found, new Set(found)).flatMap((id): [string, Doc][] => {
    const text = get(HARNESS + id), doc = text == null ? null : adopt(id, text)
    return doc ? [[id, doc]] : []
  })
  const old = legacy == null ? null : read(LEGACY, legacy)
  if (old && !found.length) docs.push([newId(), old])
  let here: string | null = null
  try { here = tab?.getItem(OPEN) ?? null } catch { /* then the one last opened in any tab */ }
  const start = projectOf(docs, docs.some(([id]) => id === here) ? here! : at.current)
  order = start.order; current = start.current

  /** What other tabs did, put into the project of this one. A harness changed only there is taken from
   *  there; one changed here too stays as it is here, under an id of its own, beside theirs. */
  function take(p: Project, ids: string[], leaving: boolean): Project {
    const name = (id: string) => `"${p.hists[id].doc.name}"`
    for (const id of ids) {
      if (seen.has(id)) continue
      // deleted there, kept here and not written again so far, and by now there again: as if changed there
      if (p.hists[id]) { seen.set(id, { text: '', doc: emptyDoc() }); continue }
      const text = get(HARNESS + id), doc = text == null || damaged.get(HARNESS + id)?.text === text ? null : adopt(id, text)
      if (!doc) continue
      p = joinDoc(p, id, doc)
      if (deleted.delete(id)) note(`${name(id)} was deleted here, and changed in another tab since. It is back as it was changed.`)
    }
    // Everything gone at once: the browser's storage was cleared. It is written again, but not on closing.
    const cleared = !ids.length && get(PROJECT) == null
    for (const [id, s] of [...seen]) {
      const h = p.hists[id], text = get(HARNESS + id)
      if (text === s.text) continue
      if (!h) {                                                              // deleted here, and changed there since
        seen.delete(id)
        const doc = text == null ? null : adopt(id, text)
        if (doc) { p = joinDoc(p, id, doc); note(`${name(id)} was deleted here, and changed in another tab since. It is back as it was changed.`) }
      } else if (text == null) {
        const changed = edited(id, h.doc)
        if (cleared && leaving && !changed) continue
        seen.delete(id)
        if (cleared) continue
        if (changed) note(`${name(id)} was deleted in another tab. It has changes made here, so it is kept.`)
        else { note(`${name(id)} was deleted in another tab.`); p = removeDoc(p, id) }
      } else {
        const changed = edited(id, h.doc), doc = adopt(id, text)
        if (doc && !changed) {
          p = takeDoc(p, id, doc, taken.get(id) === h.doc)
          taken.set(id, p.hists[id].doc)
          seen.get(id)!.doc = p.hists[id].doc
        } else if (doc && draftOf(h.doc) === text) seen.get(id)!.doc = h.doc
        else {
          const was = name(id), [next, copy] = splitDoc(p, id, doc)
          p = next
          if (p.current === copy) mine.current = true
          if (!doc) seen.delete(id)
          note(doc ? `${was} was changed here and in another tab. Both are kept: what was changed here is now ${name(copy)}.`
            : `What the browser keeps of ${was} can no longer be read. The design as it is here is saved beside it.`)
        }
      }
    }
    return p
  }

  /** Take in what other tabs did, and write what was changed here. `leaving`: the page is about to go. */
  function settle(p: Project, leaving = false): Project {
    const ids = stored()
    if (p.order.filter(id => order.includes(id)).join() !== order.filter(id => p.hists[id]).join()) mine.order = true
    if (p.current !== current) mine.current = true
    for (const key of [...damaged.keys()]) if (get(key) == null) damaged.delete(key)
    p = take(p, ids, leaving)

    const write = () => {
      for (const id of p.order) if (edited(id, p.hists[id].doc) || seen.get(id)!.old) put(id, p.hists[id].doc); else failed.delete(id)
    }
    write()
    let freed = false
    for (const id of [...seen.keys()]) if (!p.hists[id]) { drop(HARNESS + id); seen.delete(id); deleted.add(id); mine.set = freed = true }
    for (const id of [...failed]) if (!p.hists[id]) failed.delete(id)
    if (freed && failed.size) write()                                        // there is room now

    const now = index(), all = new Set(p.order)
    const next = mine.order ? merged(p.order, now.order, all) : merged(now.order, p.order, all)
    if (next.join() !== p.order.join()) p = { ...p, order: next }
    if (mine.order || mine.current || mine.set) {
      const text = JSON.stringify({ order: next.filter(id => seen.has(id)), current: !mine.current && p.hists[now.current!] ? now.current : p.current })
      if (text === get(PROJECT) || set(PROJECT, text)) mine.order = mine.current = mine.set = false
    }
    order = next; current = p.current
    try { tab?.setItem(OPEN, current) } catch { /* the next reload opens the one last opened in any tab */ }
    return p
  }

  return {
    start, settle,
    /** Whether another tab has written the harness since this one read or wrote it. */
    news: (id: string): boolean => seen.has(id) && get(HARNESS + id) !== seen.get(id)!.text,
    /** Whether the browser has the harness as it is here. */
    saved: (id: string, doc: Doc): boolean => seen.get(id)?.doc === doc && !seen.get(id)!.old,
    /** Write several new harnesses, all or none. */
    putAll(all: [string, Doc][]): boolean {
      if (all.every(([id, doc]) => put(id, doc))) return true
      for (const [id] of all) { drop(HARNESS + id); seen.delete(id); failed.delete(id) }
      return false
    },
    trouble: (): Trouble => ({ failed: [...failed], damaged: [...damaged].map(([key, d]) => ({ key, ...d })), notes }),
    dismiss(id: number) { notes = notes.filter(n => n.id !== id) },
    /** Delete an entry that cannot be read. */
    destroy(key: string) { drop(key); damaged.delete(key) },
  }
}

/** This browser's storage, or null where it is not to be had. */
export const storage = (which: 'localStorage' | 'sessionStorage'): Storage | null => {
  try { return window[which] } catch { return null }
}

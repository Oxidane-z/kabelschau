import { useMemo, useState } from 'react'
import { isThere, matedPairs } from '../model/there'
import type { Doc, Sel } from '../model/types'
import type { Focus } from '../system'

/** Things selected together: connectors and nodes in `ids`, wires in `wires`. It has this one shape here, on the
 *  canvas and in the commands (view.select, view.get). They are two lists because a wire may be called as a connector
 *  is. Anything else, as a run or a pin, is selected by itself. */
export interface Together { ids: string[]; wires: string[] }
/** The list a wire is picked from by its row. */
export interface From { /** all the wires of the list, in its order */ rows: string[]; /** with Shift: all from the last one picked to this one */ range?: boolean
  /** the list is a table that stays by itself: the panel need not keep it on the page */ apart?: boolean }
/** How a component selects: one thing, or one more wire of a list. */
export type Select = (s: Sel, from?: From) => void

const NONE: Together = { ids: [], wires: [] }
const alike = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i])
const flip = (list: string[], id: string) => (list.includes(id) ? list.filter(x => x !== id) : [...list, id])

/** One connector or node by its id. */
export const placed = (doc: Doc, id: string): NonNullable<Sel> => ({ kind: doc.connectors.some(c => c.id === id) ? 'connector' : 'node', id })
/** Whether a click takes a thing into what is selected, or out of it, and does not begin anew. */
export const adds = (e: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => e.shiftKey || e.ctrlKey || e.metaKey
export const countOf = ({ ids, wires }: Together) => ids.length + wires.length

/** What is selected as things together, to which more can be taken: one is a group of one. */
export const togetherOf = (sel: Sel, many: Together): Together =>
  !sel ? many : sel.kind === 'wire' ? { ids: [], wires: [sel.id] } : sel.kind === 'connector' || sel.kind === 'node' ? { ids: [sel.id], wires: [] } : NONE
/** One taken in, or out if it is in. */
export const toggled = ({ ids, wires }: Together, what: 'placed' | 'wire', id: string): Together =>
  (what === 'wire' ? { ids, wires: flip(wires, id) } : { ids: flip(ids, id), wires })
/** The wires picked once the row of `id` is clicked: it is taken in or out, or with Shift all from `last` to it are taken in. */
export function pickedFrom({ rows, range }: From, had: string[], id: string, last?: string): string[] {
  const a = range && last !== undefined ? rows.indexOf(last) : -1, b = rows.indexOf(id)
  return a < 0 || b < 0 ? flip(had, id) : [...new Set([...had, ...rows.slice(Math.min(a, b), Math.max(a, b) + 1)])]
}

export interface Held {
  sel: Sel; many: Together
  /** while wires are picked by their rows: that list, which stays on the page, however few are picked */ rows: string[]
  /** the row picked last */ last?: string
}
const EMPTY: Held = { sel: null, many: NONE, rows: [] }
/** What is selected once a wire is picked by its row in a list. */
export const picked = (held: Held, id: string, from: From): Held => {
  // the panel of a connector lists its wires: those are picked, and not the connector with them
  const { ids, wires } = held.sel?.kind === 'wire' || !held.sel ? togetherOf(held.sel, held.many) : NONE
  const many = { ids, wires: pickedFrom(from, wires, id, held.last ?? (held.sel?.kind === 'wire' ? held.sel.id : undefined)) }
  return { sel: null, many, rows: from.apart ? [] : from.rows, last: id }
}
/** What of it is in the design: a step back or a program may have taken some away. One that is left of several is
 *  selected by itself. */
export function present(doc: Doc, held: Held): Held {
  const { sel, many } = held
  if (sel) return isThere(doc, sel) ? held : EMPTY
  if (!(countOf(many) || held.rows.length)) return held
  const at = new Set([...doc.connectors, ...doc.topology.nodes].map(x => x.id)), on = new Set(doc.wires.map(w => w.id))
  const ids = many.ids.filter(id => at.has(id)), wires = many.wires.filter(id => on.has(id)), rows = held.rows.filter(id => on.has(id)), n = ids.length + wires.length
  if (n === 1 && !rows.length) return { ...EMPTY, sel: ids.length ? placed(doc, ids[0]) : { kind: 'wire', id: wires[0] } }
  return n === countOf(many) && rows.length === held.rows.length ? held : { ...held, many: { ids, wires }, rows }      // the same lists, so that nothing is drawn again for them
}

/** What of a lit way is in the design: it goes out once nothing of it is. The same object if all of it is there. */
export function litNow(doc: Doc, focus: Focus | null): Focus | null {
  if (!focus) return null
  const on = new Set(doc.wires.map(w => w.id)), wires = focus.wires.filter(id => on.has(id)), pairs = focus.mates?.length ? matedPairs(doc) : null
  const mates = pairs ? focus.mates!.filter(m => pairs.has(m)) : focus.mates
  if (wires.length === focus.wires.length && mates?.length === focus.mates?.length) return focus
  return wires.length || mates?.length ? { ...focus, wires, ...(mates && { mates }) } : null
}

/** What is selected: one item, or several connectors, nodes and wires together; and the wires and mates that are
 *  lit, as picked in the System view or by a problem. What is lit stays so while something is selected. */
export function useSelection(doc: Doc) {
  const [held, setHeld] = useState(EMPTY)
  const [lit, setFocus] = useState<Focus | null>(null)
  // whatever took something away: a person, a program or a step back
  const { sel, many, rows } = useMemo(() => present(doc, held), [doc, held]), focus = useMemo(() => litNow(doc, lit), [doc.wires, doc.mates, doc.connectors, lit])
  const { ids: multi, wires } = many
  const select: Select = (s, from) => setHeld(h => (from && from.rows.length > 1 && s?.kind === 'wire' ? picked(h, s.id, from) : { ...EMPTY, sel: s }))
  const selectMany = (ids: string[], wires: string[] = []) => {
    if (ids.length + wires.length === 1) return select(ids.length ? placed(doc, ids[0]) : { kind: 'wire', id: wires[0] })
    setHeld({ ...EMPTY, many: { ids, wires } })
  }
  /** Light a way. One that is lit already keeps the name it was given, if it is given no other. */
  const light = (wires: string[], mates: string[], label?: string) => {
    select(null)
    setFocus(f => (f && alike(f.wires, wires) && alike(f.mates, mates) && (label ?? f.label) === f.label ? f
      : { label: label ?? 'Shown', keys: [], wires, ...(mates.length ? { mates } : {}) }))
  }
  /** Whether this is what is selected or lit now. */
  const holds = (at: NonNullable<Sel> | { wires: string[]; mates?: string[] }) =>
    'wires' in at ? !!focus && alike(focus.wires, at.wires) && alike(focus.mates, at.mates) : sel?.kind === at.kind && sel.id === at.id
  /** the connectors and nodes that are moved or copied together */
  const group = multi.length ? multi : sel && (sel.kind === 'connector' || sel.kind === 'node') ? [sel.id] : []
  return {
    sel, /** the connectors and nodes among several things */ multi, /** the wires among them */ wires, group, focus, select, selectMany, setFocus, light, holds,
    /** the list wires are being picked from */ rows,
    /** all that is selected, by what each is */ all: sel ? [sel] : [...multi.map(id => placed(doc, id)), ...wires.map((id): NonNullable<Sel> => ({ kind: 'wire', id }))],
  }
}
export type Selection = ReturnType<typeof useSelection>

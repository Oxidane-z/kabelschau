import { useState } from 'react'
import type { Doc, Sel } from '../model/types'
import type { Focus } from '../system'

const alike = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x, i) => x === b[i])
/** One connector or node by its id. */
export const placed = (doc: Doc, id: string): NonNullable<Sel> => ({ kind: doc.connectors.some(c => c.id === id) ? 'connector' : 'node', id })

/** What is selected: one item, or several connectors and nodes together; and the wires and mates that are lit,
 *  as picked in the System view or by a problem. What is lit stays so while something is selected. */
export function useSelection(doc: Doc) {
  const [sel, setSel] = useState<Sel>(null)
  const [multi, setMulti] = useState<string[]>([])
  const [focus, setFocus] = useState<Focus | null>(null)
  const select = (s: Sel) => { setSel(s); setMulti([]) }
  const selectMany = (ids: string[]) => {
    if (ids.length === 1) return select(placed(doc, ids[0]))
    setSel(null)
    setMulti(ids)
  }
  /** Light a way. One that is lit already keeps the name it was given. */
  const light = (wires: string[], mates: string[]) => {
    select(null)
    setFocus(f => (f && alike(f.wires, wires) && alike(f.mates, mates) ? f
      : { label: 'Shown', keys: [], wires, ...(mates.length ? { mates } : {}) }))
  }
  /** Whether this is what is selected or lit now. */
  const holds = (at: NonNullable<Sel> | { wires: string[]; mates?: string[] }) =>
    'wires' in at ? !!focus && alike(focus.wires, at.wires) && alike(focus.mates, at.mates) : sel?.kind === at.kind && sel.id === at.id
  /** the connectors and nodes that are moved, copied or deleted together */
  const group = multi.length > 1 ? multi : sel && (sel.kind === 'connector' || sel.kind === 'node') ? [sel.id] : []
  return { sel, multi, group, focus, select, selectMany, setFocus, light, holds }
}
export type Selection = ReturnType<typeof useSelection>

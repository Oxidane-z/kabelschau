import type { Sel } from '../model/types'
import type { Run } from './run'

// What is done to what is selected, one thing or several, by the keys, the menu of the canvas and the inspector: each
// the one command for it, and what is to be selected afterwards.

export const remove = (run: Run, what: NonNullable<Sel>[]) => { if (what.length) run('items.delete', { ids: what }) }
/** The copies are selected in place of what they were made from. One is by the command itself. */
export const duplicate = (run: Run, ids: string[]) => {
  if (!ids.length) return
  const r = run('items.duplicate', { ids })
  if (r.ok && r.value!.ids.length > 1) void run('view.select', { ids: r.value!.ids })
}

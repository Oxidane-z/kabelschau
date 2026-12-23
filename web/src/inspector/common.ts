import { flushSync } from 'react-dom'
import type { Report } from '../model/report'
import type { Doc, Sel } from '../model/types'
import { give, toInspector } from '../session/focus'
import type { Run } from '../session/run'
import type { Select } from '../session/selection'

// what a field is left with goes by a command into the design as it is by then: `doc` here may be older
export interface Common { doc: Doc; run: Run; setSel: Select }
/** What the panel of one kind of selection is given. */
export interface Shown extends Common { sel: NonNullable<Sel>; report: Report | null }

/** Selects something by its row. By the keyboard one goes on in the panel that shows it (`to`, else its first field): the
 *  row is gone from the page with the list it was in. */
export function openBy(e: { type: string }, select: () => void, to?: () => Element | null | undefined) {
  if (e.type !== 'keydown') return select()
  give(document.querySelector('.right'))                     // which stays: the canvas does not get it in between
  flushSync(select)
  if (!give(to?.())) toInspector()
}

export const num = (v: string): number | undefined => (v === '' || !Number.isFinite(Number(v)) ? undefined : Number(v))

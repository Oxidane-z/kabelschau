import { DOCK, type DockTab, type DockTable, dockNamed, tabOf } from '../commands/view'
import { dockHeight } from './room'

// Which table is under the canvas, and how high. The table and the height are kept for the next time; the editor
// starts with the tables closed, as it always did. It is kept outside of React's state, so that opening a table or
// making it higher draws the dock and not the whole page: the canvas is drawn again once, for its new size.

export interface DockState {
  open: boolean; table: DockTable
  /** as the person gave it, whatever the window has room for now */ height?: number
  /** what was last looked at in each tab that has several */ last: Partial<Record<DockTab, DockTable>>
}
const KEY = 'kabelschau.dock', FIRST: DockState = { open: false, table: 'problems', last: {} }

const tableOf = (name: DockTab | DockTable, last: DockState['last']): DockTable =>
  Object.hasOwn(DOCK, name) ? last[name as DockTab] ?? DOCK[name as DockTab][0] : name as DockTable

/** What was kept, as far as it can be used. A table kept by the name it had before is the one it is now. */
export function readDock(kept: string | null): DockState {
  let was: unknown
  try { was = JSON.parse(kept ?? 'null') } catch { return FIRST }
  if (typeof was !== 'object' || was === null) return FIRST
  const { table, height, last } = was as Record<string, unknown>
  const views: DockState['last'] = {}
  for (const name of Object.values(typeof last === 'object' && last ? last : {})) { const t = dockNamed(name); if (t && !Object.hasOwn(DOCK, t)) views[tabOf(t as DockTable)] = t as DockTable }
  const named = dockNamed(table)
  return { open: false, table: named ? tableOf(named, views) : FIRST.table, last: views,
    ...(typeof height === 'number' && height > 0 && Number.isFinite(height) && { height }) }
}

export type Dock = ReturnType<typeof dockOf>
export function dockOf(box: Pick<Storage, 'getItem' | 'setItem'>) {
  let is = readDock(box.getItem(KEY))
  const told = new Set<() => void>(), fits = (height?: number) => dockHeight(window.innerWidth, window.innerHeight, height)
  const set = (next: Partial<DockState>) => {
    is = { ...is, ...next }
    const { open: _, ...keep } = is
    try { box.setItem(KEY, JSON.stringify(keep)) } catch { /* the storage is full: it is then as it was, the next time */ }
    told.forEach(f => f())
  }
  return {
    now: () => is,
    /** the height it has in the window there is */ height: () => fits(is.height),
    listen: (f: () => void) => { told.add(f); return () => { told.delete(f) } },
    show: (open: boolean) => { if (open !== is.open) set({ open }) },
    set: ({ table: name, height }: { table?: DockTab | DockTable; height?: number }) => {
      const table = name && tableOf(name, is.last), tab = table && tabOf(table)
      set({ ...(height !== undefined && { height: fits(height) }), ...(table && { open: true, table }), ...(tab && DOCK[tab].length > 1 && { last: { ...is.last, [tab]: table } }) })
    },
  }
}

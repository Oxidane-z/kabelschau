import { useEffect, useState } from 'react'
import type { Panel } from '../commands/view'
import { storage } from '../persist'
import { dockOf } from './dockState'
import { PHONE, type Wanted, panelsAt, stepOf } from './room'
import { useWindow } from './useWindow'

/** How the page was left, for the next time. A browser that has no room, or gives no storage, only forgets it: that
 *  must not stop what the person was doing. */
export const left = {
  getItem: (key: string): string | null => { try { return storage('localStorage')?.getItem(key) ?? null } catch { return null } },
  setItem: (key: string, text: string) => { try { storage('localStorage')?.setItem(key, text) } catch { /* it is then as it was, the next time */ } },
}

/** Something the person chose, kept for the next time; undefined until they do. */
function useChoice(key: string): [boolean | undefined, (v: boolean) => void] {
  const [v, set] = useState(() => { const s = left.getItem(key); return s == null ? undefined : s === '1' })
  return [v, next => { set(next); left.setItem(key, next ? '1' : '0') }]
}

/** What stands beside the canvas, each as it was left the last time, as far as there is room for it (room.ts). What
 *  the person wants is changed by the person only: a panel that a small window hides is back in a larger one. */
export function usePanels() {
  const [tables = false, setTables] = useChoice('kabelschau.pintables')      // every pin table, or only the selected connector's
  const [inspector, setInspector] = useChoice('kabelschau.inspector')
  const [parts, setParts] = useChoice('kabelschau.parts')
  const [harnesses, setHarnesses] = useChoice('kabelschau.harnesses')
  const [front, setFront] = useState<Wanted['front']>(null)
  const [dock] = useState(() => dockOf(left))
  const step = useWindow(stepOf), [was, setWas] = useState(step), phone = step <= PHONE
  // The window became a phone's: no drawer lies over the canvas until it is opened there.
  if (was !== step) { setWas(step); if (phone && front) setFront(null) }
  const shown = panelsAt(step, { inspector, parts, harnesses, front: was !== step && phone ? null : front })

  const show = (panel: Exclude<Panel, 'true-length'>, on: boolean) => {
    if (panel === 'dock') return dock.show(on)
    if (panel === 'pin-tables') return setTables(on)
    const place = panel === 'inspector' ? 'inspector' : 'side'
    if (on) setFront(place); else if (front === place) setFront(null)
    if (panel === 'inspector') return setInspector(on)
    if (on) (panel === 'parts' ? setHarnesses : setParts)(false)
    ;(panel === 'parts' ? setParts : setHarnesses)(on)
  }
  const findPart = () => {
    const focus = () => { const field = document.querySelector<HTMLInputElement>('.parts .search input'); field?.focus(); field?.select() }      // not every browser goes to what is marked
    if (shown.parts) focus()
    else { show('parts', true); requestAnimationFrame(focus) }
  }
  return {
    ...shown, tables, dock, show, findPart,
    /** a drawer over the canvas goes away, to see what was put there: the person still wants it, where there is room */ putAway: () => { if (phone) setFront(null) },
  }
}
export type Panels = ReturnType<typeof usePanels>

/** The colours of the page: as chosen, else as the computer has them. */
export function useLook() {
  const [look, setLook] = useState<'light' | 'dark'>(() => {
    const saved = left.getItem('kabelschau.theme')
    return saved === 'dark' || saved === 'light' ? saved : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.dataset.theme = look
    left.setItem('kabelschau.theme', look)
  }, [look])
  return [look, setLook] as const
}

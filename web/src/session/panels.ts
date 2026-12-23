import { useEffect, useState } from 'react'
import type { Panel } from '../commands/view'

function useFlag(key: string, initial: boolean): [boolean, (v: boolean) => void] {
  const [v, set] = useState(() => { const s = localStorage.getItem(key); return s == null ? initial : s === '1' })
  return [v, (next: boolean) => { set(next); localStorage.setItem(key, next ? '1' : '0') }]
}

/** What stands beside the canvas, each as it was left the last time. The harness list and the parts share the one
 *  place beside the tools, and on a narrow page there is room for that or the inspector, not for both. */
export function usePanels() {
  const [tables, setTables] = useFlag('kabelschau.pintables', false)   // every pin table, or only the selected connector's
  const [inspector, setInspector] = useFlag('kabelschau.inspector', window.innerWidth >= 1100)
  const [parts, setParts] = useFlag('kabelschau.parts', window.innerWidth >= 720)
  const [harnesses, setHarnesses] = useFlag('kabelschau.harnesses', false)
  const narrow = () => window.innerWidth < 960
  const show = (panel: Exclude<Panel, 'true-length'>, on: boolean) => {
    if (panel === 'pin-tables') return setTables(on)
    if (on && narrow()) { if (panel === 'inspector') { setParts(false); setHarnesses(false) } else setInspector(false) }
    if (panel === 'inspector') return setInspector(on)
    if (on) (panel === 'parts' ? setHarnesses : setParts)(false)
    ;(panel === 'parts' ? setParts : setHarnesses)(on)
  }
  const findPart = () => {
    const focus = () => document.querySelector<HTMLInputElement>('.parts .search input')?.select()
    if (parts) focus()
    else { show('parts', true); requestAnimationFrame(focus) }
  }
  // Do not cover the canvas with both drawers after resizing a desktop window.
  useEffect(() => {
    const phone = matchMedia('(max-width: 720px)')
    const collapse = () => { if (phone.matches) { setParts(false); setHarnesses(false); setInspector(false) } }
    collapse()
    phone.addEventListener('change', collapse)
    return () => phone.removeEventListener('change', collapse)
  }, [])
  return { tables, inspector, parts, harnesses, show, findPart }
}
export type Panels = ReturnType<typeof usePanels>

/** The colours of the page: as chosen, else as the computer has them. */
export function useLook() {
  const [look, setLook] = useState<'light' | 'dark'>(() => {
    const saved = localStorage.getItem('kabelschau.theme')
    return saved === 'dark' || saved === 'light' ? saved : window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
  })
  useEffect(() => {
    document.documentElement.dataset.theme = look
    localStorage.setItem('kabelschau.theme', look)
  }, [look])
  return [look, setLook] as const
}

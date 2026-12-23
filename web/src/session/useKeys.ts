import { useEffect, useRef } from 'react'
import { toCanvas, toTables } from './focus'
import { type At, type Does, meant } from './keys'

/** What Space presses. */
const PRESSED = 'button, a[href], summary, [role="button"]'

/** The keyboard: what a press means (keys.ts) is done. `release` is told when Space is let go, or the window left. */
export function useKeys(at: At, act: (does: Does, args: object) => void, release: () => void) {
  const last = useRef<Element | null>(null), inTables = useRef(false)      // what had the keyboard last
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const on = e.target as Element | null, held = on === document.body ? last.current : on      // a field gives it up on Enter
      const inspecting = e.key === 'Escape' && !e.defaultPrevented && !at.busy && !at.dialog && !at.menu && !at.system && !!held?.closest?.('.right')
      // Space presses the button that the keyboard is on. One that was clicked has it too, but there Space holds the hand
      const what = e.key === ' ' && on?.closest?.(PRESSED) && on.matches(':focus-visible') ? null : meant(e, at)
      if (what) {
        if (what.key.prevents) e.preventDefault()
        act(what.key.does, what.args)
      }
      if (inspecting) toCanvas()                             // to the thing it was opened on
    }
    const up = (e: KeyboardEvent) => { if (e.key === ' ') release() }
    window.addEventListener('blur', release)
    window.addEventListener('keydown', down)
    window.addEventListener('keyup', up)
    return () => { window.removeEventListener('blur', release); window.removeEventListener('keydown', down); window.removeEventListener('keyup', up) }
  })
  useEffect(() => {
    const came = (e: FocusEvent) => {
      const to = e.target as Element, over = to.closest?.('.modal-back, [role="dialog"], .helpcard')      // what is over the page gives it back itself (Dialog.tsx)
      last.current = over ? null : to
      inTables.current = !!to.closest?.('.bottom')
    }
    document.addEventListener('focusin', came)
    return () => document.removeEventListener('focusin', came)
  }, [])
  // what had the keyboard is gone with what it was for (a deleted wire, a panel that was closed): the canvas has it then, or the tables
  useEffect(() => {
    if (!last.current || document.contains(last.current)) return
    last.current = null
    if (!document.activeElement || document.activeElement === document.body) void ((inTables.current && toTables()) || toCanvas())
  })
}

// The frame every dialog is drawn in: its name, the page behind it, and the keyboard, which stays in it.
import { type ReactNode, type RefObject, useLayoutEffect, useRef } from 'react'
import { give, stops, toCanvas } from './focus'

/** Keeps the keyboard in a part of the page while that is there. It comes in with it, and Tab goes round in it,
 *  also from the page itself, where the keyboard is left when what had it is gone. */
export function useKept(box: RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    if (!box.current!.contains(document.activeElement)) give(box.current)          // unless one of its fields has asked for it (autoFocus)
    const tab = (e: KeyboardEvent) => {
      // of two over the page, as when something is made from a dialog, the one on top has it
      if (e.key !== 'Tab' || e.defaultPrevented || !box.current || [...document.querySelectorAll('.modal-back')].at(-1) !== box.current.closest('.modal-back')) return
      const all = stops(box.current), at = document.activeElement, within = at !== box.current && box.current.contains(at)
      const over = e.shiftKey ? !within || at === all[0] : !box.current.contains(at) || at === all.at(-1) || !all.length
      if (!over) return
      e.preventDefault()
      give((e.shiftKey ? all.at(-1) : all[0]) ?? box.current)
    }
    document.addEventListener('keydown', tab)
    return () => document.removeEventListener('keydown', tab)
  }, [box])
}

export function Dialog({ name, className = '', close, children }: { name: string; className?: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), beside = useRef(false)
  useKept(box)
  // the pointer has to go down beside it too: text marked in a field may end there, and is no wish to close it
  return <div className="modal-back" onPointerDown={e => { beside.current = e.target === e.currentTarget }}
              onClick={e => { if (beside.current && e.target === e.currentTarget) close() }}>
    <section ref={box} className={`modal ${className}`.trim()} role="dialog" aria-modal="true" aria-label={name} tabIndex={-1}>{children}</section>
  </div>
}

/** What had the keyboard when something opened over the page gets it back once all of that is closed: also where one
 *  dialog led to another, or a menu opened it that is gone by then (Menu.tsx). If it is gone itself, the canvas does,
 *  and also where what was opened led there: that says so by what is given back here. */
export function useGivenBack(open: boolean): () => void {
  const from = useRef<Element | 'canvas' | null>(null), was = useRef(false)
  if (open && !was.current) from.current = document.activeElement              // while drawing: once a dialog is on the page its own field has it
  was.current = open
  useLayoutEffect(() => {
    if (open || !from.current) return
    const to = from.current
    from.current = null
    // what was put on the page together with the closing may have asked for it
    if (document.activeElement && document.activeElement !== document.body) return
    if (to === 'canvas' || (to !== document.body && !give(to))) toCanvas()
  }, [open])
  return () => { from.current = 'canvas' }
}

/** Over the page while something is being made: nothing on it can be used, and that is said. */
export function Busy({ what }: { what: string }) {
  const box = useRef<HTMLDivElement>(null)
  useKept(box)
  return <div className="modal-back"><div ref={box} className="toast" role="status" tabIndex={-1}>{what}</div></div>
}

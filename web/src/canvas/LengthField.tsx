// The length of a run, typed where it stands on the canvas.
import { type FocusEvent, type KeyboardEvent, useLayoutEffect, useRef } from 'react'
import { flushSync } from 'react-dom'
import type { Pos } from '../doc'
import { useTyped } from '../Field'
import { num } from '../inspector/common'
import { toCanvas } from '../session/focus'
import type { Run } from '../session/run'

/** How far its middle is kept from the edges of the canvas, at its own size. */
const HALF = [54, 15] as const

/** Enter takes what is typed, Escape leaves the length as it was, and Tab takes it and goes to the `next` run that has none.
 *  Left by a click elsewhere it takes it too, as a field of the inspector does. */
export function LengthField({ id, length, at, scale, room, run, next, go, leave, onWheel }: {
  id: string; length?: number | null; /** the middle of it, on the canvas */ at: Pos; /** 1 or more, so that it can be read */ scale: number; /** how large the canvas is */ room: Pos; run: Run
  next: (back: boolean) => string | undefined; go: (id: string) => void; leave: (id: string) => void
  /** what the wheel does on the canvas around it */ onWheel: (e: WheelEvent) => void
}) {
  const box = useRef<HTMLLabelElement>(null), refused = useRef(false)
  const { onBlur: take, onKeyDown: key, ...typed } = useTyped(length == null ? '' : String(length), text => { refused.current = !run('segment.set', { id, length_mm: num(text) ?? null }).ok })
  const mark = () => box.current!.querySelector('input')!.select()
  useLayoutEffect(() => {
    box.current!.querySelector('input')!.focus({ preventScroll: true })
    mark()
    return () => leave(id)
  }, [])
  useLayoutEffect(() => {
    const field = box.current!, turn = (e: WheelEvent) => { e.preventDefault(); onWheel(e) }      // the browser would count the number up and down
    field.addEventListener('wheel', turn, { passive: false })
    return () => field.removeEventListener('wheel', turn)
  })

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') { key(e); toCanvas(); return }
    if (e.key !== 'Enter' && e.key !== 'Tab') return
    e.preventDefault()
    refused.current = false
    flushSync(take)
    if (refused.current) return mark()                       // why, is said. The length that was is in the field again
    const to = e.key === 'Tab' ? next(e.shiftKey) : undefined
    if (to === undefined) toCanvas(); else go(to)
  }
  const onBlur = (e: FocusEvent<HTMLInputElement>) => {
    take()
    // with another window in front the field stays, to read the next length there
    if (e.relatedTarget || document.activeElement !== e.currentTarget) leave(id)
  }
  const within = (n: 0 | 1) => { const half = Math.min(HALF[n] * scale, room[n] / 2); return Math.min(Math.max(at[n], half), room[n] - half) }
  return <label ref={box} className="length-field" style={{ left: within(0), top: within(1), transform: `translate(-50%, -50%) scale(${scale})` }}>
    <input type="number" min={0} aria-label={`Length of ${id} in mm`} {...typed} onBlur={onBlur} onKeyDown={onKeyDown} />
    <span aria-hidden="true">mm</span>
  </label>
}

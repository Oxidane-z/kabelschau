import { type FocusEvent, type KeyboardEvent, useId, useLayoutEffect, useRef, useState } from 'react'
import { typedIn } from '../typing'

/** The one cell of a table that is typed in. Enter takes what is typed and goes down, Tab goes right, with Shift the other
 *  way, and Escape leaves the cell as it was. Left by a click elsewhere, Ctrl+S or another table it is taken too (typing.ts). */
export function CellField({ text, label, refused, offers, take, leave, drop }: {
  text: string; label: string; /** what says why it was refused, by its id */ refused?: string; /** what is offered under it */ offers?: () => string[]
  /** false if it was refused, and stays */ take: (text: string, down: number, right: number) => boolean; leave: (text: string) => void; drop: () => void
}) {
  const [typed, setTyped] = useState(text), box = useRef<HTMLInputElement>(null), me = useRef({}).current, now = useRef(() => {}), list = useId(), [offered] = useState(() => offers?.())
  now.current = () => { typedIn.delete(me); leave(typed) }
  const away = () => typedIn.get(me)?.()
  useLayoutEffect(() => {
    const field = box.current!
    field.focus()
    field.setSelectionRange?.(field.value.length, field.value.length)
    typedIn.set(me, () => now.current())
    return away
  }, [])   // eslint-disable-line react-hooks/exhaustive-deps
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing || !['Enter', 'Tab', 'Escape'].includes(e.key)) return
    e.preventDefault()
    const keep = typedIn.get(me)!, on = e.shiftKey ? -1 : 1
    typedIn.delete(me)
    if (e.key === 'Escape') return drop()
    if (!take(typed, e.key === 'Enter' ? on : 0, e.key === 'Tab' ? on : 0)) typedIn.set(me, keep)
  }
  // with another window in front the field stays
  const onBlur = (e: FocusEvent<HTMLInputElement>) => { if (e.relatedTarget || document.activeElement !== e.currentTarget) away() }
  return <><input ref={box} className="cell-field" aria-label={label} aria-invalid={!!refused || undefined} aria-describedby={refused} autoComplete="off" spellCheck={false}
                value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={onKeyDown} onBlur={onBlur} list={offered && list} />{offered && <datalist id={list}>{offered.map(o => <option key={o} value={o} />)}</datalist>}</>
}

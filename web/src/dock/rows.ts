import { type KeyboardEvent, type MouseEvent, useState } from 'react'

/** Takes the wire of a row into what is selected, or out of it, if it was clicked with Ctrl or Shift; false if not. `rows`: the wires of the table. */
export type PickWire = (e: MouseEvent | KeyboardEvent, id: string, rows: string[]) => boolean

/** Makes the rows of a table, or of a list, the way to what they are about, by a click and by the keyboard: `<tr {...row(i, go)}>`.
 *  Tab comes to one row of the table; the arrow keys, Home and End go on from there, and Enter does what a click
 *  does. Space stays the hand, for who clicked a row and goes on to move the canvas. What a row holds itself, a field
 *  or a button, keeps its own keys. A table whose rows can be selected is a `grid`: only there does a screen reader
 *  say which are (`aria-selected`). The lines of the System view are gone through in the same way. */
export function useRows(count: number) {
  const [at, setAt] = useState(0), first = Math.max(0, Math.min(at, count - 1))
  return (i: number, go: (e: MouseEvent | KeyboardEvent) => void) => ({
    tabIndex: i === first ? 0 : -1,
    onFocus: () => setAt(i),
    onClick: go,
    onMouseDown: (e: MouseEvent<HTMLElement | SVGElement>) => { if (e.shiftKey) { e.preventDefault(); e.currentTarget.focus() } },      // else the browser marks the text between
    onKeyDown: (e: KeyboardEvent<HTMLElement | SVGElement>) => {
      if (e.target !== e.currentTarget || e.altKey) return
      if (e.key === 'Enter') { e.preventDefault(); return go(e) }      // with Ctrl or Shift too: go reads them
      if (e.ctrlKey || e.metaKey) return
      if (e.key.startsWith('Arrow')) e.preventDefault()       // else the canvas moves what is selected
      const to = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: count - 1 } as Record<string, number | undefined>)[e.key]
      if (to === undefined) return
      e.preventDefault()
      const rows = [...e.currentTarget.parentElement!.childNodes].filter((n): n is HTMLElement | SVGElement => n instanceof Element && n.hasAttribute('tabindex'))       // the lines of the System view are no HTMLElement
      rows[Math.max(0, Math.min(count - 1, to))]?.focus()
    },
  })
}

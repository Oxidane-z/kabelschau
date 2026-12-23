import { type KeyboardEvent, type MouseEvent, useState } from 'react'

/** Makes the rows of a table, or of a list, the way to what they are about, by a click and by the keyboard: `<tr {...row(i, go)}>`.
 *  Tab comes to one row of the table; the arrow keys, Home and End go on from there, and Enter does what a click
 *  does. Space stays the hand, for who clicked a row and goes on to move the canvas. What a row holds itself, a field
 *  or a button, keeps its own keys. */
export function useRows(count: number) {
  const [at, setAt] = useState(0), first = Math.max(0, Math.min(at, count - 1))
  return (i: number, go: (e: MouseEvent | KeyboardEvent) => void) => ({
    tabIndex: i === first ? 0 : -1,
    onFocus: () => setAt(i),
    onClick: go,
    onKeyDown: (e: KeyboardEvent<HTMLElement>) => {
      if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Enter') { e.preventDefault(); return go(e) }
      if (e.key.startsWith('Arrow')) e.preventDefault()       // else the canvas moves what is selected
      const to = ({ ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: count - 1 } as Record<string, number | undefined>)[e.key]
      if (to === undefined) return
      e.preventDefault()
      const rows = [...e.currentTarget.parentElement!.childNodes].filter((n): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute('tabindex'))
      rows[Math.max(0, Math.min(count - 1, to))]?.focus()
    },
  })
}

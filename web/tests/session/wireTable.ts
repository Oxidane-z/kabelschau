// The table of wires as a person uses it: by its cells, the keys and what is copied and pasted.
import { type FakeElement, fire } from '../dom'
import { hands } from './hands'
import type { Page } from './page'

export function wireTable(p: Page) {
  const h = hands(p), all = (sel: string) => p.root.querySelectorAll(sel) as FakeElement[]
  const text = (e: FakeElement) => e.textContent.trim()
  const heads = () => all('.wire-table th').map(text), rows = () => all('.wire-table tr[data-wire-row]')
  /** A cell by its wire ('' for the last row) and the name of its column. */
  const cell = (wire: string, column: string): FakeElement => rows().find(r => r.getAttribute('data-wire-row') === wire)!.childNodes[heads().indexOf(column)]
  /** A click, as the browser makes one of it. */
  const click = (to: FakeElement, more: Record<string, unknown> = {}) => {
    p.act(() => { fire(to, 'pointerdown', more) })
    let down: { defaultPrevented: boolean } | undefined
    p.act(() => { down = fire(to, 'mousedown', more) })
    if (!down!.defaultPrevented) p.act(() => to.focus())
    p.act(() => { fire(to, 'click', more) })
  }
  /** Which cell has the keyboard, or the field in it: `W1 Signal`, `W1 Signal …` while it is typed in, `new From`. */
  const at = (): string => {
    const on = h.holder(), td = on.closest('.wire-table td')
    return td ? `${td.parentElement.getAttribute('data-wire-row') || 'new'} ${heads()[Number(td.getAttribute('data-c'))]}${on === td ? '' : ' …'}` : on.nodeName
  }
  return {
    ...h, cell, click, at, rows, heads,
    /** the keyboard to a cell */ to: (wire: string, column: string) => click(cell(wire, column)),
    says: (wire: string, column: string) => text(cell(wire, column)),
    /** Typed in a cell from its first letter on, and taken with this key. */
    enter: (value: string, key = 'Enter') => { h.press(value[0]); h.write(value); h.press(key) },
    marked: () => all('.wire-table td[aria-selected="true"]').map(text),
    copy: (): string => { let said = ''; p.act(() => { fire(h.holder(), 'copy', { clipboardData: { setData: (_: string, t: string) => { said = t } } }) }); return said },
    paste: (value: string) => p.act(() => { fire(h.holder(), 'paste', { clipboardData: { getData: () => value } }) }),
    /** what was refused, line by line */
    refused: (): string[] => {
      const box = p.root.querySelector('.wire-refused')
      return box ? [box.querySelector('p').textContent, ...box.querySelectorAll('li').map((l: FakeElement) => l.textContent)] : []
    },
  }
}

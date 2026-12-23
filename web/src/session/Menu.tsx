import { type KeyboardEvent, useLayoutEffect, useRef, useState } from 'react'
import { Icon } from '../Icons'
import { give, toCanvas } from './focus'

export type MenuItem = { label: string; /** the key that does the same, from keys.ts */ keys?: string; danger?: boolean; run: () => void } | null

/** The lines of a menu; null is a line across. `done` closes it. The keyboard comes to the first of them (to the last
 *  with `last`), the arrows go round, and it is back where it was before anything is done: a dialog that a line opens
 *  can then give it back there, with the menu gone. Closed by something else, the canvas has it (useKeys.ts). */
export function Items({ items, done, last }: { items: MenuItem[]; done: () => void; last?: boolean }) {
  const first = useRef<HTMLButtonElement>(null), [from] = useState(() => document.activeElement)
  const lines = () => [...first.current?.parentElement?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []]
  const back = () => { if (from === document.body || !give(from)) toCanvas() }
  useLayoutEffect(() => { give(lines().at(last ? -1 : 0)) }, [])
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Tab') { back(); return done() }           // on from where it was
    const all = lines(), i = all.indexOf(e.currentTarget as HTMLElement), n = all.length
    const to = { ArrowDown: (i + 1) % n, ArrowUp: (i + n - 1) % n, Home: 0, End: n - 1, ArrowLeft: i, ArrowRight: i }[e.key]
    if (to === undefined) return
    e.preventDefault(); e.stopPropagation()                  // or it would move what is selected on the canvas
    give(all[to])
  }
  return items.map((it, i) => it
    ? <button key={i} ref={i === items.findIndex(x => x) ? first : undefined} role="menuitem" tabIndex={-1} className={it.danger ? 'danger' : ''} onKeyDown={key}
              onClick={() => { back(); done(); it.run() }}>
        <span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}</button>
    : <hr key={i} />)
}

/** A button that opens a small menu under itself. */
export function Menu({ label, icon, items, title }: { label: string; icon: string; items: MenuItem[]; title: string }) {
  const [open, setOpen] = useState<'first' | 'last' | false>(false)
  return (
    <div className="menu" onKeyDown={e => {
      if (e.key !== 'Escape') return
      e.stopPropagation(); setOpen(false)
      e.currentTarget.querySelector('button')?.focus()
    }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button className={icon === 'export' ? 'primary' : 'ghost'} aria-haspopup="menu" aria-expanded={!!open} title={title} onClick={e => {
        e.currentTarget.focus()                              // Safari gives a button that is clicked no keyboard to give back
        setOpen(open ? false : 'first')
      }} onKeyDown={e => {
        if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
        e.preventDefault(); e.stopPropagation()
        setOpen(e.key === 'ArrowUp' ? 'last' : 'first')
      }}>
        <Icon name={icon} /> {label} <Icon name="chevron" size={14} />
      </button>
      {open && <div className="popup" role="menu" aria-label={label}><Items items={items} done={() => setOpen(false)} last={open === 'last'} /></div>}
    </div>
  )
}

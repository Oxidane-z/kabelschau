import { useState } from 'react'
import { Icon } from '../Icons'

export type MenuItem = { label: string; /** the key that does the same, from keys.ts */ keys?: string; danger?: boolean; run: () => void } | null

/** The lines of a menu; null is a line across. `done` closes it. */
export const Items = ({ items, done }: { items: MenuItem[]; done: () => void }) => items.map((it, i) => it
  ? <button key={i} role="menuitem" className={it.danger ? 'danger' : ''} onClick={() => { done(); it.run() }}>
      <span>{it.label}</span>{it.keys && <kbd>{it.keys}</kbd>}</button>
  : <hr key={i} />)

/** A button that opens a small menu under itself. */
export function Menu({ label, icon, items, title }: { label: string; icon: string; items: MenuItem[]; title: string }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="menu" onKeyDown={e => {
      if (e.key !== 'Escape') return
      e.stopPropagation(); setOpen(false)
      e.currentTarget.querySelector('button')?.focus()
    }} onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false) }}>
      <button className={icon === 'export' ? 'primary' : 'ghost'} aria-haspopup="menu" aria-expanded={open} title={title} onClick={() => setOpen(!open)}>
        <Icon name={icon} /> {label} <Icon name="chevron" size={14} />
      </button>
      {open && <div className="popup" role="menu"><Items items={items} done={() => setOpen(false)} /></div>}
    </div>
  )
}

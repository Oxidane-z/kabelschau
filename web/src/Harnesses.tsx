// The list of harnesses kept in the editor: pick the one to work on, add, rename, copy, remove.
import { useState } from 'react'
import { useTyped } from './Field'
import { Icon } from './Icons'
import type { HarnessInfo } from './store'

interface Props {
  items: HarnessInfo[]
  current: string
  onSelect: (id: string) => void
  onNew: () => void
  onOpen: () => void
  action: string
  onAction: () => void
  onRename: (id: string, name: string) => void
  onDuplicate: (id: string) => void
  onRemove: (id: string) => void
  onMove: (id: string, to: string) => void
  onClose: () => void
}

const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`

export function Harnesses({ items, current, onSelect, onNew, onOpen, onRename, onDuplicate, onRemove, onMove, onClose, action, onAction }: Props) {
  const [editing, setEditing] = useState<string | null>(null)
  const [dragged, setDragged] = useState<string | null>(null)
  return (
    <aside className="parts fd fd-side harnesses" aria-label="Harnesses">
      <header className="fd-top">
        <h3>Harnesses</h3>
        <button className="ghost" onClick={onOpen} title="Open YAML files as harnesses">Open…</button>
        <button className="ghost icon-only" onClick={onNew} title="New harness" aria-label="New harness"><Icon name="plus" size={16} /></button>
        <button className="ghost icon-only" onClick={onClose} title="Hide harnesses (L)" aria-label="Hide harnesses"><Icon name="close" size={16} /></button>
      </header>
      {action && <button className="network-action" onClick={onAction}>{action}</button>}
      <ul className="hl" role="listbox" aria-label="Harnesses">
        {items.map(h => (
          <li key={h.id} role="option" aria-selected={h.id === current}
              className={`hl-row${h.id === current ? ' on' : ''}${dragged === h.id ? ' dragged' : ''}`}
              draggable={editing !== h.id}
              onDragStart={e => { setDragged(h.id); e.dataTransfer.effectAllowed = 'move' }}
              onDragOver={e => { if (dragged && dragged !== h.id) { e.preventDefault(); onMove(dragged, h.id) } }}
              onDragEnd={() => setDragged(null)}>
            {editing === h.id ? (
              <NameField name={h.name} onRename={name => onRename(h.id, name)} done={() => setEditing(null)} />
            ) : (
              <button className="hl-pick" onClick={() => onSelect(h.id)} onDoubleClick={() => setEditing(h.id)}
                      onKeyDown={e => { if (e.key === 'F2') setEditing(h.id) }}
                      title={h.id === current ? 'Open now. Double-click to rename' : 'Open this harness. Double-click to rename'}>
                <span className="hl-title">{h.name || 'Untitled harness'}</span>
                <span className="hl-meta">{h.unsaved && <b className="hl-bad">Not saved · </b>}{h.revision && `Rev. ${h.revision} · `}{h.connectors || h.wires ? `${count(h.connectors, 'connector')} · ${count(h.wires, 'wire')}` : 'Empty'}</span>
              </button>
            )}
            <span className="hl-acts">
              <button className="ghost icon-only" onClick={() => setEditing(h.id)} title="Rename (F2)" aria-label={`Rename ${h.name}`}><Icon name="pencil" size={15} /></button>
              <button className="ghost icon-only" onClick={() => onDuplicate(h.id)} title="Duplicate" aria-label={`Duplicate ${h.name}`}><Icon name="copy" size={15} /></button>
              <button className="ghost icon-only danger" onClick={() => onRemove(h.id)} title="Delete this harness" aria-label={`Delete ${h.name}`}><Icon name="trash" size={15} /></button>
            </span>
          </li>
        ))}
      </ul>
      <p className="hl-note">Each harness is a design of its own, saved in this browser. Save as YAML to keep a file.</p>
    </aside>
  )
}

function NameField({ name, onRename, done }: { name: string; onRename: (name: string) => void; done: () => void }) {
  const typed = useTyped(name, text => { if (text) onRename(text) })
  return <input {...typed} className="hl-name" autoFocus aria-label="Harness name" onFocus={e => e.target.select()}
                onBlur={() => { typed.onBlur(); done() }} onKeyDown={e => { typed.onKeyDown(e); e.stopPropagation() }} />
}

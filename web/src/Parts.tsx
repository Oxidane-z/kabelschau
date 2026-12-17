import { useMemo, useState } from 'react'
import { Icon } from './Icons'
import { BUILTIN, isoFor, partOf } from './shelf'
import type { Doc, Style } from './doc'

/** What is being dragged out of the parts panel (or asked for with a double click). */
export type Part =
  | { kind: 'node' }
  | { kind: 'plain'; pins: number }
  | { kind: 'design' | 'mine' | 'builtin'; id: string }

export const PART_MIME = 'application/x-kabelschau-part'

interface Props {
  doc: Doc
  mine: Style[]
  /** Put the part at the nearest free spot (the keyboard and double-click way in). */
  onAdd: (p: Part) => void
  onManage: () => void
  onClose: () => void
}

/** The parts you build a harness from, to drag onto the canvas: a branch node, a plain connector,
 *  and every connector model in the design, in your library and built in. */
export function Parts({ doc, mine, onAdd, onManage, onClose }: Props) {
  const [q, setQ] = useState('')
  const [pins, setPins] = useState(4)
  const match = (s: { model?: string; id: string; maker?: unknown; part?: unknown; family?: unknown }) => {
    const words = q.toLowerCase().split(/\s+/).filter(Boolean)
    const text = `${s.model ?? ''} ${s.id} ${s.maker ?? ''} ${s.part ?? ''} ${s.family ?? ''}`.toLowerCase()
    return words.every(w => text.includes(w))
  }
  const inDesign = new Set(doc.styles.map(s => s.id))
  const families = useMemo(() => {
    const groups = new Map<string, typeof BUILTIN>()
    for (const b of BUILTIN) {
      if (inDesign.has(b.id) || !match(b)) continue
      const f = String(b.family ?? 'Other')
      groups.set(f, [...(groups.get(f) ?? []), b])
    }
    return [...groups].sort((a, b) => a[0].localeCompare(b[0]))
  }, [q, doc.styles])

  const item = (part: Part, key: string, title: string, sub: string, img: string | undefined, glyph?: string) => (
    <li key={key} draggable tabIndex={0} title="Drag onto the canvas, or double-click to add"
        onDragStart={e => { e.dataTransfer.setData(PART_MIME, JSON.stringify(part)); e.dataTransfer.effectAllowed = 'copy' }}
        onDoubleClick={() => onAdd(part)} onKeyDown={e => { if (e.key === 'Enter') onAdd(part) }}>
      {img ? <img src={img} alt="" loading="lazy" draggable={false} /> : <span className="glyph"><Icon name={glyph ?? 'plug'} size={22} /></span>}
      <span>{title}<small>{sub}</small></span>
    </li>
  )
  const styleItem = (kind: 'design' | 'mine', s: Style) =>
    item({ kind, id: s.id }, `${kind}:${s.id}`, s.model || s.id, partOf(s) || `${s.pincount ?? '?'} pins`, isoFor(s) ?? s.image)

  const design = doc.styles.filter(match), own = mine.filter(s => !inDesign.has(s.id) && match(s))
  return (
    <aside className="parts" aria-label="Parts">
      <header>
        <h3>Parts</h3>
        <button className="ghost" onClick={onManage} title="Edit connector models: pictures, pin positions, part numbers">Manage…</button>
        <button className="ghost icon-only" onClick={onClose} title="Hide parts (C)" aria-label="Hide parts"><Icon name="close" size={16} /></button>
      </header>
      <label className="search"><Icon name="search" size={15} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search model or part number" aria-label="Search parts" /></label>
      <div className="parts-list">
        {!q && (
          <ul>
            {item({ kind: 'node' }, 'node', 'Branch node', 'where the harness forks', undefined, 'node')}
            <li draggable tabIndex={0} title="Drag onto the canvas, or double-click to add"
                onDragStart={e => { e.dataTransfer.setData(PART_MIME, JSON.stringify({ kind: 'plain', pins })); e.dataTransfer.effectAllowed = 'copy' }}
                onDoubleClick={() => onAdd({ kind: 'plain', pins })} onKeyDown={e => { if (e.key === 'Enter') onAdd({ kind: 'plain', pins }) }}>
              <span className="glyph"><Icon name="plug" size={22} /></span>
              <span>Plain connector<small>no picture</small></span>
              <label className="stepper" onDoubleClick={e => e.stopPropagation()} title="Pins">
                <input type="number" min={1} max={200} value={pins} aria-label="Pins"
                       onChange={e => setPins(Math.max(1, Math.min(200, Math.floor(Number(e.target.value)) || 1)))} /> pins
              </label>
            </li>
          </ul>
        )}
        {design.length > 0 && <><h5>In this design</h5><ul>{design.map(s => styleItem('design', s))}</ul></>}
        {own.length > 0 && <><h5>My library</h5><ul>{own.map(s => styleItem('mine', s))}</ul></>}
        {families.map(([family, list]) => (
          <div key={family}>
            <h5>{family}</h5>
            <ul>{list.map(b => item({ kind: 'builtin', id: b.id }, `b:${b.id}`, b.model, `${partOf(b) || `${b.pincount} pins`}${b.prebuilt ? ' · pre-built' : ''}`, b.iso ?? b.url))}</ul>
          </div>
        ))}
        {q && !design.length && !own.length && !families.length && <p className="muted pad">Nothing matches “{q}”.</p>}
      </div>
    </aside>
  )
}

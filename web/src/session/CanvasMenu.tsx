import type { Target } from '../canvas/types'
import type { Align } from '../model/edit'
import type { Doc, Sel } from '../model/types'
import { keyFor } from './keys'
import { Items, type MenuItem } from './Menu'

/** What is at a place on the canvas a menu was asked for, as it is selected. */
const selOf = ({ kind, id }: NonNullable<Target>, doc: Doc): NonNullable<Sel> =>
  kind === 'node' || kind === 'handle' ? { kind: doc.connectors.some(c => c.id === id) ? 'connector' : 'node', id } : { kind: kind === 'seg' ? 'segment' : kind, id }

/** What the menu does: App.tsx has it, as it has what the keys do. */
export interface Does {
  rotate: (id: string, back?: boolean) => void; splice: (at: string) => void; duplicate: (ids: string[]) => void; align: (how: Align) => void
  /** the items at once, or whatever this is */ remove: (what: string[] | NonNullable<Sel>) => void
  /** select it, with the cursor in the field most likely wanted */ edit: (s: NonNullable<Sel>) => void
  label: (...targets: string[]) => void
  paste: () => void; selectAll: () => void; fit: () => void; fitGroup: (s: NonNullable<Sel>) => void; fullSize: () => void
}

/** The menu for what is under the pointer, or for the empty canvas, and what it is about, to be selected: nothing
 *  for several that are selected already. */
export function menuFor(at: Target, doc: Doc, group: string[], does: Does): { items: MenuItem[]; select?: NonNullable<Sel> } {
  const Del = keyFor('items.delete')
  if (!at) return { items: [
    { label: 'Paste', keys: keyFor('items.paste'), run: does.paste }, { label: 'Select all', keys: keyFor('view.select'), run: does.selectAll }, null,
    { label: 'Show everything', keys: keyFor('view.fit'), run: does.fit }, { label: 'Zoom to 100 %', keys: keyFor('view.zoom', { to: 1 }), run: does.fullSize }] }
  const s = selOf(at, doc), { kind, id } = s
  const items: MenuItem[] = [{ label: 'Fit connected group', keys: keyFor('view.fit', { group: true }), run: () => does.fitGroup(s) }]
  if (kind === 'connector' || kind === 'node') {
    const ids = group.includes(id) && group.length > 1 ? group : [id], several = ids.length > 1 ? ` ${ids.length} items` : ''
    if (!several && kind === 'connector') items.push(
      { label: 'Rotate clockwise', keys: keyFor('connector.rotate', { back: false }), run: () => does.rotate(id) },
      { label: 'Rotate anticlockwise', keys: keyFor('connector.rotate', { back: true }), run: () => does.rotate(id, true) })
    if (!several) items.push({ label: 'Add splice here', run: () => does.splice(id) })
    items.push({ label: `Duplicate${several}`, keys: keyFor('items.duplicate'), run: () => does.duplicate(ids) })
    if (several) items.push(null, { label: 'Align left', run: () => does.align('left') }, { label: 'Align top', run: () => does.align('top') },
      { label: 'Space evenly across', run: () => does.align('across') }, { label: 'Space evenly down', run: () => does.align('down') })
    items.push(null, { label: `Delete${several}`, keys: Del, danger: true, run: () => does.remove(ids) })
    return { items, ...(!several && { select: s }) }
  }
  if (kind === 'segment') items.push({ label: 'Set length…', run: () => does.edit(s) }, { label: 'Add a label', run: () => does.label(id) })
  if (kind === 'pin') items.push({ label: 'Name the signal…', run: () => does.edit(s) })
  if (kind === 'wire') items.push({ label: 'Label both ends', run: () => does.label(`${id}.from`, `${id}.to`) })
  items.push({ label: kind === 'pin' ? 'Remove wires from pin' : kind === 'loose' ? 'Delete with its wire' : 'Delete', keys: Del, danger: true, run: () => does.remove(s) })
  return { items, select: s }
}

/** A menu open on the canvas, at a point of the page. */
export interface Open { x: number; y: number; items: MenuItem[] }
export const CanvasMenu = ({ menu: { x, y, items }, close }: { menu: Open; close: () => void }) =>
  <div className="popup context" role="menu" onPointerDown={e => e.stopPropagation()}
       style={{ left: Math.min(x, window.innerWidth - 240), top: Math.min(y, window.innerHeight - items.length * 30 - 16) }}>
    <Items items={items} done={close} />
  </div>

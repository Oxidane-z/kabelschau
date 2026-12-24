import type { Target } from '../canvas/types'
import { count } from '../commands/done'
import { type Where, pick } from '../commands/wires'
import type { Align } from '../model/edit'
import type { Report } from '../model/report'
import { groupOfAll, twistName, twistOf } from '../model/twist'
import type { Doc, Sel } from '../model/types'
import { keyFor } from './keys'
import { Items, type MenuItem } from './Menu'
import { type Together, countOf } from './selection'

/** What is at a place on the canvas a menu was asked for, as it is selected. */
const selOf = ({ kind, id }: NonNullable<Target>, doc: Doc): NonNullable<Sel> =>
  kind === 'node' || kind === 'handle' ? { kind: doc.connectors.some(c => c.id === id) ? 'connector' : 'node', id } : { kind: kind === 'seg' ? 'segment' : kind, id }

/** What the menu does: App.tsx has it, as it has what the keys do. */
export interface Does {
  rotate: (id: string, back?: boolean) => void; /** give it another model */ replace: (id: string) => void; splice: (at: string) => void; duplicate: (ids: string[]) => void; align: (ids: string[], how: Align) => void
  /** all that is selected, or only this */ remove: (what?: NonNullable<Sel>) => void
  /** select these together */ wires: (ids: string[]) => void
  /** select it, with the cursor in the field most likely wanted */ edit: (s: NonNullable<Sel>) => void
  /** twist these wires together, */ twist: (wires: string[]) => void; /** or take them out of what they are twisted in */ untwist: (wires: string[]) => void
  /** type the length of this run, where it stands */ length: (segment: string) => void
  /** a label on this run */ label: (segment: string) => void; /** and on both ends of this wire */ labelEnds: (wire: string) => void
  paste: () => void; selectAll: () => void; fit: () => void; fitGroup: (s: NonNullable<Sel>) => void; fullSize: () => void
}

/** Wires that belong together, and by what. */
interface Group { of: string; ids: string[] }
/** Which of a net's lists a thing is in. */
const IN = { wire: 'wires', pin: 'pins', splice: 'splices', loose: 'loose' } as const
/** The wires that belong to a thing: of a wire those of its cable, of its twist and of its net, of a pin, splice or loose end its
 *  net, of connectors those on them, of a run those through it, once the engine has said which. */
function wiresOf(s: NonNullable<Sel>, ids: string[], doc: Doc, report: Report | null): Group[] {
  const by = (where: Where) => { const r = pick(doc, where, report?.segment_load); return r.ok ? r.wires.map(w => w.id) : [] }
  if (s.kind === 'connector' || s.kind === 'node') {
    const on = new Set(ids.flatMap(connector => by({ connector })))
    return [{ of: ids.length > 1 ? 'of these' : `of ${s.id}`, ids: [...on] }]
  }
  if (s.kind === 'segment') return [{ of: `through ${s.id}`, ids: by({ segment: s.id }) }]
  const list = IN[s.kind], net = report?.nets.find(n => n[list].includes(s.id)), cable = s.kind === 'wire' && doc.wires.find(w => w.id === s.id)?.cable, twist = s.kind === 'wire' && twistOf(doc, s.id)
  return [...(cable ? [{ of: `of cable ${cable}`, ids: by({ cable }) }] : []), ...(twist ? [{ of: `of twist ${twist.said.id}`, ids: twist.wires.map(w => w.id) }] : []),
    ...(net ? [{ of: net.signals.length ? `of net ${net.name}` : 'of its net', ids: net.wires }] : [])]
}
/** One wire is selected by a click on it. */
const select = (groups: Group[], does: Does): MenuItem[] => groups.filter(g => g.ids.length > 1)
  .map(({ of, ids }) => ({ label: `Select the ${ids.length} wires ${of}`, run: () => does.wires(ids) }))

/** What can be done with several wires, or with one that is twisted already. One that is twisted with others is undone with them. */
function twisting(ids: string[], doc: Doc, does: Does): MenuItem[] {
  const wires = doc.wires.filter(w => ids.includes(w.id)), group = groupOfAll(doc, wires), one = wires.length === 1 && group
  return [...(wires.length > 1 && group?.wires.length !== wires.length ? [{ label: 'Twist together', run: () => does.twist(ids) }] : []),
    ...(one || group && group.wires.length === wires.length ? [{ label: `Untwist ${group!.said.id}`, run: () => does.untwist(group!.wires.map(w => w.id)) }]
      : wires.some(twistName) ? [{ label: 'Untwist', run: () => does.untwist(ids) }] : [])]
}

/** The menu for what is under the pointer, or for the empty canvas, and what it is about, to be selected: nothing
 *  for one of several things that are selected already. Then what it does it does to all of those it can be done to. */
export function menuFor(at: Target, doc: Doc, report: Report | null, held: Together, does: Does): { items: MenuItem[]; select?: NonNullable<Sel> } {
  const Del = keyFor('items.delete')
  if (!at) return { items: [
    { label: 'Paste', keys: keyFor('items.paste'), run: does.paste }, { label: 'Select all', keys: keyFor('view.select'), run: does.selectAll }, null,
    { label: 'Show everything', keys: keyFor('view.fit'), run: does.fit }, { label: 'Zoom to 100 %', keys: keyFor('view.zoom', { to: 1 }), run: does.fullSize }] }
  const s = selOf(at, doc), { kind, id } = s
  const items: MenuItem[] = [{ label: 'Fit connected group', keys: keyFor('view.fit', { group: true }), run: () => does.fitGroup(s) }]
  const among = countOf(held) > 1 && (kind === 'wire' ? held.wires : kind === 'connector' || kind === 'node' ? held.ids : []).includes(id)
  const all = held.ids.length ? count(countOf(held), 'item') : count(held.wires.length, 'wire')
  if (kind === 'connector' || kind === 'node') {
    const ids = among ? held.ids : [id], several = ids.length > 1 ? ` ${ids.length} items` : ''
    if (!among && kind === 'connector') items.push(
      { label: 'Rotate clockwise', keys: keyFor('connector.rotate', { back: false }), run: () => does.rotate(id) },
      { label: 'Rotate anticlockwise', keys: keyFor('connector.rotate', { back: true }), run: () => does.rotate(id, true) },
      { label: 'Replace with another model…', run: () => does.replace(id) })
    if (!among) items.push({ label: 'Add splice here', run: () => does.splice(id) })
    items.push({ label: `Duplicate${several}`, keys: keyFor('items.duplicate'), run: () => does.duplicate(ids) })
    items.push(...select(wiresOf(s, ids, doc, report), does))
    if (several) items.push(null, { label: 'Align left', run: () => does.align(ids, 'left') }, { label: 'Align top', run: () => does.align(ids, 'top') })
    if (ids.length > 2) items.push({ label: 'Space evenly across', run: () => does.align(ids, 'across') }, { label: 'Space evenly down', run: () => does.align(ids, 'down') })
    items.push(null, { label: among ? `Delete ${all}` : 'Delete', keys: Del, danger: true, run: () => does.remove(among ? undefined : s) })
    return { items, ...(!among && { select: s }) }
  }
  if (among) return { items: [...items, ...twisting(held.wires, doc, does), ...select(wiresOf(s, [id], doc, report), does), null, { label: `Delete ${all}`, keys: Del, danger: true, run: () => does.remove() }] }
  if (kind === 'segment') items.push({ label: 'Set length…', run: () => does.length(id) }, { label: 'Add a label', run: () => does.label(id) })
  if (kind === 'pin') items.push({ label: 'Name the signal…', run: () => does.edit(s) })
  if (kind === 'wire') items.push({ label: 'Label both ends', run: () => does.labelEnds(id) }, ...twisting([id], doc, does))
  items.push(...select(wiresOf(s, [id], doc, report), does))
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

import { type DragEvent, useMemo, useState } from 'react'
import { Icon } from './Icons'
import { BUILTIN, isoFor } from './shelf'
import type { Doc, Style } from './doc'
import {
  EMPTY_QUERY, FamilyBrowser, FinderBar, FinderEmpty, type FinderItem, type FinderQuery, FinderRow, FinderSection, Stepper,
  differs, finderKeys, isActive, matches, modelItem,
} from './Finder'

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

const BUILTIN_BY_ID = new Map(BUILTIN.map(b => [b.id, b]))
const HINT = 'Drag onto the canvas, or double-click to add'
const NODE: FinderItem = { key: 'node', id: 'node', title: 'Branch node' }
const PLAIN: FinderItem = { key: 'plain', id: 'plain', title: 'Plain connector' }

/** The parts you build a harness from, to drag onto the canvas: a branch node, a plain connector,
 *  and every connector model in the design, in your library and built in. The built-in ones are
 *  filed by family, closed until asked for or until a search finds something in them. */
export function Parts({ doc, mine, onAdd, onManage, onClose }: Props) {
  const [query, setQuery] = useState<FinderQuery>(EMPTY_QUERY)
  const [pins, setPins] = useState(4)

  // every model as a row, and the part each row stands for
  const shelves = useMemo(() => {
    const inDesign = new Map(doc.styles.map(s => [s.id, s]))
    const parts = new Map<string, Part>()
    const row = (it: FinderItem, p: Part) => { parts.set(it.key, p); return it }
    const design = doc.styles.map(s => {
      const b = BUILTIN_BY_ID.get(s.id), iso = isoFor(s)
      // a model of your own, or a built-in one changed in this design, says so
      return row(modelItem('design', s, { img: iso ?? s.image, drawn: !!iso, tag: !b ? 'custom' : differs(s, b) ? 'edited' : undefined }),
        { kind: 'design', id: s.id })
    })
    const own = mine.filter(s => !inDesign.has(s.id)).map(s => {
      const iso = isoFor(s)
      return row(modelItem('mine', s, { img: iso ?? s.image, drawn: !!iso }), { kind: 'mine', id: s.id })
    })
    // A built-in model the design already has a copy of stays in its family, marked; placing it
    // uses the design's copy, so a copy that was changed is never swapped for the original.
    const builtin = BUILTIN.map(b => {
      const copy = inDesign.get(b.id)
      return row(modelItem('builtin', b, {
        img: b.iso ?? b.url, drawn: true, inDesign: !!copy,
        note: copy ? (differs(copy, b) ? 'in design, edited' : 'in design') : undefined,
      }), copy ? { kind: 'design', id: b.id } : { kind: 'builtin', id: b.id })
    })
    return { design, own, builtin, parts }
  }, [doc.styles, mine])

  const active = isActive(query)
  const design = shelves.design.filter(it => matches(it, query))
  const own = shelves.own.filter(it => matches(it, query))
  const found = useMemo(() => shelves.builtin.filter(it => matches(it, query)).length, [shelves, query])
  const count = design.length + own.length + found

  const partFor = (it: FinderItem): Part => shelves.parts.get(it.key)!
  const drag = (p: Part) => (e: DragEvent<HTMLElement>) => {
    e.dataTransfer.setData(PART_MIME, JSON.stringify(p))
    e.dataTransfer.effectAllowed = 'copy'
  }
  const modelRow = (it: FinderItem) => (
    <FinderRow key={it.key} item={it} mode="place" hint={HINT} onActivate={() => onAdd(partFor(it))} onDragStart={drag(partFor(it))} />
  )
  const plain: Part = { kind: 'plain', pins }

  return (
    <aside className="parts fd fd-side" aria-label="Parts" data-fd-scope>
      <header className="fd-top">
        <h3>Parts</h3>
        <button className="ghost" onClick={onManage} title="Edit connector models: pictures, pin positions, part numbers">Manage…</button>
        <button className="ghost icon-only" onClick={onClose} title="Hide parts (C)" aria-label="Hide parts"><Icon name="close" size={16} /></button>
      </header>
      <FinderBar query={query} onChange={setQuery} count={count} label="Search parts" />
      <div className="fd-list" onKeyDown={finderKeys}>
        {!active && (
          <section className="fd-sec" aria-label="Basic parts">
            <ul className="fd-items fd-quick">
              <FinderRow item={NODE} glyph="node" compact mode="place" hint={`Where the harness forks. ${HINT}`}
                         onActivate={() => onAdd({ kind: 'node' })} onDragStart={drag({ kind: 'node' })} />
              <FinderRow item={PLAIN} glyph="plug" compact mode="place"
                         hint={`A connector with no picture, ${pins} pin${pins === 1 ? '' : 's'}. ${HINT}`}
                         onActivate={() => onAdd(plain)} onDragStart={drag(plain)}>
                <Stepper value={pins} onChange={setPins} min={1} max={200} label="Pins of the plain connector" />
              </FinderRow>
            </ul>
          </section>
        )}
        {design.length > 0 && (
          <FinderSection title="In this design" count={design.length}>
            <ul className="fd-items">{design.map(modelRow)}</ul>
          </FinderSection>
        )}
        {own.length > 0 && (
          <FinderSection title="My library" count={own.length}>
            <ul className="fd-items">{own.map(modelRow)}</ul>
          </FinderSection>
        )}
        <FinderSection title="Catalogue" count={found} hidden={found === 0}>
          <FamilyBrowser items={shelves.builtin} query={query} mode="place" hint={HINT}
                         onActivate={it => onAdd(partFor(it))} onDragStart={(e, it) => drag(partFor(it))(e)} />
        </FinderSection>
        {active && count === 0 && <FinderEmpty query={query} onReset={() => setQuery(EMPTY_QUERY)} />}
      </div>
    </aside>
  )
}

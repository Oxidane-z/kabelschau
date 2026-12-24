import { type DragEvent, type ReactNode, useMemo, useState } from 'react'
import type { Doc, Style } from './doc'
import {
  EMPTY_QUERY, FamilyBrowser, FinderBar, FinderEmpty, type FinderItem, type FinderMode, type FinderQuery, FinderRow, FinderSection,
  differs, finderKeys, isActive, matches, modelItem,
} from './Finder'
import { BUILTIN, isoFor } from './shelf'

/** A connector model by where it is: in the design, in your library or built in. */
export interface ModelPart { kind: 'design' | 'mine' | 'builtin'; id: string }
const BUILTIN_BY_ID = new Map(BUILTIN.map(b => [b.id, b]))

/** Every connector model to choose from, with a search over all of them: those in the design, in your library and
 *  built in. The built-in ones are filed by family, closed until asked for or until a search finds something in them.
 *  `children` come first, while nothing is searched for. */
export function Models({ doc, mine, label, mode, hint, onActivate, onDragStart, children }: {
  doc: Doc; mine: Style[]; label: string; mode: FinderMode; hint: string
  onActivate: (p: ModelPart) => void; onDragStart?: (e: DragEvent<HTMLElement>, p: ModelPart) => void; children?: ReactNode
}) {
  const [query, setQuery] = useState<FinderQuery>(EMPTY_QUERY)

  // every model as a row, and the part each row stands for
  const shelves = useMemo(() => {
    const inDesign = new Map(doc.styles.map(s => [s.id, s]))
    const parts = new Map<string, ModelPart>()
    const row = (it: FinderItem, p: ModelPart) => { parts.set(it.key, p); return it }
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

  const partFor = (it: FinderItem): ModelPart => shelves.parts.get(it.key)!
  const drag = onDragStart && ((e: DragEvent<HTMLElement>, it: FinderItem) => onDragStart(e, partFor(it)))
  const modelRow = (it: FinderItem) => (
    <FinderRow key={it.key} item={it} mode={mode} hint={hint} onActivate={() => onActivate(partFor(it))} onDragStart={drag && (e => drag(e, it))} />
  )
  return <>
    <FinderBar query={query} onChange={setQuery} count={count} label={label} />
    <div className="fd-list" onKeyDown={finderKeys}>
      {!active && children}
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
        <FamilyBrowser items={shelves.builtin} query={query} mode={mode} hint={hint} onActivate={it => onActivate(partFor(it))} onDragStart={drag} />
      </FinderSection>
      {active && count === 0 && <FinderEmpty query={query} onReset={() => setQuery(EMPTY_QUERY)} />}
    </div>
  </>
}

// The connector finder: one searchable, collapsible browser of connector families, shared by the
// parts sidebar and the library dialog. The query logic at the top is pure (see tests/finder.test.ts);
// the components below it know nothing about designs or shelves, only about rows to show.
import { type DragEvent, type KeyboardEvent, type ReactNode, useId, useMemo, useState } from 'react'
import { Icon } from './Icons'
import { RF } from './model/coax'
import './finder.css'

// ---- the query, pure ---------------------------------------------------------------------------
/** One row in the finder: a connector model, wherever it comes from. */
export interface FinderItem {
  /** Unique among everything shown: `scope:id`. */
  key: string
  id: string
  title: string
  sub?: string
  img?: string
  /** The picture is a line drawing on white (a built-in), so it can be turned inside out when dark. */
  drawn?: boolean
  pins?: number
  family?: string
  /** The kind of connector its family is, such as "RF coaxial": families are listed under it. */
  category?: string
  maker?: string
  part?: string
  /** This model has a copy in the open design. */
  inDesign?: boolean
  /** A short word that sets the row apart, such as "custom" or "edited". */
  tag?: string
}

export interface FinderQuery { text: string; pins: number | null }
export const EMPTY_QUERY: FinderQuery = { text: '', pins: null }
/** The family of models that name none. */
export const OTHER = 'Other'

/** Text as it is compared: lower case, accents dropped, and nothing but letters and digits, so
 *  that "503764-0201", "503764 0201" and "5037640201" are all the same thing. */
export const fold = (s: unknown): string =>
  String(s ?? '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

/** The words of a search, folded; words that are only punctuation fall away. */
export const terms = (text: string): string[] => text.split(/\s+/).map(fold).filter(Boolean)

/** True if the query narrows anything down. */
export const isActive = (q: FinderQuery): boolean => q.pins != null || terms(q.text).length > 0

/** What was typed into the pin filter, as a pin count; null for "any". */
export function parsePins(raw: string): number | null {
  if (raw.trim() === '') return null
  const n = Math.floor(Number(raw))
  return Number.isFinite(n) && n >= 1 ? Math.min(n, 999) : null
}

/** Model, part number, maker, family and category, each folded, kept apart so no word matches across two. */
const haystack = (it: FinderItem): string =>
  [it.title, it.part, it.maker, it.family, it.category, it.id].map(fold).filter(Boolean).join(' ')

/** Every word of the search is somewhere in the item, and its pin count is exactly the one asked for. */
export function matches(it: FinderItem, q: FinderQuery): boolean {
  if (q.pins != null && it.pins !== q.pins) return false
  const words = terms(q.text)
  if (!words.length) return true
  const text = haystack(it)
  return words.every(w => text.includes(w))
}

export interface Family {
  name: string
  /** The category its models give (the first that names one), if any. */
  category?: string
  /** The items that match, in the order they were given. */
  items: FinderItem[]
  /** How many the family has in all, matching or not. */
  total: number
}

/** The kinds of connector in the order they are shown; the ones not named here stand where `null` does, by name. One
 *  that is `closed` is a single line with its count, until it is opened or a search finds something in it. */
const KINDS: { category: string | null; closed?: true }[] = [
  { category: 'Wire-to-board' },
  { category: 'D-Sub' },
  { category: null },
  { category: RF, closed: true },
]
const placeOf = (category: string | undefined): number => {
  const at = KINDS.findIndex(k => k.category === category)
  return at < 0 ? KINDS.findIndex(k => k.category === null) : at
}
/** This kind is one line until it is asked for. */
export const isClosed = (category: string | undefined): boolean => !!KINDS[placeOf(category)].closed

/** By name, numbers in order and "Other" last; with `undefined` (no name at all) after that. */
const byName = (a: string | undefined, b: string | undefined): number =>
  a === b ? 0 : a === undefined ? 1 : b === undefined ? -1 : a === OTHER ? 1 : b === OTHER ? -1
    : a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })

/** The items that match a query, by family: families by category in the order of KINDS (those of no
 *  category are the last of the ones it does not name), then by name (numbers in order, "Other" last),
 *  without those that have no match. `count` is the number of matching items. */
export function findFamilies(items: FinderItem[], q: FinderQuery): { families: Family[]; count: number } {
  const groups = new Map<string, Family>()
  let count = 0
  for (const it of items) {
    const name = it.family?.trim() || OTHER
    let f = groups.get(name)
    if (!f) groups.set(name, f = { name, items: [], total: 0 })
    f.category ??= it.category?.trim() || undefined
    f.total++
    if (matches(it, q)) { f.items.push(it); count++ }
  }
  const families = [...groups.values()].filter(f => f.items.length > 0)
    .sort((a, b) => placeOf(a.category) - placeOf(b.category) || byName(a.category, b.category) || byName(a.name, b.name))
  return { families, count }
}

/** The families in runs of one category each, in order: what goes under each category's heading.
 *  Families of no category make a run of their own, called "Other" if any other run has a name. */
export function byCategory(families: Family[]): { name?: string; families: Family[] }[] {
  const runs: { name?: string; families: Family[] }[] = []
  for (const f of families) {
    const last = runs[runs.length - 1]
    if (last && last.name === f.category) last.families.push(f)
    else runs.push({ name: f.category, families: [f] })
  }
  if (runs.some(r => r.name)) for (const r of runs) r.name ??= OTHER
  return runs
}

/** The pin counts a set of items covers: "2–15 pins", "4 pins", or nothing if none says. */
export function pinRange(items: FinderItem[]): string {
  const ns = items.map(i => i.pins).filter((n): n is number => typeof n === 'number' && Number.isFinite(n))
  if (!ns.length) return ''
  const lo = Math.min(...ns), hi = Math.max(...ns)
  return lo === hi ? `${lo} pin${lo === 1 ? '' : 's'}` : `${lo}–${hi} pins`
}

/** A family in a few words: who makes it and the pin counts it comes in. */
export function familyMeta(items: FinderItem[]): string {
  const makers = [...new Set(items.map(i => i.maker).filter(Boolean))]
  const who = makers.length > 2 ? `${makers.length} makers` : makers.join(', ')
  return [who, pinRange(items)].filter(Boolean).join(' · ')
}

/** As much of a connector model as the finder needs to know. */
export interface ModelLike {
  id: string; model?: string; pincount?: number; maker?: string; part?: string; family?: unknown; category?: unknown
  prebuilt?: boolean; exit?: string; pin_at?: Record<string, [number, number]>; pins?: string[]
}

/** True if a design's copy of a model is no longer the model it was copied from. */
export function differs(a: ModelLike, b: ModelLike): boolean {
  return (a.model ?? a.id) !== (b.model ?? b.id) || Number(a.pincount ?? 1) !== Number(b.pincount ?? 1)
    || (a.maker ?? '') !== (b.maker ?? '') || (a.part ?? '') !== (b.part ?? '') || (a.exit ?? '') !== (b.exit ?? '')
    || JSON.stringify(a.pin_at ?? {}) !== JSON.stringify(b.pin_at ?? {}) || JSON.stringify(a.pins ?? []) !== JSON.stringify(b.pins ?? [])
}

/** A model as a finder row. `scope` says which shelf it is on, and keeps keys apart. */
export function modelItem(scope: string, s: ModelLike,
  o: { img?: string; drawn?: boolean; inDesign?: boolean; tag?: string; note?: string } = {}): FinderItem {
  const order = [s.maker, s.part].filter(Boolean).join(' ')
  const pins = s.pincount == null ? undefined : Number(s.pincount)
  return {
    key: `${scope}:${s.id}`, id: s.id, title: s.model || s.id,
    sub: [order, s.prebuilt ? 'pre-built' : '', o.note].filter(Boolean).join(' · '),
    img: o.img, drawn: o.drawn, pins: Number.isFinite(pins) ? pins : undefined,
    family: typeof s.family === 'string' && s.family.trim() ? s.family : undefined,
    category: typeof s.category === 'string' && s.category.trim() ? s.category : undefined,
    maker: s.maker || undefined, part: s.part || undefined, inDesign: o.inDesign, tag: o.tag,
  }
}

// ---- keyboard -----------------------------------------------------------------------------------
const scopeOf = (el: Element) => el.closest('[data-fd-scope]')

/** Arrow keys for a list of finder rows (put it on the element that scrolls): up and down walk the
 *  rows, Home and End jump, right opens a family or a closed kind, and left closes it or goes back to its heading. One
 *  that leads nowhere is the list's all the same: it would move what is selected on the canvas. */
export function finderKeys(e: KeyboardEvent<HTMLElement>) {
  const at = e.target as HTMLElement
  if (!at.matches?.('[data-fd-row]') || e.altKey || e.ctrlKey || e.metaKey) return
  const rows = [...e.currentTarget.querySelectorAll<HTMLElement>('[data-fd-row]')]
  const i = rows.indexOf(at)
  const go = (el: HTMLElement | null | undefined) => el?.focus()
  if (/^(Arrow(Down|Up|Left|Right)|Home|End)$/.test(e.key)) e.preventDefault(); else return
  const head = at.hasAttribute('data-fd-head'), open = at.getAttribute('aria-expanded') === 'true'
  switch (e.key) {
    case 'ArrowDown': return go(rows[i + 1])
    case 'ArrowUp': return go(i > 0 ? rows[i - 1] : scopeOf(at)?.querySelector<HTMLElement>('.search input'))
    case 'Home': return go(rows[0])
    case 'End': return go(rows[rows.length - 1])
    case 'ArrowRight':
      if (head && !open) at.click()
      return
    case 'ArrowLeft':
      if (head && open) return at.click()
      return go(head ? at.closest('.fd-cat')?.querySelector<HTMLElement>('.fd-cat-h [data-fd-head]') : at.closest('.fd-fam')?.querySelector<HTMLElement>('[data-fd-head]'))
  }
}

// ---- pieces -------------------------------------------------------------------------------------
function Thumb({ img, drawn, glyph = 'plug', mark }: { img?: string; drawn?: boolean; glyph?: string; mark?: boolean }) {
  return (
    <span className={`fd-thumb${img && drawn ? ' drawn' : ''}${img ? '' : ' none'}${mark ? ' in' : ''}`} aria-hidden="true">
      {img ? <img src={img} alt="" loading="lazy" draggable={false} /> : <Icon name={glyph} size={18} />}
    </span>
  )
}

/** The search box, the exact pin count, how many models that leaves, and a way back to all of them. */
export function FinderBar({ query, onChange, count, label = 'Search connectors', placeholder = 'Model, family, maker, part no.' }: {
  query: FinderQuery; onChange: (q: FinderQuery) => void
  /** Models showing: the matches while searching, otherwise all of them. */
  count: number; label?: string; placeholder?: string
}) {
  const active = isActive(query)
  const dirty = active || query.text !== ''
  const toRows = (e: KeyboardEvent<HTMLInputElement>) => {
    const first = scopeOf(e.currentTarget)?.querySelector<HTMLElement>(active ? '.fd-sec:not([hidden]) .fd-row' : '[data-fd-row]')
    if (first) { e.preventDefault(); first.focus() }
  }
  return (
    <div className="fd-bar" role="search">
      <label className="search fd-search"><Icon name="search" size={14} />
        <input value={query.text} placeholder={placeholder} aria-label={label} spellCheck={false} autoComplete="off"
               onChange={e => onChange({ ...query, text: e.target.value })}
               onKeyDown={e => {
                 if (e.key === 'ArrowDown' || e.key === 'Enter') toRows(e)
                 else if (e.key === 'Escape' && dirty) { e.stopPropagation(); onChange(EMPTY_QUERY) }
               }} /></label>
      <div className="fd-filter">
        <label className="fd-pins" title="Show only connectors with exactly this many pins">Pins
          <input type="number" inputMode="numeric" min={1} max={999} step={1} placeholder="any" aria-label="Exact pin count"
                 className={query.pins != null ? 'set' : ''} value={query.pins ?? ''}
                 onChange={e => onChange({ ...query, pins: parsePins(e.target.value) })}
                 onKeyDown={e => {
                   if (e.key === 'Enter') toRows(e)
                   else if (e.key === 'Escape' && dirty) { e.stopPropagation(); onChange(EMPTY_QUERY) }
                 }} /></label>
        <span className={`fd-count${active ? ' hit' : ''}`} role="status" aria-live="polite">
          {active ? `${count} match${count === 1 ? '' : 'es'}` : `${count} model${count === 1 ? '' : 's'}`}
        </span>
        <button type="button" className="fd-reset" disabled={!dirty} onClick={() => onChange(EMPTY_QUERY)}
                title="Clear the search and the pin filter">Reset</button>
      </div>
    </div>
  )
}

/** A titled group of rows, with how many it holds. */
export function FinderSection({ title, count, hidden, children }: {
  title: string; count?: number
  /** Kept in the page but out of sight, so that what is inside remembers its state. */
  hidden?: boolean; children: ReactNode
}) {
  return (
    <section className="fd-sec" aria-label={title} hidden={hidden}>
      <h5 className="fd-h"><span>{title}</span>{count != null && <span className="fd-n">{count}</span>}</h5>
      {children}
    </section>
  )
}

/** How a row is used: `place` rows are dragged out, or added with a double click, Enter or their
 *  plus button; `pick` rows are chosen with a click. */
export type FinderMode = 'place' | 'pick'

/** One row: a picture, a title and a line under it. Anything passed as children (a stepper, a
 *  remove button) sits beside the row, outside what a click on it does. Goes inside `ul.fd-items`. */
export function FinderRow({ item, glyph, mode, onActivate, onDragStart, selected, hint, compact, children }: {
  item: FinderItem; glyph?: string; mode: FinderMode; onActivate: () => void
  onDragStart?: (e: DragEvent<HTMLElement>) => void; selected?: boolean; hint?: string
  /** A single low line with an icon, for the shortcuts. */
  compact?: boolean; children?: ReactNode
}) {
  const name = [item.title, item.sub, item.pins != null ? `${item.pins} pins` : '', item.tag,
    item.inDesign ? 'in this design' : ''].filter(Boolean).join(', ')
  return (
    <li className={`fd-item${selected ? ' on' : ''}${compact ? ' compact' : ''}`}>
      <div className="fd-row" data-fd-row role="button" tabIndex={0} title={[name, hint].filter(Boolean).join('\n')} aria-label={name}
           aria-current={selected ? 'true' : undefined} draggable={!!onDragStart} onDragStart={onDragStart}
           onClick={mode === 'pick' ? onActivate : undefined} onDoubleClick={mode === 'place' ? onActivate : undefined}
           onKeyDown={e => {
             if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return
             e.preventDefault()
             onActivate()
           }}>
        {compact
          ? <span className="fd-glyph" aria-hidden="true"><Icon name={glyph ?? 'plug'} size={18} /></span>
          : <Thumb img={item.img} drawn={item.drawn} glyph={glyph} mark={item.inDesign} />}
        <span className="fd-text">
          <span className="fd-title">{item.title}</span>
          {!compact && item.sub && <small>{item.sub}</small>}
        </span>
        {item.tag && <span className="fd-tag">{item.tag}</span>}
        {!compact && item.pins != null && <span className="fd-pc" title={`${item.pins} pins`}>{item.pins}p</span>}
      </div>
      {children}
      {mode === 'place' && (
        <button type="button" className="fd-add" tabIndex={-1} aria-label={`Add ${item.title}`} title="Add to the canvas"
                onClick={onActivate}><Icon name="plus" size={14} /></button>
      )}
    </li>
  )
}

/** A number with a minus and a plus, kept between two bounds. */
export function Stepper({ value, onChange, min = 1, max = 200, label }: {
  value: number; onChange: (n: number) => void; min?: number; max?: number; label: string
}) {
  const set = (n: number) => onChange(Math.max(min, Math.min(max, Math.floor(n) || min)))
  return (
    <span className="fd-step" title={label} onDoubleClick={e => e.stopPropagation()}>
      <button type="button" tabIndex={-1} aria-label={`Fewer: ${label}`} disabled={value <= min} onClick={() => set(value - 1)}>
        <Icon name="minus" size={12} /></button>
      <input type="number" inputMode="numeric" min={min} max={max} value={value} aria-label={label}
             onChange={e => set(Number(e.target.value))} />
      <button type="button" tabIndex={-1} aria-label={`More: ${label}`} disabled={value >= max} onClick={() => set(value + 1)}>
        <Icon name="plus" size={12} /></button>
    </span>
  )
}

/** What to show when a search finds nothing anywhere. */
export function FinderEmpty({ query, onReset, onNew }: { query: FinderQuery; onReset: () => void; /** makes one of the name searched for */ onNew?: (name: string) => void }) {
  const text = query.text.trim()
  return (
    <div className="fd-empty" role="status">
      <b>No connector found</b>
      <span>
        Nothing matches{text ? <> “{text}”</> : ''}{query.pins != null ? ` with exactly ${query.pins} pin${query.pins === 1 ? '' : 's'}` : ''}.
        {query.pins != null && text ? ' Try without the pin count.' : ''}
      </span>
      {onNew && <button type="button" className="primary" onClick={() => onNew(text)}>New connector{text && ` “${text}”`}…</button>}
      <button type="button" className="fd-reset" onClick={onReset}>Reset search</button>
    </div>
  )
}

const flip = (set: ReadonlySet<string>, name: string): ReadonlySet<string> => {
  const next = new Set(set)
  if (!next.delete(name)) next.add(name)
  return next
}
const NONE: ReadonlySet<string> = new Set()

/** Connector models by family, the families under a heading for each kind of connector (where the
 *  models name one), in the order of KINDS. Every family starts as one closed line (a picture, its name, how many models)
 *  that a click opens; a search opens the families it finds something in, and shows how many of
 *  each match. */
export function FamilyBrowser({ items, query, mode, onActivate, onDragStart, hint, selectedKey, label = 'Connector families' }: {
  items: FinderItem[]; query: FinderQuery; mode: FinderMode
  onActivate: (item: FinderItem) => void
  onDragStart?: (e: DragEvent<HTMLElement>, item: FinderItem) => void
  hint?: string | ((item: FinderItem) => string); selectedKey?: string; label?: string
}) {
  const uid = useId()
  const { families } = useMemo(() => findFamilies(items, query), [items, query])
  const active = isActive(query)
  // what is open while browsing is remembered; what was shut during a search lasts for that search
  const [opened, setOpened] = useState<ReadonlySet<string>>(NONE)
  const searchKey = `${query.pins ?? ''}\n${terms(query.text).join(' ')}`
  const [shut, setShut] = useState<{ key: string; set: ReadonlySet<string> }>({ key: '', set: NONE })
  const shutNow = shut.key === searchKey ? shut.set : NONE
  const isOpen = (name: string) => (active ? !shutNow.has(name) : opened.has(name))
  const kind = (name: string) => `kind ${name}`                    // a family may be called the same
  const toggle = (name: string) =>
    active ? setShut({ key: searchKey, set: flip(shutNow, name) }) : setOpened(flip(opened, name))

  if (!families.length) return null
  const family = (f: Family) => {
    const open = isOpen(f.name), panel = `${uid}-f${families.indexOf(f)}`
    const face = f.items.filter(it => it.img)
    const shown = face[Math.floor((face.length - 1) / 2)]          // a middling one says most about the family
    return (
      <section key={f.name} className={`fd-fam${open ? ' open' : ''}`}>
        <button type="button" className="fd-head" data-fd-row data-fd-head aria-expanded={open} aria-controls={panel}
                onClick={() => toggle(f.name)}>
          <Thumb img={shown?.img} drawn={shown?.drawn} />
          <span className="fd-text">
            <span className="fd-title">{f.name}</span>
            <small>{familyMeta(f.items)}</small>
          </span>
          <span className={`fd-n${active ? ' hit' : ''}`}
                aria-label={active ? `${f.items.length} of ${f.total} models match` : `${f.total} models`}>
            {active ? `${f.items.length}/${f.total}` : f.total}
          </span>
          <span className="fd-chev" aria-hidden="true"><Icon name="chevron" size={16} /></span>
        </button>
        {open && (
          <ul id={panel} className="fd-items" aria-label={f.name}>
            {f.items.map(it => (
              <FinderRow key={it.key} item={it} mode={mode} selected={it.key === selectedKey}
                         hint={typeof hint === 'function' ? hint(it) : hint}
                         onActivate={() => onActivate(it)}
                         onDragStart={onDragStart && (e => onDragStart(e, it))} />
            ))}
          </ul>
        )}
      </section>
    )
  }
  return (
    <div className="fd-fams" role="group" aria-label={label}>
      {byCategory(families).map(run => {
        if (!run.name) return run.families.map(family)
        const closes = isClosed(run.name), open = !closes || isOpen(kind(run.name)), face = <><span>{run.name}</span>
          <span className={`fd-n${active ? ' hit' : ''}`}>{run.families.reduce((n, f) => n + (active ? f.items.length : f.total), 0)}</span></>
        return <section key={run.name} className={`fd-cat${open ? '' : ' shut'}`} aria-label={run.name}>
          <h6 className="fd-cat-h">{closes
            ? <button type="button" data-fd-row data-fd-head aria-expanded={open} onClick={() => toggle(kind(run.name!))}>{face}
                <span className="fd-chev" aria-hidden="true"><Icon name="chevron" size={16} /></span></button>
            : face}</h6>
          {open && run.families.map(family)}
        </section>
      })}
    </div>
  )
}

import { type KeyboardEvent, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Icon } from './Icons'
import type { Net } from './model/report'
import { type Hit, type Kind, byKind, namedIn, placeOfFound, search } from './model/search'
import type { Doc } from './model/types'
import { keyFor, keyOf } from './session/keys'
import type { Run } from './session/run'

// The search in the design (Ctrl+F): what is found, under its kind, and a way there. How it is found is in
// model/search.ts, which the command `find` uses too. The parts to add have a search of their own (Finder.tsx).

const TITLES: Record<Kind, string> = { connector: 'Connectors', wire: 'Wires', cable: 'Cables', 'finished-cable': 'Finished cables', signal: 'Signals', net: 'Nets', segment: 'Segments',
  splice: 'Splices', board: 'Boards', node: 'Branch nodes', loose: 'Loose ends', label: 'Labels', part: 'Parts' }
/** How many of a kind are listed at first. */
export const FEW = 6

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
/** What stands beside the id: of what has many wires how many, since the list of them can be long. */
function about({ found: { kind, text, wires, connectors }, by }: Hit, drawn: boolean): string {
  const says = kind === 'signal' || kind === 'net' ? count(wires!.length, 'wire') : kind === 'cable' || kind === 'finished-cable' ? [text, count(wires!.length, 'wire')].filter(Boolean).join(' · ')
    : kind === 'board' ? [text, `in ${count(connectors!.length, 'connector')}`].filter(Boolean).join(' · ') : text
  return [says, by, drawn ? '' : kind === 'part' ? 'only in the bill of materials' : 'not on the canvas'].filter(Boolean).join(' · ')
}

type Row = { kind: Kind; hit: Hit; to: ReturnType<typeof placeOfFound> } | { kind: Kind; more: number }

export function Search({ doc, nets, run, close }: {
  doc: Doc; /** as the check of this very design has them: none until it is done */ nets?: readonly Net[]; run: Run; close: () => void
}) {
  const [text, setText] = useState(''), [at, setAt] = useState(0), [whole, setWhole] = useState<readonly Kind[]>([])
  const [before] = useState(() => document.activeElement as HTMLElement | null)      // what had the keyboard, to have it again
  const box = useRef<HTMLDivElement>(null), field = useRef<HTMLInputElement>(null), went = useRef(false), id = useId()
  useLayoutEffect(() => {
    field.current?.focus()
    return () => { if (!went.current) before?.focus?.() }
  }, [])
  useLayoutEffect(() => { box.current?.querySelector('[aria-selected="true"]')?.scrollIntoView?.({ block: 'nearest' }) }, [at])

  // a part that is used is found where it is: at its connectors, wires and cables
  const names = useMemo(() => namedIn(doc, nets).filter(n => !n.found.used_by?.length), [doc, nets])
  const hits = useMemo(() => search(names, text), [names, text])
  const groups = byKind(hits).map(({ kind, hits }) => {
    const shown = whole.includes(kind) || hits.length === FEW + 1 ? hits : hits.slice(0, FEW)
    return { kind, all: hits.length, rows: [...shown.map((hit): Row => ({ kind, hit, to: placeOfFound(doc, hit.found) })), ...(shown.length < hits.length ? [{ kind, more: hits.length - shown.length }] : [])] }
  })
  const rows = groups.flatMap(g => g.rows)

  const look = (text: string) => { setText(text); setAt(0); setWhole([]) }
  const pick = (row: Row | undefined) => {
    if (!row) return
    if ('more' in row) return setWhole([...whole, row.kind])                          // the first of the others is where this row was
    if (!row.to) return
    went.current = true                                                              // the keys are the canvas's from here on
    close()
    void run('view.reveal', 'wires' in row.to ? { target: row.to, inspect: false, zoom: 'fit' } : { target: row.to })
  }
  const keys = (e: KeyboardEvent<HTMLElement>) => {
    const key = keyOf(e)
    if (key?.does === 'view.dialog' && (key.args as { dialog?: string }).dialog === 'search') {
      // once more: the browser gets the key, for its own search, and finds the page as it was
      e.stopPropagation()
      return close()
    }
    if (e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      if (rows.length) setAt((at + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length)
    } else if (e.key === 'Enter' && e.target === field.current) { e.preventDefault(); pick(rows[at]) }
    else if (e.key === 'Tab') {                                                      // between the field and Close: the page is behind
      e.preventDefault()
      ;(e.target === field.current ? box.current?.querySelector<HTMLElement>('.search-close') : field.current)?.focus()
    }
  }

  const empty = !names.length
  let n = -1
  return (
    <div className="search-back" onClick={close}>
      <div className="design-search" ref={box} role="dialog" aria-label="Find in the design" onKeyDown={keys} onClick={e => e.stopPropagation()}>
        <div className="search-bar"><Icon name="search" size={16} />
          <input ref={field} value={text} onChange={e => look(e.target.value)} placeholder="Id, label, signal, model or part number" aria-label="Find in the design" spellCheck={false} autoComplete="off"
                 role="combobox" aria-expanded={rows.length > 0} aria-autocomplete="list" aria-controls={`${id}-list`} aria-activedescendant={rows.length ? `${id}-${at}` : undefined} />
          <button className="ghost icon-only search-close" onClick={close} title="Close (Esc)" aria-label="Close the search"><Icon name="close" size={16} /></button>
        </div>
        <div className="search-list" id={`${id}-list`} role="listbox" aria-label="Found" onMouseDown={e => e.preventDefault()}>
          {groups.map(g => <div key={g.kind} role="group" aria-label={TITLES[g.kind]}>
            <h4 aria-hidden="true">{TITLES[g.kind]} <span>{g.all}</span></h4>
            {g.rows.map(row => {
              const me = ++n, on = me === at, props = { id: `${id}-${me}`, role: 'option', 'aria-selected': on, onClick: () => { setAt(me); pick(row) } }
              return 'more' in row ? <div key="more" {...props} className={`more${on ? ' on' : ''}`}>Show {row.more} more</div>
                : <div key={me} {...props} aria-disabled={!row.to || undefined} className={on ? 'on' : ''}><b>{row.hit.found.id}</b><span>{about(row.hit, !!row.to)}</span></div>
            })}
          </div>)}
        </div>
        <p className="search-note" role="status">{empty ? 'There is nothing in this design yet.'
          : !text.trim() ? `↑ ↓ and Enter go there. ${keyFor('view.dialog', { dialog: 'search' })} once more opens the browser’s own search.`
          : `${hits.length ? `${hits.length} found.` : `Nothing in this design matches “${text.trim()}”.`}${nets ? '' : ' Nets can be found once the check is done.'}`}</p>
      </div>
    </div>
  )
}

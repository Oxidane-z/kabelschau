import { type ClipboardEvent, type KeyboardEvent, type MouseEvent, memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { Row, WrongCell } from '../commands/rows'
import { joinCells } from '../model/cells'
import { stylesAt } from '../inspector/Wires'
import { wireCss } from '../model/colors'
import type { Report } from '../model/report'
import type { Doc, Sel, Wire } from '../model/types'
import { type Change, saidOf } from '../model/wireTypes'
import type { Run } from '../session/run'
import { offersOf, rememberChange } from '../wireOffers'
import { CellField } from './CellField'
import type { PickWire } from './rows'
import { COLUMN_OF, type Column, HEADINGS, TYPED, type Wrong, cellsOf, differs, lackingOf, pasted, readerOf } from './wireCells'

/** A cell: its wire, or null in the last row, which is for a new one, and where that row was when the keyboard came to it. */
interface Place { id: string | null; row: number; column: Column }
/** What was refused: every cell that is wrong, or why one that was typed is not taken. */
interface Refused { title: string; cells: Wrong[] }
const APART = '\u001f'

/** One wire of the table. All it shows is one text, so that it is drawn again only where that is another. */
const WireRow = memo(function WireRow({ id, says, columns, lacks, on, at, from, to, field }: {
  id: string | null; says: string; columns: Column[]; /** the columns that the checks miss something in */ lacks: string; /** selected on the canvas */ on: boolean
  /** the column the keyboard is in, or -1 */ at: number; /** the columns that are marked */ from: number; to: number; field: React.ReactNode
}) {
  const texts = says.split(APART), missed = (c: Column) => lacks.split(' ').includes(c)
  return <tr className={on ? 'on' : undefined} aria-selected={id === null ? undefined : on} data-wire-row={id ?? ''}>{columns.map((c, i) => {
    const text = texts[i], marked = i >= from && i <= to
    return <td key={c} role={i ? undefined : 'rowheader'} data-c={i} tabIndex={at === i ? 0 : -1} aria-selected={marked || undefined} aria-readonly={!TYPED.has(c) || undefined}
               aria-label={!i && id === null ? 'New wire' : undefined} className={[marked && 'marked', c === 'routed' && text === 'unknown' && 'warn', !text && missed(c) && 'lacks'].filter(Boolean).join(' ') || undefined}
               title={!text && missed(c) ? 'Missing' : undefined}>
      {at === i && field ? <><span className="under" aria-hidden="true">{text}</span>{field}</> : <>{c === 'color' && text && <span className="chip-lg" style={{ background: wireCss(text) }} />}{c === 'color' && text ? ` ${text}` : !i && id === null ? '+' : text}</>}</td>
  })}</tr>
})

/** The wires of the design, a row each, typed in as in a spreadsheet. The first cell of a row is its handle: a click on it goes
 *  to the wire. The arrow keys go from cell to cell, and only the one that is typed in is a field. The last row is for a new wire. */
export function CutList({ doc, report, setSel, pick, picked, run }: { doc: Doc; report: Report; setSel: (s: Sel) => void; pick: PickWire; picked: string[]; run: Run }) {
  const cells = useMemo(() => cellsOf(doc, report), [doc, report]), lacking = useMemo(() => lackingOf(report), [report]), names = cells.columns.join(' ')
  const columns = useMemo(() => cells.columns, [names]), wires = doc.wires, last = wires.length                 // eslint-disable-line react-hooks/exhaustive-deps
  const texts = useMemo(() => wires.map(w => columns.map(c => cells.text(w, c)).join(APART)), [cells, columns])   // eslint-disable-line react-hooks/exhaustive-deps
  const [at, setAt] = useState<Place>({ id: wires[0]?.id ?? null, row: 0, column: 'id' }), [corner, setCorner] = useState<Place | null>(null)
  const [field, setField] = useState<{ at: Place; text: string } | null>(null), [draft, setDraft] = useState<Partial<Record<Column, string>>>({}), [refused, setRefused] = useState<Refused | null>(null)
  const table = useRef<HTMLTableElement>(null), held = useRef<Element | null>(null), going = useRef(false), entering = useRef(false)

  // where a cell is now: its wire may have moved, or be gone, and a column may be shown no more
  const placed = (p: Place): [row: number, col: number] => {
    const row = p.id === null ? last : wires.findIndex(w => w.id === p.id), col = columns.indexOf(p.column)
    return [row < 0 ? Math.min(p.row, last) : row, col < 0 ? columns.indexOf('to') : col]
  }
  const [r, c] = placed(at), [r2, c2] = corner ? placed(corner) : [r, c]
  const block = { top: Math.min(r, r2), bottom: Math.max(r, r2), left: Math.min(c, c2), right: Math.max(c, c2) }, several = r !== r2 || c !== c2
  const spot = (row: number, col: number): Place => { const i = Math.max(0, Math.min(last, row)); return { id: wires[i]?.id ?? null, row: i, column: columns[Math.max(0, Math.min(columns.length - 1, col))] } }
  const go = (row: number, col: number, mark = false) => { setCorner(mark ? corner ?? at : null); setAt(spot(row, col)); going.current = true }

  useLayoutEffect(() => {
    // the cell the keyboard went to, or the one in the place of what it was on, which an edit, an undo or a new report took away
    const lost = held.current && !document.contains(held.current) && (!document.activeElement || document.activeElement === document.body)
    if (field || (!going.current && !lost)) return
    going.current = false
    table.current!.querySelector<HTMLElement>('td[tabindex="0"]')?.focus()
  })

  /** Gives rows to the command that is for them. What it refuses is said here, cell by cell, and what a wire was said to be is
   *  remembered, to be offered again. */
  const give = (rows: Row[], pasted = false) => {
    const r = pasted ? run('wires.set-rows', { rows }, { quiet: 'refusal' }) : giveTo(rows), said = new Map(rows.flatMap(({ id, type, awg, mm2, od_mm }) => {
      const c = Object.fromEntries(Object.entries({ type, awg, mm2, od_mm }).filter(([, v]) => v !== undefined)) as Change, w = wires.find(x => x.id === id), was = w ? saidOf(w) : {}
      return Object.keys(c).length ? [[JSON.stringify([was, c]), [was, c] as const]] : []
    }))
    if (r.ok) for (const [was, c] of said.values()) rememberChange(doc, was, c)
    return r
  }
  const giveTo = (rows: Row[]) => {
    const how = { quiet: 'refusal' } as const, [{ id, ...given }] = rows, ends = rows.some(x => 'from' in x || 'to' in x)
    if (rows.length === 1 && id === undefined) return run('wire.add', { ...given, from: given.from!, to: given.to! }, how)
    if (ends || rows.some(({ id: _, ...x }) => JSON.stringify(x) !== JSON.stringify(given))) return run('wires.set-rows', { rows }, how)
    const { from: _f, to: _t, ...fields } = given
    return rows.length === 1 ? run('wire.set', { id: id!, ...fields }, how) : run('wires.set', { ids: rows.map(x => x.id!), ...fields }, how)
  }
  /** Puts what was typed into a cell: why not, or the place of the wire it is in now. */
  const put = (p: Place, text: string): { no: string } | { new?: string } => {
    const w = wires.find(x => x.id === p.id), says = text.trim(), column = p.column
    if (says === (w ? cells.given(w, column) : p.id === null ? draft[column] ?? '' : null)) return {}
    const reads = readerOf(doc), read = reads(column, says, w)!
    if (!read.ok) return { no: read.message }
    if (p.id !== null) {
      const r = !w || differs(w, read.value) ? give([{ id: p.id, ...read.value }]) : null
      return r && !r.ok ? { no: r.message } : {}
    }
    const next = { ...draft, [column]: says }
    const row = Object.assign({}, ...Object.entries(next).map(([k, v]) => { const x = reads(k as Column, v)!; return x.ok ? Object.fromEntries(Object.entries(x.value).filter(([, y]) => y !== null)) : {} })) as Row
    if (!next.from || !next.to) {
      // not a wire yet: but an end that is nowhere is said at once
      const r = says && (column === 'from' || column === 'to') ? run('wires.set-rows', { rows: [row], dry_run: true }, { quiet: true }) : null, bad = r && !r.ok && wrongCells(r)?.find(x => x.field === column)
      if (bad) return { no: bad.message }
      setDraft(next)
      return {}
    }
    const r = give([row])                               // both ends are there: it is a wire
    if (!r.ok) return { no: r.message }
    setDraft({})
    return { new: (r.value as { wire: string }).wire }
  }
  const named = (p: Place, message: string): Refused => ({ title: `${p.id ?? 'New wire'}, ${HEADINGS[p.column]}: ${message}`, cells: [] })
  /** Enter and Tab take what was typed and go on. What is refused stays in the field, with the reason. */
  const take = (text: string, down: number, right: number): boolean => {
    const p = field!.at, r = put(p, text)
    if ('no' in r) { setRefused(named(p, r.no)); return false }
    const [row, col] = placed(p)
    setField(null); setRefused(null); setCorner(null)
    going.current = true
    entering.current = right !== 0
    if (r.new && down > 0) setAt({ id: null, row: last + 1, column: 'from' })                    // on to the next new one
    else if (r.new && !down) setAt({ id: r.new, row: last, column: columns[Math.max(0, Math.min(columns.length - 1, col + right))] })
    else setAt(spot(row + down, col + right))
    return true
  }
  /** Left by a click elsewhere, or as the table goes, it is taken too, or else put back as it was, and why is said. */
  const leave = (text: string) => { const p = field!.at, r = put(p, text); setField(null); setRefused('no' in r ? named(p, r.no) : null) }
  const drop = () => { setField(null); setRefused(null); going.current = true }
  const begin = (row: number, col: number, text?: string) => {
    const p = spot(row, col), w = wires[row]
    if (!TYPED.has(p.column)) return
    setCorner(null); setAt(p)
    setField({ at: p, text: text ?? (w ? cells.given(w, p.column) : draft[p.column] ?? '') })
  }

  const marked = <T,>(of: (row: number, col: number) => T): T[][] =>
    Array.from({ length: block.bottom - block.top + 1 }, (_, i) => Array.from({ length: block.right - block.left + 1 }, (_, j) => of(block.top + i, block.left + j)))
  const textAt = (row: number, col: number) => (row === last ? draft[columns[col]] ?? '' : cells.text(wires[row], columns[col]))
  const empty = () => {
    const own = columns.slice(block.left, block.right + 1).filter(x => TYPED.has(x)), reads = readerOf(doc), nothing = Object.assign({}, ...own.map(x => { const e = reads(x, '')!; return e.ok ? e.value : {} })) as Omit<Row, 'id'>
    if (block.bottom === last) setDraft(Object.fromEntries(Object.entries(draft).filter(([k]) => !own.includes(k as Column))))
    const rows = wires.slice(block.top, block.bottom + 1).filter(w => own.some(x => cells.given(w, x))).map(w => ({ id: w.id, ...nothing }))
    const r = rows.length ? give(rows) : null
    setRefused(r && !r.ok ? refusal('Nothing was emptied.', rows.map(x => ({ who: x.id })), r) : null)
  }
  const copy = (e: ClipboardEvent) => {
    if (field) return
    e.preventDefault()
    e.clipboardData.setData('text/plain', joinCells(marked(textAt)))
  }
  const paste = (e: ClipboardEvent) => {
    if (field) return
    e.preventDefault()
    const to = { doc, cells, row: block.top, col: block.left, block: [block.bottom - block.top + 1, block.right - block.left + 1] as [number, number] }
    const { rows, wrong } = pasted(e.clipboardData.getData('text/plain'), to), given = rows.map(x => x.row)
    // with a cell that cannot be read nothing is taken, and what else would be refused is said at once
    const r = !rows.length ? null : wrong.length ? run('wires.set-rows', { rows: given, dry_run: true }, { quiet: true }) : give(given, true)
    const all = r && !r.ok ? refusal('', rows, r) : null, bad = [...wrong, ...all?.cells ?? []]
    setRefused(bad.length ? { title: `Nothing was pasted: ${bad.length === 1 ? 'one cell is' : `${bad.length} cells are`} wrong.`, cells: bad } : all)
  }

  const cellAt = (e: { target: EventTarget }): [row: number, col: number] | null => {
    const td = (e.target as Element).closest?.('td'), row = td?.parentElement?.getAttribute('data-wire-row')
    if (!td || row == null) return null
    return [row ? wires.findIndex(w => w.id === row) : last, Number(td.getAttribute('data-c'))]
  }
  const onHandle = (e: MouseEvent | KeyboardEvent, row: number) => {
    const w = wires[row]
    if (!w) return go(row, columns.indexOf('from'))                                             // of a new one its ends are asked first
    if (!pick(e, w.id, wires.map(x => x.id))) setSel({ kind: 'wire', id: w.id })
  }
  const onMouseDown = (e: MouseEvent) => {
    const to = cellAt(e)
    if (!to || e.button || (field && (e.target as Element).closest('input'))) return
    if (e.shiftKey) e.preventDefault()                                                          // else the browser marks the text between
    entering.current = false
    go(...to, e.shiftKey && to[1] > 0)
  }
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || (e.target as Element).tagName !== 'TD') return
    const mod = e.ctrlKey || e.metaKey, on = columns[c], was = entering.current, done = () => { e.preventDefault() }
    if (mod && /^[cv]$/i.test(e.key)) return e.stopPropagation()                                // the browser copies and pastes, and the canvas does not
    if (mod && /^a$/i.test(e.key)) { done(); setCorner(spot(0, 0)); setAt(spot(last, columns.length - 1)); going.current = true; return }
    const step = ({ ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!['Tab', 'Shift'].includes(e.key)) entering.current = false
    if (step) { done(); return go(r + step[0], c + step[1], e.shiftKey) }
    if (e.key === 'Home' || e.key === 'End') { done(); const end = e.key === 'End'; return go(mod ? (end ? last : 0) : r, end ? columns.length - 1 : 0, e.shiftKey) }
    if (e.key === 'Enter' && on === 'id') { done(); return onHandle(e, r) }
    if (mod) return
    // as a new row is typed in, Tab goes on over what is left out. Else it leaves the table, as everywhere
    if (e.key === 'Tab' && was) { const to = c + (e.shiftKey ? -1 : 1); if (columns[to]) { done(); go(r, to) } return }
    if (e.key === 'Escape' && (several || refused)) { done(); setCorner(null); return setRefused(null) }
    if (on === 'id' && !several) { if ((e.key === 'Delete' || e.key === 'Backspace') && !picked.includes(at.id ?? '')) done(); return }      // the handle: its keys are those of the canvas
    if (e.key === 'Delete' || e.key === 'Backspace') { done(); return empty() }
    if (e.key === 'Enter' || e.key === 'F2') { done(); return begin(r, c) }
    if (e.key.length === 1) { done(); begin(r, c, e.key) }
  }

  const row = (i: number) => {
    const w = wires[i], inIt = several && i >= block.top && i <= block.bottom, mine = i === r
    return <WireRow key={w ? `w ${w.id}` : 'new'} id={w?.id ?? null} says={w ? texts[i] : columns.map(x => draft[x] ?? '').join(APART)} columns={columns} lacks={w ? (lacking.get(w.id) ?? []).join(' ') : ''}
                    on={!!w && picked.includes(w.id)} at={mine ? c : -1} from={inIt ? block.left : -1} to={inIt ? block.right : -1}
                    field={mine && field ? <CellField text={field.text} label={`${HEADINGS[field.at.column]} of ${w?.id ?? 'the new wire'}`} refused={refused ? 'wire-refused' : undefined}
                                                      offers={field.at.column === 'is' ? () => offersOf(doc, stylesAt(doc, [w ?? { id: '', from: draft.from ?? '', to: draft.to ?? '' } as Wire])()) : undefined} {...{ take, leave, drop }} /> : null} />
  }
  return <div className="wire-table">
    <div className="wire-scroll">
      <table ref={table} role="grid" aria-multiselectable="true" aria-label="Cut list" onMouseDown={onMouseDown} onKeyDown={onKeyDown} onCopy={copy} onPaste={paste}
             onClick={e => { const to = cellAt(e); if (to && columns[to[1]] === 'id') onHandle(e, to[0]) }} onDoubleClick={e => { const to = cellAt(e); if (to && !field) begin(...to) }}
             onFocus={e => { held.current = e.target; const to = cellAt(e); if (to && !field && !going.current && (to[0] !== r || to[1] !== c)) { setCorner(null); setAt(spot(...to)) } }}
             onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) held.current = null }}>
        <thead><tr>{columns.map(x => <th key={x} scope="col">{HEADINGS[x]}</th>)}</tr></thead>
        <tbody>{wires.map((_, i) => row(i))}</tbody>
        <tfoot>{row(last)}</tfoot>
      </table>
    </div>
    {refused && <div className="wire-refused" id="wire-refused" role="alert"><p>{refused.title}</p>
      {refused.cells.length > 0 && <ul>{refused.cells.map((w, i) => <li key={i}><b>{w.who}, {w.heading}</b> {w.message}</li>)}</ul>}
      <button type="button" className="small" onClick={() => { setRefused(null); going.current = true }}>Close</button></div>}
  </div>
}

/** What a command refused, by the cells of the table: a row of the call is one of these. */
const wrongCells = (r: { details?: unknown }) => (r.details as { cells?: WrongCell[] } | undefined)?.cells
function refusal(title: string, rows: { who: string }[], r: { message: string; details?: unknown }): Refused {
  const cells = wrongCells(r)
  return cells ? { title, cells: cells.map(x => ({ who: rows[x.row].who, heading: HEADINGS[COLUMN_OF[x.field] ?? 'id'], message: x.message })) } : { title: `${title} ${r.message}`.trim(), cells: [] }
}

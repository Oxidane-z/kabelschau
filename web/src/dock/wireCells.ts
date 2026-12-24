import { sizeOf } from '../calc'
import type { Row } from '../commands/rows'
import { readColor, readGauge, readNumber, splitCells, type Read, type Unit } from '../model/cells'
import { pinKey } from '../model/geometry'
import type { Report } from '../model/report'
import type { Doc, Wire } from '../model/types'
import { coaxWires, pitchText } from '../tables'

// The table of wires, cell by cell: what each shows, and what a text typed or pasted into it says to wires.set-rows.
// What can be given is read from the design, and what is worked out from the report, which comes later.

export type Column = 'wire' | 'signal' | 'color' | 'size' | 'from' | 'to' | 'cable' | 'extra' | 'routed' | 'cut' | 'route' | 'twist'
/** What each column is called: here, and nowhere else. */
export const HEADINGS: Record<Column, string> = {
  wire: 'Wire', signal: 'Signal', color: 'Colour', size: 'Size', from: 'From', to: 'To', cable: 'Cable', extra: 'Extra', routed: 'Routed', cut: 'Cut', route: 'Route', twist: 'Twist',
}
/** What a spreadsheet may call them besides. */
const ALSO: Record<string, Column> = { color: 'color', gauge: 'size', awg: 'size', mm2: 'size', extralength: 'extra' }

type Given = Omit<Row, 'id'>
/** What the cell of the size says. A type of wire is to be read here one day, beside a gauge. */
const readSize = (text: string, unit?: Unit): Read<Given> => { const r = readGauge(text, unit); return r.ok ? { ok: true, value: { awg: null, mm2: null, ...r.value } } : r }
const plain = (key: 'signal' | 'from' | 'to' | 'cable') => (text: string): Read<Given> => ({ ok: true, value: { [key]: text.trim() || null } })
/** The columns that can be typed in, each with what it makes of a text. */
export const READ: Partial<Record<Column, (text: string, unit?: Unit) => Read<Given>>> = {
  signal: plain('signal'), color: text => ({ ok: true, value: { color: readColor(text) || null } }), size: readSize, from: plain('from'), to: plain('to'), cable: plain('cable'),
  extra: text => { const r = readNumber(text); return r.ok ? { ok: true, value: { extra_mm: r.value } } : r },
}
/** The column an argument of the commands is typed in. */
export const COLUMN_OF: Record<string, Column> = { id: 'wire', awg: 'size', mm2: 'size', extra_mm: 'extra', signal: 'signal', color: 'color', from: 'from', to: 'to', cable: 'cable' }

export interface Cells {
  /** those that are shown: the cable and the extra length only where a wire has one, so that they ask for nothing */ columns: Column[]
  /** what a cell shows; '' for nothing, and for what is not known yet */ text: (w: Wire, column: Column) => string
  /** what is given there, as a person would type it */ given: (w: Wire, column: Column) => string
}
export function cellsOf(doc: Doc, report: Report | null): Cells {
  const cut = new Map(report?.cut_list.map(r => [r.wire, r])), coax = coaxWires(doc, report, true), bought = new Set(report?.prebuilt_wires)
  const twists = new Map(report?.twists.flatMap(t => t.wires.map(w => [w, `${t.twist}, ${pitchText(t)}`] as const)))
  const mm = (n?: number | null) => (n == null ? '' : `${n} mm`), any = (has: (w: Wire) => unknown) => doc.wires.some(has)
  const given: Cells['given'] = (w, column) => {
    switch (column) {
      case 'wire': return w.id
      case 'signal': case 'color': case 'cable': return String(w[column] ?? '')
      case 'size': return sizeOf(w)
      case 'from': case 'to': return pinKey(doc, w[column])
      case 'extra': return mm(w.extra_mm)
      default: return ''
    }
  }
  return {
    columns: ['wire', 'signal', 'color', 'size', 'from', 'to', ...(any(w => w.cable) ? ['cable' as const] : []), ...(any(w => w.extra_mm != null) ? ['extra' as const] : []),
      'routed', 'cut', 'route', ...(twists.size ? ['twist' as const] : [])],
    given,
    text: (w, column) => {
      const r = cut.get(w.id)
      switch (column) {
        case 'size': return given(w, column) || (coax.get(w.id)?.join(': ') ?? '')
        case 'routed': return r ? mm(r.length_mm) || 'unknown' : ''
        case 'cut': return bought.has(w.id) ? 'in a finished cable' : mm(r?.cut_mm)
        case 'route': return r?.route ?? ''
        case 'twist': return twists.get(w.id) ?? ''
        default: return given(w, column)
      }
    },
  }
}
/** Which cells the checks say something is missing in, by the wire. */
export function lackingOf(report: Report | null): Map<string, Column[]> {
  const out = new Map<string, Column[]>()
  for (const n of report?.issues.flatMap(i => i.needs ?? []) ?? []) {
    const column = n.kind === 'wire' ? COLUMN_OF[n.field] : undefined, had = out.get(n.id) ?? []
    if (column && !had.includes(column)) out.set(n.id, [...had, column])
  }
  return out
}
/** Whether a row says something else of a wire than what is there. Where an end goes the command sees. */
export const differs = (w: Wire, given: Given): boolean =>
  Object.entries(given).some(([k, v]) => (k === 'from' || k === 'to' ? v !== w[k] : (v ?? '') !== (w[k] ?? '')))

// ---- a paste ----
export interface Wrong { who: string; heading: string; message: string }
interface Head { column?: Column; unit?: Unit }
const bare = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\([^)]*\)|[^\p{L}\d]/gu, '')
const BY_NAME = new Map<string, Column>([...Object.entries(HEADINGS).map(([c, name]) => [bare(name), c as Column] as const), ...Object.entries(ALSO)])
/** The columns that a first row names: two of them at least, or the one there is over a list. Null if it names none, and so has values. */
function headOf(rows: string[][]): Head[] | null {
  const [first, ...rest] = rows, heads = first.map((s): Head => ({ column: BY_NAME.get(bare(s)), unit: /mm2|qmm/i.test(s.normalize('NFKC')) ? 'mm2' : /awg/i.test(s) ? 'awg' : undefined }))
  const named = heads.filter(h => h.column).length
  return rest.length > 0 && (named > 1 || (named === 1 && first.length === 1)) ? heads : null
}

/** What a text pasted into the table says, row by row, and every cell of it that cannot be read. It goes to the cells from
 *  `row` and `col` on, or into all of the `block` if it is one value; below the last wire each row is a new one. A first row
 *  that names the columns says which is which, and a column `Wire` in it which wire each row is. */
export function pasted(text: string, { doc, cells, row, col, block }: { doc: Doc; cells: Cells; row: number; col: number; block: [rows: number, cols: number] }): { rows: { who: string; row: Row }[]; wrong: Wrong[] } {
  const all = splitCells(text), one = all.length === 1 && all[0].length === 1, said = headOf(all), heads = said ?? cells.columns.slice(col).map((column): Head => ({ column }))
  const lines = said ? all.slice(1) : one ? Array.from({ length: block[0] }, () => Array<string>(block[1]).fill(all[0][0])) : all
  const rows: { who: string; row: Row }[] = [], wrong: Wrong[] = [], top = (heading: string, message: string) => wrong.push({ who: 'The first row', heading, message })
  for (const [j, h] of (said ?? []).entries()) {
    if (!h.column && (all[0][j].trim() || all.some(l => l[j]?.trim()))) top(all[0][j].trim() || `column ${j + 1}`, 'The table has no such column.')
    else if (h.column && said!.findIndex(x => x.column === h.column) < j) top(all[0][j].trim(), `${HEADINGS[h.column]} is there twice.`)
  }
  if (wrong.length) return { rows, wrong }
  const ids = heads.findIndex(h => h.column === 'wire'), byId = new Map(doc.wires.map(w => [w.id, w]))
  let fresh = 0
  for (const [i, line] of lines.entries()) {
    if (line.every(s => !s.trim()) && (said || row + i >= doc.wires.length)) continue                   // an empty line below says nothing
    const id = said && ids >= 0 ? (line[ids] ?? '').trim() : undefined, w = id === undefined ? doc.wires[row + i] : byId.get(id)
    if (id && !w) { wrong.push({ who: id, heading: HEADINGS.wire, message: `There is no wire ${id}.` }); continue }
    const who = w ? w.id : `New wire ${++fresh}`, given: Given = {}
    for (const [j, s] of line.entries()) {
      const { column, unit } = heads[j] ?? {}, says = s.trim(), no = (message: string, heading = column ? HEADINGS[column] : `column ${col + j + 1}`) => wrong.push({ who, heading, message })
      if (column && w ? says === cells.text(w, column) : !says) continue
      if (!column) { no('The table has no column there.'); continue }
      const r = READ[column]?.(says, unit)
      if (!r) no(column !== 'wire' ? 'This is worked out, and not given.' : w ? 'The id of a wire stays.' : 'A new wire gets its id by itself.')
      else if (!r.ok) no(r.message)
      else if (!w || differs(w, r.value)) Object.assign(given, w ? r.value : Object.fromEntries(Object.entries(r.value).filter(([, v]) => v !== null)))
    }
    if (!w || Object.keys(given).length) rows.push({ who, row: w ? { id: w.id, ...given } : given })
  }
  return { rows, wrong }
}

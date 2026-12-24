import COLUMNS from '../../src/kabelschau/tables.json'
import type { Doc, EndRow, Report } from './doc'
import type { CableRow, TwistRow } from './model/report'

// The tables a harness is made from, as a file has them. One definition for each, whether it is exported
// alone, goes in a manufacturing package or is printed by the command line (tables.json has the columns).

type Row = Record<string, unknown>
export interface Table {
  /** how its file is named when exported alone, and in a package */ stem: string; file: string
  /** what a message calls it, and what the package's manifest says of it */ what: string; about: string
  cols: string[]
  /** the parts of the report it is made of, and its rows from them */ from: (keyof Report)[]; rows: (r: Report) => Row[]
  /** a package has it only if there is something in it: most harnesses have none */ some?: boolean
}

export const TABLES = {
  // what comes inside a finished cable assembly is neither cut nor crimped: the assembly is in the bill of materials
  bom: { stem: 'bom', file: 'BOM', what: 'bill of materials', cols: COLUMNS.bom, from: ['bom'], rows: r => r.bom as unknown as Row[],
    about: 'What to buy. refs says where each row is used.' },
  cut_list: { stem: 'cutlist', file: 'Cutlist', what: 'cut list', cols: COLUMNS.cut_list, from: ['cut_list'],
    rows: r => r.cut_list.filter(x => !r.prebuilt_wires?.includes(x.wire)) as unknown as Row[],
    about: 'Every wire to cut, with its length and its two ends. A core names its cable, which is cut once: see the cables.' },
  cables: { stem: 'cables', file: 'Cables', what: 'list of cables to cut', cols: COLUMNS.cables, from: ['cut_cables'], rows: r => r.cut_cables as unknown as Row[],
    about: 'Every cable to cut, once, with its cores. kind is coax for a coaxial cable, whose one core is its centre conductor.' },
  twists: { stem: 'twists', file: 'Twists', what: 'list of twisted wires', cols: COLUMNS.twists, from: ['twists'], rows: r => madeHere(r) as unknown as Row[], some: true,
    about: 'The wires that are twisted together, a group in each row. pitch_mm is the length of one turn, empty where it is not given. cable is the cable whose cores they are: without one they are loose, and are twisted by hand.' },
  ends: { stem: 'ends', file: 'Termination', what: 'wire ends table', cols: COLUMNS.ends, from: ['ends', 'plugs'],
    rows: r => [...r.ends, ...r.plugs] as unknown as Row[],
    about: 'What to do at every wire end, and the plug of every empty cavity. Wires that share a terminal name each other.' },
  labels: { stem: 'labels', file: 'Labels', what: 'label list', cols: COLUMNS.labels, from: ['labels'], rows: r => r.labels as unknown as Row[],
    about: 'The labels to print, and the segment or wire end each goes on.' },
  test_table: { stem: 'testtable', file: 'Continuity', what: 'test table', cols: COLUMNS.test_table, from: ['test_table', 'isolation'],
    rows: r => [...r.test_table, ...r.isolation],
    about: 'What to test. continuity: from and to are joined. isolated: from is joined to no pin of another net; where to is given, as for the shell of a coaxial connector, it is not joined to that either. open: from is joined to nothing.' },
} satisfies Record<string, Table>

/** The groups of twisted wires but those that come made inside a finished cable assembly. */
export const madeHere = (r: Partial<Pick<Report, 'twists' | 'prebuilt_wires'>> | null): TwistRow[] =>
  (r?.twists ?? []).filter(t => !t.wires.every(w => r?.prebuilt_wires?.includes(w)))
export const pitchText = (t: TwistRow) => (t.pitch_mm == null ? 'pitch not given' : `${t.pitch_mm} mm per turn`)

/** What each wire of a coaxial cable is, as it has no size of its own: its cable, and "RG316 coax", or "shield" for a
 *  wire that is the shield. With `rated` the impedance too, or that it is not given. */
export function coaxWires(doc: Pick<Doc, 'wires'>, report: Pick<Report, 'cables'> | null, rated = false): Map<string, [cable: string, what: string]> {
  const shields = new Set(doc.wires.filter(w => w.core === 's').map(w => w.id))
  const name = (c: CableRow) => (/coax/i.test(c.type) ? c.type : `${c.type} coax`.trim()) + (!rated ? '' : c.impedance_ohm == null ? ', impedance not given' : `, ${c.impedance_ohm} Ω`)
  return new Map((report?.cables ?? []).filter(c => c.kind === 'coax').flatMap(c => c.wires.map(w => [w, [c.cable, shields.has(w) ? 'shield' : name(c)]] as const)))
}

/** Every wire end of the harness: those with something to do (`ends`), and those that come made inside a
 *  finished cable assembly, which are on its pins all the same. The engine has no row for these: what it says of an
 *  end besides (its `kind`, and of a loose one its `finish` and `goes_to`) is not known of them. */
export function wireEnds(report: Pick<Report, 'ends' | 'cut_list' | 'prebuilt_wires'>): (Omit<EndRow, 'kind' | 'finish' | 'goes_to'> & Partial<EndRow> & { bought?: boolean })[] {
  const bought = new Set(report.prebuilt_wires), here = new Set(report.ends.map(e => `${e.wire} ${e.end}`))      // a bare lead is finished here
  return [...report.ends, ...(bought.size ? report.cut_list : []).filter(r => bought.has(r.wire)).flatMap(r => (['from', 'to'] as const).map(end => (
    { wire: r.wire, end, at: r[end], signal: r.signal, color: r.color, awg: r.awg, mm2: r.mm2, gauge: r.gauge, terminal: '', seal: '', strip_mm: null, shared: '', bought: true }))).filter(e => !here.has(`${e.wire} ${e.end}`))]
}

/** The table with, on a draft, a first column that says so in its head and in every row. */
export function grid(t: Table, report: Report, draft = ''): { cols: string[]; rows: unknown[][] } {
  const rows = t.rows(report).map(r => t.cols.map(c => (Array.isArray(r[c]) ? (r[c] as unknown[]).join(', ') : r[c])))
  return draft ? { cols: [DRAFT_COLUMN, ...t.cols], rows: rows.map(r => [`DRAFT: ${draft}`, ...r]) } : { cols: t.cols, rows }
}
export const DRAFT_COLUMN = 'NOT FOR MANUFACTURE'

export const cell = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
export const csvText = (cols: string[], rows: unknown[][]): string => [cols, ...rows].map(r => r.map(cell).join(',')).join('\n') + '\n'
export const csv = (t: Table, report: Report, draft = ''): string => { const g = grid(t, report, draft); return csvText(g.cols, g.rows) }

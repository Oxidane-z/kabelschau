// What a pin table changes in a design. The engine reads the table and says what each row is
// (src/kabelschau/pintable.py); what it returns as `edits` is all this needs, as plain data.
import { type Doc, type Wire, addSegment, patchWire, pinConnector } from './doc'
import type { EngineIssue } from './model/operations.generated'
import { nextId } from './ids'

export type Role = 'connector' | 'pin' | 'signal' | 'color' | 'gauge' | 'to_connector' | 'to'
export const ROLES: [Role, string][] = [['connector', 'Connector'], ['pin', 'Pin'], ['signal', 'Signal'], ['color', 'Colour'], ['gauge', 'Size'],
  ['to_connector', 'Goes to: connector'], ['to', 'Goes to: pin']]

type Said = Pick<Wire, 'signal' | 'color' | 'awg' | 'mm2'>
export interface PinTableEdits {
  /** new wires, each between two ends of the design */ add: ({ from: string; to: string } & Said)[]
  /** what wires it has now say, and the size in the other unit that goes */ change: { wire: string; set: Said; drop: ('awg' | 'mm2')[] }[]
  /** new runs, their length not known, for wires to a place no run reaches */ runs: [string, string][]
}

/** What a person says instead of what the engine finds out. */
export interface PinTableChoices { connector?: string; delimiter?: string; heading?: number; unit?: '' | 'awg' | 'mm2'; columns?: Partial<Record<Role, number>> }

export interface PinTablePlan {
  table: { encoding: string; delimiter: string; heading: number; rows: { line: number; cells: string[] }[]
    columns: { heading: string; role: Role | ''; unit: '' | 'awg' | 'mm2' }[]; issues: EngineIssue[] }
  plan: { columns: Partial<Record<Role, number>>; issues: EngineIssue[]; edits: PinTableEdits
    rows: { line: number; does: 'add' | 'change' | 'same'; wire: string; from: string; to: string; set: Said; was: Said; notes: string[] }[]
    skipped: { line: number; code: string; reason: string; cells: string[] }[] }
}

/** The design with these edits, or null, and nothing changed, if they name something it does not have. */
export function takePinTable(doc: Doc, { add, change, runs }: PinTableEdits): Doc | null {
  const wires = new Set(doc.wires.map(w => w.id)), connectors = new Set(doc.connectors.map(c => c.id))
  const places = new Set([...connectors, ...doc.topology.nodes.map(n => n.id)])
  const joints = new Set([...doc.splices, ...doc.loose_ends ?? []].map(x => x.id))
  const isEnd = (e: string) => joints.has(e) || connectors.has(pinConnector(e) ?? '')
  if (!change.every(c => wires.has(c.wire)) || !add.every(w => isEnd(w.from) && isEnd(w.to)) || !runs.every(r => r.every(n => places.has(n)))) return null
  let next = doc
  for (const [a, b] of runs) next = addSegment(next, a, b)[0]
  for (const { wire, set, drop } of change) next = patchWire(next, wire, { ...set, ...Object.fromEntries(drop.map(k => [k, undefined])) })
  const first = Number(nextId(next, 'W').slice(1))
  return { ...next, wires: [...next.wires, ...add.map((w, i) => ({ id: `W${first + i}`, ...w }))] }
}

/** The columns with column `i` in this role, and no other in it; `''` is a column that is not read. */
export function assign<R extends string>(columns: Partial<Record<R, number>> | undefined, i: number, role: R | ''): Partial<Record<R, number>> {
  const rest = Object.fromEntries(Object.entries(columns ?? {}).filter(([r, at]) => at !== i && r !== role))
  return (role ? { ...rest, [role]: i } : rest) as Partial<Record<R, number>>
}

/** `signal VBAT, was 5V; size 0.5 mm²`: what a row sets. */
export function setText({ set, was }: { set: Said; was: Said }): string {
  const size = (s: Said) => (s.awg != null ? `AWG ${s.awg}` : s.mm2 != null ? `${s.mm2} mm²` : '')
  const parts: [string, string | undefined, string | undefined][] = [['signal', set.signal, was.signal], ['colour', set.color, was.color], ['size', size(set), size(was)]]
  return parts.filter(([, now]) => now).map(([k, now, old]) => `${k} ${now}${old ? `, was ${old}` : ''}`).join('; ')
}

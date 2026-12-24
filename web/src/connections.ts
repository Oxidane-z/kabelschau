// What a list of connections says, in words: its columns, an example, and its lines. The engine reads the list and
// judges its lines (src/kabelschau/connections.py, lines.py, taking.py).
import type { Lines } from './model/operations.generated'

export type Role = 'id' | 'from_board' | 'from_connector' | 'to_board' | 'to_connector' | 'from' | 'to' | 'kind' | 'gauge' | 'length' | 'insulation' | 'type' | 'pins' | 'note'
/** What a column may hold, as COLUMNS in connections.py has it. */
export const ROLES: [Role, name: string, about: string][] = [
  ['id', 'ID', 'a name for the cable, each once'],
  ['from_board', 'From board', 'the board it starts at'],
  ['from_connector', 'From connector', 'the connector there, as J3'],
  ['to_board', 'To board', 'the board it goes to'],
  ['to_connector', 'To connector', 'the connector there'],
  ['from', 'From: board and connector', 'both in one cell, as fc.J3'],
  ['to', 'To: board and connector', 'both in one cell'],
  ['kind', 'Kind', 'loose, twisted, coax or finished'],
  ['gauge', 'Size', 'the size of its wires, in AWG or mm²'],
  ['length', 'Length', 'with its unit: mm, cm or m'],
  ['insulation', 'Insulation', 'the diameter over the insulation of a wire'],
  ['type', 'Type', 'the type or part number of the cable'],
  ['pins', 'Pins', 'straight, or pairs as 1-4, 2-3'],
  ['note', 'Note', 'kept, and not read'],
]

/** A list to start from. Its boards are made up. */
export const EXAMPLE = `ID;From board;From connector;To board;To connector;Kind;Gauge (AWG);Length (mm);Insulation (mm);Type;Pins;Note
K01;fc;J1;sensor-A;J1;twisted;28;350;0.95;;;CAN bus
K02;fc;J2;sensor-B;J1;loose;28;600;0.95;;straight;
K03;fc;J3;sensor-A;J2;loose;26;200;1.0;;1-1, 2-2;battery
`

/** `10 lines: 3 certain, 7 wait.` */
export function countText({ lines, certain, waits, made }: Count): string {
  if (!lines) return 'The list has no line.'
  return `${lines} line${lines === 1 ? '' : 's'}: ${certain} certain, ${waits} ${waits === 1 ? 'waits' : 'wait'}${made ? `, ${made} made` : ''}.`
}
export interface Count { lines: number; certain: number; waits: number; made: number }
export const countOf = ({ lines }: Pick<Lines, 'lines'>): Count => {
  const n = (state: Lines['lines'][number]['state']) => lines.filter(l => l.state === state).length
  return { lines: lines.length, certain: n('certain'), waits: n('waits'), made: n('made') }
}

// ---- a line in words --------------------------------------------------------------------------------------------
export type Line = Lines['lines'][number]
const listed = (xs: string[]) => xs.join(', ')
/** What a line has nothing about in the list: said, and never filled in. */
const LACKS: Record<Line['not_given'][number], string> = { kind: 'the kind', length: 'the length', gauge: 'the size of its wires', type: 'the type of the cable' }

/** `4 wires: 1-1 +5V, 2-2 CANH, 3-3 CANL, 4-4 GND`. */
export const wiresText = ({ wires }: Pick<Line, 'wires'>): string => (wires.length ? `${wires.length} wire${wires.length === 1 ? '' : 's'}: ${
  listed(wires.map(w => `${w.from}-${w.to}${w.net ? ` ${w.net}` : ''}${w.other ? ` to ${w.other}` : ''}`))}` : '')
/** The connector models it would take, by end; '' where none is known. */
export const housingsText = ({ ends }: Pick<Line, 'ends'>): string => {
  const model = (end: 'from' | 'to') => ends[end].housings.find(h => h.style === ends[end].housing)?.model ?? '', a = model('from'), b = model('to')
  return !a && !b ? '' : a === b ? `${a} at both ends` : listed([a && `${a} at ${ends.from.board}.${ends.from.connector}`, b && `${b} at ${ends.to.board}.${ends.to.connector}`].filter(Boolean))
}
/** What else there is to know of a line, a sentence each: what the list leaves out, and the nets no wire takes. */
export const besides = (line: Line): string[] => [
  ...(line.not_given.length ? [`Not given: ${listed(line.not_given.map(k => LACKS[k]))}.`] : []),
  ...(['from', 'to'] as const).flatMap(end => (line.left[end].length ? [`No wire for ${listed(line.left[end].map(n => `${n.net || 'a pin without a net'} (${line.ends[end].connector}.${n.pins.join(', ')})`))} on ${line.ends[end].board}.`] : [])),
  ...line.notes,
]

// ---- what a person settles --------------------------------------------------------------------------------------
/** The reasons to wait that choosing the pins or a connector model may take away. The others are settled in the list, by
 *  a board's file, or by a diameter. */
const BY_HAND: Line['reasons'][number]['code'][] = ['names-open', 'pin-taken', 'no-housing', 'several-housings', 'no-terminal']
/** Whether a line can be settled here: both its connectors are known, and it is known by an id. */
export const canSettle = (line: Line): boolean => !!line.id && !!line.ends.from.pins.length && !!line.ends.to.pins.length
  && line.reasons.some(r => BY_HAND.includes(r.code) && !r.missing)
/** Which pins go together, as a list says it: `1-4, 2-3`. */
export const pairsText = (pairs: string[][]): string => pairs.map(p => p.join('-')).join(', ')
/** The pins a housing on these needs, as electrical_count in boards.py: up to the highest number, or one for each. */
export const countPins = (pins: string[]): number => (pins.length && pins.every(p => /^\d+$/.test(p)) ? Math.max(...pins.map(Number)) : pins.length)
/** What was settled of a line, in words; '' for nothing. */
export const settles = ({ settled, ends }: Line, model: (id: string) => string | undefined): string => listed([
  settled.pins && `pins ${settled.pins}`, ...(['from', 'to'] as const).map(end => settled[end] && `${model(settled[end]) ?? settled[end]} at ${ends[end].board}.${ends[end].connector}`),
].filter((x): x is string => !!x))

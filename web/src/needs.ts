import type { Doc, Sel } from './model/types'

// What a problem needs, as the engine says it: a field of an item (`needs` in docs/format-v2.md, "What a problem says").
// Here is what a person calls it, and where in the inspector it is given. Every field there has a mark, `data-sets`,
// with what it sets in the engine's own names, so nothing looks for a label to find it.
//
// tests/needs.test.ts holds this against the document's list and against the inspector as it is drawn.

export interface Need { kind: string; id: string; field: string }

/** What the one field `Wire` gives, marked as `awg`. */
export const WIRE_IS: readonly string[] = ['type', 'awg', 'mm2', 'od_mm']
/** The mark of the field that sets this: `wire W1 awg`. */
export const sets = (kind: string, id: string, field: string) => `${kind} ${id} ${field}`

/** What it is called; and where the inspector has no field for it, why. */
type Said = string | readonly [called: string, elsewhere: string]
const DRAWN = 'The ends of a wire or a run are where it is drawn to on the canvas.'
const PLACED = 'It is where it was put on the canvas.'
const OF_THE_BOARD = 'It comes from the board. Update the board from its file.'
const DECLARED = 'What a pin gives or takes is declared in the System view.'
const LOAD = 'The pins of a load are picked in the Calculations tab.'
const SIGNED = 'A person signs this, in the list of problems or in the releases.'
const IN_THE_LIST = 'It is given in the Parts list, in the row of the bill of materials.'
const IN_THE_FILE = 'The editor has no field for it. It is given in the design file.'

export const FIELDS: Record<string, Record<string, Said>> = {
  wire: {
    awg: 'gauge', mm2: 'gauge', type: 'type', color: 'colour', od_mm: 'insulation diameter', signal: 'signal', from_terminal: 'terminal', to_terminal: 'terminal', via: 'way',
    cable: 'cable', extra_mm: 'extra length', min_bend_mm: 'least bend radius', ohm_per_m: 'resistance', g_per_m: 'mass', part: ['part number', IN_THE_LIST], from: ['first end', DRAWN], to: ['second end', DRAWN],
  },
  segment: { length_mm: 'length', covering: 'covering', covering_part: ['part number of the covering', IN_THE_LIST], bend_radius_mm: 'bend radius', between: ['ends', DRAWN] },
  connector: { style: 'model', label: 'label', finished_cable: 'finished cable it comes on' },
  style: { mates: ['mating part', 'It comes with the connector model.'], terminals: ['terminals', 'They are listed with the connector model, under Manage… in the parts.'], part: ['part number', IN_THE_LIST], cables: ['cables it takes', 'They are listed with the connector model, under Manage… in the parts.'] },
  cable: { type: 'type', part: ['part number', IN_THE_LIST], impedance_ohm: 'impedance', shield: 'shield', shield_ends: 'ends of the shield', min_bend_mm: 'least bend radius', od_mm: 'diameter', ohm_per_m: 'resistance', g_per_m: 'mass' },
  twist: { pitch_mm: 'length of one turn' },
  finished_cable: { maker: 'maker', part: 'part number', length_mm: 'length', ends: 'ends' },
  interface: { part: ['part number', OF_THE_BOARD], pins: ['pins', OF_THE_BOARD] },
  binding: { pins: ['board pins', OF_THE_BOARD] },
  mate: { pins: 'pins that meet' },
  pin: { volts: ['voltage', DECLARED], pull_up: ['pull-up voltage', DECLARED] },
  splice: { label: 'label', at: ['place', PLACED] },
  loose_end: { finish: 'finish', strip_mm: 'strip length', goes_to: 'what it goes to', at: ['place', PLACED] },
  load: { supply: ['supply pins', LOAD], return: ['return pins', LOAD] },
  label: { text: 'text', at_mm: 'distance', kind: 'kind', part: 'part number', where: ['place', 'A label is where it was added.'] },
  part: { item: ['name', IN_THE_FILE], part: ['part number', IN_THE_LIST] },
  confirmation: { rule: ['rule', SIGNED], fingerprint: ['finding', SIGNED], by: ['name of who confirms it', SIGNED], why: ['reason', SIGNED] },
  review: { by: ['name of the reviewer', SIGNED], why: ['reason', SIGNED], fingerprint: ['design it was of', SIGNED], rules: ['checks it was made with', SIGNED] },
  parent: { revision: ['revision', 'It is written when a release is revised.'], source_sha256: ['checksum', 'It is written when a release is revised.'] },
  design: { kabelschau: ['version', 'It is written when the design is saved.'] },
}
const said = ({ kind, field }: Need): Said | undefined =>
  field === 'id' ? ['name', IN_THE_FILE] : Object.hasOwn(FIELDS, kind) && Object.hasOwn(FIELDS[kind], field) ? FIELDS[kind][field] : undefined

/** The item to select to see this one: a cable is shown with a wire in it, a label with what it is on. null if it is not there. */
export function itemOf(doc: Doc, kind: string, id: string): Sel {
  const there = (kind: NonNullable<Sel>['kind'], all: readonly { id: string }[] | undefined, id: string | undefined): Sel => (id !== undefined && all?.some(x => x.id === id) ? { kind, id } : null)
  const wire = (id?: string) => there('wire', doc.wires, id), connector = (id?: string) => there('connector', doc.connectors, id), node = (id?: string) => there('node', doc.topology.nodes, id)
  if (kind === 'wire') return wire(id)
  if (kind === 'segment') return there('segment', doc.topology.segments, id)
  if (kind === 'connector') return connector(id)
  if (kind === 'node') return node(id)
  if (kind === 'splice') return there('splice', doc.splices, id)
  if (kind === 'loose_end') return there('loose', doc.loose_ends, id)
  if (kind === 'cable') { const of = doc.wires.filter(w => w.cable === id); return wire((of.find(w => w.core !== 's') ?? of[0])?.id) }      // a shield says less of its cable
  if (kind === 'twist') return wire(doc.wires.find(w => w.twist === id)?.id)
  if (kind === 'mate') return connector(mateOf(doc, id)?.from)
  if (kind === 'finished_cable') {
    const ends = doc.finished_cables?.find(f => f.id === id)?.ends ?? []
    return connector(ends.find(connector)) ?? node(ends.find(node))
  }
  if (kind === 'label') {
    const where = doc.labels?.find(l => l.id === id)?.where ?? ''
    return there('segment', doc.topology.segments, where) ?? wire(where.replace(/\.(from|to)$/, ''))
  }
  return null
}
/** A mate has no id of its own: a problem names it by its two connectors, `J1-J2`. */
const mateOf = (doc: Doc, id: string) => doc.mates?.find(m => `${m.from}-${m.to}` === id || `${m.to}-${m.from}` === id)

/** Where a need is given: what to select, and the mark of the field in the inspector; or why there is none. */
export function placeOf(doc: Doc, need: Need): { at: NonNullable<Sel>; mark: string } | { none: string } {
  const what = said(need), { kind, id } = need
  let { field } = need
  if (!what) return { none: `The inspector has no field ${field} of a ${kind}.` }
  if (typeof what !== 'string') return { none: what[1] }
  const at = itemOf(doc, kind, id)
  if (!at) return { none: `There is no ${NAMES[kind]?.[0] ?? kind} ${id} to give it for.` }
  // what a wire is, its type, size and diameter, is one field
  if (kind === 'wire' && WIRE_IS.includes(field)) field = 'awg'
  const mate = kind === 'mate' && mateOf(doc, id)
  return { at, mark: sets(kind, mate ? `${mate.from}-${mate.to}` : id, field) }
}

/** One and several of a kind. What a person knows by its id alone, a wire or a pin, is called by it. */
const NAMES: Record<string, readonly [one: string, many: string, byId?: true]> = {
  wire: ['wire', 'wires', true], segment: ['run', 'runs', true], connector: ['connector', 'connectors', true], pin: ['pin', 'pins', true], splice: ['splice', 'splices', true],
  loose_end: ['loose end', 'loose ends', true], node: ['node', 'nodes', true], style: ['connector model', 'connector models'], cable: ['cable', 'cables'], finished_cable: ['finished cable', 'finished cables'], twist: ['twist', 'twists'],
  interface: ['board connector', 'board connectors'], binding: ['board connector', 'board connectors'], mate: ['mate', 'mates'], load: ['load', 'loads'], label: ['label', 'labels'],
}
export const join = (all: readonly string[]) => (all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all[all.length - 1]}` : all.join(''))
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

/** What it is called, as "Insulation diameter"; "" for a field not known here. */
export const called = (need: Need) => { const s = said(need); return s ? capital(typeof s === 'string' ? s : s[0]) : '' }

/** What is needed, in a line: "gauge and colour of W1, W2 and W3". Of more than `most` it says how many they are.
 *  "" where one of them is not known here: half of what is needed would mislead. */
export function needText(needs: readonly Need[], most = 6): string {
  const of = new Map<string, Set<string>>()                        // "wire gauge" -> the wires
  for (const n of needs) {
    const what = called(n), key = `${n.kind} ${what}`
    if (!what || !Object.hasOwn(NAMES, n.kind) || !n.id) return ''
    if (!of.has(key)) of.set(key, new Set())
    of.get(key)!.add(n.id)
  }
  const lines = new Map<string, string[]>()                        // the same wires -> gauge, colour
  for (const [key, ids] of of) {
    const kind = key.slice(0, key.indexOf(' ')), [one, many, byId] = NAMES[kind], all = [...ids]
    const who = all.length > most ? `${all.length} ${many}` : byId ? join(all) : `${all.length > 1 ? many : one} ${join(all)}`
    lines.set(who, [...lines.get(who) ?? [], key.slice(kind.length + 1).toLowerCase()])
  }
  return [...lines].map(([who, what]) => `${join(what)} of ${who}`).join('; ')
}

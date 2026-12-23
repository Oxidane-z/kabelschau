import FIELDS from '../../src/kabelschau/fields.json'
import { type Bounds, type Pose, BEND, LANE, distances, port, resample, route } from './routing'
import { type SystemGraph, type SystemView, readView } from './system'
import { type Calculations, type Figures, type Load, dropLoads, pruneLoads } from './calc'
import type { Build } from './build'
import { nextId } from './ids'
import { UNREAD, type Unread, plain, putBack, takeOut } from './unread'

// The design document (format 2, see docs/format-v2.md; format 3 when it records the boards it plugs
// into) and the pure edits the editor makes to it. Every edit returns a new Doc; nothing here mutates its input.

export type Pos = [number, number]

/** A connector model. `image` is a data URL of a photo or render; `pin_at` says where each pin is on
 *  it, as fractions of the image's width and height, so a pin can be pointed at on the real part. */
export interface Terminal { part: string; /** one AWG size, or the range [from, to] */ awg?: number | [number, number]
  /** the diameters over the insulation it takes, [from, to] in mm; [0, to] where only the largest is known */ od_mm?: [number, number]
  strip_mm?: number; seal?: string; maker?: string }
export interface Style { exit?: Exit;
  id: string; model?: string; pincount?: number
  image?: string; image_size?: [number, number]; pin_at?: Record<string, [number, number]>
  /** What to order: the maker and its part number; the crimp terminal and mating part if known. */
  maker?: string; part?: string; terminal?: string; mates?: string
  /** The crimp terminals this housing takes, each for a range of wire gauges. Where there is only
   *  one for every gauge, `terminal` (with `seal` and `strip_mm`) says the same in short. */
  terminals?: Terminal[]; seal?: string; plug?: string; strip_mm?: number
  /** True if the harness cannot be made by hand: it is bought as a finished cable assembly. */
  prebuilt?: boolean
  /** For a finished cable: the ways its two ends are joined; `to[i]` is the far pin for pin i + 1. */
  wirings?: { name: string; to: number[] }[]
  /** For a finished cable of shielded pairs: each pair's pins, and the pins tied to the pairs' shields. */
  pairs?: number[][]; shield_pins?: number[]; cable_type?: string
  /** For a connector with a fixed pinout (Qwiic, Grove): each pin's signal and wire colour, pin 1 first. */
  signals?: string[]; colors?: string[]
  /** The name of each cavity, cavity 1 first, where the housing names its pins (T, R, S): format 4. */
  pins?: string[]
  [k: string]: unknown
}
/** Two connectors mated with no wire between them: plugged together, or a ferrule put in a screw
 *  terminal. `pins` maps a pin of `from` to the pin of `to` it meets, which conduct; without it the
 *  two are mated as a whole and which pin meets which is not given. `direction` is which way it is
 *  drawn (WireViz's arrows); none if not given. */
export interface Mate { from: string; to: string; direction?: 'forward' | 'back' | 'both' | 'none'; pins?: Record<string, string | number>; [k: string]: unknown }
export type Exit = 'up' | 'right' | 'down' | 'left'
export interface Connector { id: string; label?: string; style?: string; model?: string; pincount?: number; pos?: Pos; exit?: Exit; rot?: number
  /** what is declared about its pins, for a connector that mates no board (src/kabelschau/erc.py) */ electrical?: PinRow[]
  [k: string]: unknown }
export interface TNode { id: string; pos?: Pos; [k: string]: unknown }
export interface Segment { id: string; between: [string, string]; length_mm?: number | null; covering?: string; /** what the covering is ordered as */ covering_maker?: string; covering_part?: string; /** the bend radius it is installed at */ bend_radius_mm?: number
  /** how far building it is, one of STATUSES in build.ts or any other word */ status?: string
  /** Where the run is folded over, as a flat cable is: it turns a right angle there and its wires come out in the opposite order. */
  fold?: Pos; [k: string]: unknown }
export interface Splice { id: string; at: string; label?: string; [k: string]: unknown }
/** A wire end that goes to no pin, by its id (src/kabelschau/loose.py): it hangs at the node or connector
 *  `at`. What is not known of it is left out, and shown as not given. See loose.ts. */
export interface LooseEnd { id: string; at: string; /** cut, stripped, tinned, soldered or insulated */ finish?: string
  /** how much of the conductor is bared */ strip_mm?: number; /** what it is joined to outside the harness */ goes_to?: string; [k: string]: unknown }
export interface Wire extends Figures { id: string; from: string; to: string; signal?: string; color?: string; awg?: number
  /** the size as a cross-section in mm², instead of `awg` */ mm2?: number; cable?: string
  /** which core of its cable this wire is, counted from 1, or `s` for its shield */ core?: number | 's'; via?: string[]; extra_mm?: number
  /** what a wire cut from a reel is ordered as; a core of a cable is bought with it */ maker?: string; part?: string; [k: string]: unknown }
/** A multi-core cable that wires can belong to (by its id, in their `cable`). */
export interface Cable extends Figures { id: string; type?: string; shield?: boolean; twisted?: boolean; /** its two cores are a differential pair */ pair?: boolean
  /** what to order: the maker and its part number */ maker?: string; part?: string
  /** how many cores it is bought with, used or not */ cores?: number
  /** each end of its shield that is not a wire of the cable (format 4) */ shield_ends?: ShieldEnd[]; [k: string]: unknown }
/** One end of a cable's shield: terminated on a pin or a splice (`to`, with the `terminal` crimped on
 *  it if one is named), or insulated and left floating (`insulated`). `at` is the node that end of the
 *  cable is at; a terminated end is at its pin's connector unless it says otherwise. An end a cable
 *  does not list is not given. A shield joined at both ends is a wire of the cable, `core: s`. */
export interface ShieldEnd { to?: string; at?: string; insulated?: boolean; terminal?: string; [k: string]: unknown }
/** A cable bought ready-made (src/kabelschau/bought.py, format 5): one thing to buy, with the connectors
 *  on it and the nodes where it ends in bare leads (`ends`), and all that is between them. */
export interface FinishedCable { id: string; ends: string[]; maker?: string; part?: string; /** the length it is ordered in */ length_mm?: number; [k: string]: unknown }

/** A printed label on a segment (`where: S3`) or on one end of a wire (`where: W7.from`). `at_mm` is how
 *  far along it sits: from the segment's first end, or from that end of the wire. In `text`,
 *  words in braces are filled in: {wire} {signal} {here} {there} {from} {to} {segment}
 *  {part_number} {revision} {name}. */
export interface Label { id: string; text: string; where: string; at_mm?: number; kind?: 'flag' | 'sleeve' | 'wrap'; part?: string; maker?: string; [k: string]: unknown }
export const LABEL_KINDS = ['flag', 'sleeve', 'wrap'] as const

/** What a person declares about a pin for the electrical rules (src/kabelschau/erc.py), each optional:
 *  what it is, the voltages it puts on its net or is rated for, its supply domain, how it drives, the
 *  differential pair it is half of, the pull-up its board has on it, and its logic levels. */
export const PIN_ROLES = ['supply-out', 'supply-in', 'ground', 'output', 'input', 'bidirectional', 'passive', 'nc'] as const
export const PIN_DRIVES = ['push-pull', 'open-drain', 'tri-state'] as const
export const PIN_DATA = ['role', 'volts', 'domain', 'drive', 'pair', 'polarity', 'pull_up', 'voh', 'vol', 'vih', 'vil'] as const
export interface PinData { role?: typeof PIN_ROLES[number]; /** [min, max], or one number for both */ volts?: number | [number, number]
  domain?: string; drive?: typeof PIN_DRIVES[number]; pair?: string; polarity?: 'P' | 'N'
  /** what its pull-up pulls up to, or true where there is one and that is not known */ pull_up?: true | { volts?: number | [number, number]; domain?: string }
  /** the lowest high and the highest low it drives, in volts */ voh?: number; vol?: number
  /** the level it reads as a high from, and as a low up to */ vih?: number; vil?: number }
/** Voltages for a person, "3.3 V" or "3.2 to 3.4 V", and as typed: a number, or two with "to" or "-"
 *  between. `null` for text that is neither. */
export const voltsText = (v: number | [number, number] | undefined) => v == null ? '' : !Array.isArray(v) ? `${v} V`
  : v[0] === v[1] ? `${v[0]} V` : `${v[0]} to ${v[1]} V`
export function readVolts(text: string): number | [number, number] | null {
  const m = /^([+-]?\d+(?:\.\d+)?)(?:\s*(?:to|-|–)\s*([+-]?\d+(?:\.\d+)?))?\s*V?$/i.exec(text.trim())
  if (!m) return null
  const [a, b] = [Number(m[1]), Number(m[2] ?? m[1])]
  return a > b ? null : a === b ? a : [a, b]
}
/** What a pin's type on its board usually means here. Only a hint to the person: nothing is declared from it. */
export const TYPE_HINTS: Record<string, string> = { input: 'input', output: 'output, push-pull', bidirectional: 'bidirectional', tri_state: 'output, tri-state',
  open_collector: 'output, open-drain', power_in: 'supply-in or ground', power_out: 'supply-out', no_connect: 'nc' }
/** A pin of a connector that mates no board, and what is declared about it. */
export interface PinRow extends PinData { pin: string; [k: string]: unknown }
/** One pin of a board connector as the board was read (src/kabelschau/kicad.py): its net (`auto`: named by
 *  the board's program, where the name does not show it), or `nc`
 *  where the board marks it not connected, or `nets` where its sources disagree. Pin names are text.
 *  `was`: its function or type before a revised board's was taken, until a person confirms the change.
 *  What a person declares about it (PinData) is kept with it. */
export interface BoardPin extends PinData { pin: string; net?: string; auto?: boolean; nc?: boolean; nets?: string[]; function?: string; type?: string
  was?: { function?: string; type?: string }; [k: string]: unknown }
/** A connector on a board: what the board said about it when it was read. The board's own connector
 *  is not a harness part; the harness connector bound to it is. `dnp`: for each file read, whether
 *  the board leaves it out (true) or fits it (false); not there where no file could say. */
export interface Interface { id: string; ref?: string; uuid?: string; footprint?: string; part?: string; maker?: string; value?: string
  dnp?: Record<string, boolean>
  pins?: BoardPin[]; /** pads that are not pins: mounting tabs and holes */ mechanical?: string[]; [k: string]: unknown }
/** Whether the board fits a board connector, as the design records it (rules.dnp_state in src/kabelschau/rules.py). */
export function fitting(iface: Pick<Interface, 'dnp'>): 'yes' | 'no' | 'conflict' | 'unknown' {
  const dnp: unknown = iface.dnp
  if (typeof dnp === 'boolean') return dnp ? 'yes' : 'no'
  const said = new Set(dnp && typeof dnp === 'object' ? Object.values(dnp).filter(v => typeof v === 'boolean') : [])
  return !said.size ? 'unknown' : said.size > 1 ? 'conflict' : said.has(true) ? 'yes' : 'no'
}
export interface Device { id: string; name?: string; source?: Record<string, unknown>; sources?: Record<string, unknown>[]; interfaces?: Interface[]; [k: string]: unknown }
/** A harness connector that plugs into a board interface; `pins` maps board pin to harness pin. */
export interface Binding { interface: string; connector: string; pins?: Record<string, number>; [k: string]: unknown }
/** The board connector a harness connector plugs into, if the design records one. */
export function mateOf(doc: Doc, connector: string): { binding: Binding; device: Device; iface: Interface } | undefined {
  const binding = doc.bindings?.find(b => b.connector === connector)
  for (const device of binding ? doc.devices ?? [] : []) {
    const iface = device.interfaces?.find(i => i.id === binding!.interface)
    if (iface) return { binding: binding!, device, iface }
  }
  return undefined
}
/** Where a pin's declared data is kept: a board pin (its interface and board pin), or a pin of a
 *  connector that mates no board (the connector and its harness pin). */
export type PinPlace = { interface: string; pin: string } | { connector: string; pin: string }
/** Whether two texts name one pin of a connector: `01` and `1` do, and so do `T` and `1` where its model names pin 1 T. */
const samePin = (doc: Doc, c: Connector, a: unknown, b: string) => String(a) === b || (cavityOf(doc, c, String(a)) || a) === cavityOf(doc, c, b)
const declaredOf = (rec: Record<string, unknown> | undefined): PinData =>
  Object.fromEntries(PIN_DATA.filter(k => rec?.[k] != null && rec[k] !== '').map(k => [k, rec![k]])) as PinData

/** What is declared about a pin, as the design keeps it. */
export function pinData(doc: Doc, at: PinPlace): PinData {
  if ('interface' in at) {
    for (const d of doc.devices ?? []) for (const i of d.interfaces ?? []) if (i.id === at.interface) return declaredOf(i.pins?.find(p => p.pin === at.pin))
    return {}
  }
  const c = doc.connectors.find(c => c.id === at.connector)
  return declaredOf(c?.electrical?.find(r => samePin(doc, c, r.pin, at.pin)))
}

/** `rec` with what is declared in `patch` changed (undefined or '' takes a value away), the declared
 *  values after the others in their documented order, so that a file says them the same way each time. */
function declared<T extends Record<string, unknown>>(rec: T, patch: Partial<PinData>): T {
  const next: Record<string, unknown> = { ...rec, ...patch }
  const rest = Object.fromEntries(Object.entries(next).filter(([k]) => !(PIN_DATA as readonly string[]).includes(k)))
  const said = PIN_DATA.filter(k => next[k] != null && next[k] !== '').map(k => [k, next[k]])
  return { ...rest, ...Object.fromEntries(said) } as T
}

/** The design with what is declared about one pin changed. A connector's row for a pin goes when
 *  nothing is declared in it, and `electrical` when no row is left. */
export function declarePin(doc: Doc, at: PinPlace, patch: Partial<PinData>): Doc {
  if ('interface' in at) {
    return { ...doc, devices: (doc.devices ?? []).map(d => !d.interfaces?.some(i => i.id === at.interface) ? d : {
      ...d, interfaces: d.interfaces.map(i => i.id !== at.interface ? i : { ...i, pins: (i.pins ?? []).map(p => p.pin === at.pin ? declared(p, patch) : p) }) }) }
  }
  return { ...doc, connectors: doc.connectors.map(c => {
    if (c.id !== at.connector) return c
    const rows = c.electrical ?? []
    const row = declared(rows.find(r => samePin(doc, c, r.pin, at.pin)) ?? { pin: at.pin }, patch)
    const kept = rows.some(r => samePin(doc, c, r.pin, at.pin)) ? rows.map(r => (samePin(doc, c, r.pin, at.pin) ? row : r)) : [...rows, row]
    const electrical = kept.filter(r => Object.keys(r).some(k => k !== 'pin'))
    const { electrical: _e, ...rest } = c
    return electrical.length ? { ...rest, electrical } : rest
  }) }
}

/** The format a design is written in, as src/kabelschau/design.py format_version: 5 when it has cables
 *  that are bought finished, 4 when a cable
 *  lists the ends of its shield or a model names its pins, else 3 when it records boards; what an
 *  older Kabelschau would lose, so that it refuses the file instead. */
export function formatOf(doc: { [k in 'devices' | 'bindings' | 'cables' | 'styles' | 'mates' | 'finished_cables']?: unknown }): 2 | 3 | 4 | 5 {
  const said = (v: unknown) => v != null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length)
  const listed = (items: unknown, field: string) => Array.isArray(items) && items.some(x => plain(x) && said(x[field]))
  return said(doc.finished_cables) ? 5 : listed(doc.cables, 'shield_ends') || listed(doc.styles, 'pins') || said(doc.mates) ? 4 : said(doc.devices) || said(doc.bindings) ? 3 : 2
}
/** The shields terminated on each pin or splice at one end only, as `W1.s`, by the pin (its cavity,
 *  see `pinKey`) or splice they are on. */
const shieldLists = new WeakMap<Cable[], { styles: Style[]; connectors: Connector[]; m: Map<string, string[]> }>()
export function shieldEnds(doc: Pick<Doc, 'cables' | 'styles' | 'connectors' | 'splices'>): Map<string, string[]> {
  const cables = doc.cables ?? NO_CABLES, kept = shieldLists.get(cables)
  if (kept && kept.styles === doc.styles && kept.connectors === doc.connectors) return kept.m
  const m = new Map<string, string[]>()
  for (const c of cables) for (const e of c.shield_ends ?? []) {
    if (e.to == null || e.to === '') continue
    const at = pinKey(doc, String(e.to))
    m.set(at, [...(m.get(at) ?? []), `${c.id}.s`])
  }
  shieldLists.set(cables, { styles: doc.styles, connectors: doc.connectors, m })
  return m
}
const NO_CABLES: Cable[] = []

export interface Doc {
  kabelschau: 2 | 3 | 4 | 5
  name: string
  assembly?: { id: string; name: string; network: string; networks: string[] }
  styles: Style[]
  connectors: Connector[]
  /** Any other keys a file's topology has are kept as they are. */
  topology: { nodes: TNode[]; segments: Segment[]; [k: string]: unknown }
  splices: Splice[]
  loose_ends?: LooseEnd[]
  wires: Wire[]
  cables?: Cable[]
  finished_cables?: FinishedCable[]
  /** Extra length added to every cut: a percentage, and a fixed amount at each end. */
  allowance?: { per_end_mm?: number; percent?: number }
  /** The drawing's title block, and notes printed on it. */
  meta?: { part_number?: string; revision?: string; author?: string; date?: string; /** what a length may be off by, as printed */ length_tolerance?: string; /** the standard and class to build to, as printed */ workmanship?: string; notes?: string[] | string; [k: string]: unknown }
  /** Extra lines for the bill of materials: ties, labels, tape. */
  parts?: { item?: string; part?: string; maker?: string; qty?: number; unit?: string; note?: string; /** the system network it is for, where the design is split into them */ network?: string }[]
  labels?: Label[]
  /** The boards the harness plugs into, and which connector mates which of their connectors (format 3). */
  devices?: Device[]
  bindings?: Binding[]
  /** Where the System view draws each board and loose connector: layout only, like `pos`. */
  system_view?: SystemView
  /** A person's confirmations of review findings of the electrical rules: each holds only while the checks find exactly it. */
  confirmations?: Confirmation[]
  /** A person's review of the design: it holds only while the design, the rules and the exceptions are those reviewed. */
  review?: ReviewRecord
  /** The release this design is a new revision of. */
  parent?: ParentRecord
  /** Connectors mated to each other with no wire between them (format 4). */
  mates?: Mate[]
  /** Currents through known pins, for the voltage drop and loss in the wires (src/kabelschau/calc.py). */
  loads?: Load[]
  /** Sections of a file this editor does not know (notes of its own, a revision log): written back
   *  after the known ones, and handed to the engine as the file has them. */
  extra?: Record<string, unknown>
  /** The highest number of each kind of id that something deleted here had, by its prefix (`S: 3`), so
   *  that no new item takes it (ids.ts). Kept with the browser's draft, never in a file. */
  last?: Record<string, number>
  /** What the file has that the editor cannot use, to be put back where it was (unread.ts). */
  unread?: Unread[]
}

export type Sel =
  | { kind: 'connector' | 'node' | 'segment' | 'splice' | 'loose' | 'wire' | 'pin'; id: string }
  | null

// What the Python engine derives from a Doc (Design.report()).
/** Who confirmed a review finding of the electrical rules, why, and exactly what (its rule and fingerprint). */
export interface Confirmation { rule: string; wires: string[]; fingerprint: string; by: string; why: string; date?: string; [k: string]: unknown }
/** Who reviewed a design, why, and of exactly what: ids of what is made and of the rules, and the exceptions
 *  confirmed then (src/kabelschau/revision.py). */
export interface ReviewRecord { by: string; why: string; date?: string; fingerprint: string; rules: string; exceptions?: Confirmation[]; [k: string]: unknown }
/** A release by its name and revision, and the checksums of its source file and package. */
export interface ParentRecord { name?: string; revision: string; source_sha256?: string; package_sha256?: string; [k: string]: unknown }
/** A finding as the release lists it. */
export interface Finding { rule: string; severity: 'block' | 'review'; where: string; wires: string[]; message: string; fingerprint: string
  confirmed?: { by: string; why: string; date: string } }
/** Whether the design may be made (Design.release): what stands in the way, what is confirmed, which confirmations are void. */
export interface Release { formal: boolean; faults: number; blocking: Finding[]; review: Finding[]; confirmed: Finding[]
  void: { index: number; rule: string; wires: string[]; fingerprint: string; by: string; why: string; date: string; reason: string }[]
  /** short, for a stamp: "2 to fix, 1 to confirm" */ summary: string; /** a sentence, "" when it may be made */ message: string
  /** where it stands on the way to a release, the next state and what that needs, a sentence each
   *  (src/kabelschau/revision.py standing; a release itself is kept beside the designs, see releases.ts) */
  state?: 'draft' | 'checked' | 'reviewed'; next?: 'checked' | 'reviewed' | 'released'; needs?: string[]
  /** what a review of it now would be of: an id of what decides what is made, and one of the rules */ fingerprint?: string; rules?: string
  reviewed?: { by: string; why: string; date: string; fingerprint: string; rules: string; exceptions: Confirmation[]
    state: 'holds' | 'void' | 'bad'; reason: string } | null
  revision?: string; parent?: ParentRecord | null }
export interface Issue { level: 'error' | 'warning'; code: string; where: string; message: string
  /** what an electrical rule found (src/kabelschau/rules.py): the rule, how it blocks, the wires and board pins of
   * the net, each name it is given and where that came from, and a fingerprint of exactly what was found */
  rule?: string; severity?: 'block' | 'review'; wires?: string[]; refs?: string[]; fingerprint?: string
  endpoints?: { at: string; device: string | null; interface: string | null; ref: string; pin: string; wires: string[] }[]
  /** what each pin or board connector is given as, and by whom: the board (its net, its pin type, whether it
   *  is fitted, what it mates), a wire's signal, or a person's declaration */
  evidence?: { basis: 'board' | 'signal' | 'fitting' | 'pin' | 'mating' | 'declared' | 'bend' | 'terminal' | 'none'; name?: string; net?: string
    role?: string | null; why?: string; at?: string; wire?: string; device?: string | null; ref?: string; pin?: string; file?: string
    version?: string; type?: string; [k: string]: unknown }[]
  /** the net it is on (and every net on its way, where a board carries it on), and for a finding about two
   *  pins, the pins, splices and wires between them */
  net?: string; nets?: string[]; path?: FindingPath }
/** The way between two pins: `mates` are the pins mated with no wire on it, `boards` the boards it goes
 *  through by their own copper, each with its net and the two pins it goes in and out by. */
export interface FindingPath { from: string; to: string; nodes: string[]; wires: string[]; mates?: string[]
  boards?: { device: string; net: string; from: string; to: string }[] }
/** That way in words: "a-J1.1 – W1 – hub-J1.1 – board hub (SIG) – hub-J2.1 – W3 – c-J1.1". */
export function pathText(p: FindingPath): string {
  const wires = [...p.wires], mates = new Set(p.mates)
  return p.nodes.map((n, i) => {
    const next = p.nodes[i + 1]
    if (next === undefined) return n
    const board = p.boards?.find(b => b.from === n && b.to === next)
    return `${n} – ${board ? `board ${board.device} (${board.net})` : mates.has(`${n}=${next}`) || mates.has(`${next}=${n}`) ? 'mated' : wires.shift() ?? ''} – `
  }).join('')
}
export interface Net { name: string; pins: string[]; splices: string[]; /** the loose ends in it */ loose?: string[]; wires: string[]; signals: string[]
  /** the cables whose shield is terminated in this net at one end only */ shields?: string[] }
/** A wire's size: `awg` and `mm2` as numbers (null where not given), and `gauge` as text, such as AWG 24 or 0.5 mm². */
export interface Gauge { awg: number | null; mm2: number | null; gauge: string }
export interface CutRow extends Gauge { wire: string; signal: string; color: string; cable: string; from: string; to: string; length_mm: number | null; cut_mm: number | null; route: string; from_terminal: string; to_terminal: string
  /** inside a finished cable, a core of a cable, or cut on its own */ class?: 'inside' | 'core' | 'loose' }
/** What to do to one end of a wire. `at` is its pin or splice; `shared` the other wires in the same terminal. */
export interface EndRow extends Gauge { wire: string; /** a shield terminated at one end only has its own row, `W1.s` */ end: 'from' | 'to' | 'shield'; at: string; signal: string; color: string; terminal: string; seal: string; strip_mm: number | null; shared: string
  /** what `at` is, and of a loose end what is known of it: its `finish` is "not given" where nothing is said */
  kind?: 'pin' | 'splice' | 'loose'; finish?: string; goes_to?: string }
/** A label as printed: its text filled in, and where it sits along its segment or wire. */
export interface LabelRow { label: string; text: string; kind: string; where: string; at_mm: number | null; run_mm: number | null; part: string; maker: string }
export interface Report {
  issues: Issue[]
  release?: Release
  nets: Net[]
  routes: Record<string, string[] | null>
  segment_load: Record<string, string[]>
  double_crimps: Record<string, string[]>
  cut_list: CutRow[]
  /** wires inside a finished cable assembly: in the cut list's table, but not cut */
  prebuilt_wires?: string[]
  /** the rows of `cables` that are cut here: not one inside a finished assembly */ cut_cables?: Report['cables']
  cut_summary: (Gauge & { color: string; maker: string; part: string; wires: number; total_mm: number; unknown: number })[]
  segments: Record<string, { wires: number; diameter_mm: number; min_bend_mm: number }>
  coverings: { covering: string; maker: string; part: string; segments: string[]; total_mm: number; unknown: number }[]
  cables: { cable: string; type: string; shield: boolean; twisted: boolean; wires: string[]; length_mm: number | null; cut_mm: number | null }[]
  bom: BomRow[]
  test_table: { net: string; from: string; to: string; expect: string; /** how a loose end is reached, "" between pins */ probe?: string }[]
  /** one row per net of several pins: its first pin must be joined to no other net */ isolation: { net: string; from: string; to: string; expect: string; probe?: string }[]
  ends: EndRow[]
  /** each empty cavity its model names a plug for */ plugs: { end: 'plug'; at: string; plug: string; maker: string }[]
  labels: LabelRow[]
  /** boards, harness and wires as one connectivity graph (src/kabelschau/system.py) */
  system?: SystemGraph
  /** voltage drop and loss, wire mass, bundle diameters and bend radii (src/kabelschau/calc.py) */
  calculations?: Calculations
  /** what a harness maker needs for a quote and the design does not say (src/kabelschau/quote.py) */ missing_for_quote?: MissingForQuote[]
  /** how far building is, by segment and network (src/kabelschau/progress.py) */ build?: Build
}
/** `need` is what is missing (length, gauge, part number, ...), `where` the ids it is about, `confirmed` who settled it otherwise, or ''. */
export interface MissingForQuote { need: string; code: string; where: string[]; message: string; confirmed: string }
/** `find` numbers the rows as the drawing's balloons do; `refs` lists where the row is used. `missing` is
 *  what is still to be given before it can be ordered; `finished`, a cable bought ready-made. */
export interface BomRow { finished: boolean; length_mm: number | null; unknown: number; missing: ('part' | 'length')[]; find: number; refs: string[]; kind: string; item: string; maker: string; part: string; qty: number; unit: string; note: string }

// ---- geometry ----------------------------------------------------------------------------------
// A connector is drawn as its body (its picture, or a generated housing when it has none). `pos` is
// the body's top-left corner. Wires leave each pin, gather at the "throat" a little way out along the
// connector's exit direction, and run from there along the segments.
export const PANEL_W = 176      // floating pin table
export const ROW = 20
export const PANEL_HEAD = 24
const IMG_MAX_W = 150, IMG_MAX_H = 120, CAVITY = 16, PIN_GAP = 18, IMG_CAP_W = 440, IMG_CAP_H = 340
export const THROAT = 34

const DIRS: Record<Exit, Pos> = { up: [0, -1], right: [1, 0], down: [0, 1], left: [-1, 0] }
export const styleOf = (doc: Doc, c: Connector): Style | undefined => doc.styles.find(s => s.id === c.style)

const ORDER: Exit[] = ['up', 'right', 'down', 'left']        // clockwise
/** A model that fixes which way its cable leaves: it has a picture, or says so. */
const fixedModel = (doc: Doc, c: Connector): Style | undefined => {
  const st = styleOf(doc, c)
  return st && (st.exit || (st.image && st.image_size)) ? st : undefined
}
/** Quarter turns clockwise that a connector is rotated by (0-3). Only a connector with such a model
 *  has a rotation; a plain one just has a side its wires leave from. */
export function turns(doc: Doc, c: Connector): number {
  return fixedModel(doc, c) ? ((Math.round(Number(c.rot ?? 0) / 90) % 4) + 4) % 4 : 0
}

/** The side a connector's wires leave from. With a pictured model: where the cable leaves the
 *  picture, turned by the connector's rotation. Otherwise the connector's own `exit`. */
export function exitOf(doc: Doc, c: Connector): Exit {
  const st = fixedModel(doc, c)
  if (st) return ORDER[(Math.max(0, ORDER.indexOf(st.exit ?? 'up')) + turns(doc, c)) % 4]
  return c.exit && c.exit in DIRS ? c.exit : 'up'
}
export const exitDir = (doc: Doc, c: Connector): Pos => DIRS[exitOf(doc, c)]
/** True if nothing says which way this connector's wires leave, so the editor may choose. */
const undecided = (doc: Doc, c: Connector) => !c.exit && !fixedModel(doc, c)

/** Where a pin is marked on its model's picture: by its name, or by the number of its cavity (`i` from 0). */
const markOf = (style: Style | undefined, pin: string, i: number): [number, number] | undefined =>
  style?.pin_at?.[pin] ?? style?.pin_at?.[String(i + 1)]

// Styles are immutable. Compute the quadratic pin-distance check once per model.
const imageSizes = new WeakMap<Style, { w: number; h: number }>()
/** Drawn size of a style's picture, or null if it has none. */
export function imageBox(style: Style | undefined): { w: number; h: number } | null {
  if (!style?.image || !style.image_size) return null
  const cached = imageSizes.get(style)
  if (cached) return cached
  const [w, h] = style.image_size
  let k = Math.min(IMG_MAX_W / w, IMG_MAX_H / h)
  // fine-pitch parts are drawn larger, until their pins stand clear of each other and a wire from a
  // row behind can pass between two pins of the row in front
  const near = nearest(Object.values(style.pin_at ?? {}).map(([fx, fy]) => [fx * w, fy * h] as Pos))
  if (near * k < PIN_GAP) k = Math.min(PIN_GAP / near, IMG_CAP_W / w, IMG_CAP_H / h)
  const size = { w: Math.round(w * k), h: Math.round(h * k) }
  imageSizes.set(style, size)
  return size
}
/** The smallest distance between any two of some points (infinite for fewer than two). */
function nearest(pts: Pos[]): number {
  let best = Infinity
  for (let i = 0; i < pts.length; i++) for (let j = 0; j < i; j++) best = Math.min(best, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]))
  return best
}
/** How far apart a connector's closest pins are drawn, and the radius of the dot each gets: smaller
 *  where pins are close, so that numbers never overlap. */
export function pinSpacing(doc: Doc, c: Connector): number {
  const style = styleOf(doc, c), box = imageBox(style)
  if (!box) return CAVITY
  return nearest(Object.values(style!.pin_at ?? {}).map(([fx, fy]) => [fx * box.w, fy * box.h] as Pos))
}
export const pinRadius = (spacing: number) => Math.max(3.4, Math.min(6.6, spacing / 2 - 2.8))

/** Size of a connector's body, unrotated. A generated housing lies across its exit direction, one
 *  cavity per pin. */
export function bodySize(style: Style | undefined, pins: number, exit: Exit): { w: number; h: number } {
  const img = imageBox(style)
  if (img) return img
  const long = pins * CAVITY + 14, short = 38
  return exit === 'up' || exit === 'down' ? { w: long, h: short } : { w: short, h: long }
}
/** Size of a connector's body as drawn: a quarter or three-quarter turn swaps width and height. */
export function bodyOf(doc: Doc, c: Connector): { w: number; h: number } {
  const b = bodySize(styleOf(doc, c), pinsOf(doc, c).length, exitOf(doc, c))
  return turns(doc, c) % 2 ? { w: b.h, h: b.w } : b
}

/** Where pin number `index` (0-based, of `count`) sits on the body, relative to its top-left corner. */
export function pinLocal(doc: Doc, c: Connector, pin: string, index: number, count: number): Pos {
  const style = styleOf(doc, c), { w, h } = bodyOf(doc, c)
  if (imageBox(style)) {
    // position on the unrotated picture, as fractions; then turn it with the connector
    let [fx, fy] = markOf(style, pin, index) ?? [(index + 1) / (count + 1), 0.62]
    for (let i = turns(doc, c); i > 0; i--) [fx, fy] = [1 - fy, fx]
    return [fx * w, fy * h]
  }
  // a generated housing: pin 1 is on the left when the wires leave upwards, and turns with them
  const along = 7 + CAVITY / 2 + index * CAVITY
  switch (exitOf(doc, c)) {
    case 'up': return [along, h / 2]
    case 'right': return [w / 2, along]
    case 'down': return [w - along, h / 2]
    case 'left': return [w / 2, h - along]
  }
}

export function pinWorld(doc: Doc, key: string): Pos | null {
  const id = pinConnector(key), c = doc.connectors.find(c => c.id === id)
  if (!c) return null
  const pins = pinsOf(doc, c), i = pins.indexOf(pinName(pinKey(doc, key)))
  if (i < 0) return null
  const [x, y] = c.pos ?? [0, 0], l = pinLocal(doc, c, pins[i], i, pins.length)
  return [x + l[0], y + l[1]]
}

/** Where a connector's wires gather before running off along its segments. */
export function throat(doc: Doc, c: Connector): Pos {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0], d = exitDir(doc, c)
  return [x + w / 2 + d[0] * (w / 2 + THROAT), y + h / 2 + d[1] * (h / 2 + THROAT)]
}

// Separate runs sharing a large connector where their own pin groups emerge.
// A through route or a splice without a pin group still uses the common throat.
function pinGroupPort(doc: Doc, c: Connector, seg: Segment): Pos {
  const p = throat(doc, c)
  if (!doc.topology.segments.some(s => s.id !== seg.id && s.between.includes(c.id))) return p
  const axis = exitDir(doc, c)[0] ? 1 : 0
  const other = seg.between.find(id => id !== c.id)
  let sum = 0, count = 0
  for (const w of doc.wires) {
    const from = pinConnector(w.from) === c.id
    if (!from && pinConnector(w.to) !== c.id) continue
    if (w.via?.length ? w.via[from ? 0 : w.via.length - 1] !== seg.id
      : pinConnector(from ? w.to : w.from) !== other) continue
    const pin = pinWorld(doc, from ? w.from : w.to)
    if (pin) { sum += pin[axis]; count++ }
  }
  if (count) p[axis] = sum / count
  return p
}

function runPort(doc: Doc, c: Connector, seg: Segment): Pos {
  const runs = doc.topology.segments.filter(s => s.between.includes(c.id))
  if (runs.length < 2) return throat(doc, c)
  const p = pinGroupPort(doc, c, seg)
  // Two rows can put several pin groups on almost the same axis. Give each
  // direct cable its own exit strip in the physical order of the groups.
  const axis = exitDir(doc, c)[0] ? 1 : 0
  if (runs.length >= 3 && runs.every(s => doc.wires.some(w => w.via?.length === 1 && w.via[0] === s.id))) {
    const order = runs.map(s => ({ id: s.id, at: pinGroupPort(doc, c, s)[axis] })).sort((a, b) => a.at - b.at)
    if (order.some((v, i) => i && v.at - order[i - 1].at < 26)) {
      const { w, h } = bodyOf(doc, c)
      const offset = (order.findIndex(s => s.id === seg.id) + 0.5) / order.length - 0.5
      p[axis] = throat(doc, c)[axis] + offset * (axis ? h : w)
    }
  }
  return p
}

/** A connector's pins as its pin table lists them: one line per position along the housing, with a
 *  column for each row of pins, so a two-row part reads as two columns (1 | 2, 3 | 4 for a zigzag
 *  count). The column of pin 1 comes first and the lines start from pin 1's end. */
export function pinGrid(doc: Doc, c: Connector): string[][] {
  const pins = pinsOf(doc, c), style = styleOf(doc, c)
  const single = pins.map(p => [p]), marks = pins.map((p, i) => [p, markOf(style, p, i)] as const)
  if (marks.some(([, m]) => !m)) return single
  const at = Object.fromEntries(marks) as Record<string, [number, number]>
  const ys = pins.map(p => at[p][1]), span = Math.max(...ys) - Math.min(...ys)
  const rows: string[][] = []
  for (const p of [...pins].sort((a, b) => at[a][1] - at[b][1])) {
    const row = rows[rows.length - 1]
    if (row && at[p][1] - at[row[row.length - 1]][1] < Math.max(0.02, span * 0.2)) row.push(p); else rows.push([p])
  }
  if (rows.length < 2 || rows.length > 4 || rows.some(r => r.length !== rows[0].length)) return single
  for (const r of rows) r.sort((a, b) => at[a][0] - at[b][0])
  const first = rows.find(r => r.includes(pins[0]))!
  if (first.indexOf(pins[0]) > first.length / 2) for (const r of rows) r.reverse()
  rows.sort((a, b) => pins.indexOf(a[0]) - pins.indexOf(b[0]))
  return rows[0].map((_, i) => rows.map(r => r[i]))
}
const PANEL_COL = 150       // a column of a pin table that has several
/** Size of a connector's pin table, and the width of each of its columns. */
export function panelBox(doc: Doc, c: Connector): { w: number; h: number; col: number; grid: string[][] } {
  const grid = pinGrid(doc, c), cols = grid[0]?.length ?? 1, col = cols > 1 ? PANEL_COL : PANEL_W
  return { w: col * cols, h: PANEL_HEAD + grid.length * ROW + 6, col, grid }
}

/** Top-left corner of a connector's floating pin table: on the side its wires do not leave from. */
export function panelPos(doc: Doc, c: Connector): Pos {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0]
  const { w: pw, h: ph } = panelBox(doc, c), gap = 18
  switch (exitOf(doc, c)) {
    case 'up': return [x + w / 2 - pw / 2, y + h + gap]
    case 'down': return [x + w / 2 - pw / 2, y - gap - ph]
    case 'left': return [x + w + gap, y + h / 2 - ph / 2]
    case 'right': return [x - gap - pw, y + h / 2 - ph / 2]
  }
}

/** Everything a connector occupies on the canvas (body, throat, pin table): [x0, y0, x1, y1]. */
export function footprint(doc: Doc, c: Connector): [number, number, number, number] {
  const { w, h } = bodyOf(doc, c), [x, y] = c.pos ?? [0, 0], t = throat(doc, c), p = panelPos(doc, c)
  const { w: pw, h: ph } = panelBox(doc, c)
  return [Math.min(x, t[0], p[0]), Math.min(y - 22, t[1], p[1]),
          Math.max(x + w, t[0], p[0] + pw), Math.max(y + h, t[1], p[1] + ph)]
}

export type Curve = [Pos, Pos, Pos, Pos]
const PARALLEL_GAP = 90     // how far apart the control points of parallel runs are pushed

/** The two ends of a run as poses: where it starts and the way it sets off, where it ends and the
 *  way it arrives. Out of a connector it heads along the connector's exit. At a branch node the runs
 *  share one axis (the node's main line through its neighbours), so the trunk carries straight on
 *  and a branch peels away from it instead of meeting it at a corner. Given the housings, a
 *  connector's end is its port, drawn in where another part stands close in front of it. `bow` is
 *  how far this run is pushed aside to part it from others between the same two ends. */
function runEnds(doc: Doc, seg: Segment, boxes?: readonly Bounds[]): { a: Pose; b: Pose; bow: Pos } | null {
  const at = (id: string): Pos | null => {
    const c = doc.connectors.find(c => c.id === id)
    if (c) return runPort(doc, c, seg)
    const n = doc.topology.nodes.find(n => n.id === id)
    return n ? (n.pos ?? [0, 0]) : null
  }
  const leave = (id: string, p: Pos, other: Pos): Pos => {
    const c = doc.connectors.find(c => c.id === id)
    if (c) return exitDir(doc, c)
    const dx = other[0] - p[0], dy = other[1] - p[1], d = Math.hypot(dx, dy) || 1
    let xx = 0, xy = 0, yy = 0
    for (const s of doc.topology.segments) {
      if (!s.between.includes(id)) continue
      const q = at(s.between[0] === id ? s.between[1] : s.between[0])
      if (!q) continue
      const ex = q[0] - p[0], ey = q[1] - p[1], l = Math.hypot(ex, ey) || 1
      xx += (ex / l) ** 2; xy += (ex / l) * (ey / l); yy += (ey / l) ** 2
    }
    const th = 0.5 * Math.atan2(2 * xy, xx - yy)
    const along = Math.cos(th) * (dx / d) + Math.sin(th) * (dy / d)
    const sign = along >= 0 ? 1 : -1, w = Math.min(0.75, Math.abs(along) * 1.5)   // side branches keep their own heading
    const tx = sign * Math.cos(th) * w + (dx / d) * (1 - w), ty = sign * Math.sin(th) * w + (dy / d) * (1 - w)
    const l = Math.hypot(tx, ty) || 1
    return [tx / l, ty / l]
  }
  const a = at(seg.between[0]), b = at(seg.between[1])
  if (!a || !b) return null
  const ta = leave(seg.between[0], a, b), tb = leave(seg.between[1], b, a)
  // Several runs between the same two points (a loop of two, or alternative ways) bow apart, so each
  // can be seen and picked. The bow is measured in a frame that does not depend on which end is first.
  const twins = doc.topology.segments.filter(s => s.between.includes(seg.between[0]) && s.between.includes(seg.between[1]) && s.between[0] !== s.between[1])
  const bow: Pos = [0, 0]
  if (twins.length > 1) {
    const flip = seg.between[0] < seg.between[1] ? 1 : -1
    const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const by = (twins.findIndex(s => s.id === seg.id) - (twins.length - 1) / 2) * PARALLEL_GAP * flip
    bow[0] = (-(b[1] - a[1]) / d) * by
    bow[1] = ((b[0] - a[0]) / d) * by
  }
  const place = (id: string, p: Pos, dir: Pos): Pos =>
    boxes && doc.connectors.some(c => c.id === id) ? port([p[0] - dir[0] * THROAT, p[1] - dir[1] * THROAT], dir, THROAT, boxes) : p
  return { a: { at: place(seg.between[0], a, ta), dir: ta }, b: { at: place(seg.between[1], b, tb), dir: [-tb[0], -tb[1]] }, bow }
}

/** A segment's centre line where nothing is in its way: a cubic that leaves each connector along
 *  its exit direction, the way a cable leaves a housing before it bends towards where it is going.
 *  Null if an end is missing. What is drawn is `segPath`, which also keeps to the bend radius and
 *  goes round the housings. */
export function segCurve(doc: Doc, seg: Segment): Curve | null {
  const e = runEnds(doc, seg)
  if (!e) return null
  const [a, b] = [e.a.at, e.b.at], [bx, by] = e.bow
  const k = Math.max(20, Math.min(170, Math.hypot(b[0] - a[0], b[1] - a[1]) * 0.42))
  return [a, [a[0] + e.a.dir[0] * k + bx, a[1] + e.a.dir[1] * k + by],
    [b[0] - e.b.dir[0] * k + bx, b[1] - e.b.dir[1] * k + by], b]
}

/** Every connector's body. The same list comes back, not to be written to, until one is moved or changes size. */
export function housings(doc: Doc): readonly Bounds[] {
  const kept = bodies.get(doc.connectors)
  if (kept && PIN_PARTS.every(k => kept.doc[k] === doc[k])) return kept.boxes
  let boxes: readonly Bounds[] = doc.connectors.map((c): Bounds => {
    const [x, y] = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c)
    return [x, y, x + w, y + h]
  })
  if (kept && boxes.every((b, i) => b.every((v, k) => v === kept.boxes[i][k]))) boxes = kept.boxes
  bodies.set(doc.connectors, { doc, boxes })
  return boxes
}
const bodies = new WeakMap<Connector[], { doc: Doc; boxes: readonly Bounds[] }>()

/** The radius a wire is bent to where its cable is folded over: the tightest any wire is bent. */
export const FOLD_R = BEND

/** The headings into and out of a fold at `f`, on a run from `a` (which it leaves along `ta`) to `b`
 *  (left along `tb`), and the angle `phi` it turns by. A fold is at rest as a right angle. Otherwise
 *  it gives, like a spring: it opens or closes half way towards the angle its two legs ask for, and
 *  the legs bend for the rest. */
export function foldHeadings(a: Pos, ta: Pos, f: Pos, b: Pos, tb: Pos): { d1: Pos; d2: Pos; phi: number; asked: number } {
  const unit = (x: number, y: number): Pos => { const l = Math.hypot(x, y) || 1; return [x / l, y / l] }
  const turned = (d: Pos, by: number): Pos => [d[0] * Math.cos(by) - d[1] * Math.sin(by), d[0] * Math.sin(by) + d[1] * Math.cos(by)]
  // The heading a wire comes to the fold with, were it free there: one that sets off along `t` and
  // swings round to the fold evenly arrives with that heading mirrored in the straight line between
  // the two. Half way from the straight line to that, since the fold pulls it straight as well.
  const natural = (from: Pos, to: Pos, t: Pos): Pos => {
    const u = unit(to[0] - from[0], to[1] - from[1]), along = t[0] * u[0] + t[1] * u[1]
    const x = 2 * along * u[0] - t[0] + u[0], y = 2 * along * u[1] - t[1] + u[1]
    return Math.hypot(x, y) < 0.3 ? u : unit(x, y)
  }
  const u1 = natural(a, f, ta), back = natural(b, f, tb), u2: Pos = [-back[0], -back[1]]
  const asked = Math.atan2(u1[0] * u2[1] - u1[1] * u2[0], u1[0] * u2[0] + u1[1] * u2[1]), right = Math.PI / 2
  const phi = Math.min(right * 1.5, Math.max(right / 2, right + (Math.abs(asked) - right) / 2))
  const give = (asked < 0 ? -phi : phi) - asked
  return { d1: turned(u1, -give / 2), d2: turned(u2, give / 2), phi, asked: Math.abs(asked) }
}

/** A folded run: two legs that meet at the fold, the first arriving along `d1` and the second leaving
 *  along `d2` (see foldHeadings). Null for a run with no fold. The cable lies flat and straight for a
 *  little way on both sides of the fold. Up to there each leg is a line like any other: from its
 *  end's pose to the pose the fold asks for, bent no tighter than the bundle may be. */
export function segFold(doc: Doc, seg: Segment, count = 0, boxes = housings(doc), least = 0): { legs: [Pos[], Pos[]]; d1: Pos; d2: Pos } | null {
  const e = seg.fold ? runEnds(doc, seg, boxes) : null
  if (!e || !seg.fold) return null
  const f = seg.fold, { a, b } = e
  const half = Math.max(0, (count - 1) * LANE / 2)
  const { d1, d2, phi } = foldHeadings(a.at, a.dir, f, b.at, [-b.dir[0], -b.dir[1]])
  // straight as far as the crease and the bends of its wires reach, and some
  const flat = (half + LANE) / Math.tan(phi / 2) + FOLD_R * Math.tan(phi / 2) + 22
  const p: Pos = [f[0] - d1[0] * flat, f[1] - d1[1] * flat], q: Pos = [f[0] + d2[0] * flat, f[1] + d2[1] * flat]
  return { d1, d2, legs: [
    resample([...route([a, { at: p, dir: d1 }], boxes, half, least), f]),
    resample([f, ...route([{ at: q, dir: d2 }, b], boxes, half, least)]),
  ] }
}

/** One path shared by the sleeve, hit target, label, lane ordering and individual wires. */
export function segPath(doc: Doc, seg: Segment, count = 0, boxes = housings(doc), least = 0): Pos[] | null {
  const folded = segFold(doc, seg, count, boxes, least)
  if (folded) return [...folded.legs[0], ...folded.legs[1].slice(1)]
  const e = runEnds(doc, seg, boxes)
  if (!e) return null
  const { a, b, bow } = e, half = Math.max(0, (count - 1) * LANE / 2)
  if (!bow[0] && !bow[1]) return resample(route([a, b], boxes, half, least))
  // one of several runs between the same two ends: it passes through a point of its own half way
  const l = Math.hypot(b.at[0] - a.at[0], b.at[1] - a.at[1]) || 1
  const mid: Pose = { at: [(a.at[0] + b.at[0]) / 2 + bow[0] * 0.75, (a.at[1] + b.at[1]) / 2 + bow[1] * 0.75], dir: [(b.at[0] - a.at[0]) / l, (b.at[1] - a.at[1]) / l] }
  return resample(route([a, mid, b], boxes, half, least))
}

type FoldHint = 'auto' | 'up' | 'down'

/** Keep the crease and its rolled edge clear while dragging. Alt allows exact placement. */
export function freeFold(point: Pos, boxes: readonly Bounds[], count: number): Pos {
  const gap = Math.ceil(FOLD_R + 12 + count * LANE / 2)
  const [x, y] = point
  const clear = ([u, v]: Pos) => !boxes.some(([l, t, r, b]) =>
    u > l - gap && u < r + gap && v > t - gap && v < b + gap)
  if (clear(point)) return point
  const choices = boxes.flatMap(([l, t, r, b]): Pos[] =>
    [[l - gap, y], [r + gap, y], [x, t - gap], [x, b + gap]])
  const distance = ([u, v]: Pos) => Math.hypot(u - x, v - y)
  return choices.filter(clear).sort((a, b) => distance(a) - distance(b))[0] ?? point
}

/** Place a fold at a point or near a right angle on the requested side. Pass null to remove it. */
export function setFold(doc: Doc, id: string, at: Pos | FoldHint | null = 'auto'): Doc {
  const seg = doc.topology.segments.find(s => s.id === id)
  if (!seg) return doc
  let fold: Pos | undefined
  if (Array.isArray(at)) fold = [Math.round(at[0]), Math.round(at[1])]
  else if (at !== null) {
    // where the fold is at rest: a corner from which the two ends are seen at a right angle,
    // square to the page when they are not in line, and on the side the run sets off towards
    const c = segCurve(doc, seg)
    if (!c) return doc
    const [a, a1, , b] = c, dx = b[0] - a[0], dy = b[1] - a[1], mx = (a[0] + b[0]) / 2, my = (a[1] + b[1]) / 2
    const corners: Pos[] = Math.min(Math.abs(dx), Math.abs(dy)) > 40
      ? [[b[0], a[1]], [a[0], b[1]]]
      : [[mx - dy / 2, my + dx / 2], [mx + dy / 2, my - dx / 2]]
    const side = at === 'up' ? -1 : at === 'down' ? 1 : 0
    const towards = (q: Pos) => side ? side * (q[1] - my) : (q[0] - a[0]) * (a1[0] - a[0]) + (q[1] - a[1]) * (a1[1] - a[1])
    let point = towards(corners[0]) >= towards(corners[1]) ? corners[0] : corners[1]
    // from there, to the nearest place where the legs ask for a right angle exactly
    const l1 = Math.hypot(a1[0] - a[0], a1[1] - a[1]) || 1, l2 = Math.hypot(c[2][0] - b[0], c[2][1] - b[1]) || 1
    const ta: Pos = [(a1[0] - a[0]) / l1, (a1[1] - a[1]) / l1], tb: Pos = [(c[2][0] - b[0]) / l2, (c[2][1] - b[1]) / l2]
    const off = (q: Pos) => side && towards(q) < 0 ? Infinity : Math.abs(foldHeadings(a, ta, q, b, tb).asked - Math.PI / 2)
    for (let step = 64; step >= 0.5; step /= 2) for (let again = 0; again < 8; again++) {
      const next = ([[step, 0], [-step, 0], [0, step], [0, -step]] as Pos[]).map(([x, y]) => [point[0] + x, point[1] + y] as Pos)
        .reduce((best, q) => (off(q) < off(best) ? q : best), point)
      if (next === point) break
      point = next
    }
    fold = [Math.round(point[0]), Math.round(point[1])]
    if (at === 'auto') {
      // Score both sides against neighbouring runs. Never move a user-placed crease.
      const boxes = housings(doc)
      const neighbours = doc.topology.segments.filter(s => s.id !== id && s.between.some(k => seg.between.includes(k)))
        .flatMap(s => segPath(doc, s, 0, boxes) ?? [])
      const cost = (pos: Pos) => {
        const path = segPath(doc, { ...seg, fold: pos }, 0, boxes) ?? []
        let score = 0
        for (const [x, y] of path) {
          if (boxes.some(([l, t, r, b]) => x > l - 8 && x < r + 8 && y > t - 8 && y < b + 8)) score += 100
          if (neighbours.some(([u, v]) => Math.abs(x - u) < 18 && Math.abs(y - v) < 18)) score++
        }
        return score
      }
      const score = cost(fold)
      if (score) {
        const other = setFold(doc, id, fold[1] < my ? 'down' : 'up')
        const alt = other.topology.segments.find(s => s.id === id)?.fold
        if (alt && cost(alt) < score) return other
      }
    }
  }
  const segments = doc.topology.segments.map(s => {
    if (s.id !== id) return s
    const { fold: _, ...rest } = s
    return (fold ? { ...rest, fold } : rest) as Segment
  })
  return { ...doc, topology: { ...doc.topology, segments } }
}

/** How long a segment is drawn on the canvas, in canvas units. */
export function drawnLength(doc: Doc, seg: Segment): number {
  const path = segPath(doc, seg)
  if (!path) return 0
  return distances(path)[path.length - 1]
}

/** How a segment's drawn length compares with the others, given their real lengths: 1 means in
 *  proportion, 2 means drawn twice as long as its `length_mm` suggests. Null if it cannot be told. */
export function drawnRatio(doc: Doc, seg: Segment): number | null {
  const rates = doc.topology.segments.filter(s => s.length_mm).map(s => drawnLength(doc, s) / s.length_mm!).filter(r => r > 0).sort((a, b) => a - b)
  if (rates.length < 3 || !seg.length_mm) return null
  return drawnLength(doc, seg) / seg.length_mm / rates[rates.length >> 1]
}

export const bezier = (c: Curve, t: number): Pos => {
  const u = 1 - t, a = u * u * u, b = 3 * u * u * t, d = 3 * u * t * t, e = t * t * t
  return [a * c[0][0] + b * c[1][0] + d * c[2][0] + e * c[3][0], a * c[0][1] + b * c[1][1] + d * c[2][1] + e * c[3][1]]
}

export const emptyDoc = (): Doc => ({
  kabelschau: 2, name: 'Untitled harness', styles: [], connectors: [],
  topology: { nodes: [], segments: [] }, splices: [], wires: [],
})

// ---- reading ---------------------------------------------------------------------------------
export function pinCount(doc: Doc, c: Connector): number {
  const style = doc.styles.find(s => s.id === c.style)
  const n = Number(c.pincount ?? style?.pincount ?? (style?.pins?.length || 1))
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1
}

// ---- cavities: the same rule as src/kabelschau/design.py Design.cavity -----------------------
const NUMBER = /^[0-9]+$/
const pinNames = (doc: Pick<Doc, 'styles'>, c: Connector): string[] =>
  (doc.styles.find(s => s.id === c.style)?.pins ?? []).map(p => String(p ?? '').trim())
/** The cavities, by number, that `pin` can name on connector `c`: the one its model names so and
 *  the one of its number. One as a rule; none for a name it does not have; several where its model
 *  gives a name twice, which a wire end must not pick from. */
export function cavitiesOf(doc: Pick<Doc, 'styles'>, c: Connector, pin: string): number[] {
  const text = String(pin).trim(), num = NUMBER.test(text) ? Number(text) : null
  const found = pinNames(doc, c).flatMap((n, i) => n === text || (num != null && NUMBER.test(n) && Number(n) === num) ? [i + 1] : [])
  if (num != null && num >= 1 && !found.includes(num)) found.push(num)
  return found
}
/** The cavity `pin` names on connector `c`, as it is kept: its model's name for it, else its number
 *  (`01` is `1`); "" for a name the model does not have or gives twice. Without names, any other
 *  text is a pin of its own, as written. */
export function cavityOf(doc: Pick<Doc, 'styles'>, c: Connector, pin: string): string {
  const text = String(pin).trim(), names = pinNames(doc, c)
  if (!names.length) return NUMBER.test(text) ? String(Number(text)) : text
  const found = cavitiesOf(doc, c, text)
  return found.length !== 1 ? '' : found[0] <= names.length ? names[found[0] - 1] : String(found[0])
}
/** A wire end as the pin it is on, `J1.3` (`J1.03` and, on a model that names pin 3 so, `J1.C`,
 *  are the same); a splice, or an end that names no cavity, as written. */
export function pinKey(doc: Pick<Doc, 'styles' | 'connectors' | 'splices'>, end: string): string {
  if (doc.splices.some(s => s.id === end)) return end
  const id = pinConnector(end), c = id == null ? undefined : doc.connectors.find(x => x.id === id)
  const cav = c ? cavityOf(doc, c, pinName(end)) : ''
  return cav ? `${id}.${cav}` : end
}
/** Each cavity of a connector in order, as its pins are written: by name, else by number. */
export function cavityNames(doc: Doc, c: Connector): string[] {
  const names = pinNames(doc, c)
  return Array.from({ length: Math.max(pinCount(doc, c), names.length) }, (_, i) => names[i] || String(i + 1))
}
/** The number of the cavity a wire end is on, counted from 1, or 0 if it is on none. */
function cavityNumber(doc: Doc, end: string): number {
  const c = doc.connectors.find(x => x.id === pinConnector(end))
  const found = c ? cavitiesOf(doc, c, pinName(end)) : []
  return found.length === 1 ? found[0] : 0
}

/** Connector id of a pin key ("J1.3" -> "J1"), or null for the id of a splice or a loose end. */
export const pinConnector = (key: string): string | null =>
  key.includes('.') ? key.slice(0, key.lastIndexOf('.')) : null
export const pinName = (key: string) => key.slice(key.lastIndexOf('.') + 1)

/** What the pins of a connector follow from, besides the connector itself. */
const PIN_PARTS = ['styles', 'wires', 'cables', 'mates', 'splices'] as const
// A connector's pins are asked for by every measurement of its housing and every line to it. They are
// worked out again only once one of those parts has changed; moving another connector changes none.
const pinLists = new WeakMap<Connector, { doc: Doc; pins: string[] }>()
const wireEnds = new WeakMap<Wire[], Map<string | null, string[]>>()
/** The pins to draw for a connector: 1..pincount, then any named pins its wires, the ends of
 *  shields, or its mates use. */
export function pinsOf(doc: Doc, c: Connector): string[] {
  const kept = pinLists.get(c)
  if (kept && PIN_PARTS.every(k => kept.doc[k] === doc[k])) return kept.pins
  let ends = wireEnds.get(doc.wires)
  if (!ends) {
    ends = new Map()
    for (const w of doc.wires) for (const end of [w.from, w.to]) {
      const id = pinConnector(end), list = ends.get(id)
      if (list) list.push(end); else ends.set(id, [end])
    }
    wireEnds.set(doc.wires, ends)
  }
  const pins = cavityNames(doc, c)
  for (const k of [...(ends.get(c.id) ?? []).map(end => pinKey(doc, end)), ...shieldEnds(doc).keys(), ...doc.mates?.length ? matedPins(doc).keys() : []]) {
    if (pinConnector(k) === c.id && !pins.includes(pinName(k))) pins.push(pinName(k))
  }
  pinLists.set(c, { doc, pins })
  return pins
}

/** Centre of a connector's body, or a branch node's position. */
export function center(doc: Doc, id: string): Pos | null {
  const c = doc.connectors.find(c => c.id === id)
  if (c) { const p = c.pos ?? [0, 0], { w, h } = bodyOf(doc, c); return [p[0] + w / 2, p[1] + h / 2] }
  const n = doc.topology.nodes.find(n => n.id === id)
  return n ? (n.pos ?? [0, 0]) : null
}

/** The side of `from` that faces `to`: the natural way for its wires to leave. */
function facing(doc: Doc, from: string, to: string): Exit {
  const a = center(doc, from) ?? [0, 0], b = center(doc, to) ?? [0, 0]
  const dx = b[0] - a[0], dy = b[1] - a[1]
  return Math.abs(dx) >= Math.abs(dy) ? (dx >= 0 ? 'right' : 'left') : (dy >= 0 ? 'down' : 'up')
}

// ---- edits -----------------------------------------------------------------------------------
/** Add a connector: of a library model (`style`), or a plain one with `pincount` pins. */
export function addConnector(doc: Doc, pos: Pos, spec: { style: string } | { pincount: number }): [Doc, string] {
  const id = nextId(doc, 'J')
  return [{ ...doc, connectors: [...doc.connectors, { id, ...spec, pos }] }, id]
}

export function addStyle(doc: Doc): [Doc, string] {
  const id = nextId(doc, 'cs')
  return [{ ...doc, styles: [...doc.styles, { id, model: 'New connector', pincount: 4 }] }, id]
}
export const patchStyle = (d: Doc, id: string, p: Partial<Style>): Doc =>
  ({ ...d, styles: d.styles.map(s => (s.id === id ? { ...s, ...p } : s)) })
export const removeStyle = (d: Doc, id: string): Doc => {
  const next = { ...d, styles: d.styles.filter(s => s.id !== id) }
  return { ...next, kabelschau: formatOf(next) }              // the names of its pins go with it
}

/** How two connectors are joined pin by pin: `to(i, n)` is the pin of the second for pin i of the first. */
export interface Mapping { key: string; name: string; to: (i: number, n: number) => number | undefined
  /** A cable of shielded pairs: only the pairs run pin to pin, each as its own cable; the shield pins are joined at each end. */
  pairs?: number[][]; shield?: number[]; cable?: string }
export const STRAIGHT: Mapping = { key: 'straight', name: '1 to 1', to: i => i }
export const REVERSED: Mapping = { key: 'reversed', name: '1 to N', to: (i, n) => n + 1 - i }

/** The mappings on offer between two connectors: 1 to 1 and 1 to N, or, for the two ends of a
 *  finished cable, the ways its maker wires it. */
export function mappingsFor(doc: Doc, a: string, b: string): Mapping[] {
  const sa = doc.connectors.find(c => c.id === a)?.style, sb = doc.connectors.find(c => c.id === b)?.style
  const st = sa && sa === sb ? doc.styles.find(s => s.id === sa) : undefined
  return st?.wirings?.length
    ? st.wirings.map((w, k) => ({ key: `made${k}`, name: w.name, to: i => w.to[i - 1], pairs: st.pairs, shield: st.shield_pins, cable: st.cable_type }))
    : [STRAIGHT, REVERSED]
}

/** The wires that run straight from a pin of connector `a` to a pin of connector `b`. */
export const wiresBetween = (doc: Doc, a: string, b: string): Wire[] => doc.wires.filter(w =>
  (pinConnector(w.from) === a && pinConnector(w.to) === b) || (pinConnector(w.from) === b && pinConnector(w.to) === a))

/** How `a` is wired to `b` now: the key of a mapping on offer, 'other', or null for not at all. */
export function mappingOf(doc: Doc, a: string, b: string): string | null {
  const ws = wiresBetween(doc, a, b)
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ws.length || !ca || !cb) return null
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb))
  const pairs = new Set(ws.map(w => (pinConnector(w.from) === a ? [w.from, w.to] : [w.to, w.from]).map(e => cavityNumber(doc, e)).join('>')))
  for (const mode of mappingsFor(doc, a, b)) {
    const pins = mode.pairs?.flat() ?? Array.from({ length: n }, (_, k) => k + 1)
    if (pairs.size === pins.length && ws.length === pins.length && pins.every(i => pairs.has(`${i}>${mode.to(i, n)}`))) return mode.key
  }
  return 'other'
}

/** One end of a wire that rewiring moves to another pin of the same connector. */
export interface Moved { wire: string; end: 'from' | 'to'; was: string; now: string }
/** The end of a shield (`W1.s`) terminated on a pin a moved wire end leaves, moved with it. */
export interface MovedShield { shield: string; was: string; now: string }
/** What wiring `a` to `b` with a mapping does, worked out in full before it is made (see `rewire`). */
export interface Rewiring {
  /** `add`: nothing ran between the two; `remap`: only ends at `b` move; `regenerate`: anything more */
  kind: 'add' | 'remap' | 'regenerate'
  /** the design afterwards */
  doc: Doc
  moved: Moved[]
  /** shield ends that go with the wire ends moved off their pin */
  shields: MovedShield[]
  added: Wire[]
  removed: Wire[]
  /** a field of a kept wire that changes, other than the end that moves */
  changed: { wire: string; field: string; was: unknown; now: unknown }[]
  /** what goes with the wires taken away */
  gone: { splices: string[]; cables: string[]; labels: string[] }
  /** what is not certain, each as a sentence to read before applying */
  doubts: string[]
}

/** The ends of shields terminated on a pin of `b` that moved wire ends leave, moved with them: the
 *  drain shares the wire's terminal. A pin is matched by its cavity (`pinKey`), so `B.T` and `B.1` are
 *  one pin when the housing names pin 1 T. An end stays, with a doubt, when wires that do not move are
 *  on its pin too or the wires leaving it go to different pins. */
function moveShields(before: Doc, next: Doc, b: string, moved: Moved[], removed: Wire[]): { doc: Doc; shields: MovedShield[]; doubts: string[] } {
  const none = { doc: next, shields: [] as MovedShield[], doubts: [] as string[] }
  if (!moved.length || !next.cables?.some(c => c.shield_ends?.length)) return none
  const goes = new Map<string, string[]>()          // the pin a moved end leaves -> where moved ends go
  for (const m of moved) { const k = pinKey(before, m.was); goes.set(k, [...new Set([...goes.get(k) ?? [], m.now])]) }
  const gone = new Set([...moved.map(m => m.wire), ...removed.map(w => w.id)])
  const shields: MovedShield[] = [], doubts: string[] = []
  const cables = next.cables.map(c => !c.shield_ends?.length ? c : { ...c, shield_ends: c.shield_ends.map(e => {
    const k = e.to == null || e.to === '' ? '' : pinKey(before, String(e.to)), to = goes.get(k)
    if (!to || pinConnector(k) !== b) return e
    const stay = before.wires.filter(w => !gone.has(w.id) && (pinKey(before, w.from) === k || pinKey(before, w.to) === k)).map(w => w.id)
    if (stay.length || to.length > 1) {
      doubts.push(`${c.id}.s is terminated on ${k} and stays there: ${stay.length ? `${listed(stay)} stay${stay.length > 1 ? '' : 's'} on it too` : `its wires go to ${listed(to)}`}.`)
      return e
    }
    shields.push({ shield: `${c.id}.s`, was: String(e.to), now: to[0] })
    return { ...e, to: to[0] }
  }) })
  return shields.length ? { doc: { ...next, cables }, shields, doubts } : { ...none, doubts }
}

/** The end of a wire at connector `a`, and its other end. */
const endAt = (w: Wire, a: string): 'from' | 'to' => (pinConnector(w.from) === a ? 'from' : 'to')
const otherEnd = (e: 'from' | 'to'): 'from' | 'to' => (e === 'from' ? 'to' : 'from')
const listed = (ids: string[]) => ids.length > 1 ? `${ids.slice(0, -1).join(', ')} and ${ids[ids.length - 1]}` : ids[0]

/** The pins of `a` a mapping wires, each with its pin of `b`, in order. */
function pinPairs(doc: Doc, a: string, b: string, mode: Mapping): [string, string][] {
  const ca = doc.connectors.find(c => c.id === a), cb = doc.connectors.find(c => c.id === b)
  if (!ca || !cb || a === b) return []
  const n = Math.min(pinCount(doc, ca), pinCount(doc, cb)), na = cavityNames(doc, ca), nb = cavityNames(doc, cb)
  return (mode.pairs?.flat() ?? Array.from({ length: n }, (_, k) => k + 1))
    .flatMap(i => { const far = mode.to(i, n); return far ? [[na[i - 1] ?? String(i), nb[far - 1] ?? String(far)] as [string, string]] : [] })
}

/** The shield joints of a cable of shielded pairs between `a` and `b`, as `rewire` makes them: a
 *  shield splice at each end, joined by a wire, each joined to shield pins of its connector. `own`
 *  if no other wire touches either joint; `pins` are the shield pins at `a` and at `b`. */
function shieldLinks(doc: Doc, a: string, b: string) {
  const at = (c: string) => doc.splices.filter(s => s.shield && s.at === c).map(s => s.id)
  const ja = at(a), jb = at(b)
  return ja.flatMap(x => jb.flatMap(y => {
    const link = doc.wires.filter(w => (w.from === x && w.to === y) || (w.from === y && w.to === x))
    if (!link.length) return []
    const touching = doc.wires.filter(w => [x, y].includes(w.from) || [x, y].includes(w.to))
    const pinsOf = (j: string, c: string) => touching.filter(w => (w.from === j || w.to === j) && pinConnector(w.from === j ? w.to : w.from) === c)
    const mine = [...link, ...pinsOf(x, a), ...pinsOf(y, b)]
    const pins = (j: string, c: string) => pinsOf(j, c).map(w => String(cavityNumber(doc, w.from === j ? w.to : w.from))).sort()
    return [{ a: x, b: y, own: touching.every(w => mine.includes(w)), others: touching.filter(w => !mine.includes(w)), pins: [pins(x, a), pins(y, b)] }]
  }))
}

/** Change only which pins of `b` the wires from `a` arrive at, as a mapping says: each wire between
 *  the two keeps its id and everything it carries (size, cable, core, route, extra length, terminals,
 *  labels), and only its end at `b` moves, whichever way the wire was recorded. Null when that is not
 *  all the mapping asks for: a pin it wires has no wire or more than one, a wire is on a pin it does
 *  not wire, or a cable of pairs or its shield would have to be made again. */
export function remapPins(doc: Doc, a: string, b: string, mode: Mapping): Rewiring | null {
  const pairs = pinPairs(doc, a, b, mode), ws = wiresBetween(doc, a, b)
  if (!ws.length || ws.length !== pairs.length) return null
  const byPin = new Map(ws.map(w => [pinName(pinKey(doc, w[endAt(w, a)])), w]))
  if (byPin.size !== ws.length || pairs.some(([p]) => !byPin.has(p))) return null
  const names = cavityNames(doc, doc.connectors.find(c => c.id === a)!), onPin = (i: number) => byPin.get(names[i - 1] ?? String(i))
  if (mode.pairs?.some(pair => {
    const cables = new Set(pair.map(i => onPin(i)?.cable))
    const [c] = cables
    return cables.size !== 1 || !c || doc.wires.some(w => w.cable === c && !pair.some(i => onPin(i) === w))
  })) return null
  if (mode.shield?.length) {
    const want = mode.shield.map(String).sort().join()
    if (!shieldLinks(doc, a, b).some(l => l.own && l.pins.every(p => p.join() === want))) return null
  }
  const target = new Map(pairs), moved: Moved[] = []
  const wires = doc.wires.map(w => {
    if (!ws.includes(w)) return w
    const end = otherEnd(endAt(w, a)), now = `${b}.${target.get(pinName(pinKey(doc, w[endAt(w, a)])))}`
    if (w[end] === now) return w
    moved.push({ wire: w.id, end, was: w[end], now })
    return { ...w, [end]: now }
  })
  const s = moveShields(doc, moved.length ? { ...doc, wires } : doc, b, moved, [])
  return { kind: 'remap', doc: s.doc, moved, shields: s.shields, added: [], removed: [], changed: [], gone: { splices: [], cables: [], labels: [] },
    doubts: [...s.doubts, ...shared(s.doc, moved.map(m => m.now), ws, s.shields)] }
}

/** For each of `pins`, a sentence if wires other than `mine`, or a shield's end other than those that
 *  moved with them, are on it too. */
function shared(doc: Doc, pins: string[], mine: Wire[], shields: MovedShield[] = []): string[] {
  return [...new Set(pins)].map(p => pinKey(doc, p)).filter(p => p.includes('.')).flatMap(p => {
    const others = [...doc.wires.filter(w => (pinKey(doc, w.from) === p || pinKey(doc, w.to) === p) && !mine.some(m => m.id === w.id)).map(w => w.id),
                    ...(shieldEnds(doc).get(p) ?? []).filter(x => !shields.some(s => s.shield === x))]
    return others.length ? [`${p} also has ${listed(others)}: the wires there would share a terminal.`] : []
  })
}

/** Wire connector `a` to connector `b` pin by pin with a mapping: straight (1-1, 2-2, ...), reversed
 *  (1-N, 2-(N-1), ...), over as many pins as the smaller one has, or a finished cable's own wiring.
 *  This is how the two are wired afterwards. Where only pins of `b` change, that is all it does (see
 *  `remapPins`). Otherwise the wiring is made again, and what it adds, takes away and changes is
 *  listed: each pin of `a` keeps the wire it had to `b` (the first, if it had several) with its end
 *  at `b` moved; a pin with none gets a new one; wires on pins the mapping does not wire go, with
 *  their labels and any cable left without wires. A cable of shielded pairs keeps its own shield
 *  joints if they still fit; only joints no other wire uses are taken away and made again. Shield
 *  splices of any other cable are never touched. */
export function rewire(doc: Doc, a: string, b: string, mode: Mapping): Rewiring {
  const nothing: Rewiring = { kind: 'add', doc, moved: [], shields: [], added: [], removed: [], changed: [], gone: { splices: [], cables: [], labels: [] }, doubts: [] }
  const pairs = pinPairs(doc, a, b, mode)
  if (!pairs.length) return nothing
  const only = remapPins(doc, a, b, mode)
  if (only) return only
  const ws = wiresBetween(doc, a, b), target = new Map(pairs), doubts: string[] = []
  const byPin = new Map<string, Wire[]>()
  for (const w of ws) { const p = pinName(pinKey(doc, w[endAt(w, a)])); byPin.set(p, [...byPin.get(p) ?? [], w]) }
  const kept = new Map<string, Wire>(), removed: Wire[] = []
  for (const [pin, list] of byPin) {
    if (!target.has(pin)) { removed.push(...list); continue }
    kept.set(pin, list[0])
    if (list.length > 1) {
      removed.push(...list.slice(1))
      doubts.push(`${a}.${pin} has ${list.length} wires to ${b}: ${list[0].id} stays and ${listed(list.slice(1).map(w => w.id))} ${list.length > 2 ? 'are' : 'is'} taken away.`)
    }
  }
  // shield joints: kept if they still fit, made again if only this cable used them, else left alone
  const links = mode.shield?.length ? shieldLinks(doc, a, b) : []
  const want = mode.shield?.map(String).sort().join()
  const fits = links.find(l => l.own && l.pins.every(p => p.join() === want))
  const sharedLinks = fits ? [] : links.filter(l => !l.own)
  const stale = fits || sharedLinks.length ? [] : links.filter(l => l.own)
  const staleJoints = stale.flatMap(l => [l.a, l.b])
  removed.push(...doc.wires.filter(w => staleJoints.includes(w.from) || staleJoints.includes(w.to)))
  for (const l of sharedLinks) doubts.push(`The shield joints ${l.a} at ${a} and ${l.b} at ${b} are also used by ${listed(l.others.map(w => w.id))}: they are kept as they are.`)

  const moved: Moved[] = [], changed: Rewiring['changed'] = [], added: string[] = []
  let next: Doc = { ...doc, splices: doc.splices.filter(s => !staleJoints.includes(s.id)),
    wires: doc.wires.filter(w => !removed.includes(w)).map(w => {
      const pin = ws.includes(w) ? pinName(pinKey(doc, w[endAt(w, a)])) : null
      if (pin == null || kept.get(pin) !== w) return w
      const end = otherEnd(endAt(w, a)), now = `${b}.${target.get(pin)}`
      if (w[end] === now) return w
      moved.push({ wire: w.id, end, was: w[end], now })
      return { ...w, [end]: now }
    }) }
  const gone = { splices: staleJoints, labels: (doc.labels ?? []).filter(l => removed.some(w => l.where === `${w.id}.from` || l.where === `${w.id}.to`)).map(l => l.id), cables: [] as string[] }
  if (gone.labels.length) next = withLabels(next, (next.labels ?? []).filter(l => !gone.labels.includes(l.id)))
  // new wires never take the id of one taken away, so that nothing still naming it finds them
  const taken = new Set(doc.wires.map(w => w.id))
  const join = (from: string, to: string, p: Partial<Wire> = {}): string => {
    const [d, id] = addWire(next, from, to)
    const fresh = taken.has(id) ? nextId(d, 'W', taken) : id
    next = { ...d, wires: d.wires.map(x => (x.id === id ? { ...x, ...p, id: fresh } : x)) }
    added.push(fresh)
    return fresh
  }
  const pinWire = new Map(pairs.map(([p, q]) => [p, kept.get(p)?.id ?? join(`${a}.${p}`, `${b}.${q}`)]))
  // each pair of a cable of pairs is a cable of its own: kept if its wires already are one, else a new one
  const names = cavityNames(doc, doc.connectors.find(c => c.id === a)!)
  for (const pair of mode.pairs ?? []) {
    const ids = pair.flatMap(i => pinWire.get(names[i - 1] ?? String(i)) ?? [])
    const mine = next.wires.filter(w => ids.includes(w.id)), cables = new Set(mine.map(w => w.cable)), [c] = cables
    if (cables.size === 1 && c && !next.wires.some(w => w.cable === c && !ids.includes(w.id))) continue
    const cable = nextId(next, 'C')
    next = { ...next, cables: [...(next.cables ?? []), { id: cable, type: mode.cable ?? 'shielded pair', shield: true, pair: true }],
      wires: next.wires.map(w => (ids.includes(w.id) ? { ...w, cable } : w)) }
    for (const w of mine) if (!added.includes(w.id)) changed.push({ wire: w.id, field: 'cable', was: w.cable, now: cable })
  }
  if (mode.shield?.length && !fits && !sharedLinks.length) {
    // the pairs' shields are one conductor from end to end: at each end every shield pin joins it
    const ends = [a, b].map(at => {
      const [d, id] = addSplice(next, at)
      next = { ...d, splices: d.splices.map(s => (s.id === id ? { ...s, shield: true, label: 'shield' } : s)) }
      for (const i of mode.shield!) join(`${at}.${i}`, id, { signal: 'GND' })
      return id
    })
    join(ends[0], ends[1], { signal: 'GND' })
  }
  if (doc.cables) {
    // a cable whose wires have all gone, or gone into a cable of their own, goes too
    gone.cables = doc.cables.filter(c => doc.wires.some(w => w.cable === c.id) && !next.wires.some(w => w.cable === c.id)).map(c => c.id)
    next = { ...next, cables: (next.cables ?? []).filter(c => !gone.cables.includes(c.id)) }
    next = { ...next, kabelschau: formatOf(next) }        // the ends of its shield go with it
  }
  const made = next.wires.filter(w => added.includes(w.id))
  const s = moveShields(doc, next, b, moved, removed)
  next = s.doc
  doubts.push(...s.doubts, ...shared(next, [...moved.map(m => m.now), ...made.flatMap(w => [w.from, w.to])], [...kept.values(), ...made], s.shields))
  return { kind: ws.length || removed.length ? 'regenerate' : 'add', doc: next, moved, shields: s.shields, added: made, removed, changed, gone, doubts }
}

/** `rewire`, as the new document, the number of wires added and the number taken away. */
export function mapPins(doc: Doc, a: string, b: string, mode: Mapping): [Doc, number, number] {
  const r = rewire(doc, a, b, mode)
  return [r.doc, r.added.length, r.removed.length]
}

/** The wires that go with this one as a differential pair (the other cores of its cable, if the cable is marked a pair). */
export function pairMates(doc: Doc, id: string): Wire[] {
  const w = doc.wires.find(x => x.id === id), cable = w?.cable && doc.cables?.find(c => c.id === w.cable && c.pair)
  return cable ? doc.wires.filter(x => x.cable === cable.id && x.id !== id) : []
}
/** Mark two wires as a differential pair (a cable of their own), or with no `mate` take a wire out of its pair. */
export function setPair(doc: Doc, id: string, mate?: string): Doc {
  const old = doc.wires.find(w => w.id === id)?.cable, wasPair = !!doc.cables?.find(c => c.id === old && c.pair)
  let wires = doc.wires.map(w => (wasPair && w.cable === old ? { ...w, cable: undefined } : w))   // a pair of one is no pair
  let cables = (doc.cables ?? []).filter(c => !(wasPair && c.id === old))
  if (mate && mate !== id) {
    const cable = nextId(doc, 'C')
    const twin = wires.find(w => w.id === mate)?.cable, twinPair = cables.find(c => c.id === twin && c.pair)
    if (twinPair) { wires = wires.map(w => (w.cable === twin ? { ...w, cable: undefined } : w)); cables = cables.filter(c => c !== twinPair) }
    wires = wires.map(w => (w.id === id || w.id === mate ? { ...w, cable } : w))
    cables = [...cables, { id: cable, type: 'differential pair', pair: true }]
  }
  return { ...doc, wires, cables: cables.filter(c => wires.some(w => w.cable === c.id) || Object.keys(c).length > 1) }
}

export function addNode(doc: Doc, pos: Pos): [Doc, string] {
  const id = nextId(doc, 'B')
  return [{ ...doc, topology: { ...doc.topology, nodes: [...doc.topology.nodes, { id, pos }] } }, id]
}

export function addSegment(doc: Doc, a: string, b: string): [Doc, string] {
  const id = nextId(doc, 'S')
  const seg: Segment = { id, between: [a, b], length_mm: null }
  // a connector's first run decides which way its wires leave, unless that was already chosen
  const connectors = doc.connectors.map(c => {
    if ((c.id !== a && c.id !== b) || c.exit || c.rot != null || doc.topology.segments.some(s => s.between.includes(c.id))) return c
    const exit = facing(doc, c.id, c.id === a ? b : a)
    if (undecided(doc, c)) return { ...c, exit }
    const rot = (ORDER.indexOf(exit) - ORDER.indexOf(exitOf(doc, c)) + 4) % 4
    let next = doc
    for (let i = 0; i < rot; i++) next = rotate(next, c.id)
    return next.connectors.find(item => item.id === c.id)!
  })
  return [{ ...doc, connectors, topology: { ...doc.topology, segments: [...doc.topology.segments, seg] } }, id]
}

/** A single pin gesture can connect two loose parts. Leave a routed harness alone:
 *  adding a shortcut to an existing network could change every wire's cut length. */
export function joinLooseParts(doc: Doc, a: string, b: string): Doc {
  if (!a || !b || a === b || ![a, b].every(id => doc.connectors.some(c => c.id === id))) return doc
  if (doc.topology.segments.some(s => s.between.includes(a) || s.between.includes(b))) return doc
  return addSegment(doc, a, b)[0]
}

export function addSplice(doc: Doc, at: string): [Doc, string] {
  const id = nextId(doc, 'SP')
  return [{ ...doc, splices: [...doc.splices, { id, at }] }, id]
}

export function addLooseEnd(doc: Doc, at: string): [Doc, string] {
  const id = nextId(doc, 'LE')
  return [{ ...doc, loose_ends: [...doc.loose_ends ?? [], { id, at }] }, id]
}

export function addWire(doc: Doc, from: string, to: string): [Doc, string] {
  const id = nextId(doc, 'W')
  // a new wire continues whatever net it joins: inherit signal/colour/gauge from a wire already there
  const here = [pinKey(doc, from), pinKey(doc, to)]
  const peer = doc.wires.find(w => [w.from, w.to].some(e => here.includes(pinKey(doc, e))))
  const wire: Wire = { id, from, to }
  // ... or, on a connector with a fixed pinout, starts with that pin's signal and colour
  const fixed = [from, to].map(end => {
    const k = doc.connectors.find(c => end.startsWith(c.id + '.'))
    const style = k && doc.styles.find(s => s.id === k.style)
    const i = k ? cavityNumber(doc, end) - 1 : -1
    return { signal: style?.signals?.[i], color: style?.colors?.[i] }
  })
  const signal = peer?.signal ?? fixed[0].signal ?? fixed[1].signal
  const color = peer?.color ?? fixed[0].color ?? fixed[1].color
  if (signal) wire.signal = signal
  if (color) wire.color = color
  if (peer?.awg != null) wire.awg = peer.awg
  return [{ ...doc, wires: [...doc.wires, wire] }, id]
}

/** Turn a connector a quarter turn (clockwise unless `back`), about the middle of its body. */
export function rotate(doc: Doc, id: string, back = false): Doc {
  const c = doc.connectors.find(c => c.id === id)
  if (!c) return doc
  const step = back ? 3 : 1
  const { exit: _, ...rest } = c
  const next: Connector = fixedModel(doc, c)
    ? { ...rest, rot: ((turns(doc, c) + step) % 4) * 90 }
    : { ...c, exit: ORDER[(ORDER.indexOf(exitOf(doc, c)) + step) % 4] }
  const was = bodyOf(doc, c), now = bodyOf(doc, next), [x, y] = c.pos ?? [0, 0]
  // Keep the centre fixed, including odd-sized CAD images. Rounding each turn
  // makes a connector creep across the canvas when rotated repeatedly.
  next.pos = [x + (was.w - now.w) / 2, y + (was.h - now.h) / 2]
  return { ...doc, connectors: doc.connectors.map(k => (k.id === id ? next : k)) }
}

export function move(doc: Doc, id: string, pos: Pos): Doc {
  return {
    ...doc,
    connectors: doc.connectors.map(c => (c.id === id ? { ...c, pos } : c)),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => (n.id === id ? { ...n, pos } : n)) },
  }
}

/** Move several connectors and branch nodes together by the same amount. */
export function moveBy(doc: Doc, ids: string[], dx: number, dy: number): Doc {
  const set = new Set(ids)
  const shift = <T extends { id: string; pos?: Pos }>(x: T): T =>
    set.has(x.id) ? { ...x, pos: [Math.round((x.pos?.[0] ?? 0) + dx), Math.round((x.pos?.[1] ?? 0) + dy)] } : x
  const segments = doc.topology.segments.map(s => s.fold && s.between.every(id => set.has(id))
    ? { ...s, fold: [s.fold[0] + Math.round(dx), s.fold[1] + Math.round(dy)] as Pos } : s)
  return { ...doc, connectors: doc.connectors.map(shift), topology: { ...doc.topology, nodes: doc.topology.nodes.map(shift), segments } }
}

/** Copy connectors and branch nodes, with the segments that run between two of them, shifted by
 *  (dx, dy). Wires are not copied: they belong to the pins they were drawn between. Returns the new
 *  document and the ids of the copies. */
export function duplicate(doc: Doc, ids: string[], dx = 40, dy = 40): [Doc, string[]] {
  let next = doc
  const twin = new Map<string, string>()
  for (const id of ids) {
    const c = doc.connectors.find(x => x.id === id), n = doc.topology.nodes.find(x => x.id === id)
    const pos: Pos = [((c ?? n)?.pos?.[0] ?? 0) + dx, ((c ?? n)?.pos?.[1] ?? 0) + dy]
    if (c) {
      const nid = nextId(next, 'J')
      next = { ...next, connectors: [...next.connectors, { ...c, id: nid, pos }] }
      twin.set(id, nid)
    } else if (n) {
      const [d, nid] = addNode(next, pos)
      next = d
      twin.set(id, nid)
    }
  }
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    if (!twin.has(a) || !twin.has(b)) continue
    const sid = nextId(next, 'S')
    const fold = s.fold ? { fold: [s.fold[0] + dx, s.fold[1] + dy] as Pos } : {}
    const { status: _, ...run } = s                       // the copy is another run, and nobody has built it
    next = { ...next, topology: { ...next.topology, segments: [...next.topology.segments, { ...run, ...fold, id: sid, between: [twin.get(a)!, twin.get(b)!] }] } }
  }
  return [next, [...twin.values()]]
}

export type Align = 'left' | 'center' | 'right' | 'top' | 'middle' | 'bottom' | 'across' | 'down'

/** Line up connectors and branch nodes by their middles ('left' ... 'bottom'), or space them evenly
 *  between the outermost two ('across', 'down'). */
export function align(doc: Doc, ids: string[], how: Align): Doc {
  const at = ids.map(id => ({ id, c: center(doc, id) })).filter((x): x is { id: string; c: Pos } => !!x.c)
  if (at.length < 2) return doc
  const axis = how === 'left' || how === 'center' || how === 'right' || how === 'across' ? 0 : 1
  const vals = at.map(x => x.c[axis]), lo = Math.min(...vals), hi = Math.max(...vals)
  let next = doc
  const sorted = [...at].sort((a, b) => a.c[axis] - b.c[axis])
  sorted.forEach((x, i) => {
    const target = how === 'left' || how === 'top' ? lo : how === 'right' || how === 'bottom' ? hi
      : how === 'center' || how === 'middle' ? (lo + hi) / 2 : lo + ((hi - lo) * i) / (sorted.length - 1)
    const d = target - x.c[axis]
    next = moveBy(next, [x.id], axis === 0 ? d : 0, axis === 1 ? d : 0)
  })
  return next
}

/** Delete several connectors and branch nodes, with everything that hangs on them. */
export const removeMany = (doc: Doc, ids: string[]): Doc =>
  ids.reduce((d, id) => (d.connectors.some(c => c.id === id) ? remove(d, { kind: 'connector', id })
    : d.topology.nodes.some(n => n.id === id) ? remove(d, { kind: 'node', id }) : d), doc)

type Patch<T> = Partial<T> & Record<string, unknown>
const patchIn = <T extends { id: string }>(list: T[], id: string, p: Patch<T>): T[] =>
  list.map(x => {
    if (x.id !== id) return x
    const next: Record<string, unknown> = { ...x, ...p }
    for (const k of Object.keys(p)) if (p[k] === undefined || p[k] === '') delete next[k]   // blank clears
    return next as T
  })

export const patchConnector = (d: Doc, id: string, p: Patch<Connector>): Doc => ({ ...d, connectors: patchIn(d.connectors, id, p) })
export const patchSplice = (d: Doc, id: string, p: Patch<Splice>): Doc => ({ ...d, splices: patchIn(d.splices, id, p) })
export const patchLoose = (d: Doc, id: string, p: Patch<LooseEnd>): Doc => ({ ...d, loose_ends: patchIn(d.loose_ends ?? [], id, p) })
export const patchWire = (d: Doc, id: string, p: Patch<Wire>): Doc => ({ ...d, wires: patchIn(d.wires, id, p) })
export const patchSegment = (d: Doc, id: string, p: Patch<Segment>): Doc =>
  ({ ...d, topology: { ...d.topology, segments: d.topology.segments.map(s => {
    if (s.id !== id) return s
    const next: Record<string, unknown> = { ...s, ...p }
    for (const k of ['covering', 'covering_maker', 'covering_part', 'bend_radius_mm']) if (k in p && (p[k] === '' || p[k] === undefined)) delete next[k]
    return next as Segment
  }) } })

/** Set (or, with every field blank, drop) the description of a cable. */
export function patchCable(d: Doc, id: string, p: Partial<Cable>): Doc {
  const cur = d.cables?.find(c => c.id === id) ?? { id }
  const next: Record<string, unknown> = { ...cur, ...p }
  for (const k of Object.keys(next)) if (next[k] === '' || next[k] === false || next[k] === undefined) delete next[k]
  const rest = (d.cables ?? []).filter(c => c.id !== id)
  return { ...d, cables: Object.keys(next).length > 1 ? [...rest, next as Cable] : rest }
}

/** Set (or, left blank, drop) an extra length added to every cut. */
export function patchAllowance(d: Doc, p: NonNullable<Doc['allowance']>): Doc {
  const { allowance, ...rest } = d
  const next = Object.fromEntries(Object.entries({ ...allowance, ...p }).filter(([, v]) => v != null))
  return Object.keys(next).length ? { ...d, allowance: next } : rest
}

/** What a label is on: a segment, or one end of a wire. Null if that is no longer in the design. */
export function labelTarget(doc: Doc, l: Label): { segment: Segment } | { wire: Wire; end: 'from' | 'to' } | null {
  const segment = doc.topology.segments.find(s => s.id === l.where)
  if (segment) return { segment }
  const dot = l.where.lastIndexOf('.'), end = l.where.slice(dot + 1)
  const wire = dot > 0 && (end === 'from' || end === 'to') ? doc.wires.find(w => w.id === l.where.slice(0, dot)) : undefined
  return wire ? { wire, end: end as 'from' | 'to' } : null
}
export const labelsOn = (doc: Doc, id: string): Label[] =>
  (doc.labels ?? []).filter(l => l.where === id || l.where === id + '.from' || l.where === id + '.to')

const withLabels = (doc: Doc, labels: Label[]): Doc => {
  const { labels: _, ...rest } = doc
  return labels.length ? { ...rest, labels } : rest
}
/** A new label on a segment or a wire end. On a wire end its text names the wire and the pin. */
export function addLabel(doc: Doc, where: string, p: Partial<Label> = {}): [Doc, string] {
  const id = nextId(doc, 'L')
  const onWire = !doc.topology.segments.some(s => s.id === where)
  return [withLabels(doc, [...(doc.labels ?? []), { id, text: onWire ? '{wire} {here}' : '{part_number}', where, ...p }]), id]
}
export const patchLabel = (d: Doc, id: string, p: Patch<Label>): Doc => withLabels(d, patchIn(d.labels ?? [], id, p))
export const removeLabel = (d: Doc, id: string): Doc => withLabels(d, (d.labels ?? []).filter(l => l.id !== id))
/** A label on both ends of every wire that has none there yet. Returns how many were added. */
export function labelWireEnds(doc: Doc): [Doc, number] {
  const have = new Set((doc.labels ?? []).map(l => l.where)), first = Number(nextId(doc, 'L').slice(1))
  const labels = doc.wires.flatMap(w => [`${w.id}.from`, `${w.id}.to`]).filter(where => !have.has(where))
    .map((where, i): Label => ({ id: `L${first + i}`, text: '{wire} {here}', where }))
  return [withLabels(doc, [...(doc.labels ?? []), ...labels]), labels.length]
}
/** The connectors, nodes, splices and loose ends of `before` that `doc` no longer has. */
const gonePlaces = (before: Doc, doc: Doc): Set<string> => {
  const here = new Set(placeIds(doc))
  return new Set(placeIds(before).filter(id => !here.has(id)))
}
const placeIds = (d: Doc) => [...d.connectors, ...d.topology.nodes, ...d.splices, ...d.loose_ends ?? []].map(x => x.id)

// What each of these takes out is what the removal from `before` left without its place. What named
// nothing there before is not theirs to drop: the checks report it, and a person decides.

/** Without the labels whose segment or wire has gone. */
const pruneLabels = (before: Doc, doc: Doc): Doc => {
  const gone = (l: Label) => !labelTarget(doc, l) && !!labelTarget(before, l)
  return doc.labels?.some(gone) ? withLabels(doc, doc.labels.filter(l => !gone(l))) : doc
}

/** Without the bindings of connectors that have gone, nor the board connectors only they mated. */
function pruneBindings(before: Doc, doc: Doc): Doc {
  const gone = gonePlaces(before, doc)
  if (!doc.bindings?.some(b => gone.has(b.connector))) return doc
  const bindings = doc.bindings.filter(b => !gone.has(b.connector))
  const loose = new Set(doc.bindings.filter(b => gone.has(b.connector)).map(b => b.interface))
  for (const b of bindings) loose.delete(b.interface)
  const devices = (doc.devices ?? []).flatMap(d => {
    const left = (d.interfaces ?? []).filter(i => !loose.has(i.id))
    return left.length === (d.interfaces ?? []).length ? [d] : left.length ? [{ ...d, interfaces: left }] : []
  })
  const { bindings: _b, devices: _d, ...rest } = doc
  const next: Doc = { ...rest, ...(devices.length ? { devices } : {}), ...(bindings.length ? { bindings } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the loose ends of the wires (and shields) that have just gone from `was`, nor the loads at
 *  them: one says how that wire ends, and nothing without it. One no wire was on is not touched. */
export function pruneLoose(was: Doc, doc: Doc): Doc {
  if (!was.loose_ends || !doc.loose_ends) return doc
  const used = (d: Doc) => new Set([...d.wires.flatMap(w => [w.from, w.to]), ...(d.cables ?? []).flatMap(c => (c.shield_ends ?? []).map(e => String(e.to ?? '')))])
  const before = used(was), after = used(doc), left = doc.loose_ends.filter(e => after.has(e.id) || !before.has(e.id))
  if (left.length === was.loose_ends.length) return doc
  const gone = was.loose_ends.map(e => e.id).filter(id => !left.some(e => e.id === id))
  const { loose_ends: _, ...rest } = dropLoads(doc, gone)
  return left.length ? { ...rest, loose_ends: left } : rest
}

/** Without the places the System view gives connectors and boards that have gone. */
function pruneView(before: Doc, doc: Doc): Doc {
  if (!doc.system_view) return doc
  const boards = new Set((doc.devices ?? []).map(d => d.id))
  const gone = { connectors: gonePlaces(before, doc), devices: new Set((before.devices ?? []).map(d => d.id).filter(id => !boards.has(id))) }
  const system_view = { ...doc.system_view }
  for (const k of ['connectors', 'devices'] as const) {
    const at = Object.entries(system_view[k] ?? {}), left = at.filter(([id]) => !gone[k].has(id))
    if (left.length === at.length) continue
    if (left.length) system_view[k] = Object.fromEntries(left); else delete system_view[k]
  }
  const { system_view: _v, ...rest } = doc
  return Object.keys(system_view).length ? { ...doc, system_view } : rest
}

/** Without the cables whose last wire and shield end have gone: nothing shows them, nor can change them. */
function pruneCables(before: Doc, doc: Doc): Doc {
  if (!doc.cables) return doc
  const used = (d: Doc) => new Set(d.wires.map(w => w.cable)), was = used(before), now = used(doc)
  const cables = doc.cables.filter(c => now.has(c.id) || !was.has(c.id) || c.shield_ends?.length)
  if (cables.length === doc.cables.length) return doc
  const { cables: _c, ...rest } = doc
  const next: Doc = { ...rest, ...(cables.length ? { cables } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the ends of shields on pins, splices or nodes that have gone, nor those on `pin`. */
function pruneShields(before: Doc, doc: Doc, pin?: string): Doc {
  if (!doc.cables?.some(c => c.shield_ends?.length)) return doc
  const gone = gonePlaces(before, doc)
  const keep = (e: ShieldEnd) => {
    const to = String(e.to ?? '')
    return (pin == null || pinKey(doc, to) !== pin) && !gone.has(pinConnector(to) ?? to) && !gone.has(String(e.at ?? ''))
  }
  if (doc.cables.every(c => (c.shield_ends ?? []).every(keep))) return doc
  const cables = doc.cables.map(c => {
    if ((c.shield_ends ?? []).every(keep)) return c
    const { shield_ends: ends, ...rest } = c, left = ends!.filter(keep)
    return left.length ? { ...rest, shield_ends: left } : rest
  })
  const next = { ...doc, cables }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the mates of connectors that have gone, nor the pins of mates on `pin`; a mate pin to pin
 *  with no pin left goes too, rather than become a mate as a whole, which says something else. */
function pruneMates(before: Doc, doc: Doc, pin?: string): Doc {
  if (!doc.mates?.length) return doc
  const gone = gonePlaces(before, doc)
  const mates = doc.mates.flatMap(m => {
    if (gone.has(m.from) || gone.has(m.to)) return []
    if (!m.pins || pin == null) return [m]
    const pins = Object.fromEntries(Object.entries(m.pins).filter(([a, b]) =>
      pinKey(doc, `${m.from}.${a}`) !== pin && pinKey(doc, `${m.to}.${b}`) !== pin))
    const n = Object.keys(pins).length
    return n === Object.keys(m.pins).length ? [m] : n ? [{ ...m, pins }] : []
  })
  if (mates.length === doc.mates.length && mates.every((m, i) => m === doc.mates![i])) return doc
  const { mates: _m, ...rest } = doc
  const next: Doc = { ...rest, ...(mates.length ? { mates } : {}) }
  return { ...next, kabelschau: formatOf(next) }
}

/** Without the ends of finished cables that have gone, nor a finished cable with one end left. */
function pruneFinished(before: Doc, doc: Doc): Doc {
  const gone = gonePlaces(before, doc)
  if (!doc.finished_cables?.some(f => f.ends.some(e => gone.has(e)))) return doc
  const left = doc.finished_cables.flatMap(f => {
    const ends = f.ends.filter(e => !gone.has(e))
    return ends.length === f.ends.length ? [f] : ends.length > 1 ? [{ ...f, ends }] : []
  })
  const { finished_cables: _, ...rest } = doc, next: Doc = left.length ? { ...rest, finished_cables: left } : rest
  return { ...next, kabelschau: formatOf(next) }
}

/** The mates of a connector: each with the other connector, and the pairs of pins that meet, its own first. */
export function matesOf(doc: Doc, id: string): { other: string; mate: Mate; pins: [string, string][] }[] {
  return (doc.mates ?? []).flatMap(m => m.from === id || m.to === id ? [{
    other: m.from === id ? m.to : m.from, mate: m,
    pins: Object.entries(m.pins ?? {}).map(([a, b]) => (m.from === id ? [String(a), String(b)] : [String(b), String(a)]) as [string, string]),
  }] : [])
}

/** Each pin mated pin to pin, by its key (`X2.1`), with the pin it meets. */
export function matedPins(doc: Doc): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of doc.mates ?? []) for (const [a, b] of Object.entries(m.pins ?? {})) {
    const x = pinKey(doc, `${m.from}.${a}`), y = pinKey(doc, `${m.to}.${b}`)
    out.set(x, y); out.set(y, x)
  }
  return out
}

/** Delete the selected item and everything that cannot exist without it: its wires, labels, binding, mates,
 *  shield ends, loads, loose ends, its end of a finished cable, and a cable none of whose wires is left. Two things that name it stay, for the checks to
 *  report, because dropping them would hide what a person decided: the `via` of a wire (without it the
 *  wire would quietly take another way, and be cut to another length; `bad-via` says so instead), and a
 *  confirmation (`confirmation-void`). */
export function remove(doc: Doc, sel: NonNullable<Sel>): Doc {
  const pin = sel.kind === 'pin' ? sel.id : undefined, left = removeOnly(doc, sel)
  return pruneFinished(doc, pruneLoose(doc, pruneMates(doc, pruneCables(doc, pruneShields(doc, pruneView(doc, pruneBindings(doc, pruneLoads(doc, pruneLabels(doc, left)))), pin)), pin)))
}
function removeOnly(doc: Doc, sel: NonNullable<Sel>): Doc {
  switch (sel.kind) {
    case 'wire': return { ...doc, wires: doc.wires.filter(w => w.id !== sel.id) }
    case 'pin': return { ...doc, wires: doc.wires.filter(w => pinKey(doc, w.from) !== sel.id && pinKey(doc, w.to) !== sel.id) }
    case 'segment':
      return { ...doc, topology: { ...doc.topology, segments: doc.topology.segments.filter(s => s.id !== sel.id) } }
    case 'splice':
      return { ...doc, splices: doc.splices.filter(s => s.id !== sel.id), wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'loose':                                      // with the wire it ends, which would otherwise end nowhere
      return { ...doc, loose_ends: doc.loose_ends?.filter(e => e.id !== sel.id), wires: doc.wires.filter(w => w.from !== sel.id && w.to !== sel.id) }
    case 'connector':
    case 'node': {
      const gone = new Set([...doc.splices, ...doc.loose_ends ?? []].filter(s => s.at === sel.id).map(s => s.id))
      const dead = (end: string) => gone.has(end) || pinConnector(end) === sel.id
      return {
        ...doc,
        connectors: doc.connectors.filter(c => c.id !== sel.id),
        topology: {
          ...doc.topology,
          nodes: doc.topology.nodes.filter(n => n.id !== sel.id),
          segments: doc.topology.segments.filter(s => !s.between.includes(sel.id)),
        },
        splices: doc.splices.filter(s => !gone.has(s.id)),
        ...(doc.loose_ends ? { loose_ends: doc.loose_ends.filter(e => !gone.has(e.id)) } : {}),
        wires: doc.wires.filter(w => !dead(w.from) && !dead(w.to)),
      }
    }
  }
}

/** The design as its file has it: the sections this editor does not know back at the top, beside
 *  the known ones, where the file had them, and what it could not use back in its place. Kept as the
 *  browser's draft, and handed to the engine. */
export function asFile({ extra, last: _, unread, ...doc }: Doc): Record<string, unknown> {
  const file = putBack({ ...extra, ...doc }, unread)
  return { ...file, kabelschau: formatOf(file) }
}

// ---- import: tolerate hand-written files -------------------------------------------------------
const list = (v: unknown): Record<string, unknown>[] =>
  Array.isArray(v) ? v.filter(x => x && typeof x === 'object' && !Array.isArray(x)) as Record<string, unknown>[] : []

/** Turn parsed YAML into a Doc: set aside what cannot be used, fill in the implicit segment/wire ids and
 *  lay out anything unplaced. */
export function normalize(raw: unknown): Doc {
  const { raw: r, unread } = takeOut(plain(raw) ? raw : {})
  const topo = (r.topology && typeof r.topology === 'object' ? r.topology : {}) as Record<string, unknown>
  const pendingFolds = new Map<string, FoldHint>()
  const { nodes: _n, segments: _s, ...topoExtra } = topo
  const extra = Object.fromEntries(Object.entries(r).filter(([k]) => !Object.hasOwn(FIELDS.design, k)))
  const assembly = r.assembly as Doc['assembly']
  const devices = list(r.devices).map(d => ({ ...d, id: String(d.id ?? ''),
    ...(d.interfaces != null ? { interfaces: list(d.interfaces).map(i => ({ ...i, id: String(i.id ?? ''),
      ...(i.pins != null ? { pins: list(i.pins).map(p => ({ ...p, pin: String(p.pin ?? '') })) } : {}) })) } : {}) })) as Device[]
  const bindings = list(r.bindings).map(b => ({ ...b, interface: String(b.interface ?? ''), connector: String(b.connector ?? '') })) as Binding[]
  const confirmations = list(r.confirmations).map(c => ({ ...c,
    wires: (Array.isArray(c.wires) ? c.wires : c.wires != null ? [c.wires] : []).map(String) })) as Confirmation[]
  const doc: Doc = {
    kabelschau: formatOf({ devices, bindings, cables: list(r.cables) as Cable[], styles: list(r.styles) as Style[], mates: list(r.mates) as Mate[], finished_cables: list(r.finished_cables) }),
    name: r.name == null ? 'Untitled harness' : typeof r.name === 'object' ? JSON.stringify(r.name) : String(r.name),
    ...(assembly ? { assembly } : {}),
    styles: list(r.styles) as Style[],
    connectors: list(r.connectors).map(c => ({ ...c, id: String(c.id) })) as Connector[],
    topology: {
      ...topoExtra,
      nodes: list(topo.nodes).map(n => ({ ...n, id: String(n.id) })) as TNode[],
      segments: list(topo.segments).map(({ fold, fold_hint, ...s }) => {
        const id = String(s.id)
        if (Array.isArray(fold) && fold.length === 2 && fold.every(Number.isFinite)) return { ...s, id, fold }
        // Earlier converters put the v1 flag directly in fold. Consume it once, after layout.
        const hint = fold ?? fold_hint
        const direction = typeof hint === 'string' ? hint.trim().toLowerCase() : ''
        if (hint === true || direction === 'auto') pendingFolds.set(id, 'auto')
        else if (['up', 'above', 'top'].includes(direction)) pendingFolds.set(id, 'up')
        else if (['down', 'below', 'bottom'].includes(direction)) pendingFolds.set(id, 'down')
        else if (hint) return { ...s, id, [UNREAD]: { ...s[UNREAD] as object, ...(fold ? { fold } : {}), ...(fold_hint ? { fold_hint } : {}) } }
        return { ...s, id }
      }) as Segment[],
    },
    splices: list(r.splices).map(s => ({ ...s, id: String(s.id), at: String(s.at) })) as Splice[],
    ...(list(r.loose_ends).length ? { loose_ends: list(r.loose_ends).map(e => ({ ...e, id: String(e.id), at: String(e.at) })) as LooseEnd[] } : {}),
    wires: list(r.wires).map(w => ({ ...w, id: String(w.id), from: String(w.from), to: String(w.to),
      ...(w.via != null ? { via: (Array.isArray(w.via) ? w.via : [w.via]).map(String).filter(Boolean) } : {}) })) as Wire[],
    ...(list(r.cables).length ? { cables: list(r.cables).map(c => ({ ...c, id: String(c.id) })) as Cable[] } : {}),
    ...(list(r.finished_cables).length ? { finished_cables: list(r.finished_cables).map(f => ({ ...f, id: String(f.id), ends: (f.ends as unknown[]).map(String) })) as FinishedCable[] } : {}),
    ...(r.allowance && typeof r.allowance === 'object' ? { allowance: r.allowance as Doc['allowance'] } : {}),
    ...(r.meta && typeof r.meta === 'object' && !Array.isArray(r.meta) ? { meta: r.meta as Doc['meta'] } : {}),
    ...(list(r.parts).length ? { parts: list(r.parts) as Doc['parts'] } : {}),
    ...(list(r.labels).length ? { labels: list(r.labels).map(l => ({ ...l, id: String(l.id), text: String(l.text ?? ''), where: String(l.where ?? '') })) as Label[] } : {}),
    ...(devices.length ? { devices } : {}),
    ...(bindings.length ? { bindings } : {}),
    ...(readView(r.system_view) ? { system_view: readView(r.system_view) } : {}),
    ...(confirmations.length ? { confirmations } : {}),
    // as written, whatever that is: the engine says what is wrong with one it cannot read
    ...(r.review != null && r.review !== '' ? { review: r.review as ReviewRecord } : {}),
    ...(r.parent != null && r.parent !== '' ? { parent: r.parent as ParentRecord } : {}),
    ...(list(r.mates).length ? { mates: list(r.mates).map(m => ({ ...m, from: String(m.from ?? ''), to: String(m.to ?? '') })) as Mate[] } : {}),
    ...(list(r.loads).length ? { loads: list(r.loads).map((l, i) => ({ ...l, id: String(l.id ?? `LD${i + 1}`) })) as Load[] } : {}),
    ...(Object.keys(extra).length ? { extra } : {}),
    ...(unread.length ? { unread } : {}),
  }
  const placed = [...doc.connectors, ...doc.topology.nodes].every(x => Array.isArray(x.pos) && x.pos.length === 2)
  // files from before connectors had an exit direction: turn each towards its first run
  const next = (id: string) => doc.topology.segments.find(s => s.between.includes(id))?.between.find(x => x !== id)
  let ready = placed
    ? { ...doc, connectors: doc.connectors.map(c => (!undecided(doc, c) || !next(c.id) ? c : { ...c, exit: facing(doc, c.id, next(c.id)!) })) }
    : autoLayout(doc)
  for (const [id, hint] of pendingFolds) ready = setFold(ready, id, hint)
  return placed ? ready : packComponents(ready)
}

/** Connected components of the physical topology, independent of signal names. */
export function connectedGroups(doc: Doc): string[][] {
  const nodes = new Set([...doc.connectors, ...doc.topology.nodes].map(c => c.id))
  const adj = new Map<string, string[]>()
  for (const { between: [a, b] } of doc.topology.segments) {
    adj.set(a, [...adj.get(a) ?? [], b])
    adj.set(b, [...adj.get(b) ?? [], a])
  }
  const groups: string[][] = []
  for (const id of nodes) {
    const ids = [id]
    nodes.delete(id)
    for (const key of ids) for (const to of adj.get(key) ?? []) {
      if (nodes.delete(to)) ids.push(to)
    }
    groups.push(ids)
  }
  return groups
}

/** Pack independent diagrams by their actual extents, including tall headers and folds. */
export function packComponents(doc: Doc): Doc {
  const components = connectedGroups(doc)
  if (components.length < 2) return doc
  const rects = housings(doc)
  const bounds = new Map(doc.connectors.map((c, i): [string, [...Bounds]] => [c.id, [...rects[i]]]))      // its own copies: they are widened below
  for (const n of doc.topology.nodes) {
    const [x, y] = n.pos!
    bounds.set(n.id, [x - 20, y - 20, x + 20, y + 20])
  }
  for (const { between: [a], fold } of doc.topology.segments) {
    const box = bounds.get(a)
    if (box && fold) {
      box[0] = Math.min(box[0], fold[0] - 60); box[1] = Math.min(box[1], fold[1] - 60)
      box[2] = Math.max(box[2], fold[0] + 60); box[3] = Math.max(box[3], fold[1] + 60)
    }
  }
  const groups = components.map(ids => {
    const boxes = ids.map(key => bounds.get(key)!)
    const x = Math.min(...boxes.map(b => b[0])), y = Math.min(...boxes.map(b => b[1]))
    return { ids, x, y, w: Math.max(...boxes.map(b => b[2])) - x + 200,
      h: Math.max(...boxes.map(b => b[3])) - y + 144 }
  })
  const height = Math.max(...groups.map(g => g.h), Math.sqrt(groups.reduce((a, g) => a + g.w * g.h, 0) / 1.5))
  let x = 0, y = 0, width = 0
  for (const g of groups) {
    if (y + g.h > height) { x += width; y = width = 0 }
    doc = moveBy(doc, g.ids, x - g.x, y - g.y)
    width = Math.max(width, g.w)
    y += g.h
  }
  return doc
}

/** A plain left-to-right layout: each tree's first connector on the left, branches to the right,
 *  every connector turned so its wires leave towards the rest of the harness. */
export function autoLayout(doc: Doc): Doc {
  const DX = doc.styles.some(s => s.image) ? 550 : 380, DY = 330
  const adj = new Map<string, string[]>()
  for (const s of doc.topology.segments) {
    const [a, b] = s.between
    adj.set(a, [...(adj.get(a) ?? []), b])
    adj.set(b, [...(adj.get(b) ?? []), a])
  }
  const at = new Map<string, Pos>(), depth = new Map<string, number>()
  let row = 0
  const place = (id: string, d: number, from: string | null): number => {
    at.set(id, [0, 0])                                  // mark visited before recursing
    depth.set(id, d)
    const ys: number[] = []
    for (const k of adj.get(id) ?? []) if (k !== from && !at.has(k)) ys.push(place(k, d + 1, id))
    const y = ys.length ? (ys[0] + ys[ys.length - 1]) / 2 : row++ * DY
    at.set(id, [d * DX, y])
    return y
  }
  for (const id of [...doc.connectors, ...doc.topology.nodes].map(x => x.id)) if (!at.has(id)) place(id, 0, null)
  const laid: Doc = {
    ...doc,
    connectors: doc.connectors.map(c => {
      const [x, y] = at.get(c.id)!
      const next = (adj.get(c.id) ?? [])[0]
      const exit: Exit = next && depth.get(next)! < depth.get(c.id)! ? 'left' : 'right'
      const turned = undecided(doc, c) ? { ...c, exit }
        : next && fixedModel(doc, c) && c.rot == null && !c.exit
          ? { ...c, rot: ((ORDER.indexOf(exit) - ORDER.indexOf(exitOf(doc, c)) + 4) % 4) * 90 } : c
      const { w, h } = bodyOf(doc, turned)
      return { ...turned, pos: [Math.round(x - w / 2), Math.round(y - h / 2)] as Pos }
    }),
    topology: { ...doc.topology, nodes: doc.topology.nodes.map(n => ({ ...n, pos: at.get(n.id)! })) },
  }
  // Only reorder independent leaves. Keep the order and positions of subtrees.
  for (const hub of laid.connectors) {
    if ((adj.get(hub.id)?.length ?? 0) < 2) continue
    const leaves = laid.topology.segments.flatMap(s => {
      if (!s.between.includes(hub.id)) return []
      const id = s.between.find(k => k !== hub.id)!
      const c = laid.connectors.find(item => item.id === id)
      if (!c || adj.get(id)?.length !== 1 || depth.get(id)! <= depth.get(hub.id)!) return []
      return [{ c, y: pinGroupPort(laid, hub, s)[1] }]
    })
    if (leaves.length < 2 || leaves.length !== adj.get(hub.id)?.length) continue
    leaves.sort((a, b) => a.y - b.y)
    const heights = leaves.map(({ c }) => bodyOf(laid, c).h)
    const spacing = Math.max(DY, ...heights) + 10
    leaves.forEach(({ c }, i) => {
      c.pos = [c.pos![0], Math.round(at.get(hub.id)![1] + (i - (leaves.length - 1) / 2) * spacing - heights[i] / 2)]
    })
  }
  return laid
}

// ---- wire colours (DIN/IEC two-letter codes, as the Python renderer reads them) ----------------
export const WIRE_COLORS: Record<string, string> = {
  BK: '#000000', WH: '#ffffff', GY: '#999999', PK: '#ff66cc', RD: '#ff0000', OG: '#ff8000',
  YE: '#ffff00', GN: '#00c000', TQ: '#00ffff', BU: '#0066ff', VT: '#8000ff', BN: '#895956',
}
/** Codes a file may use that the colour picker does not offer: drawn as the Python renderer draws them. */
const MORE_COLORS: Record<string, string> = {
  OL: '#708000', LB: '#a0dfff', BG: '#ceb673', IV: '#f5f0d0', SL: '#708090', CU: '#d6775e',
  SN: '#aaaaaa', SR: '#84878c', GD: '#ffcf80',
}
export const wireCss = (color?: string): string => {
  if (!color) return '#b8c2c9'
  if (color.startsWith('#')) return color.split(':')[0]
  const code = color.slice(0, 2).toUpperCase()
  return WIRE_COLORS[code] ?? MORE_COLORS[code] ?? '#b8c2c9'
}

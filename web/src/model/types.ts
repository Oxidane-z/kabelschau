import type { SystemView } from '../system'
import type { Figures, Load } from '../calc'
import { type Unread, plain } from '../unread'

// The design document (format 2, see docs/format-v2.md; format 3 when it records the boards it plugs
// into). The edits to it are in edit.ts and rewire.ts.

export type Pos = [number, number]
/** The part of a drawing that is in view: where its origin is on the screen, and how much it is magnified. */
export interface View { tx: number; ty: number; k: number }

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
  /** For an RF connector: the types of coaxial cable it is made for, and its impedance. */
  cables?: string | string[]; impedance_ohm?: number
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
  /** the size as a cross-section in mm², instead of `awg` */ mm2?: number; /** what kind of wire it is, as UL1061 (wireTypes.ts) */ type?: string; cable?: string
  /** which core of its cable this wire is, counted from 1, or `s` for its shield */ core?: number | 's'; via?: string[]; extra_mm?: number
  /** the group of wires it is twisted with (`twists`, twist.ts) */ twist?: string
  /** what a wire cut from a reel is ordered as; a core of a cable is bought with it */ maker?: string; part?: string; [k: string]: unknown }
/** A multi-core cable that wires can belong to (by its id, in their `cable`). */
export interface Cable extends Figures { id: string; /** `coax`: one centre conductor in a shield that is part of the line (coax.ts) */ kind?: string; type?: string
  /** of a coaxial cable */ impedance_ohm?: number; shield?: boolean; twisted?: boolean; /** its two cores are a differential pair */ pair?: boolean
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
/** What is known of a group of wires twisted together, besides which they are: each names it in its `twist`. A group with
 *  nothing more to say is not listed. */
export interface Twist { id: string; /** the length of one full turn */ pitch_mm?: number; /** its two wires are a differential pair */ pair?: boolean; [k: string]: unknown }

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
/** Whether the board fits a board connector, as the design records it (dnp_state in src/kabelschau/boards.py). */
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

/** The format a design is written in, as src/kabelschau/formats.py format_version: 5 when it has cables
 *  that are bought finished, a coaxial cable or wires twisted together, 4 when a cable
 *  lists the ends of its shield or a model names its pins, else 3 when it records boards; what an
 *  older Kabelschau would lose, so that it refuses the file instead. */
export function formatOf(doc: { [k in 'devices' | 'bindings' | 'cables' | 'styles' | 'mates' | 'finished_cables' | 'wires' | 'twists']?: unknown }): 2 | 3 | 4 | 5 {
  const said = (v: unknown) => v != null && v !== '' && !(typeof v === 'object' && !Object.keys(v).length)
  const listed = (items: unknown, field: string) => Array.isArray(items) && items.some(x => plain(x) && said(x[field]))
  return said(doc.finished_cables) || said(doc.twists) || listed(doc.cables, 'kind') || listed(doc.wires, 'twist') ? 5 : listed(doc.cables, 'shield_ends') || listed(doc.styles, 'pins') || said(doc.mates) ? 4 : said(doc.devices) || said(doc.bindings) ? 3 : 2
}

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
  twists?: Twist[]
  /** Extra length added to every cut: a percentage, and a fixed amount at each end. */
  allowance?: { per_end_mm?: number; percent?: number }
  /** The drawing's title block, and notes printed on it. */
  meta?: { part_number?: string; revision?: string; author?: string; date?: string; /** what a length may be off by, as printed */ length_tolerance?: string; /** the standard and class to build to, as printed */ workmanship?: string; notes?: string[] | string; [k: string]: unknown }
  /** Extra lines for the bill of materials: ties, labels, tape. */
  parts?: { item?: string; part?: string; maker?: string; qty?: number; unit?: string; note?: string; /** the system network it is for, where the design is split into them */ network?: string }[]
  labels?: Label[]
  /** The list the cables come from, as it was read. What of it can be made is worked out by the engine (src/kabelschau/lines.py). */
  connections?: Connections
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

/** A line of the list a system is made from: a cable from one board connector to another, "fc.J3". `unread` is what its
 *  cells said that could not be taken, and `made` what was made of it. */
export interface ListedRow { id?: string; from?: string; to?: string; unread?: Record<string, string>; settled?: Settled; made?: LineMade; [k: string]: unknown }
/** What a person settled of a line: which pins go together, and the connector model at each end. */
export interface Settled { pins?: string; from?: string; to?: string }
/** What was made of a line, as making.py writes it. */
export interface LineMade { runs: string[]; ends: { connector: string; style: string }[]; wires: { id: string; from: string; to: string; nets?: string[]; awg?: number; mm2?: number; color?: string }[] }
export interface Connections { source?: Record<string, unknown>; boards?: Record<string, string>; insulation?: Record<string, number>; rows?: ListedRow[]; [k: string]: unknown }

export type Sel =
  | { kind: 'connector' | 'node' | 'segment' | 'splice' | 'loose' | 'wire' | 'pin'; id: string }
  | null

/** Who confirmed a review finding of the electrical rules, why, and exactly what (its rule and fingerprint). */
export interface Confirmation { rule: string; wires: string[]; fingerprint: string; by: string; why: string; date?: string; [k: string]: unknown }
/** Who reviewed a design, why, and of exactly what: ids of what is made and of the rules, and the exceptions
 *  confirmed then (src/kabelschau/revision.py). */
export interface ReviewRecord { by: string; why: string; date?: string; fingerprint: string; rules: string; exceptions?: Confirmation[]; [k: string]: unknown }
/** A release by its name and revision, and the checksums of its source file and package. */
export interface ParentRecord { name?: string; revision: string; source_sha256?: string; package_sha256?: string; [k: string]: unknown }

export const emptyDoc = (): Doc => ({
  kabelschau: 2, name: 'Untitled harness', styles: [], connectors: [],
  topology: { nodes: [], segments: [] }, splices: [], wires: [],
})

import type { SystemGraph } from '../system'
import type { Calculations } from '../calc'
import type { Build } from '../build'
import type { Confirmation, ParentRecord } from './types'

// What the Python engine derives from a Doc (Design.report()).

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

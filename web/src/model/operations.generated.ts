// Made by tools/engine_types.py from the table in src/kabelschau/bridge.py: change that, and run it again.
// What the engine can be asked besides checking the open design (engine.ts `task`), and what it answers.
import type { Doc, Style } from './types'
import type { Report, LineReason, CutRow } from './report.generated'
/** A problem with what was asked for. */
export type EngineIssue = {
  level: 'error' | 'warning'; /** a stable id of the kind of problem */ code: string; /** the id or the place it is about, "" for none */ where: string
  /** in a sentence for a person */ message: string; /** the ids of everything it is about */ refs: string[]
}
/** The same where nothing says what else it is about. */
export type PlainIssue = {
  level: 'error' | 'warning'; /** a stable id of the kind of problem */ code: string; /** the id or the place it is about, "" for none */ where: string
  /** in a sentence for a person */ message: string
}
/** One field that is not what it was. */
export type Value = {
  field: string; before: unknown; after: unknown
}
/** A wire that is not the same in two designs. */
export type WireChange = {
  /** its id; a shield end is "W1.s" */ wire: string; /** in a comparison of network projects: which of them it is in */ network?: string
  change: 'added' | 'removed' | 'changed'; /** the fields that differ, for one that changed */ fields: string[]; /** what each of those was and is */ values: Value[]
  signal: string; from: string; to: string; /** the length it was cut to, in mm; null where it was not there or its length not known */ before_mm: number | null
  /** the length it is cut to now, in mm; null as for `before_mm` */ after_mm: number | null
}
/** How many segments are how far. */
export type BuildCount = {
  segments: number; /** how many of them are installed */ installed: number; /** how many have no status */ not_given: number
  /** by status: how many segments have it */ counts: Record<string, number>
}
/** One network's project. */
export type NetworkSummary = {
  network: string; /** the name of its project */ name: string; connectors: number; segments: number; wires: number
  /** the wire cut for it, in mm, as far as lengths are known */ known_mm: number; /** how many wires have no known length */ unknown: number
  /** its cut list */ cuts: CutRow[]; /** the wires inside finished cables, which are not cut */ prebuilt_wires: string[]; build: BuildCount
  /** as Release in the report */ release: { formal: boolean; summary: string; message: string }
}
/** The network projects of one system, added up. */
export type Summary = {
  /** the name of the whole */ name: string; networks: NetworkSummary[]; /** the networks with no project among those given */ missing: string[]
  /** whether every project may be made */ formal: boolean; /** what stands in the way, "" for nothing */ message: string
}
/** What network projects changed against the design they were split from. */
export type Diff = {
  name: string; missing: string[]; changes: WireChange[]; /** all wire cut before, in mm */ before_mm: number; /** and now, in mm */ after_mm: number; wires_before: number
  wires_after: number
}
/** A row of the test table to do again, or no more. */
export type TestChange = {
  /** "repeat": the row is the same, and what it proves was touched */ change: 'added' | 'removed' | 'repeat'; net: string; from: string; to: string; expect: string
  probe?: string; /** the ids of the wires it is about */ wires: string[]
}
/** Anything else that differs. */
export type ItemChange = {
  /** the part of the design it is in, "connectors" */ section: string; id: string; change: 'added' | 'removed' | 'changed' | 'reordered'
  /** what each of those was and is */ values: Value[]; /** the ids of the wires it is about */ wires: string[]
}
/** A line of the bill of materials with another quantity, in its unit. */
export type BomChange = {
  kind: string; item: string; maker: string; part: string; unit: string; note: string; before: number; after: number
}
/** A pin that is not what it was. */
export type PinChange = {
  pin: string; change: 'added' | 'removed' | 'changed'; /** the fields that differ, for one that changed */ fields: string[]
  /** what each of those was and is */ values: Value[]; /** the ids of the wires it is about */ wires: string[]
}
/** A new design, or why there is none. */
export type Made = {
  /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
}
/** A connector with one pin that may be a soldered wire end. */
export type Candidate = {
  connector: string; label: string; model: string; wires: string[]; /** its label or model speaks of solder */ says_solder: boolean
  /** why it cannot be made a soldered end, "" where it can */ blocked: string
}
export type Soldered = {
  /** the design made, a new one; null where it was refused */ document: Doc | null; converted: { connector: string; loose_ends: string[] }[]
  /** why one cannot be converted, or which confirmations would lapse */ issues: PlainIssue[]
}
/** A sheet of the drawing. */
export type DrawingSheet = {
  /** its number, from 1 */ sheet: number; /** how many there are */ of: number; /** the set it belongs to, "" where the design has one only */ network: string; svg: string
}
/** What a row says of a wire, or a wire was given. */
export type WireSaid = {
  signal?: string; color?: string; awg?: number; /** in mm² */ mm2?: number
}
export type PinTablePlan = {
  /** the file as read */ table: { encoding: string; delimiter: string; /** the line of the heading, 0 for none */ heading: number; rows: { line: number; cells: string[] }[]; columns: ({ heading: string; /** what it holds, "" for a column that is not read */ role: string; unit: '' | 'awg' | 'mm2' })[]; /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[] }
  /** what it says of the design */ plan: { /** by role: the column it is in, from 0 */ columns: Record<string, number>; /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; rows: ({ line: number; does: 'add' | 'change' | 'same'; /** "" for a new one */ wire: string; from: string; to: string; set: WireSaid; was: WireSaid; notes: string[] })[]; skipped: { line: number; code: string; reason: string; cells: string[] }[]; /** what taking it changes */ edits: { /** new wires: {from, to} and what WireSaid has */ add: unknown[]; change: ({ wire: string; set: WireSaid; drop: ('awg' | 'mm2')[] })[]; /** new runs, two ends each, their length not known */ runs: string[][] } }
}
export type LineTable = {
  encoding: string; delimiter: string; /** the line of the heading, 0 for none */ heading: number
  columns: { heading: string; /** what it holds, "" for a column that is not read */ role: string; unit: string }[]
  /** its first rows */ top: { line: number; cells: string[] }[]
}
export type LineBoard = {
  /** as the list has it */ name: string; /** the board of the design it is */ device: string; /** the file that board was read from, "" for none */ file: string
  /** a file given that has the same name, "" for none */ proposed: string; state: 'new' | 'known' | 'added' | 'differs' | 'no-file'
  /** how many of its connectors the design has then */ connectors: number; message: string
}
export type LineSize = {
  size: string; od_mm: number | null
}
export type LineRenamed = {
  id: string; was: string
}
/** What a list of connections says of a design, and the design with it, with the lines made that were to be. */
export type Lines = {
  /** how the list was read, null where none was given */ list: LineTable | null; /** the boards the list names */ boards: LineBoard[]
  /** wire sizes whose diameter over the insulation is asked for, or given for all of them */ sizes: LineSize[]; lines: Line[]
  /** ids of lines the list no longer has */ gone: string[]; /** ids of lines that were made into cables now */ made: string[]; format: string | null
  /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
}
/** Something the list or the boards want otherwise than it was made, or that was changed here since. */
export type LineChange = {
  /** what it is chosen by: K01:length, K01:moved:W3 */ id: string; line: string
  what: 'gauge' | 'type' | 'length' | 'kind' | 'ends' | 'moved' | 'named' | 'wire-new' | 'wire-gone' | 'wire-out' | 'cable-out' | 'remade' | 'gone' | 'pins' | 'cells'
  /** only the list changed; both did; only the design did, and stays; it cannot be done yet */ state: 'offered' | 'asked' | 'differs' | 'waits'
  /** the value it was made with, "" for none */ made: string; /** the one there is now */ design: string; /** the one the list and the boards want */ list: string
  /** the ids of the wires it is about */ wires: string[]; message: string; /** what can be chosen */ options: ('take' | 'keep')[]
}
/** What is to be done to the design for a change that was taken, in the order given. */
export type LineEdit = { do: 'wire'; wires: string[]; /** its fields, null for one that goes */ set: Record<string, unknown> } | { do: 'pins'; wire: string; from: string; to: string } | { do: 'add'; line: string; /** the wire */ new: unknown } | { do: 'length'; run: string; length_mm: number } | { do: 'twist'; line: string; wires: string[]; on: boolean } | { do: 'type'; kind: 'coax' | 'finished'; cables: string[]; type: string } | { do: 'remove'; wires: string[]; runs: string[]; nodes: string[]; connectors: string[] } | { do: 'replace'; connector: string; style: string; /** by a pin of it, the pin it is then */ map: Record<string, string>; /** the board connector it is on then */ interface: string; /** by a pin of the board, the pin of it that meets that */ pins: Record<string, string>; /** its label then, "" for none */ label?: string } | { do: 'lead'; runs: string[]; /** the connector they end at */ from: string; /** the one they are to end at */ to: string }
/** A cable of the list: whether all that is needed to make it is certain. */
export type Line = {
  id: string; /** a board and its connector, "fc.J3" */ from: string; to: string; kind: '' | 'loose' | 'twisted' | 'coax' | 'finished'; state: 'certain' | 'waits' | 'made'
  /** why it waits: all there are */ reasons: LineReason[]; ends: { from: LineEnd; to: LineEnd }
  /** the pins a wire would join */ wires: { from: string; to: string; net: string; /** the name at the other end, where it differs */ other?: string; /** why the two pins are joined */ basis: string }[]
  /** the nets no wire takes, by end */ left: { from: LineLeft; to: LineLeft }; /** what the list leaves out */ not_given: ('kind' | 'length' | 'gauge' | 'type')[]
  notes: string[]; /** what a person settled of it: pins, which go together, and from and to, the connector model at each end */ settled: Record<string, string>
  /** against the list the design had: "gone" is no longer in it, "kept" was made and left as it is, "" where no list was read */ change: '' | 'new' | 'changed' | 'same' | 'gone' | 'kept'
  /** the line of the file, 0 for one that is not in it */ line: number
}
export type LineEnd = {
  board: string; connector: string; /** the board of the design, "" where there is none */ device: string; /** its recorded connector */ interface: string
  /** the connector of the harness that is on it already, "" for none */ plug: string; /** the connector model it would take, "" where that is open */ housing: string
  /** those that mate it */ housings: { style: string; model: string }[]
  /** its pins, as the design has them recorded */ pins: ({ pin: string; net: string; state: 'net' | 'unnamed' | 'nc' | 'none' | 'conflict' })[]
}
export type LineLeft = { net: string; pins: string[] }[]
/** A design made of another program's file. */
export type WirevizImport = {
  format: 'wireviz' | 'altium-wiring'; version: string; /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
  /** of a WireViz file: where each part of the design comes from in it */ sourceMap?: unknown
  summary: { connectors: number; cables: number; wires: number; splices?: number }; detection?: Detection
}
export type WirevizExport = {
  format: 'wireviz'; version: string; /** what the file holds, null where it was refused */ data: unknown; /** the file */ text: string | null
  /** whether it holds all the design does */ complete: boolean; /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
  summary: { connectors: number; cables: number; wires: number; bundles: number }
  /** cables whose wires differ in size, which a WireViz cable cannot */ mixed: { cable: string; sizes: { gauge: string; wires: string[] }[] }[]
}
/** What a file is. */
export type Detection = {
  format: string | null; status: 'supported' | 'unsupported' | 'refused'; label: string; /** why it cannot be opened */ issues: PlainIssue[]
}
/** A board: its parts, each with its pins and their nets (src/kabelschau/kicad.py read_board). */
export type Board = {
  name: string; title: string; /** the file: {file, format, version, tool} */ source: unknown; /** all of them, where there are several */ sources?: unknown[]
  parts: { ref: string; connector: boolean; pins: { pin: string; state: string; [k: string]: unknown }[]; [k: string]: unknown }[]; [k: string]: unknown
}
export type BoardRead = {
  format: string | null; /** null where the file holds none */ board: Board | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; summary: { parts: number; connectors: number; nets: number }
  detection?: Detection
}
/** A housing that mates a board connector. */
export type Housing = {
  /** the id of the model */ style: string; model: string; maker: string; part: string; pincount: number; /** why it is taken to mate */ basis: string[]; score: number
}
/** Boards put together, and what mates their connectors. */
export type Plan = {
  boards: Board[]; /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
  /** for each board, for each of its parts */ parts: { /** the pins a mating housing needs */ count: number; /** best first */ housings: Housing[] }[][]
}
/** Wires between two board connectors, proposed by the names of their nets. */
export type Proposal = {
  pairs: { a: string; b: string; net: string; /** the name on b, where it differs */ other?: string; basis: string }[]
  /** nets that fit each other in more than one way: {a, b, basis} */ unclear: unknown[]; /** pins that fit none: {a, b} */ unmatched: unknown
}
export type BoardHarnessMade = {
  format: string | null; /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
}
export type Added = {
  format: string | null; /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
  /** what was made */ added: { device: string; interface: string; connector: string; segment: string; wires: string[] } | null
}
/** How boards differ from what a design recorded about them. */
export type Comparison = {
  boards: Board[]; /** which board each device of the design is */ devices: unknown[]; /** which connector of it each recorded one is */ interfaces: unknown[]
  changes: ({ id: string; kind: string; message: string; /** the ids of the wires it is about */ wires: string[]; options: ('keep' | 'accept' | 'follow')[]; default: 'keep' | 'accept'; [k: string]: unknown })[]
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; /** false while a choice is open */ ready: boolean
  /** names what was compared; `apply` takes it */ token: string
}
export type Applied = {
  format: string | null; /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; /** the ids of the changes made */ applied: string[]
  /** and of those left as recorded */ kept: string[]
}
/** What a design changed against an earlier one. */
export type Difference = {
  name: string; before: { revision: string; fingerprint: string }; after: { revision: string; fingerprint: string }
  /** nothing that decides what is made differs */ same: boolean; wires: WireChange[]; tests: TestChange[]; items: ItemChange[]; bom: BomChange[]
  /** all wire cut before, in mm */ before_mm: number; /** and now, in mm */ after_mm: number
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]
}
/** What a list says of a design, and what has changed for the lines that are made. */
export type LinesCompared = {
  /** how the list was read, null where none was given */ list: LineTable | null; /** the boards the list names */ boards: LineBoard[]
  /** wire sizes whose diameter over the insulation is asked for, or given for all of them */ sizes: LineSize[]; lines: Line[]
  /** ids of lines the list no longer has */ gone: string[]; /** ids of lines that were made into cables now */ made: string[]; format: string | null
  /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; changes: LineChange[]
  /** lines that may only have another id now */ renamed: LineRenamed[]; /** lines that are made, with a change that waits until something is settled */ open: Line[]
  /** names this comparison: `change` takes only what was chosen from it */ token: string
}
/** That, with the changes that were chosen. */
export type LinesChanged = {
  /** how the list was read, null where none was given */ list: LineTable | null; /** the boards the list names */ boards: LineBoard[]
  /** wire sizes whose diameter over the insulation is asked for, or given for all of them */ sizes: LineSize[]; lines: Line[]
  /** ids of lines the list no longer has */ gone: string[]; /** ids of lines that were made into cables now */ made: string[]; format: string | null
  /** the design made, a new one; null where it was refused */ document: Doc | null
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; changes: LineChange[]
  /** lines that may only have another id now */ renamed: LineRenamed[]; /** lines that are made, with a change that waits until something is settled */ open: Line[]
  /** names this comparison: `change` takes only what was chosen from it */ token: string; edits: LineEdit[]; /** ids of the lines to make after that */ make: string[]
  /** by wire, the runs it is to keep to then */ ways: Record<string, string[]>
}
/** What a design changed, by its pins too. */
export type Changes = {
  name: string; before: { name: string; part_number: string; revision: string; fingerprint: string }
  after: { name: string; part_number: string; revision: string; fingerprint: string }; /** nothing that decides what is made differs */ same: boolean; wires: WireChange[]
  tests: TestChange[]; items: ItemChange[]; bom: BomChange[]; /** all wire cut before, in mm */ before_mm: number; /** and now, in mm */ after_mm: number
  /** what a person should know of it. With an error among them nothing was made */ issues: EngineIssue[]; pins: PinChange[]
}
/** What the engine can be asked, by the name it is asked by: what goes there, as JSON, and what comes back. */
export type Operations = {
  /** Check a design and work out everything that follows from it. */
  report: { payload: Doc; result: Report }
  /** The manufacturing drawing in one SVG, its sheets one below the other. */
  draw: { payload: { doc: Doc; /** printed in the title block unless the design gives one, "" for none */ date: string; paper: 'A3' | 'A4'; /** those kept beside the design, for its table of revisions */ releases: unknown[] }; result: string }
  /** The manufacturing drawing sheet by sheet. */
  sheets: { payload: { doc: Doc; /** printed in the title block unless the design gives one, "" for none */ date: string; paper: 'A3' | 'A4'; /** those kept beside the design, for its table of revisions */ releases: unknown[] }; result: DrawingSheet[] }
  /** A design in the file format 1 as one in format 2. */
  convert: { payload: { /** what the file holds */ source: Record<string, unknown>; name: string }; result: Doc }
  /** A WireViz file as a design. */
  'import-wireviz': { payload: { /** the file */ text: string; name: string }; result: WirevizImport }
  /** A design as a WireViz file, with what that leaves out. */
  'export-wireviz': { payload: { doc: Doc; /** by cable whose wires differ in size: the one to write it with */ gauges?: Record<string, string>; /** a person has seen what is lost */ accept_loss?: boolean }; result: WirevizExport }
  /** Each network of a design as a project of its own. */
  split: { payload: Doc; result: Doc[] }
  /** Network projects of one system, added up. */
  summary: { payload: Doc[]; result: Summary }
  /** What network projects changed against the design they were split from. */
  compare: { payload: { original: Doc; members: Doc[] }; result: Diff }
  /** What a design changed against the release it was made from. */
  difference: { payload: { parent: Doc; doc: Doc }; result: Difference }
  /** The same between any two designs, with what became of each pin. */
  changes: { payload: { before: Doc; after: Doc }; result: Changes }
  /** Record that a person has reviewed the design as it is. Only for that person: a program must not ask for it by itself. */
  review: { payload: { doc: Doc; /** who */ by: string; /** why it is right */ why: string; /** 2026-12-23 */ date?: string }; result: Made }
  /** A release as a new draft with the next revision. */
  'new-revision': { payload: { /** the design of the release */ doc: Doc; /** the checksums of its files, one or both */ parent: { source_sha256?: string; package_sha256?: string }; /** revisions there are already */ taken?: string[] }; result: Made }
  /** Read a CSV file with a row for each pin, and say what it changes in the design. */
  'pin-table': { payload: { doc: Doc; /** what a person says instead of what is found out: {delimiter, heading, columns, connector, unit} */ choices: Record<string, unknown> | null }; file: Uint8Array; result: PinTablePlan }
  /** A list of the cables of a system: a row for each, from one board connector to another. */
  connections:
    | /** What the list says, which of its lines are certain, and why the others wait. Nothing is changed. */ { payload: { action: 'read'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** connector models to look for a mating housing in */ styles: Style[]; /** what is known of the list; its file, or the pasted cells, go with it. Without a file the list the design has is looked at again */ list: { /** of the file */ name?: string; delimiter?: string; /** the line that has the headings */ heading?: number; /** which column has what, from 0: {id: 0, from_board: 1} */ columns?: Record<string, number>; /** by the name of a board in the list: the name of its file, {device: id} for a board of the design, or null for one without a file */ ties?: Record<string, unknown>; /** by size of the wire, such as 28 AWG: the diameter over its insulation in mm, null to forget it */ insulation?: Record<string, number | null>; /** ids of lines the list no longer has, to take out of the design */ remove?: string[]; /** by the id of a line that waits, what a person settled of it: {pins: "1-4, 2-3", from: a connector model, to: another}, or null for nothing any more */ settle?: Record<string, unknown>; /** true to make every line that is certain into a cable, or a list of ids */ make?: unknown; /** by its prefix, the highest number an id had that is no longer in the design: {W: 12} */ last?: Record<string, unknown>; /** by the new id of a line, the one it was made under */ renamed?: Record<string, string>; /** true for every change that is offered, or by the id of a change take or keep */ choose?: unknown; /** that of the comparison they were chosen from */ token?: string; /** by wire, the runs it is to keep to */ ways?: Record<string, string[]> } }; file?: Uint8Array; result: Lines }
    | /** The design with the list and the boards it names, and with a cable for each line that `make` asks for. */ { payload: { action: 'take'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** connector models to look for a mating housing in */ styles: Style[]; /** what is known of the list; its file, or the pasted cells, go with it. Without a file the list the design has is looked at again */ list: { /** of the file */ name?: string; delimiter?: string; /** the line that has the headings */ heading?: number; /** which column has what, from 0: {id: 0, from_board: 1} */ columns?: Record<string, number>; /** by the name of a board in the list: the name of its file, {device: id} for a board of the design, or null for one without a file */ ties?: Record<string, unknown>; /** by size of the wire, such as 28 AWG: the diameter over its insulation in mm, null to forget it */ insulation?: Record<string, number | null>; /** ids of lines the list no longer has, to take out of the design */ remove?: string[]; /** by the id of a line that waits, what a person settled of it: {pins: "1-4, 2-3", from: a connector model, to: another}, or null for nothing any more */ settle?: Record<string, unknown>; /** true to make every line that is certain into a cable, or a list of ids */ make?: unknown; /** by its prefix, the highest number an id had that is no longer in the design: {W: 12} */ last?: Record<string, unknown>; /** by the new id of a line, the one it was made under */ renamed?: Record<string, string>; /** true for every change that is offered, or by the id of a change take or keep */ choose?: unknown; /** that of the comparison they were chosen from */ token?: string; /** by wire, the runs it is to keep to */ ways?: Record<string, string[]> } }; file?: Uint8Array; result: Lines }
    | /** What the list says, and what of it is not as it was made any more. */ { payload: { action: 'compare'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** connector models to look for a mating housing in */ styles: Style[]; /** what is known of the list; its file, or the pasted cells, go with it. Without a file the list the design has is looked at again */ list: { /** of the file */ name?: string; delimiter?: string; /** the line that has the headings */ heading?: number; /** which column has what, from 0: {id: 0, from_board: 1} */ columns?: Record<string, number>; /** by the name of a board in the list: the name of its file, {device: id} for a board of the design, or null for one without a file */ ties?: Record<string, unknown>; /** by size of the wire, such as 28 AWG: the diameter over its insulation in mm, null to forget it */ insulation?: Record<string, number | null>; /** ids of lines the list no longer has, to take out of the design */ remove?: string[]; /** by the id of a line that waits, what a person settled of it: {pins: "1-4, 2-3", from: a connector model, to: another}, or null for nothing any more */ settle?: Record<string, unknown>; /** true to make every line that is certain into a cable, or a list of ids */ make?: unknown; /** by its prefix, the highest number an id had that is no longer in the design: {W: 12} */ last?: Record<string, unknown>; /** by the new id of a line, the one it was made under */ renamed?: Record<string, string>; /** true for every change that is offered, or by the id of a change take or keep */ choose?: unknown; /** that of the comparison they were chosen from */ token?: string; /** by wire, the runs it is to keep to */ ways?: Record<string, string[]> } }; file?: Uint8Array; result: LinesCompared }
    | /** The rows as they are to be with the changes that were chosen, and what is to be done to the design for them. */ { payload: { action: 'change'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** connector models to look for a mating housing in */ styles: Style[]; /** what is known of the list; its file, or the pasted cells, go with it. Without a file the list the design has is looked at again */ list: { /** of the file */ name?: string; delimiter?: string; /** the line that has the headings */ heading?: number; /** which column has what, from 0: {id: 0, from_board: 1} */ columns?: Record<string, number>; /** by the name of a board in the list: the name of its file, {device: id} for a board of the design, or null for one without a file */ ties?: Record<string, unknown>; /** by size of the wire, such as 28 AWG: the diameter over its insulation in mm, null to forget it */ insulation?: Record<string, number | null>; /** ids of lines the list no longer has, to take out of the design */ remove?: string[]; /** by the id of a line that waits, what a person settled of it: {pins: "1-4, 2-3", from: a connector model, to: another}, or null for nothing any more */ settle?: Record<string, unknown>; /** true to make every line that is certain into a cable, or a list of ids */ make?: unknown; /** by its prefix, the highest number an id had that is no longer in the design: {W: 12} */ last?: Record<string, unknown>; /** by the new id of a line, the one it was made under */ renamed?: Record<string, string>; /** true for every change that is offered, or by the id of a change take or keep */ choose?: unknown; /** that of the comparison they were chosen from */ token?: string; /** by wire, the runs it is to keep to */ ways?: Record<string, string[]> } }; file?: Uint8Array; result: LinesChanged }
  /** Connectors with one pin that are soldered wire ends in truth. */
  soldered:
    | /** Those that may be. */ { payload: { action: 'list'; doc: Doc }; result: Candidate[] }
    | /** Those chosen written as soldered ends. */ { payload: { action: 'convert'; doc: Doc; connectors: string[]; /** by connector: the point its end is drawn at, [x, y] */ at?: Record<string, unknown> | null; /** confirmations that no longer hold may lapse */ accept_loss?: boolean }; result: Soldered }
  /** Boards read from KiCad or Altium, and harnesses made of them. */
  kicad:
    | /** Read a board, as a text or, for an Altium document, as its file. An Altium wiring diagram gives a design. */ { payload: { action: 'read'; /** of the file */ name: string; text?: string }; file?: Uint8Array; result: BoardRead | WirevizImport }
    | /** Put the files of one board together, and find the housings that mate each part. */ { payload: { action: 'plan'; /** boards as `read` and `plan` give them */ boards: Board[]; /** connector models to look for a mating housing in */ styles: Style[] }; result: Plan }
    | /** Propose wires between two parts. */ { payload: { action: 'propose'; /** a part of a board */ a: unknown; /** another */ b: unknown }; result: Proposal }
    | /** A harness between two board connectors. */ { payload: { action: 'harness'; /** which connectors, housings and wires (src/kabelschau/kicad.py board_harness and add_board) */ spec: Record<string, unknown>; /** connector models to look for a mating housing in */ styles: Style[] }; result: BoardHarnessMade }
    | /** One more board connector in a design. */ { payload: { action: 'add'; doc: Doc; /** which connectors, housings and wires (src/kabelschau/kicad.py board_harness and add_board) */ spec: Record<string, unknown>; /** connector models to look for a mating housing in */ styles: Style[] }; result: Added }
    | /** Revised boards against what a design recorded of them. Nothing is changed. */ { payload: { action: 'compare'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** which board a device is and which connector a recorded one: {devices, interfaces} */ links?: Record<string, unknown> | null; /** connector models to look for a mating housing in */ styles: Style[] }; result: Comparison }
    | /** The design with the changes chosen. */ { payload: { action: 'apply'; doc: Doc; /** boards as `read` and `plan` give them */ boards: Board[]; /** which board a device is and which connector a recorded one: {devices, interfaces} */ links?: Record<string, unknown> | null; /** by change: keep, accept or follow */ decisions?: Record<string, unknown> | null; /** connector models to look for a mating housing in */ styles: Style[]; /** of the comparison these were chosen in */ token?: string | null }; result: Applied }
}
export type Operation = keyof Operations

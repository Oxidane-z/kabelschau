// Made by tools/engine_types.py from src/kabelschau/report.schema.json: change that, and run it again.
// What the engine works out from a design, `Design.report()`.
/** Everything the engine works out from a design. */
export type Report = {
  /** every problem there is now: errors in the design, warnings, and what the rules found. The list is in the order of the checks, not of importance. A finding that a person has confirmed is not here but in release.confirmed */ issues: Issue[]
  /** whether the harness may be made, and what is still to be done before */ release: Release; /** what is electrically joined, a group of pins each */ nets: Net[]
  /** by wire id: the ids of the segments the wire runs through, in order from its `from` end; null where no path joins its two ends */ routes: Record<string, string[] | null>
  /** by segment id: the ids of the wires that run through it */ segment_load: Record<string, string[]>
  /** by pin ("J1.2"), only for pins that hold more than one conductor: the ids of the wires in it, and shields as "W1.s" */ double_crimps: Record<string, string[]>
  /** one row for each wire: how long it is and where it goes. Also the wires that come inside a finished cable (class "inside"), which are not cut */ cut_list: CutRow[]
  /** the ids of the wires inside a finished cable assembly: nothing of them is cut, stripped or crimped */ prebuilt_wires: string[]
  /** the loose wire to cut, added up by type, size, colour and part number */ cut_summary: CutSummaryRow[]
  /** by segment id: how thick the bundle is and how tightly it may be bent */ segments: Record<string, SegmentInfo>
  /** how much of each sleeve, braid or heat-shrink is needed */ coverings: CoveringRow[]; /** one row for each cable that has wires */ cables: CableRow[]
  /** those rows of `cables` that are cut here: cables the design describes, not one inside a finished assembly */ cut_cables: CableRow[]
  /** one row for each group of wires twisted together */ twists: TwistRow[]; /** the bill of materials */ bom: BomRow[]
  /** what to check with a continuity tester: `continuity` from the first pin of each net to each of its others, `open` for each pin with no wire, and `continuity` for the shield of a coax, from shell to shell or to what it is terminated on */ test_table: TestRow[]
  /** one `isolated` row for each net of several pins: its first pin must be joined to no pin of another net; and one for each coax, its centre conductor against its shield (`J1.1` to `J1.shell`) */ isolation: TestRow[]
  /** one row for each wire end made here: what to do to it */ ends: EndRow[]
  /** one row for each empty cavity to close with a plug, where the connector model names one */ plugs: PlugRow[]
  /** the labels to print and where each goes */ labels: LabelRow[]; /** boards, connectors and wires as one graph */ system: SystemGraph
  /** voltage drop, mass, bundle diameters and bend radii */ calculations: Calculations; /** how far building is, as the status of each segment says */ build: Build
  /** what a harness maker needs for a quote and the design does not say. It stops nothing: whether the design may be made is `release` alone */ missing_for_quote: MissingForQuote[]
  /** what an export still lacks, to be said before it is made: whether the design may be made, the nets that could not be judged, the rows of `bom` that cannot be ordered yet, and the review */ readiness?: Readiness
  /** what is not made of the list of connections the design keeps, only of a design that keeps one */ connections?: Connections
}
/** How far the list of connections a design keeps is made: a line of it is a cable between two board connectors. It stops nothing: whether the design may be made is `release` alone. */
export type Connections = {
  /** one for each line, in the order of the list */ lines: ListedLine[]; /** of how many there is something in the design */ made: number
  /** of how many there is nothing in the design */ not_made: number
}
/** A line of the list, as far as the design itself shows it. Which connector models mate the boards is not looked up here: the operation `connections` does, with the models there are. */
export type ListedLine = {
  /** its id in the list, "" for none */ id: string; /** the board and the connector it comes from, "fc.J3" */ from: string
  /** the board and the connector it goes to */ to: string
  /** made: it is in the design. waits: `reasons` say why it cannot be made. open: nothing here speaks against it, and its housings are still to be looked up */ state: 'waits' | 'open' | 'made'
  /** why it waits, each reason there is */ reasons: LineReason[]
}
/** One thing that is open about a line of the list. */
export type LineReason = {
  /** a stable id of the kind of reason */ code: 'bad-line' | 'no-board' | 'no-connector' | 'not-fitted' | 'names-open' | 'pin-taken' | 'no-housing' | 'several-housings' | 'kind-differs' | 'no-terminal' | 'insulation-missing'
  /** the reason in a sentence for a person */ message: string; /** the end of the cable it is about, "" for both or neither */ end: '' | 'from' | 'to'
  /** for insulation-missing: the size of the wire whose diameter is asked for, such as "28 AWG" */ size?: string
  /** for no-terminal where the size of the wire is not given: "gauge" */ missing?: string
}
/** A problem. An issue with a `severity` was found by one of the rules a design is judged by: it says exactly what was found, and a person may confirm it where the severity is "review". */
export type Issue = {
  /** an error keeps what it touches from being worked out, or is a finding that blocks; a warning does not */ level: 'error' | 'warning'
  /** what kind of problem it is, a stable id such as "no-route". For what a rule found it is the rule. docs/format-v2.md explains them */ code: string
  /** the id of what it is about: a wire ("W1"), a pin ("J1.2"), a connector, a segment, a cable, or a place in the file ("parts[0]"); "" where there is no one place */ where: string
  /** the problem in a sentence for a person, mostly with what to do about it */ message: string
  /** a key that all problems which come of one lack share, such as "wire-size:W1" (what is missing, and of what): give it once and all of them go. Not there where the engine cannot say what is missing */ cause?: string
  /** what a person has to give for it to be settled, field by field. There where `cause` is */ needs?: Need[]
  /** whether it keeps the design from being made: an error, or a finding that is not confirmed */ blocks: boolean
  /** the rule that found it. They cannot be confirmed (block): power-conflict, nc-wired, supply-to-ground, supply-conflict, over-voltage, under-voltage, drive-conflict, pair-polarity, finished-short, bend-radius, dnp-wired, coax-shorted. A person may confirm (review): net-mismatch, signal-conflict, no-length, incomplete-wire, domain-mismatch, declared-vs-board, no-pull-up, pull-up-conflict, logic-high, logic-low, finished-length, incomplete-finished, terminal-choice, terminal-misfit, terminal-not-listed, terminal-conflict, bend-estimate, dnp-conflict, pin-type-changed, mating-unverified, unbound-pin, coax-connector, coax-impedance, coax-joint, coax-shield, not-coax, twist-apart, pair-length, pair-not-twisted. For a confirmation that no longer holds (code "confirmation-void") it is the rule as that names it */ rule?: string
  /** "block": only a change of the design clears it. "review": a person may confirm it with a reason, which an AI must not do */ severity?: 'block' | 'review'
  /** the ids of the wires it is about; may be empty */ wires?: string[]; /** the ids of everything it is about: wires, pins, connectors, segments */ refs?: string[]
  /** for a finding about pins: those pins, on the board where a board is known */ endpoints?: Endpoint[]
  /** what each pin, name or part is given as, and where that came from. In the order of the message */ evidence?: Evidence[]
  /** an id of exactly what was found, 16 hex digits. A confirmation names it, and is void once the checks find something else */ fingerprint?: string
  /** the name of the net it is about, null for a pin on no net */ net?: string | null
  /** where a board carries the net on: every net of the harness on the way, the first being `net` */ nets?: string[]
  /** for a finding about two pins: the way between them */ path?: FindingPath
}
/** One thing a person has to give. */
export type Need = {
  /** what the item is: its section of the design's file in the singular ("wire", "segment", "finished_cable"), "pin" for what is declared of a pin, or "design" for the top of the file */ kind: string
  /** its id; its place ("parts[0]") where it has none, "" where the id is what is missing */ id: string
  /** the field of it that is to be given, or given otherwise, such as "awg", "color" or "length_mm" */ field: string
}
/** A pin a finding is about. */
export type Endpoint = {
  /** the pin of the harness, "fc-J1.1" */ at: string; /** the id of the board it plugs into, null for none */ device: string | null
  /** the id of the board connector it plugs into, null for none */ interface: string | null
  /** the connector as its board calls it ("J1"), else the id of the harness connector */ ref: string; /** the pin as its board calls it, else the cavity */ pin: string
  /** the ids of the wires on it */ wires: string[]
}
/** What one thing in a finding is given as, and by whom. `basis` says which kind of record it is, and so which of the other keys it has. */
export type Evidence = {
  /** "board": what the board's file says of a pin. "connector": what the connector model calls a pin. "unbound": pins that no board pin is bound to. "declared": what a person declared of a pin; "none": a pin of which nothing is declared. "signal": the signal of a wire. "segment": a run with no length. "wires": wires that lack something. "fitting": whether the board fits a connector. "pin": a board pin that a revised board changed. "mating": a housing and the board connector it is on. "bend": a segment and its bend. "terminal": crimp terminals. "finished cable": a cable bought ready-made. "coax": a coaxial cable, or a connector for one. "twist": a wire that is twisted with others, or one of a differential pair */ basis: 'board' | 'connector' | 'unbound' | 'declared' | 'signal' | 'none' | 'segment' | 'wires' | 'fitting' | 'pin' | 'mating' | 'bend' | 'terminal' | 'finished cable' | 'coax' | 'twist'
  /** the pin, "fc-J1.1". coax: the end of the centre conductor it is about */ at?: string; /** the id of the harness connector */ connector?: string
  /** the id of the board, null for a pin on none */ device?: string | null; /** the id of the board connector, null for a pin on none */ interface?: string | null
  /** the connector as its board calls it */ ref?: string; /** the pin as its board or its housing calls it */ pin?: string
  /** signal, twist: the id of the wire. coax: that of a wire on the connector that is in no coax */ wire?: string
  /** the name the pin or wire is given, without the sheet path; "" where it has none */ name?: string
  /** the same name as written, with the sheet path; "" where it has none */ net?: string
  /** board: the nets the board's files give the pin, where they disagree */ nets?: string[]
  /** what the pin is. Read from a name: ground, supply, other or unknown. Declared: supply-out, supply-in, ground, output, input, bidirectional, passive or nc; null where nothing is declared */ role?: string | null
  /** in V. A number where a name gives one (3.3 for +3V3); [lowest, highest] where a person declared it; null where it is not known */ volts?: number | number[] | null
  /** why the name is read so, or why the housing is not known to mate */ why?: string
  /** the pin type the board's program gives it, such as "power_in"; "" for none. coax: the type of the cable */ type?: string
  /** pin: what the pin does, as the board now says */ function?: string
  /** pin: what `function` or `type` was before the board was revised */ was?: Record<string, string>
  /** the file the board was read from, "" where that is not recorded */ file?: string; /** the version of that file, "" where that is not recorded */ version?: string
  /** declared: the supply domain, such as "3V3" */ domain?: string | null; /** declared: push-pull, open-drain or tri-state */ drive?: string | null
  /** declared: the differential pair the pin is half of */ pair?: string | null; /** declared: which half of the pair, "P" or "N" */ polarity?: string | null
  /** declared: the pull-up the board has on the net at this pin */ pull_up?: PullUp; /** declared: the lowest level it drives as a high, in V */ voh?: number
  /** declared: the highest level it drives as a low, in V */ vol?: number; /** declared: the level it reads as a high from, in V */ vih?: number
  /** declared: the level it reads as a low up to, in V */ vil?: number; /** segment, bend: the id of the segment */ segment?: string
  /** segment: the two nodes it runs between */ between?: string[]
  /** wires: what they lack. "type" is that of the coax they are the centre conductor of */ missing?: ('gauge' | 'colour' | 'type')[]
  /** fitting: whether the board leaves the connector out (DNP, do not populate), by the format of the file that says so: {"kicad-pcb": true}. True or false alone where a person wrote it */ dnp?: Record<string, boolean> | boolean | null
  /** mating: the connector model as the design has it, {id, model, maker, part, mates, pincount}. terminal, coax: the housing by its part number or name */ housing?: string | Record<string, unknown>
  /** mating: the part number of the board connector. finished cable: that of the cable. "" where it is not given */ part?: string
  /** mating: the footprint of the board connector, "" where it is not recorded */ footprint?: string
  /** mating: how many pins the board connector has. unbound, terminal: the pins it is about. coax: where its centre conductor and its shield are joined */ pins?: number | string[]
  /** terminal: the part number of the one the lists have */ terminal?: string; /** bend: the radius it is installed at, in mm */ bend_radius_mm?: number
  /** bend: the least radius allowed, in mm */ min_bend_mm?: number; /** bend: who gives that least radius, or "estimate" */ from?: string
  /** finished cable: its id. twist: that of the group the wire is in, "" for none */ id?: string
  /** finished cable: the connectors and nodes it ends at */ ends?: string[]
  /** finished cable: the length it is ordered in, in mm; null where the design does not say */ length_mm?: number | null
  /** finished cable: the length of its run in the harness, in mm; null where that is not known */ run_mm?: number | null; /** coax: the id of the cable */ cable?: string
  /** coax: the types of cable the connector is made for, as its model says; empty where it does not */ cables?: string[]
  /** coax: the impedance given of the cable or the connector, in ohm; null where none is given */ impedance_ohm?: number | null
  /** twist: the segments the wire runs through, from its `from` end */ route?: string[]; /** twist: the length the wire is cut to, in mm */ cut_mm?: number
}
/** A pull-up a person declared at a pin. */
export type PullUp = {
  /** [lowest, highest] of what it pulls up to, in V; null where that is not given */ volts: number[] | null
  /** the supply domain it pulls up to, null where that is not given */ domain: string | null
}
/** The way between two pins, through wires, splices, mated pins and boards. */
export type FindingPath = {
  /** the pin it starts at */ from: string; /** the pin it ends at */ to: string; /** the pins and splices on the way, both ends included */ nodes: string[]
  /** the ids of the wires on the way, in order */ wires: string[]; /** the pairs of pins mated with no wire between them, "P.1=S.2" */ mates?: string[]
  /** the boards it goes through by their own copper */ boards?: BoardPassed[]
}
/** A board a way goes through. */
export type BoardPassed = {
  /** the id of the board */ device: string; /** the net of the board that carries it */ net: string; /** the pin of the harness it goes in by */ from: string
  /** the pin of the harness it comes out by */ to: string
}
/** Whether the harness may be made, and where the design stands on the way to a release: draft, checked, reviewed, released. */
export type Release = {
  /** true when it may be made: no error, nothing blocking and nothing left to confirm. Until then its drawing and its tables are marked as a draft, and it cannot be released */ formal: boolean
  /** how many errors the design itself has, not counting what the rules found */ faults: number
  /** findings that only a change of the design clears */ blocking: Finding[]
  /** findings that wait for a person to confirm them, or for a change that clears them */ review: Finding[]
  /** findings a person has confirmed, each with who and why */ confirmed: Finding[]
  /** confirmations in the design that no longer hold, as the checks do not find what was confirmed */ void: VoidConfirmation[]
  /** what is left in a few words, "2 to fix, 1 to confirm"; "" when it may be made */ summary: string
  /** the same as a sentence for a person, "" when it may be made */ message: string
  /** "draft": something stands in the way. "checked": nothing does. "reviewed": and a person has reviewed exactly this. A release itself is kept beside the design, not in it */ state: 'draft' | 'checked' | 'reviewed'
  /** the state after this one */ next: 'checked' | 'reviewed' | 'released'
  /** what it takes to get there, a sentence each; empty when nothing is in the way */ needs: string[]
  /** an id of everything in the design that decides what is made. Moving a part on the canvas does not change it */ fingerprint: string
  /** an id of the rules the design was checked by. It changes with the version of Kabelschau */ rules: string
  /** the review the design has, null for none */ reviewed: Reviewed | null; /** the revision in its title block, "" for none */ revision: string
  /** the release this design is a new revision of, null for none */ parent: Parent | null
}
/** What a rule found, as the release lists it. The same finding is in `issues` with its evidence, unless it is confirmed. */
export type Finding = {
  /** the rule, as in Issue.rule */ rule: string; /** as in Issue.severity */ severity: 'block' | 'review'
  /** the id of the first wire, pin or part it is about */ where: string; /** the ids of the wires it is about; may be empty */ wires: string[]
  /** the finding in a sentence for a person */ message: string; /** an id of exactly what was found, 16 hex digits */ fingerprint: string
  /** who confirmed it; only in release.confirmed */ confirmed?: Confirmed
}
/** A person's word that a finding is right as it is. */
export type Confirmed = {
  /** who confirmed it */ by: string; /** their reason */ why: string; /** when, as they gave it (2026-12-23); "" where it is not given */ date: string
}
/** A confirmation that no longer holds. */
export type VoidConfirmation = {
  /** its place in the design's `confirmations`, from 0 */ index: number; /** the rule it was for, as written */ rule: string; /** the wires it named */ wires: string[]
  /** the fingerprint it named */ fingerprint: string; /** who confirmed it */ by: string; /** their reason */ why: string
  /** when, "" where it is not given */ date: string; /** why it no longer holds */ reason: string
}
/** A person's review of the design, and whether it still holds. */
export type Reviewed = {
  /** who reviewed it */ by: string; /** why it is right */ why: string; /** when, "" where it is not given */ date: string
  /** of what it was a review (compare release.fingerprint) */ fingerprint: string; /** by which rules it was checked then (compare release.rules) */ rules: string
  /** the findings confirmed then, as the design's file has them: {rule, wires, fingerprint, by, why, date}. Not checked: a key may be missing */ exceptions: Record<string, unknown>[]
  /** "void": the design, the rules or the confirmations changed since. "bad": it does not say who, why or of what, and is ignored */ state: 'holds' | 'void' | 'bad'
  /** why it does not hold, "" where it does */ reason: string
}
/** The release a design was made from. */
export type Parent = {
  /** the name of that design, "" where it is not given */ name: string; /** its revision */ revision: string
  /** SHA-256 of its source file, "" where it is not given */ source_sha256: string; /** SHA-256 of its package, "" where it is not given */ package_sha256: string
}
/** Pins, splices and loose ends that wires and mated pins join. */
export type Net = {
  /** the signal its wires name where they agree on one, else "net-3"; a second net of the same signal is "GND#2" */ name: string; /** its pins, "J1.2" */ pins: string[]
  /** the ids of its splices */ splices: string[]; /** the ids of the loose ends in it: wire ends that go to no pin */ loose: string[]
  /** the ids of its wires */ wires: string[]; /** the signals its wires name, each once */ signals: string[]
  /** the ids of the cables whose shield is terminated in this net at one end only */ shields: string[]
}
/** A wire: how long it is and where it goes. */
export type CutRow = {
  /** its id */ wire: string; /** the signal the design names for the wire, "" for none */ signal: string
  /** insulation colour as the design writes it: a code (RD), two for a stripe (RD/WH) or a hex colour; "" where none is given */ color: string
  /** conductor size as an AWG number, null where the design gives none */ awg: number | null
  /** conductor cross-section in mm² (square millimetres), null where the design gives none */ mm2: number | null
  /** the size as text, "AWG 24" or "0.5 mm²"; "" where neither is given */ gauge: string; /** the id of the cable it is a core of, "" for none */ cable: string
  /** the pin ("J1.2"), splice or loose end it starts at */ from: string; /** the one it ends at */ to: string
  /** length of its route in mm; null where it has no route or a segment on the way has no length */ length_mm: number | null
  /** length to cut it to, in mm, with the allowance of the design and its own extra; null where the route has no known length */ cut_mm: number | null
  /** the segments it runs through, "S1 > S3"; "" where it has no route */ route: string
  /** part number of the terminal crimped to its `from` end, "" for none */ from_terminal: string
  /** part number of the terminal crimped to its `to` end, "" for none */ to_terminal: string
  /** "inside" a finished cable (not cut), a "core" of a cable that is cut whole, or "loose": cut on its own */ class: 'inside' | 'core' | 'loose'
  /** the id of the group of wires it is twisted with, "" for none */ twist: string
  /** what kind of wire it is, as UL1061; "" where the design does not say */ type: string
}
/** Loose wire of one kind. */
export type CutSummaryRow = {
  /** what kind of wire it is, as UL1061; "" where the design does not say */ type: string
  /** conductor size as an AWG number, null where the design gives none */ awg: number | null
  /** conductor cross-section in mm² (square millimetres), null where the design gives none */ mm2: number | null
  /** the size as text, "AWG 24" or "0.5 mm²"; "" where neither is given */ gauge: string
  /** insulation colour as the design writes it: a code (RD), two for a stripe (RD/WH) or a hex colour; "" where none is given */ color: string
  /** its maker, "" where it is not given */ maker: string; /** its part number, "" where it is not given */ part: string
  /** how many wires are cut from it */ wires: number; /** their cut lengths together, in mm */ total_mm: number
  /** how many of them have no known length and are not in the total */ unknown: number
}
/** The bundle in a segment. calculations.bundles says where each value came from. */
export type SegmentInfo = {
  /** how many wires run through it */ wires: number
  /** outside diameter in mm, estimated from the wires where it is not given; 0 for an empty segment, null where a coax in it gives none */ diameter_mm: number | null
  /** least bend radius in mm, 0 for an empty segment, null where a coax in it gives neither that nor its diameter */ min_bend_mm: number | null
}
/** A sleeve, braid or heat-shrink. */
export type CoveringRow = {
  /** what it is called, or its part number */ covering: string; /** its maker, "" where it is not given */ maker: string
  /** its part number, "" where it is not given */ part: string; /** the ids of the segments it covers */ segments: string[]
  /** their lengths together, in mm */ total_mm: number; /** how many of them have no length and are not in the total */ unknown: number
}
/** A cable that has wires. It is cut once, to its longest wire. */
export type CableRow = {
  /** its id */ cable: string; /** "coax" for a coaxial cable, "" for any other */ kind: '' | 'coax'
  /** what it is, as the design says ("2-core 28 AWG, shielded"); "" where it does not */ type: string
  /** nominal impedance of a coaxial cable in ohm, as the design gives it; null where it gives none */ impedance_ohm: number | null
  /** whether it has a shield */ shield: boolean; /** whether its cores are twisted */ twisted: boolean; /** the ids of its wires */ wires: string[]
  /** length of its run in mm, null where that is not known */ length_mm: number | null
  /** length to cut it to in mm, allowance included; null where the run has no known length */ cut_mm: number | null
}
/** Wires twisted together: loose ones, or cores of one cable. */
export type TwistRow = {
  /** its id, which its wires name */ twist: string; /** the ids of its wires */ wires: string[]
  /** whether the design says that its two wires are a differential pair */ pair: boolean
  /** length of one full turn in mm, null where it is not given */ pitch_mm: number | null
  /** the id of the cable whose cores they are, "" for loose wires */ cable: string
  /** how much longer than its run each loose wire is cut, in percent, for its turns; it is in cut_mm. 0 for the cores of a cable, which is cut whole. null where it is not known, and so not worked in: the pitch or the insulation diameter (od_mm) of a wire is not given */ take_up_percent: number | null
}
/** A line of the bill of materials. */
export type BomRow = {
  /** its number, from 1, as the balloons of the drawing name it */ find: number
  /** what it is; "part" is an extra item the design lists itself */ kind: 'connector' | 'cavity plug' | 'terminal' | 'seal' | 'cable' | 'wire' | 'covering' | 'splice' | 'label' | 'part'
  /** its name */ item: string; /** "" where it is not given */ maker: string; /** the part number to order by, "" where it is not given */ part: string
  /** how much, in `unit` */ qty: number; /** "pcs" (pieces), "mm" for what is bought by length, or what the design says for an extra item */ unit: string
  /** what else is to be known of it, "" for nothing */ note: string
  /** where it is used: ids of connectors, pins, wires, cables, segments, splices or labels */ refs: string[]; /** a cable assembly bought ready-made */ finished: boolean
  /** of a finished cable: the length it is ordered in, in mm; null where that is not given, and for everything else */ length_mm: number | null
  /** how many of `refs` have no known length and are not in `qty` */ unknown: number
  /** what is still to be given before it can be ordered */ missing: ('part' | 'length')[]
}
/** One check with a continuity tester. */
export type TestRow = {
  /** the net it tests, "" for an empty cavity */ net: string
  /** the pin or loose end to test from, or `J1.shell`: the metal shell of J1, a connector for coaxial cable, which the shield of the coax is on and which is no pin */ from: string
  /** the one to test to, also a shell (`J2.shell`), or a splice the shield of a coax ends in; "" for every pin that is not on the net */ to: string
  /** "continuity": the two are joined. "open": `from` is joined to nothing. "isolated": `from` is not joined to `to`, or to no pin of another net where that is empty */ expect: 'continuity' | 'open' | 'isolated'
  /** how a loose end, a shell or a splice is reached, as it has no pin for the tester; "" where both ends are pins */ probe: string
}
/** One end of a wire, or of a shield, and what to do to it. */
export type EndRow = {
  /** the id of the wire; a shield terminated at one end only is "W1.s" */ wire: string; /** which end of the wire it is */ end: 'from' | 'to' | 'shield'
  /** the pin ("J1.2"), splice or loose end it goes to */ at: string; /** the signal the design names for the wire, "" for none */ signal: string
  /** insulation colour as the design writes it: a code (RD), two for a stripe (RD/WH) or a hex colour; "" where none is given */ color: string
  /** conductor size as an AWG number, null where the design gives none */ awg: number | null
  /** conductor cross-section in mm² (square millimetres), null where the design gives none */ mm2: number | null
  /** the size as text, "AWG 24" or "0.5 mm²"; "" where neither is given */ gauge: string; /** part number of the terminal to crimp on, "" for none */ terminal: string
  /** part number of the wire seal, "" for none */ seal: string; /** how much insulation to strip, in mm; null where that is not given */ strip_mm: number | null
  /** the other wires crimped into the same terminal, "W2, W3"; "" for none */ shared: string; /** what `at` is */ kind: 'pin' | 'splice' | 'loose'
  /** of a loose end: how it is left (tinned, soldered, ...), "not given" where the design does not say. "soldered" for a pin that is a solder cup. "" for any other pin and for a splice */ finish: string
  /** of a loose end: what it is joined to outside the harness, "" where that is not said */ goes_to: string
}
/** An empty cavity to close. */
export type PlugRow = {
  /** always "plug", so that the rows can stand in one table with `ends` */ end: 'plug'; /** the cavity, "J1.4" */ at: string; /** part number of the plug */ plug: string
  /** its maker, "" where it is not given */ maker: string
}
/** A label to print. */
export type LabelRow = {
  /** its id */ label: string; /** what is printed on it, filled in */ text: string; /** how it is fixed */ kind: 'flag' | 'sleeve' | 'wrap'
  /** the segment it is on ("S1"), or the wire end ("W1.from") */ where: string
  /** how far along, in mm: from the first end of the segment, or from its end of the wire; null where the design does not give it and the length is not known */ at_mm: number | null
  /** length of that segment or wire in mm, null where it is not known */ run_mm: number | null; /** part number of the label, "" where it is not given */ part: string
  /** its maker, "" where it is not given */ maker: string
}
/** Something a harness maker will ask for. */
export type MissingForQuote = {
  /** what is missing; "wire" is a wire left out of every list because of an error */ need: 'length' | 'gauge' | 'colour' | 'cable type' | 'insulation diameter' | 'part number' | 'terminal' | 'quantity' | 'tolerance' | 'workmanship' | 'revision' | 'wire'
  /** a stable id of why it is asked, such as "no-part-number" */ code: string; /** the ids of what it is about, empty for the design as a whole */ where: string[]
  /** the same in a sentence for a person */ message: string; /** who settled it otherwise and how, "A. Tester: cut to fit"; "" where nobody did */ confirmed: string
}
/** What an export of the design still lacks. Four answers beside each other: only `may_be_made` holds something back, and none of the others changes it. Each is judged elsewhere in the report and only brought together here. */
export type Readiness = {
  /** `release.formal`: until it is true, what is exported is a draft */ may_be_made: boolean
  /** how many problems keep it from being made: those of `issues` whose `blocks` is true */ in_the_way: number
  /** what the electrical rules could judge */ nets: NetsJudged; /** what of the bill of materials can be ordered */ to_order: ToOrder
  /** the review the design has: "none", or as `release.reviewed` says it. Whether the design is released is not in the report: a release is kept beside the design, and only the editor knows of it */ review: 'none' | 'holds' | 'void' | 'bad'
}
/** How far the electrical rules could judge the nets. */
export type NetsJudged = {
  /** how many nets the design has */ total: number
  /** whether the electrical rules were applied. False where the design has no board and nothing is declared of any pin: then no net was judged, and `undecided` is empty */ checked: boolean
  /** the names of the nets on which a rule could not be decided. What each still needs is in `system.nets`, in `erc.missing` */ undecided: string[]
}
/** Which rows of the bill of materials can be ordered. */
export type ToOrder = {
  /** how many rows the bill of materials has */ rows: number; /** those that lack something, in the order of `bom` */ lacking: LackingRow[]
}
/** A row of the bill of materials that cannot be ordered yet. */
export type LackingRow = {
  /** its number, as in `bom` */ find: number; /** what it is, as in `bom` */ kind: string; /** its name, as in `bom` */ item: string
  /** of a finished cable: who confirmed that it is ordered with less, and why, "A. Tester: ordered with the box"; "" where nobody did. It is a row that lacks something all the same */ confirmed: string
  /** what it lacks, one or two things */ lacks: RowLack[]
}
/** One thing a row lacks before it can be ordered, and where that is given. */
export type RowLack = {
  /** "length": the one a finished cable is ordered in. "quantity": how much of what comes by the length, as a run it lies in has no length */ what: 'part number' | 'length' | 'quantity'
  /** every field that has to be given for it: one part number goes on all that the row is made of. Empty where no field would do, as for a wire that no run leads to */ needs: Need[]
}
/** Boards, harness connectors and wires as one graph, worked out from the design. Two pins are on one net only where wires, splices or mated pins join them, never because their boards use one name. */
export type SystemGraph = {
  /** the boards */ devices: SystemDevice[]; /** every harness connector */ connectors: SystemConnector[]
  /** each pin that is wired, mated or meets a board pin, each splice and each loose end */ nodes: SystemNode[]
  /** each wire, and each pair of pins mated with no wire */ edges: SystemEdge[]
  /** pins of the harness that one net of one board joins. Not part of the harness: nets, links and tests here do not follow it */ copper: SystemCopper[]
  /** the nets of the report, with the boards they reach */ nets: SystemNet[]; /** the rows of test_table, each with the wires it proves */ tests: SystemTest[]
  /** which two boards or connectors are joined directly, and by what */ links: SystemLink[]
  /** the named networks the segments belong to: what a split makes projects of */ networks: SystemNetwork[]
  /** what the graph leaves out because of errors in the design */ issues: SystemIssue[]
}
/** A board. */
export type SystemDevice = {
  /** its id */ id: string; /** its name */ name: string; /** the files its design was read from, "fc.kicad_pcb + fc.net"; "" where that is not recorded */ board: string
  /** the ids of all boards of that same design, itself included */ instances: string[]; /** its connectors */ interfaces: SystemInterface[]
  /** the ids of the harness connectors on it */ connectors: string[]
}
/** A connector of a board. */
export type SystemInterface = {
  /** its id */ id: string; /** what the board calls it, "J1" */ ref: string; /** the id of the harness connector on it, null for none */ connector: string | null
  /** how many pins it has */ pins: number
}
/** A connector of the harness. */
export type SystemConnector = {
  /** its id */ id: string; /** the id of the board it plugs into, null for none */ device: string | null
  /** the id of the board connector it plugs into, null for none */ interface: string | null; /** the network it is in, null for none */ network: string | null
}
/** A pin, a splice or a loose end. */
export type SystemNode = {
  /** "fc-J1.1" for a pin, else the id of the splice or loose end */ id: string; /** what it is */ kind: 'pin' | 'splice' | 'loose'
  /** of a pin: the id of its connector */ connector: string | null; /** of a pin: its cavity */ pin: string | null
  /** of a pin: the id of the board it meets, null for none */ device: string | null
  /** of a pin: the id of the board connector it meets, null for none */ interface: string | null
  /** of a pin that meets a board pin: that pin as the design recorded it, every key kept (pin, net, nc, nets, function, type, and what a person declared: role, volts, ...) */ board_pin: Record<string, unknown> | null
  /** the name of that board pin's net, null for none */ board_net: string | null; /** of a splice: its id */ splice: string | null
  /** the connector or branch point it is at */ at: string; /** the network it is in, null for none */ network: string | null
  /** the name of the net it is on, null for none */ net: string | null; /** the ids of the wires on it */ wires: string[]
  /** shields terminated on it at one end only, "W1.s" */ shields: string[]; /** the ids of the edges of kind "mate" at it */ mates: string[]
}
/** A wire, or two pins mated with no wire between them. */
export type SystemEdge = {
  /** the id of the wire, or "P.1=S.2" for mated pins */ id: string; /** what it is */ kind: 'wire' | 'mate'; /** the node it starts at */ from: string
  /** the node it ends at */ to: string; /** of a wire: the ids of the segments it runs through; null where it has no route, and for a mate */ route: string[] | null
  /** of a wire: the length of its route in mm; null where that is not known, and for a mate */ length_mm: number | null
  /** of a wire: the id of its cable, null for none */ cable: string | null; /** of a wire: its signal, null for none */ signal: string | null
  /** the network it is in, null for none */ network: string | null; /** the name of the net it is on */ net: string | null
  /** of a mate: the two connectors, "P-S" */ mate?: string; /** of a mate: how the design draws it, "forward", "back", "both" or "none" */ direction?: string
}
/** Pins of the harness joined by a board's own copper. */
export type SystemCopper = {
  /** "hub:GND" */ id: string; /** always "board" */ kind: 'board'; /** the id of the board */ device: string; /** the net of that board */ net: string
  /** the pins of the harness on it, two or more */ nodes: string[]
}
/** A net, with what it reaches. */
export type SystemNet = {
  /** its name, as in `nets` */ name: string; /** the ids of its nodes */ nodes: string[]; /** those that are pins */ pins: string[]
  /** those that are splices */ splices: string[]; /** those that are loose ends */ loose: string[]; /** the ids of its wires */ wires: string[]
  /** the ids of its mated pairs of pins */ mates: string[]; /** the ids of the cables whose shield is terminated in it at one end only */ shields: string[]
  /** the signals its wires name, each once */ signals: string[]; /** the ids of the boards it reaches */ devices: string[]
  /** the board pins it meets */ board_pins: SystemBoardPin[]; /** the verdict of the electrical rules; only in a design with boards or declared pins */ erc?: NetCheck
}
/** A board pin a net meets. */
export type SystemBoardPin = {
  /** the pin of the harness on it */ node: string; /** the id of the board */ device: string; /** the id of the board connector */ interface: string
  /** the pin as the board calls it */ pin: string; /** the net of the board on it, null for none */ net: string | null
}
/** The verdict of the electrical rules on a net. */
export type NetCheck = {
  /** "error": a finding blocks. "review": one waits for a person. "not-enough-data": nothing was found, but a rule could not be decided. "confirmed": every finding is confirmed. "verified": every rule was decided and none found anything */ state: 'error' | 'review' | 'not-enough-data' | 'confirmed' | 'verified'
  /** the rules of the findings left on it */ rules: string[]; /** what is still to be declared before every rule can be decided */ missing: NetGap[]
  /** rules that were not made, as nothing on the net asks for them (logic-high, logic-low). They hold nothing back */ unchecked: string[]
  /** the boards that carry the net on to others */ through: NetThrough[]
}
/** What is not known of a pin. */
export type NetGap = {
  /** the pin, "fc-J1.1". coax: the end of the centre conductor it is about */ at: string; /** the pin in words, "fc J1 pin 1" */ pin: string
  /** what is to be declared, "a role" */ needs: string; /** the net the pin is on, where it is another one that a board carries this one on to */ net?: string
}
/** A board that carries a net on. */
export type NetThrough = {
  /** the id of the board */ device: string; /** the net of that board */ net: string; /** the other nets of the harness on it */ nets: string[]
}
/** A row of the test table, and what it proves. */
export type SystemTest = {
  /** the net it tests, "" for an empty cavity */ net: string
  /** the pin or loose end to test from, or `J1.shell`: the metal shell of J1, a connector for coaxial cable, which the shield of the coax is on and which is no pin */ from: string
  /** the one to test to, also a shell (`J2.shell`), or a splice the shield of a coax ends in; "" for every pin that is not on the net */ to: string
  /** "continuity": the two are joined. "open": `from` is joined to nothing. */ expect: 'continuity' | 'open'
  /** how a loose end, a shell or a splice is reached, as it has no pin for the tester; "" where both ends are pins */ probe: string
  /** the ids of the wires a passed test proves */ wires: string[]
}
/** Two places of the system that wires or mated pins join directly. */
export type SystemLink = {
  /** "device:fc|device:sensor" */ id: string; /** the two places */ between: [Place, Place]; /** the ids of the board connectors on it */ interfaces: string[]
  /** the ids of the harness connectors on it */ connectors: string[]; /** the names of the nets that join them */ nets: string[]
  /** the ids of the wires on the way */ wires: string[]; /** the pairs of mated pins on the way */ mates: string[]
}
/** A board, or a harness connector that plugs into none. */
export type Place = { /** the id of the board */ device: string } | { /** the id of the harness connector */ connector: string }
/** A named network of segments, and what is in it. */
export type SystemNetwork = {
  /** its name */ name: string; /** the ids of its segments */ segments: string[]; /** the ids of its branch points */ nodes: string[]
  /** the ids of its connectors */ connectors: string[]; /** the ids of its splices */ splices: string[]; /** the ids of its wires */ wires: string[]
  /** the ids of the boards its connectors plug into */ devices: string[]
}
/** Something the graph leaves out. */
export type SystemIssue = {
  /** always a warning */ level: 'warning'; /** what it is */ code: 'partial-graph'; /** always "": it is about the whole graph */ where: string
  /** in a sentence for a person */ message: string; /** the ids of what the errors are about */ refs: string[]
}
/** What follows from the figures a person gave of wires, cables and loads. A value that needs something missing is null: never zero and never a guess. */
export type Calculations = {
  /** by the name of a value in these tables: its unit ("loop_ohm": "ohm") */ units: Record<string, string>; /** what each load loses in its wires */ loads: LoadRow[]
  /** what the wires and cables weigh */ mass: Mass; /** the thickness and least bend radius of each segment */ bundles: Bundle[]
}
/** A figure a result would need and the design does not give. */
export type Lacking = {
  /** the field to give ("amps", "ohm_per_m", "g_per_m", "length_mm"); "path" where no wire joins two pins, "wire" for a wire left out for its errors */ what: string
  /** the ids of the wires, cables, pins, segments or loads to give it for */ of: string[]; /** the same in words for a person */ message: string
}
/** A load: direct current out from a source, through the load, and back. */
export type LoadRow = {
  /** its id */ id: string; /** its name, "" for none */ name: string; /** whether drop and loss could be worked out */ state: 'known' | 'unknown'
  /** the two pins its current goes out by: at the source, at the load */ supply: [string, string]
  /** the two pins it comes back by: at the load, at the source */ return: [string, string]; /** its current in A, null where it is not given */ amps: number | null
  /** resistance of one contact in ohm, null where it is not given */ contact_ohm: number | null
  /** resistance of the whole way out and back in ohm, null where it is not known */ loop_ohm: number | null
  /** voltage lost on the way in V, null where it is not known */ drop_v: number | null; /** power lost on the way in W, null where it is not known */ loss_w: number | null
  /** the wires on the way, in order */ wires: LoadWire[]; /** the contacts on the way */ contacts: LoadContact[]
  /** the ids of the splices on the way */ splices: string[]; /** what the result takes for granted, a sentence each */ assumes: string[]
  /** what it would still need */ missing: Lacking[]
}
/** A wire on the way of a load. */
export type LoadWire = {
  /** on the way out or back */ leg: 'supply' | 'return'; /** its id */ wire: string
  /** the length counted, in mm: what it is cut to; null where that is not known */ length_mm: number | null; /** always "cut": allowance included */ length_is: 'cut'
  /** length of its route in mm, null where that is not known */ routed_mm: number | null; /** the ids of the segments it runs through */ segments: string[]
  /** resistance per metre in ohm/m, null where it is not given */ ohm_per_m: number | null
  /** who gives that, "wire W1" or "cable C1, each core"; "" where nobody does */ ohm_per_m_from: string
  /** its resistance in ohm, null where it is not known */ ohm: number | null
  /** the current in it in A, of all loads together; null where it is not known */ amps: number | null; /** the ids of the loads that current is of */ amps_from: string[]
}
/** A contact on the way of a load. */
export type LoadContact = {
  /** on the way out or back */ leg: 'supply' | 'return'; /** the pin, or the mated pins "P.1=S.2" */ at: string
  /** the current through it in A, null where it is not known */ amps: number | null
}
/** The mass of the wires and cables as cut; connectors, terminals and coverings are not in it. */
export type Mass = {
  /** one for each loose wire and each cable */ rows: MassRow[]; /** all of them together in g, null while any is not known */ total_g: number | null
  /** the sum of those that are known, in g */ known_g: number; /** whether all are known */ complete: boolean; /** what the total would still need */ missing: Lacking[]
  /** what the result takes for granted, a sentence each */ assumes: string[]
}
/** The mass of a wire or cable. */
export type MassRow = {
  /** its id */ item: string; /** what it is */ kind: 'wire' | 'cable'; /** the ids of the wires in it */ wires: string[]
  /** mass per metre in g/m, null where it is not given */ g_per_m: number | null; /** who gives that, "" where nobody does */ g_per_m_from: string
  /** the length counted, in mm: what it is cut to; null where that is not known */ length_mm: number | null; /** always "cut": allowance included */ length_is: 'cut'
  /** its mass in g, null where it is not known */ grams: number | null; /** a figure that was left out and why, "" for none */ note: string
}
/** What runs through a segment. */
export type Bundle = {
  /** its id */ segment: string; /** how many wires run through it */ wires: number
  /** outside diameter in mm, 0 for an empty segment, null where a coax in it gives none */ diameter_mm: number | null
  /** where the diameter is from; "" for an empty segment or where it is not known */ diameter_is: 'given' | 'estimate' | ''
  /** the wires and cables in it */ parts: BundlePart[]
  /** least bend radius in mm, 0 for an empty segment, null where a coax in it gives neither that nor its diameter */ min_bend_mm: number | null
  /** where that radius is from; "" for an empty segment or where it is not known */ min_bend_is: 'given' | 'estimate' | ''
  /** what gives it, "cable C1" or "6 times the diameter of W1"; "" for an empty segment or where it is not known */ min_bend_from: string
  /** the largest least radius given for anything in it, in mm; null where none is given */ given_min_mm: number | null
  /** what gives that one, "" where none is given */ given_min_from: string
  /** in mm, a rule of thumb for what gives no least radius; null where everything gives one */ estimated_min_mm: number | null
  /** the ids of the wires and cables that estimate is for */ estimated_for: string[]
  /** the radius it is installed at, in mm; null where that is not given */ bend_radius_mm: number | null
  /** on that radius: below one that is given, below one that is only estimated, or neither; "" where no radius is given or the least one is not known */ verdict: 'pass' | 'too-tight' | 'below-estimate' | ''
  /** what the result takes for granted, a sentence each */ assumes: string[]
}
/** A wire or cable in a segment. */
export type BundlePart = {
  /** its id */ of: string; /** its outside diameter in mm, null for a coax that gives none */ od_mm: number | null
  /** where that is from, "given on wire W1", "estimated from AWG 24" or "not given" */ from: string
}
/** How far building is. What has been done, not what is to be made: it stops nothing. */
export type Build = {
  /** the known statuses in the order of building */ statuses: string[]; /** one for each segment */ segments: BuildSegment[]
  /** the counts of each network */ networks: BuildNetwork[]
}
/** The status of a segment. */
export type BuildSegment = {
  /** its id */ segment: string; /** the network it is in, "" for none */ network: string; /** its status as written, "" for none */ status: string
  /** whether that is one of `statuses`; any other is somebody's own word */ known: boolean
}
/** How many segments of a network are how far. */
export type BuildNetwork = {
  /** its name, "" for segments in none */ network: string; /** how many it has */ segments: number; /** how many of them are installed */ installed: number
  /** how many have no status */ not_given: number; /** by status: how many segments have it */ counts: Record<string, number>
}

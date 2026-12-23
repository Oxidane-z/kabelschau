# Editor development plan

## Review, December 2026: MOVE-IIIa as one complete design

`examples/move-iiia/harness.yaml` is the team's cable list made into one design with everything a
harness shop needs, built by `tools/examples/move_iiia.py` (see the README). It is the first real
harness run through every output of 0.3: check, cut list, ends, labels, BOM, test table, drawing,
network split, and the editor (File > Load MOVE-IIIa).

### What it showed, and what was fixed with it

- [x] Splitting a design that has labels failed: every network project got every label, and the
  engine rejected the labels on other networks' segments. Each project now keeps its own.
- [x] The BOM counted the inside of a finished Samtec assembly as material to buy: 1408 mm of
  twinax, its ground wires and two splices. What runs inside a pre-built assembly is now left out.
- [x] The editor and the drawing knew 12 colour codes, the renderer 21: `LB` (K28) was grey on the
  canvas and blank on the drawing. Both now draw all 21 the renderer reads.
- [x] `format-v2.md` still listed terminals by gauge and labels as missing.

### What it showed, still open

- **The drawing does not scale.** MOVE-IIIa makes one sheet 1140 by 33 267 units, about 29 A4
  pages tall: separate runs are stacked one under another in the left third of the width, then
  99 pin tables follow, and a short run (K28, 70 mm) puts its length over its balloons.
- **Finished assemblies and soldered ends.** An assembly is counted as two connectors and cannot
  carry its length variant (ARC6-08-**12.0**-LU-LU-3-1). A wire soldered to a cell or an antenna is a
  one-pin "connector" and is listed in the BOM as one (six of them here).
- **Build progress is dropped.** The cable list tracks each cable from not-started to installed;
  the design keeps `status` but nothing shows it.
- **Network projects copy `parts` and `meta` into every child**, so extra BOM lines would be
  counted once per network.
- **Striped wires** (`WHBN`) are drawn in their base colour only in the editor.
- **What the data still lacks** (for the team, not the tool): K03, K46 and K47 have no length; K47
  lands six wires on a 4-circuit housing; K25's assembly (305 mm) is longer than its run (170 mm);
  the pins of CDH's Gecko housings beyond K11 and K12 and the signals of most cables are not
  given. The cable list links the team's Altium harness documents, which hold them.

### Proposed order of work

1. **Release 0.3.0.** Per-end data, labels and the formboard are done; add the fixes above. Before
   tagging: print one formboard sheet and measure the 100 mm scale, and run the browser tests in
   CI (they pass locally with `PW_CHANNEL=chrome`).
2. **A drawing for a real harness.** Sheets (A3, a title block and sheet number on each), the
   groups packed side by side, one drawing per network project, room for short runs. MOVE-IIIa's
   CDH network (53 connectors) is the test.
3. **Assemblies and soldered ends in the format.** A segment or cable that is bought finished, with
   its part number, counted once; a wire end with no housing (solder, with strip and tin length).
4. **Build status in the editor.** Show and filter by each cable's `status`, carry it through
   split and summary, and count progress per network. This is what the team's own tool did.
5. **The interface for programs** (decided 2026-12-19): edit operations as data (add a connector, a
   wire, a segment; set a length or a colour), a documented schema for `report()`, then a small MCP
   server on top. The MOVE-IIIa builder is a program doing by hand what these operations would do.
6. **Signals from the boards.** Read the connectors and nets of the two boards a cable joins
   (KiCad first, then Altium) and propose names and pins. Measure on MOVE-IIIa first: how many of
   its 241 wires the rules alone name.

Later, in no fixed order: gauge against current and voltage drop, connector face views (needs
housing geometry), mating connectors, CSV import, PyPI, one colour table shared by the three
renderers. (WireViz import and export, and offline use, are done.)

## Routing on the canvas: one rule for every bend (after 0.2.0)

Dragging a fold behind its connectors used to leave a pinched angle where the bundle left the
housing. The cause was structural: plain runs, detours, fold legs and the joins between runs at a
node were each laid by their own method, and none of them guaranteed a heading at its ends or a
radius in between. They are now laid by one core in `web/src/routing.ts`.

- [x] Every end of a line is a pose, a place and a heading: out of a connector along its exit, into
      a fold along the fold's heading, through a node along the node's axis.
- [x] Between two poses a line is straights and arcs no tighter than the radius (Dubins paths). Such
      a line exists for any two poses, so no layout can break the rule. An easy cubic is still used
      where it happens to satisfy it.
- [x] The radius is 14 canvas units for a single wire (`BEND`, the radius already used at a fold)
      plus half the width of the bundle for its centre line, so the innermost wire keeps 14.
- [x] A way round housings follows a string pulled taut over their corners. Each corner becomes a
      pose, so the arcs bulge away from the housing. This replaces the grid search, the squared
      fillets, the relaxation of fold legs and the corner softening.
- [x] A wire changing run at a node leaves the first run before the node and joins the second after
      it on an arc. Wires of one bundle nest, the inside one at the least radius. A turn back
      carries on through the node and comes round.
- [x] Staying clear of housings comes second. Where there is no room for both, the line keeps its
      radius, passes through, and the canvas marks the run as it already did.

Checked by tests on random poses and housings, on every pair of exit directions, on a fold dragged
over a grid of 256 positions with 1, 4 and 12 wires, on the demo, and on all 54 MOVE-IIIa runs in
four orientations. A fold placed within about 80 units behind its own connector, or 30 in front of
its port, still has no room and is marked.

Not done: a connector's mouth (between housing and port) is not an obstacle to other runs, so a
detour can pass across another connector's fanned-out wires.

## v0.2.0

Trust in existing designs, and the first results of a survey of comparable tools.

- [x] Check the whole width of each bundle against every housing. The canvas flags a run when its
  centre line or either outer lane enters a housing, including parts thinner than the sampling.
  The 54 MOVE-IIIa runs and the 7 demo runs are clear as laid out.
- [x] Review old conversions. `check` warns `cable-off-run` when a converted cable without `via`
  takes another cable's run. The editor shows current and own-run lengths and changes only the
  cables you tick. Hand-routed designs keep shortest-path routing.
- [x] Save every harness in one ZIP archive. Assembly projects share a folder with the CLI's file names.
- [x] Compare an assembly with the snapshot it was split from, in the summary dialog and with
  `kabelschau summary --against`.
- [x] Bill of materials: housings, a terminal and seal per populated pin, a plug per empty pin,
  wire, cable, coverings, splices and extra `parts`. `kabelschau bom`, a BOM tab, CSV export and a
  table on the drawing.
- [x] Continuity test table: `kabelschau testtable` and CSV export.
- [x] Title block: `meta` with part number, revision, author and notes, editable in the inspector.
- [x] Browser checks with Playwright against the production build: demo, undo and redo, YAML round
  trip, autosave across a reload, archive, part search, theme, a blocked engine and a BOM export
  through the real engine. CI runs them after the unit tests.

### Verification

- Python 3.13 ran 53 tests. The editor passed 99 unit tests, TypeScript checks, the Vite build and
  9 browser tests in Chrome. The browser tests have not yet run in CI.
- The archive was read back with Python's `zipfile`, including a non-ASCII design name.
- Not checked by hand in a browser: the route review dialog, the comparison in the assembly
  summary and the title block fields. Their logic is covered by unit tests.

### Survey of comparable tools (December 2026)

Three surveys covered WireViz and its ecosystem, other open-source harness tools, and commercial
products. They agree on what users miss most. Feature lists of the newer open-source projects and
of the commercial products are taken from their own pages and were not tested.

| Feature | Seen in | Status here |
|---|---|---|
| BOM with terminals, seals and cavity plugs | WireViz (`additional_components`), RapidHarness, Zuken E3, Capital | 0.2.0 |
| Free-standing BOM lines | WireViz (`additional_bom_items`) | 0.2.0 (`parts`) |
| Continuity or tester table | Zuken, harness-design-studio | 0.2.0 |
| Title block with revision | WireViz HTML template, RapidHarness | 0.2.0, without a revision history |
| Revision compare | RapidHarness, Capital | 0.2.0 for assemblies; not for two files of one design |
| Labels along a run and a label-printer CSV | RapidHarness, Zuken, Altium, Loomo | planned for 0.3 |
| 1:1 formboard print, tiled with join marks | RapidHarness, Zuken, Capital, EPLAN, HarnessDesigner | planned for 0.3 |
| Strip length and terminal per wire end | RapidHarness, Zuken, wire-agent | planned for 0.3 |
| Electrical checks: gauge against current, voltage drop | Arcadia, Capital, EPLAN, wire-agent | planned for 0.3 |
| Mating connectors and devices carrying several connectors | WireViz (`==`), WireViz issue 325 | partly: a harness connector records the board connector it mates (format 3) |
| Jumpers between pins of one connector, bussed pins | WireViz (`loops`), WireViz issue 286 | open; a double crimp covers two wires |
| Import from WireViz YAML, CSV wire lists, KiCad | Loomo, Splice, RapidHarness | WireViz imported and written in the editor; KiCad boards and netlists and Altium boards read to plan a harness between two boards ([compatibility.md](compatibility.md)); CSV open |
| Shared connector library files | WireViz issue 220 | partly: the editor's library exports to a file |
| Distributor lookup, costing, cutting-machine output, 3D routing | Splice, Zuken, Capital, SOLIDWORKS | out of scope |

#### One run over another

A run may cross another, or itself after a fold. The canvas does not prevent it; it shows which
lies on top. Of two runs the later in the file is the upper one, and of one run its later part.
The upper run's stretch at the crossing is drawn again above everything, on a strip of the
canvas colour a little wider than the bundle with a soft shadow, so the lower bundle is seen to
pass beneath. Crossings under about 17 degrees are left as they are: nothing can be shown there.
The order is not stored and cannot be chosen.

### Plan for 0.3: what a harness shop asks for first

Goal: a design can be handed to a harness shop without a covering email. Three deliverables, in
this order. Each one is useful on its own and builds only on data the design already holds.

#### 1. Per-end processing data (done)

What a shop needs to cut, strip and crimp each wire end.

- **Format.** A style may list its terminals by gauge instead of naming one:
  `terminals: [{ part: "503765-0098", awg: [28, 32], strip_mm: 1.6, seal: ... }]`. The existing
  single `terminal`, `seal` and `plug` keep working and mean "for every gauge". A wire end may
  override with `from_terminal` / `to_terminal`.
- **Engine.** `Design.ends()`: one row per wire end with connector, pin, gauge, terminal, seal,
  strip length and whether the pin is double crimped. `bom()` counts terminals from these rows,
  so a connector with two gauges lists two terminal parts.
- **Checks.** Error `no-terminal-for-gauge` when a style lists terminals and none covers the wire.
  Warning `double-crimp-area` when two wires in one pin exceed the terminal's largest gauge by
  cross-section. Both are silent for styles that name no terminals.
- **Outputs.** `kabelschau ends design.yaml` (CSV), two columns on the cut list (terminal at each
  end), an "Ends" table on the drawing, a tab in the editor's dock.
- **Editor.** Terminal rows in the style editor; the wire inspector shows the terminal chosen at
  each end and why.
- **Done when** a deliberately wrong gauge is flagged and the BOM counts one terminal for every
  populated pin.

As built: a pin takes one terminal however many wires share it, chosen for its thickest wire, so
the BOM counts pins and the ends table counts wire ends. A wire without a gauge on a connector with
several terminals is a warning (`terminal-needs-gauge`). The built-in catalogue names the terminals of every crimp family but Dupont, with the gauges the
makers give (`tools/connectors/research/terminals.md` has the sources and what is unchecked). With
those, the demo's three double crimps were more copper than a Pico-Lock 1.00 terminal takes, so
the demo now splices its 5V and GND at B2 instead and has no double crimp.
Not built: the editor does not explain why a terminal was chosen, and the cut list in the dock
does not show the two terminal columns (the CSV and the Ends tab do).

#### 2. Labels (done)

- **Format.** `labels: [{ id, text, where: S3 | W7.from | W7.to, at_mm, kind: flag | sleeve | wrap,
  part }]`. `at_mm` is measured from the first end of a segment, or from the wire end. Text may use
  `{from}`, `{to}`, `{signal}`, `{wire}`, `{part_number}` and `{revision}`.
- **Engine.** Labels are validated (`bad-label`, `label-off-run` when `at_mm` exceeds the length),
  expanded, and returned as `report["labels"]`. Labels with a `part` are counted in the BOM.
- **Outputs.** Export > Labels (CSV) gives one CSV row per printed label (text, kind, quantity,
  part), the form label printers import; the same rows are in `report()["labels"]`. Labels are drawn on the manufacturing drawing
  with their distance.
- **Editor.** Add a label from a segment's or a wire's menu, drag it along the run (the distance
  follows), edit text in the inspector. "Label every wire end" fills in `{wire} {from}` labels in
  one undoable step.
- **Done when** a label keeps its distance when parts move, the CSV round-trips the demo, and a
  label past the end of its run is reported.

As built: the field is `where`, not `on`, because YAML 1.1 readers (PyYAML among them) read the
key `on` as the boolean true. Text may also use `{here}`, `{there}`, `{color}`, `{segment}` and
`{name}`. The CSV has one row per label (label, text, kind, where, at_mm, part, maker) rather than
grouped quantities, so that each row says where its label goes. Labels are edited in the inspector
of their segment or wire, and a design with labels shows a Labels tab. Not built: a label on a
wire end is placed by its number in the inspector and cannot be dragged; only a segment's label
can. Hand-written files name wires by position (`W7`), so inserting a wire above moves the labels
below it to the wrong wire; the editor writes ids and does not have this problem.

#### 3. Formboard (done)

A 1:1 print of the layout that wires are laid on.

- **Where.** In the editor, not the CLI. The routed shapes exist only in the editor's routing
  code, and duplicating that in Python is the "one layout" problem below. The CLI keeps the
  schematic drawing.
- **What.** Export > Formboard produces the true-length layout in millimetres: each run as a line
  of its real length with its bundle width, connectors as outlines with their names and a pin 1
  mark, branch points and folds as marked crosses, labels at their distances, and a dimension on
  every run. The least bend radius is scaled to millimetres so no drawn bend is tighter than the
  wire allows.
- **Pages.** One SVG per sheet of A4 or A3, zipped, with 10 mm overlap, corner register marks, a
  sheet grid ("B2 of 3 x 4") and a 100 mm check scale on every sheet. An assembly map on the first
  sheet shows how the sheets join.
- **Limits stated on the sheet.** Runs without a length, and loops that cannot be true to length in
  the plane, are drawn dashed and marked NTS, as the true-length preview already marks them.
- **Done when** a printed 100 mm check scale measures 100 mm, the sum along every drawn run equals
  its `length_mm` within 0.5 %, and the demo tiles onto A4 without a connector split across a
  sheet edge where a shift of the whole layout could avoid it.

As built (`web/src/formboard.ts`, from the true-length preview): Export > Formboard 1:1 gives a
ZIP with one SVG per sheet that has something on it and the whole board as one SVG. Each sheet has
corner marks, dashed lines where its neighbours' edges lie (on all four sides, each named), its
name ("sheet A1, one of 2"; columns past Z are AA, AB and on), a small map of all sheets and the
100 mm scale. The board is moved, and the paper turned, to split the fewest
connectors and then to use the fewest sheets. Differences from the plan above:

- Bends: see below; first built with the editor's bends, since then at the least bend radius.
- A connector is a nominal outline: as wide as its row of pins (the catalogue's pitch, 2.5 mm
  where unknown) and 8 mm deep, with pin 1 marked. The format does not hold housing dimensions.
- The map of sheets is on every sheet, not only the first. Labels on wire ends are not drawn.
- Not checked on paper: no sheet has been printed and measured.

Added after looking at what professional formboards carry (Zuken, Altium, Inventor, Creo and
Siemens help pages; NASA-STD-8739.4A; makers' guides; the IPC texts themselves were not read):

- A table beside each connector, one row per wire end: pin, wire, colour, gauge, signal, far end,
  terminal. Empty cavities are listed for housings of up to 16 pins. A table moves aside rather
  than cover a run, a housing or another table.
- Wires fanned out from the last pair of nails to their pins, and a thick datum line on the face
  of the housing the wires enter by. Lengths are stated to run to that line.
- A dimension beside each run from end to end, with arrowheads; dashed when not to scale.
- Nail marks in pairs: at each fan-out, 8 mm from a branch point, in the middle of each bend, and
  no further apart than 60 mm. The 60 mm and the 8 mm are ours: no source gives a figure.
- Notes on the board: where lengths are measured, the tolerance, the nails, NTS. The tolerance
  (+3 mm or +2 %, whichever is more, -0) is ours and fixed; the design cannot yet state its own.
  Plus-only follows IPC/WHMA-A-620 as reported second-hand, whose own table is far looser.
- Marks A to D with the length of both diagonals, and on each sheet the part of the board it shows.

- Bends at the bundle's least bend radius in millimetres: `route` takes a least radius, and the
  true-length preview passes each run's `min_bend_mm` times its scale. A run too short to be true
  to length with that radius keeps the editor's bend and says "bend drawn tighter than R…". A fold
  is a crease and is not judged as a bend.
- A covering is a line along each side of its bundle between two bars, one line style per kind,
  with "braid 10 to 110" in mm from the run's first end. It stops short of a fan-out and of a
  branch point (NASA-STD-8739.4A: sleeving ends at a breakout). The format gives a covering to a
  whole segment, so the start and stop are derived, not chosen.
- Tie marks on bare runs: after each fan-out, by each branch point, no further apart than 40 mm.
  The 40 mm is ours; NASA asks 19 mm of space-grade bundles this thin.

- On the assembly drawing: every BOM row has a FIND number, with balloons on the connectors, the
  covered runs and the splices; numbered NOTES (the design's own first, then where lengths are
  measured, the tolerance, crimping by the maker's tool, the test of every harness); and under
  each pin table a row of CAVITIES in the wires' colours, empty ones crossed. `bom()` rows carry
  `find` and `refs` for the AI interface too.
- `meta.length_tolerance` and `meta.workmanship` are printed where given. No workmanship class
  is assumed: that is the customer's to state.
- The row of cavities is not a face view. The format has no housing shape, no second row of pins
  and no keying, so a true view "from the mating face" cannot be drawn yet.

Still open from that survey: true connector face views (needs housing geometry in the
catalogue), a covering over part of a segment, balloons for terminals and labels.

#### Checks that mean "ready to build" (done)

An outside review found that a wire with no gauge or colour, `awg: banana`, `color: ZZ` and
misspelt fields all gave "0 problems". Now: `bad-awg`, `incomplete-wire`, `unknown-color` and
`unknown-key` (only for a field close to a known one; others stay free). A drawing or formboard of
a design with errors is stamped NOT FOR MANUFACTURE. The exported BOM has the find numbers.

Still open from that review: wire, cable and covering as parts with a maker's part number; shield
termination; the drawing as paged A3/A4 sheets with a title block and revision table; texts that
overlap on the drawing and the formboard; a README written around the editor, with pictures.

#### Direction: the browser first, and one interface for programs

Decided on 2026-12-19. The editor in the browser is how the tool is used. The command line is not
a second product: no new feature needs a command of its own, and the commands that exist stay as
they are without growing.

What programs get instead is one interface that an AI agent, or an MCP server built on it, can
drive. It is the engine's Python API, kept narrow and made of plain data:

- `Design(doc)` takes a design as a dictionary and never touches files or the network.
- `Design.report()` returns everything derived as JSON: issues, routes, nets, cut list, wire ends,
  bill of materials, test table.
- `v1_to_v2`, `split_networks`, `summarize` and `compare` take and return dictionaries likewise.

The rules that keep it usable from an agent: every result is JSON-serialisable, every problem is
an issue with a stable `code` and the id it is about, nothing is printed, and a table added to the
engine is added to `report()` in the same change. Still to do for an MCP server: a small set of
edit operations as data (add a connector, a wire, a segment; set a length) so that an agent does
not have to rewrite YAML, and a documented schema for the report. Neither is in 0.3.

For the remaining 0.3 items this means: labels and the formboard are reached from the editor and
from `report()`; they get no command.

#### Order and size

1. Per-end data first: it changes the BOM, and both other items print its terminals.
2. Labels second: the formboard draws them.
3. Formboard last.

Each is one release-sized change with format, engine, editor, tests and documentation together. The format stays version 2: every addition is optional and old files read unchanged.

#### Decisions taken

- Terminals are chosen by gauge from the style. A separate terminal library is not introduced.
- The formboard is planar and editor-only. No 3D, no import of lengths from MCAD.
- Label text is plain text with the six placeholders above. No barcodes in 0.3.

#### Not in 0.3

Current rating and voltage drop, mating connectors, fuses and relays, revision history on the
drawing, PyPI and offline use, and one layout shared by the editor and the CLI drawing.

#### After 0.3: a harness from two boards

Asked for on 2026-12-19 and scheduled after 0.3. The aim is more than reading a harness file:
open two board designs from KiCad or Altium, pick the connector on each that the harness joins,
and have the wires proposed.

- Read each board's connectors with their pin names and nets (KiCad netlist or `.kicad_sch`,
  Altium netlist or pin report).
- Match the pins of the two chosen connectors by what their nets mean, not by pin number:
  `UART1_TX` on one board goes to `DBG_RX` on the other, `+5V_SYS` to `VIN_5V`. The proposal is
  to score pairs with a small text-embedding model, on top of rules for the certain cases (same
  name, TX to RX, power and ground by voltage).
- Show the proposed pairs with their scores for review. Nothing is wired until the user accepts,
  and low scores are left unmatched rather than guessed.

Open before this starts: where the model runs (in the browser beside Pyodide, or only in the
CLI), how large a download is acceptable for an editor that needs no install, and how much the
rules alone already match on real boards. The last should be measured first, on MOVE-IIIa.

Done so far: the editor reads KiCad 9 and 10 boards and netlists and Altium boards (`.PcbDoc`,
[compatibility.md](compatibility.md#altium)), recommends the
housing that mates each board connector, proposes wires between nets of the same name only, and
makes the harness, which keeps each board's connector as read (format 3,
[compatibility.md](compatibility.md#kicad)). When a board is revised, Update from boards matches its
connectors by their paths in the schematic, lists each difference with the wires and continuity tests it
touches, and takes only what is chosen. Each wire a difference meets is shown end to end, with
what it would join on the revised board, and the design's checks say, on every check, where a net
of the harness joins a ground and a supply (`power-conflict`) or names that do not match
(`net-mismatch`), from the boards recorded and the wires' signals
([format-v2.md](format-v2.md#what-a-net-is-given-as-and-whether-that-agrees)). These are worked out,
never saved. A mismatch a person has checked is confirmed in the design, with who and why, and the
confirmation is void once what it confirmed changes; a power conflict can only be fixed. Until a
design may be made, the command line and the editor refuse its manufacturing outputs alike, and
draw only drafts ([format-v2.md](format-v2.md#ready-to-be-made)). The same findings and
confirmations are where later electrical rules (ERC) go. Matching nets by meaning, comparing the
Altium reader with netlists Altium exported, and Altium's harness wiring diagrams (`.WirDoc`) are still
to come.
Designs stay YAML: a native S-expression format was measured and is not worth a switch
([format-evaluation.md](format-evaluation.md)).

#### One design for the system, the harness and its manufacturing

A harness is no longer limited to the two boards it was made between. Boards read from KiCad or Altium can be
added to the open harness (Add to this harness…): a third board, another physical board of a design
it has already (two sensors from one file, each with its own connector, wires and tests), or another
connector of a board in it. The engine (`kicad.add_board`) copies the design and adds the connector,
its run, its wires and its binding; it is one step to undo.

The engine derives one connectivity graph from the boards, bindings, board pins and their nets,
harness connectors, wires and splices (`system.py`, `report.system`, see
[format-v2.md](format-v2.md#the-system)). The System view draws it: a box for each board and each
connector that mates none, a line for each two places a net joins. Picking a network, net,
connection, board or board pin (Ctrl-click adds) lights exactly its wires in the Harness view, and
the dock's Manufacturing tab lists their terminations and the continuity tests through them. The
System view keeps one thing, where it draws the boxes (`system_view`); moving them changes no wire,
length, BOM row or test. Checked on MOVE-IIIa: each of its 7 networks is found wire for wire, and
the two board pins K28 plugs into light K28-1 and K28-2 and nothing else.

System-level electrical rules run on the same graph (`erc.py`, see
[format-v2.md](format-v2.md#electrical-rules-what-each-pin-is-declared-as)). A person declares what a
pin is, each optional: its role, voltages, supply domain, drive and differential pair, on the board pin
or, for a connector on no board, in its `electrical`. The rules find a supply joined to a ground, a
5 V output on an input rated 3.6 V, a wire on a pin not to be connected, two push-pull outputs on a net
(an open-drain bus is fine), a pair's P joined to its N, supplies of other domains or voltages, and a
declaration its board's net name contradicts. Each finding names both pins and every wire on the path
between them, through splices, and goes through the findings, confirmations and release gate above,
with the same rule ids in the editor and `kabelschau check`. Net names are only hints: the name rules
run where a pin has no role, and same-named nets on two boards are never joined. A net is verified
only when every rule could be decided; otherwise it has not enough data, and says what it needs. In
the editor, a board's pin table in the System view shows each pin's declaration and its net's verdict,
picking a pin opens its fields, and clicking a finding in Problems lights its path in the harness.

Still to come: a harness connector added between two existing ones (a branch run from a new branch
node), layout of the System view beyond columns by distance, and for the electrical rules: pull-ups
and the level of an open-drain bus, logic thresholds (an output's high level against an input's), and
roles read from a board's schematic rather than declared.

## v0.1.1

- True length compares routed segment lengths at a common scale. The MOVE-IIIa
  regression checks all 51 measured runs and flags K03, K46 and K47 as unscaled.
- The toolbar shows the package version and opens GitHub Issues with that version.
- Next, improve proportional layouts for loops and parallel runs with incompatible
  lengths. Keep marking out-of-tolerance runs until the geometry can be verified.

## System network projects

- [x] Reuse the CLI system grouping in the editor and preserve network membership on conversion.
- [x] Split MOVE-IIIa into seven independent projects with local histories and separate files.
- [x] Check the browser and CLI assembly CSV against the whole design. The 220 records match.
  Known cuts total 25,182.8 mm. Four CDH wires and ten PL SB wires lack lengths.
- [x] Export all projects in one archive and compare an assembly against the original snapshot (0.2.0).
  Separate versions of the same network stay out of totals.

## Dense layout checkpoint

- Import unplaced designs with catalogue dimensions and group runs by physical connectivity.
  The MOVE-IIIa example has 7 named networks, 45 connected components, 99 connectors and
  54 segments. Use Shift+F on a selection to focus one component and F to return to the overview.
- Run `npm test -- tests/move.test.ts` in `web/` to check exit separation, movement and the
  16 orientations of each of K03, K21, K27 and K25. The test samples the centre and outer lanes
  along each leg. It does not certify continuous clearance of the entire sleeve.
- The browser check used the CLI conversion of MOVE-IIIa. The 220 exported wire records matched
  the Python cut list, including missing lengths on K03, K46 and K47.
- Next, check the full sleeve outline at tight bends. K21 and K25 still approach housings in
  some rotations. Compare pointer latency on larger designs and make partial layouts preserve
  manually positioned groups when importing unplaced parts.

## Conversion, editor and CI checkpoint

- [x] Convert every v1 conductor with an explicit `via` pointing at its source segment. Preserve parallel cable lengths and allow opposite traversal of the same chain without a split warning.
- [x] Resolve v1 fold directions after layout, including older conversions that stored flags in `fold`. Save the resolved position, keep explicit coordinates and ignore invalid points.
- [x] Add a harness list with independent undo histories, local autosave and multi-file import. Support draggable folds, rounded bends and the cable-drawn logo.
- [x] Run the Python matrix on Ubuntu 24.04 with independent results for 3.9 and 3.13. Use file output compatible with both interpreters.
- [x] Check the Pages settings before building a deployment. CI tests and builds the editor even when publication is skipped.

### Publication status

The [public editor](https://oxidane-z.github.io/kabelschau/) uses GitHub Pages.
Pushes to `main` trigger the Pages workflow. Only the deploy job receives permission to publish
`web/dist`. Check the toolbar version and load the demo after publishing.

### Verification

- Local Python 3.13 ran 46 tests. The editor passed 77 tests, TypeScript checks and the Vite build. Vite still warns about a bundle larger than 500 kB after minification.
- Two cables sharing endpoints kept separate cut lengths of 100 mm and 250 mm. A 500 mm cable also kept its length despite a shorter two-segment route.
- The MOVE-IIIa conversion has 99 connectors, 54 segments and 220 wires. All 54 paths had finite coordinates and all three folds survived an editor YAML round trip.
- To correct older conversions with parallel cables, convert the original again or set `via` on affected wires. See [the format guide](format-v2.md#converting-a-point-to-point-cable-list).

## Earlier editor checkpoint

- [x] Share a collapsed family catalogue between Parts and Connector library. Support multi-word search, part numbers with or without separators, and exact pin counts.
- [x] Check connector exits and housing clearance before drawing a segment. Route difficult placements around inflated bounding boxes and keep the sleeve, hit target and individual lanes together.
- [x] Exercise all 16 combinations of exit directions, reversed lanes, tight gaps, a blocking housing and overlapping connectors in Vitest.
- [x] Fit the drawing to the available canvas, reposition pin tables near the edges, and make the inspector collapsible. Show model notes, local save status and engine feedback.
- [x] Snap to nearby pins and create a segment on the first wire between two loose connectors. Leave its physical length unset until the user enters it. Preserve existing branches.
- [x] Verify the production build and check both themes, the demo harness and an ARC6 assembly in Chrome.

### Earlier browser checks

- In Chrome, filter JST GH to four pins, drag in two connectors, wire them, double-click the label to enter 180 mm, then undo and redo. The wire created one segment and the length was restored.
- On the demo harness, search for `5037640401` in the library and export CSV and SVG. The CSV contained the expected 230 mm route for W1 and the SVG included the cut list.
- Rotate the ARC6 connector by 180 degrees and fit the drawing. The bundle detoured around the housing. Completely blocked ports and overlapping housings can still force a fallback through a housing.

## Follow-up priorities

1. **Protect existing designs.** Add a review step for old conversions with parallel paths and no explicit `via`. Show the current and suggested routes and lengths before making changes. Preserve intentional shortest-path routing in hand-written v2 designs.
2. **Handle crowded drawings.** Extend the geometry tests to wide overlapping bundles, parallel detours, and branch nodes very close to a housing. Extend the centre-line warning to the full sleeve. Consider draggable routing waypoints stored as layout hints, independent of physical `via` and `length_mm`. Compare cut lists before and after each layout edit.
3. **Maintain interaction coverage.** Automate browser checks for YAML round trips, search and drag, multi-select, undo, pin mapping, theme switching and failed engine loads. Use separate browser contexts to protect existing drafts. Record frame times while dragging the converted MOVE-IIIa harness before adding caches.
4. **Connector provenance.** Verify Grove pin 1 and the ARC6 latch-side row against manufacturer drawings before changing the marks. Keep existing style ids stable and check the generated pin maps in addition to the counts. Update the notes shown in the inspector as each model is verified.

## Verification

Run `python -m pytest` in the repository root and `npm test` followed by `npm run build` in `web/`. Check that moving or rotating an existing design leaves its routed lengths unchanged. The canvas is a visual layout. The Python engine derives cut lengths from physical segments.

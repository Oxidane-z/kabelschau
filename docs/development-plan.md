# Development plan

What is open, in the order it is to be done, and under [Decisions](#decisions) what is done and still explains why
something is the way it is. What each version brought is in [CHANGELOG.md](../CHANGELOG.md), what the format can say in
[format-v2.md](format-v2.md), and what is read from other tools in [compatibility.md](compatibility.md).

## 1. Release 0.3.0

Waves 0 to 3 of [the next section](#2-the-architecture-and-the-interface-in-waves) and coaxial cables and twisted wires,
which it was to wait for, are merged (2026-12-24). **It now also waits for a simpler interface** and what goes with it, decided the
same day after the published build was tried, from two boards to a harness and on MOVE-IIIa. There is no 0.4 of its own: what was
planned for it comes in 0.3.0, in 0.3.x, or later. The order of the work:

1. [A simpler interface](#a-simpler-interface): done, pull requests 33 and 34.
2. [A table of wires that can be edited, and wire types](#wires-in-a-table-and-from-a-stock): done.
3. [More connectors](#more-connectors): D-Sub, a connector from its name, JST XH and Micro-Fit 3.0 are done.
4. [Harnesses from a list](harnesses-from-a-list.md), parts 1 and 2: done, pull requests 29 and 31. Part 3, making them again: done, see 5.
5. Since 2026-12-25, when the owner had tried the simpler interface and said to go on: [the view of a connector's face and harnesses made again](#03x-what-is-made-can-be-trusted),
   items 7 and 6 there, after the connectors of 3. What is merged before the tag comes with 0.3.0, the rest with 0.3.x. None of it holds the tag back.
6. [Before tagging](#before-tagging). Paper and Excel are checked after the interface has settled, not before.

### A simpler interface

**Done.** What was decided, and why. Everything that could be done was on the screen at once, with its explanation. Measured in the build of 3515458,
before the work, at 1440 x 900:

| Place | Controls | Words | Height, of 800 px seen |
|---|---|---|---|
| Inspector, one wire of the demo | 33 | 268, of them 192 explanation | 1621 px |
| Inspector, a segment with 4 wires | 71 | 209, of them 93 explanation | 1498 px |
| Inspector, a connector with 6 pins | 31 | 180, of them 53 explanation | 1053 px |

There were 113 grey paragraphs in the source. The 241 wires of MOVE-IIIa use six fields besides their id: the two ends, signal, cable, colour and gauge.

1. **The wire** shows its two ends, signal, colour, wire type or gauge, and its cut length. Terminals, labels, routing, buying, figures,
   pair, cable and twist are closed groups below. A closed group says in a word or two what is set in it (`Twist: T1`), and opens by
   itself when a problem leads to a field in it. Nothing that is set may be hidden without a sign.
2. **The segment** shows length, covering and its wires as a plain list, one line each, that selects the wire. No editor for each wire.
3. **The connector** shows name, model and pins. Wiring to another connector, mating, bought finished and splices are closed groups or in
   the menu of the right button. Rotate goes there and on R.
4. **Explanations are asked for.** One small `?` at a heading or field opens its text. What stays in sight without asking: a problem, a loss
   before it happens, and what can make a harness wrong, such as checking cavity numbers before crimping. A text that only repeats its label goes.
   One component does this everywhere, also by keyboard and for a screen reader.
5. **A length is typed on the canvas:** a click on the length of a run turns it into a field; Enter takes it, Tab goes to the next run without one.
6. **A harness from boards in two steps:** first the connectors and housings, with the reasons for a housing on demand; then length, wire and
   the table of pins. What is certain is folded to one line.
7. **Problems are counted by cause.** A new harness with 4 wires says 10 where two things are missing: the length, and gauge and colour.
   The number on the tab is that of the causes. The list stays complete, and codes, texts and fingerprints do not change.
8. **The Export menu has three entries and a group:** package, drawing, formboard, and "Single files" for the rest. The File menu puts its examples
   and WireViz under "More". The paper is chosen in one place.
9. **Parts:** wire-to-board first, then D-Sub and the others, RF coaxial closed at the end. What was used last comes before all of them.
10. **Nothing selected** shows the title block and allowance. The six counts and the table of gestures go; Help has the gestures.

*Done when* the inspector for a wire, a segment and a connector of the demo fits in 800 px as it opens, with no more than 60 words of
explanation in sight; a tenth of the grey paragraphs or fewer show without asking; every command can still be reached; and the same way from two
boards to a package takes no more clicks than before. A test holds the numbers. No command, no field of the format and no check changes. The first two
panels are shown to the user before the rest is done.

### Wires, in a table and from a stock

- **The table of wires is edited in place:** done. Signal, colour, wire type or gauge, both ends, cable and extra length. Arrows, Enter and Tab as in a spreadsheet, several
  cells at once, copy and paste of several rows from and to one, a new wire in the last row. A paste is checked whole first; what cannot be read
  is named and nothing of it is taken. One paste is one undo. Lengths that are worked out stay read only. All of it by commands (`wires.set`, `wire.add`
  and one for a table).
- **Wire types:** done, as [its page](wire-types.md) says. Agreed by the owner on 2026-12-24 with one condition: every further value to fill in by hand makes the tool harder to use.
  So one field, `Wire`, takes the place of gauge and insulation diameter, reads `1061 28`, and brings the diameter that decides the terminal. No part number is
  asked for. What is used is remembered by itself.

### More connectors

Of the 282 models, 164 are RF coaxial, 16 are D-Sub, 9 are JST XH and 6 Micro-Fit 3.0, and none is Micro-D or circular. The way each is made and checked is in
[tools/connectors/README.md](../tools/connectors/README.md) and stays: the part a harness maker buys, the pin order read from the maker's drawing with the evidence
recorded, terminals with their gauges and insulation, and nothing guessed.

| Step | What | Note |
|---|---|---|
| 1 | **D-Sub**, standard density: 9, 15, 25 and 37 ways, plug and socket, for crimp contacts and with solder cups | Done, for 0.3.0: NorComp 170 and 171. Pin and socket never mixed up: the two faces are mirror images. Crimp: housing and contacts apart, with gauge and insulation. Solder cups: no terminal, and no complaint about one |
| 2 | **A connector from a few figures**, for whatever is not in the catalogue | Done, for 0.3.0. One field, its name: pins, rows and pitch are read from it (`Mini-Fit 2x4 4.2 mm`). With several rows a person picks how they are counted, since no name says it. Gender, part number and terminals are not asked for. Draws a plain face and goes to My library, with a note that it was not checked against a drawing |
| 3 | **JST XH** 2.5 mm, 2 to 10 ways, and **Micro-Fit 3.0**, two rows, 2 to 12 ways | Done, for 0.3.0: XHP-2 to XHP-10 and 43025-0200 to 43025-1200. Drawn from the makers' dimensions, so that no model had to be downloaded. Where pin 1 is on the mating face and on the wire side is said for each. Not found: the strip length of JST's SXH-002T, and which of Micro-Fit's silos have a corner cut off on 4, 10 and 12 circuits |
| 4 | **Micro-D**, 9 to 37 ways | 0.3.x. Mostly bought with its wires on: as a finished end, or a housing with crimped contacts, as the maker sells it |
| 5 | **Circular**, and anything else | Only the shells and inserts that the first real list of cables names |

What the tools need for it:

- **Rows of different length, staggered.** Done for D-Sub: rows of 8 and 7, numbered along the rows, and the other way round on the mating half.
- **Drawn from the standard's dimensions** where there are any (`draw: dsub`, `jst-xh` and `micro-fit` are there, as `draw: dupont` is), so that no maker's model is needed and no licence is in question.
  For the others the maker's model is looked for first; a download is the user's to allow, and so is what a maker's terms leave open.
- **What belongs to a connector and is ordered with it:** backshell, screw locks, strain relief. A model lists them as optional parts, a person picks,
  and the bill of materials counts them. An optional field; without one, nothing is said to be missing.
- **The shell as a place for a shield**, as an RF connector has it, since cable shields end on the backshell of a D-Sub.

*Done when* for each family a design with it gives a bill of materials that can be ordered, the terminal checks judge it, pin 1 and the direction of counting are recorded in
`pinout-evidence.yaml` for plug and socket from the maker's drawing, and a D-Sub cable from plug to socket and one from plug to plug both come out with the
right pins.

### What the work for it left open

Wires proposed by rules between nets of different names, Altium wiring diagrams, finished cables, part numbers, soldered
ends, build status, pin tables, the drawing on sheets, and faster edits with the System view by network are in the
changelog. Open from them:

- **The Altium readers against Altium itself.** No board was compared with a netlist exported by Altium: Altium asked
  for a sign-in, which only the user can do. After it: three boards, at least one of several sheets or channels, agree
  pin for pin. The same goes for a wiring diagram and Altium's own wiring list, which was not tried. Until then the
  README and [compatibility.md](compatibility.md#altium) say that it is open. Whether the release waits for it is the
  user's to say.
- **MOVE-IIIa as an example of finished cables and soldered ends.** `examples/move-iiia/harness.yaml` still has six
  soldered ends as connectors with one pin, and no `finished_cables`. It is written by `tools/examples/move_iiia.py`, so
  that is what changes. It needs the lengths that are ordered; of K25 it is known (305 mm).

### Before tagging

1. The work above is merged, and CI has passed on `main`, the browser tests included.
2. **The user prints one formboard sheet** at 100 % and measures the 100 mm scale and both diagonals. No sheet has been
   checked on paper. Afterwards the README line that says so goes.
3. **The user opens `BOM.xlsx`** of a manufacturing package in Excel itself. Only openpyxl has read it.
   Leading zeros, umlauts and Chinese, units, numbers of terminals and total lengths are compared with the report.
4. A design and a browser draft of 0.2.0 are opened, saved and opened again in the build to be released (done,
   2026-12-24, and kept as tests). Connectors, pins, wire ids, cut lengths and quantities were compared, and the
   changelog explains every difference. So is one file of each format from 2 to 5, and one of a higher format is refused
   with the open design unchanged. **Once more by hand after publishing:** a browser that still holds harnesses of 0.2.0.
5. The way back is written down in [publishing.md](publishing.md) (done). A browser that holds the older editor offline
   is updated once and keeps its drafts, which a test holds. **Going back on the site itself was not tried.**
6. The first publication after CI is watched once: the Pages run starts when CI on `main` has finished, and its summary
   names the commit it publishes. It could not be tried before it was on `main`.
7. The version is in `src/kabelschau/__init__.py` and `web/package.json` (and its lock file); a test compares them and the
   changelog. In the changelog, "not released yet" becomes the date.

**The user's to approve, one by one:** the tag `v0.3.0`, the GitHub release, and PyPI. Nothing in the repository tags,
releases or uploads by itself. CI builds the package and tries it. To publish it, the user needs:

- An account on PyPI with two-factor sign-in. Whether the name `kabelschau` is free there was not looked up.
- One way to upload. *By hand:* `python -m build`, then `twine upload dist/*` with a token of the account. *Or from
  GitHub, without a token:* a trusted publisher set up on PyPI for this repository, with a workflow and an environment of
  its own that waits for approval. That workflow is still to be written.
- TestPyPI first is worth it: a version that has been uploaded cannot be uploaded again.
- Afterwards the README's "is not on PyPI yet" becomes `pip install kabelschau`.

The package holds the checks and tables (`fields.json` and `tables.json` with them), not the editor and not the connector
catalogue, which no Python code reads. It names no author, which is optional.

## 2. The architecture and the interface, in waves

A [review of the code and the interface](architecture-and-ui-review.md) has the findings and the tasks. One pull request
for each wave, and each is merged with the user's yes. The layers and the rules that follow from it are in
[CLAUDE.md](../CLAUDE.md), and tests hold the layers.

- **Wave 0: make room.** `doc.ts`, `Panels.tsx` and `styles.css` are split without a change in behaviour, and the shape of
  a command is fixed.
- **Wave 1: the foundations** (done, 2026-12-23). Written layers with tests that hold them, the command layer, one dialog state and one way
  to go to something, problems that name their cause and what would fix them, one specification of the report, and how
  long a check takes in the browser. With them the board wizard asks for gauge and colour, the System view is less
  crowded, and labels are no longer cut without a sign.
- **Wave 2: what a person sees** (done, 2026-12-23). A first page that starts from boards, gauge and colour for many wires at once, problems
  grouped by cause that lead to the field, a search for connectors, wires and nets, fewer tabs, narrow windows, plain
  words, keyboard and screen reader, and the Python modules without import cycles.
- **Wave 3: keep it so** (done, 2026-12-23). Every change of a design in the interface goes through a command, and tests
  fail for a menu entry, key or button without one. The whole was tried as a new user and as an AI that had only the list
  of commands; what each met is in [section 9 of the review](architecture-and-ui-review.md#9-wave-3).

### The interface for programs

Every command of the interface can also be executed by its name, with plain JSON, without the interface, so that a
program or an AI can do what a person can (decided 2026-12-23). This replaces the plan of 2026-12-19 to put the edit
operations into the Python API: they exist in TypeScript, and would have been written a second time.

- **An edit is implemented once, in TypeScript** (`web/src/commands/`, on the pure functions of `web/src/model/`). A click
  and a program call the same command. Wave 0 made the frame with two of them, wave 1 added the others, and wave 3 moved
  the last of the interface over to them.
- **Python judges and derives**: `Design.report()`, imports and comparisons, dictionary in and dictionary out, every
  problem with a stable `code`.
- **Both run together without a page.** `web/tests/engine.ts` has the engine beside the editor's code in Node, and a
  program can do the same.
- **A person signs.** Confirming a finding, recording a review and releasing a revision are listed with the commands, and
  refused with `needs-person` for every caller but the interface. A program only prepares them.

An MCP server on top of the commands comes [later](#later-when-a-real-design-needs-it). How it is given
out, and whether it works on files or on the open page, is the user's decision.

## 3. After 0.3.0

Decided 2026-12-24, after an outside review of 0.3.0 at 8579150. The aim is one: **from drawing one harness at a time to
describing a whole system and getting all its harnesses.** Today a person picks the two connectors of every cable, which
is slow and easy to get wrong with a dozen boards and more than fifty connectors. The order holds unless something asks
for another. Whatever can make a harness wrong, a pin or a terminal, goes before all of it.

### 0.3.x: what is made can be trusted

1. **What an export still lacks is said before it.** The Pico-Lock demo has no problems and may be made, yet 11 of the 18
   rows of its bill of materials lack a part number. The export dialog shows apart from each other: whether the design may
   be made, nets that could not be judged, rows that cannot be ordered yet, and the state of the review. Each leads to
   its place. A missing part number does not change `release.formal`. *Done when* filling in one row takes one off the
   count, and the dialog and the report agree.
2. **The Altium readers against Altium itself**, as [above](#what-the-work-for-it-left-open): three boards, one of several
   sheets or channels, and one wiring diagram. *Done when* no difference is left unexplained. Needs exports from the user.
3. **Another connector in place of one, with its pins mapped first.** A preview shows old pin to new pin, pins that are
   lost, pins wanted twice, and what happens to boards and terminals. *Done when* four pins to three deletes nothing in
   silence, wire ids and labels stay, giving up changes nothing, and one undo takes it back. Making harnesses again
   needs the same.
4. **One real harness made from the package alone**, by someone who did not design it: cut, crimped, laid on the printed
   formboard and tested. The first cable of a real project serves, no sample is made for it. *Done when* everything that
   had to be said aloud is in the package. Needs the user.
5. **Gaps in the tests, not new work:** taking a newer catalogue's terminals into an old design and undoing it, a browser
   whose storage is full, and an engine that does not start while there are unsaved changes.
6. **Harnesses made again** when the list or a board changes ([part 3](harnesses-from-a-list.md#11-how-it-is-built-afterwards)): **done** (2026-12-25). Only
   differences are shown, and taken one by one, as Update from boards does. The columns of the list are settled with the user's first real one.
7. **The view of a connector's face**, for the side the wires enter and the side that mates, with pin 1, latch and keying. D-Sub first, as its two faces are
   the easiest to mix up, then a double-row housing with a latch, checked against the maker's drawing and a real part. Without the data there
   is a table of pins, never a guessed mirror image. That goes for a connector made from its name too. What is known of a face is kept with the catalogue, not in the design.
   *Done* for D-Sub, Gecko, JST XH, GH, PH, SH (and Qwiic) and ZH, PicoBlade, Pico-Lock, Micro-Lock Plus and Micro-Fit 3.0; compared with
   drawings, not yet with a real part. Not for Grove and the jumper housings (no drawing names a pin) nor for AcceleRate (bought as a finished cable).
8. **More connectors**, steps 3 to 5 [above](#more-connectors).

Items 1, 3 and 5 are merged already (pull requests 26 to 28) and come with 0.3.0, and so do item 6, the first version of 7 and step 3 of 8 (2026-12-25).
The owner has seen the first version of 7 and had it go on to the further families.

Prepared now, for later: **every row of the test table gets an id that does not depend on its place**, so that results can
be kept against it one day.

### Later, when a real design needs it

- **A board as it is made up, in the System view:** its outline and holes, connectors at their place, side and turn, pin 1,
  and which are wired. No tracks, no other parts, no 3D, nothing to edit, and no lengths worked out from it. The place for it in the file is
  settled in [the design](harnesses-from-a-list.md#8-what-the-file-gets).
- **An MCP server** on top of the commands, which drafts and signs nothing. How it is given out is the user's decision.
- **A board connector added between two others**: Add to this harness gives it a run to a connector or a branch point
  that is there, not to a new branch point on a run. Splitting a run keeps lengths, coverings and labels where they are.
- **Electrical rules, the rest**: roles read from a board's schematic instead of declared, the name rules followed
  through boards, a return shared by several loads, the resistance of contacts, and how a current divides between wires
  side by side.
- **Jumpers** between pins of one connector (WireViz `loops`), and bussed pins.
- **The drawing and the formboard, the rest**: a covering over part of a segment, balloons for terminals and labels, and
  labels on wire ends on the formboard.
- **The canvas, the rest**: a detour may pass through another connector's fanned-out wires, a fold close behind its own
  connector has no room and is marked, a striped wire is drawn in its first colour only, and true length does not solve
  loops and parallel runs of lengths that do not fit.
- **One of each**: the colour table is kept three times (editor, drawing, cable renderer).
- **Housings to check against the maker's drawing**: pin 1 of Grove and the latch side of ARC6. What was not verified of
  the terminals (strip lengths, mostly) is in [terminals.md](../tools/connectors/research/terminals.md).
- **Records of each piece made**: serial numbers, measured results, rework, what to test again after a change, and results
  from a test device. The review put them at the centre of what comes next. For one or two pieces of each cable the printed test table
  with a signature does, so they wait.

**Not taken from the review:** `check --strict`, as there are no new commands or options for the command line, and
`issues.list` says whether a design may be made; and recordings, screenshots and a second person for every task. Tests and
the text of the pull request do, and only a harness really made needs photos and measurements.

**The user's to decide:**

- Whether Würth's drawings may stay in a public editor. No licence for its CAD data was found when they were added
  (pull request 1); the repository has line drawings made from the models, not the models.
- Whether the README and `playwright.config.ts` keep the installed Chrome as a way to run the browser tests.
- Whether a linter is added.

**What MOVE-IIIa still lacks** (for the team, not the tool): K03, K46 and K47 have no length. K47 lands six wires on
a housing of four circuits. K25's assembly (305 mm) is longer than its run (170 mm). Eight of the nine coaxes have
neither a type nor a part number, and four of them, soldered to an antenna, do not say where their shield goes
there. Nothing says whether the two RS-485 pairs of K27 are twisted. 25 of the 40 rows of its bill of materials lack
a part number, a length or both. The pins of CDH's Gecko housings beyond K11 and K12, and the signals of most
cables, are not given. The team's Altium harness documents hold them.

**Not planned:** prices and distributor lookup, output for cutting machines, routing in 3D, writing to KiCad or Altium, and
matching nets with a language model.

## Decisions

### What the tool is

- **The browser is the product.** No new `kabelschau <command>`. A table added to the engine is added to
  `Design.report()`. There is no server and no account, and a design never leaves the machine.
- **Designs stay YAML.** A native S-expression format was measured and is not worth a switch
  ([format-evaluation.md](format-evaluation.md)). The editor and the command line write the same text, one item a line.
- **A newer format only where it is needed.** Boards make a file format 3, shield ends, pin names or mates format 4, and
  finished cables format 5, because an older reader would silently lose them, and would cut and crimp what is bought.
  Everything else is an optional field that older readers keep. From 0.3.0 on a format that is not known is refused;
  0.2.0 does not refuse one, which the changelog says.
- **Unknown is shown as unknown.** A missing length, gauge, colour or resistance is named, never estimated in silence.

### Checks and releases

- **Findings are worked out on every check and never saved.** What a person confirmed is saved, with who and why, and is
  void once what it confirmed changes. A supply on a ground can only be fixed.
- **One gate**, `Design.release()`, for the editor and the command line. Until a design may be made its tables are refused
  and its drawings are drafts.
- **Names are only hints.** Nets of one name on two boards are never joined by the name, and what a person declares about
  a pin goes before what its name suggests. A net is verified only when every rule could be decided.
- **Wires between nets of different names are proposed by fixed rules only.** Each says that the names differ and which
  rule it is, and one switch takes them out. What fits in more than one way is listed and none is chosen. A supply is
  never matched with a ground, another voltage, or a supply whose name gives no voltage.
- **One connectivity graph** (`graph.py`) for the checks, the System view and the tests. The System view keeps only where
  it draws its boxes.
- **Release is a record, not a signature.** The reviewer is a typed name, and a checksum shows that a file changed, not
  who changed it.

### Making a harness

- **Terminals come from the connector's model, by the wire's gauge**, not from a library of their own. A pin takes one
  terminal however many wires share it, chosen for the thickest. So the bill of materials counts pins, and the table of
  wire ends counts ends.
- **What is bought is said by a person.** The length of a finished cable is the one it is ordered in, never its run's, and
  the checks compare the two. A connector with one pin becomes a soldered end only when someone ticks it. A row without a
  part number says so and is no error.
- **Build status is what has been done, not what is to be made.** It is in no check, not in the release and not in the
  fingerprint, so a review stays valid while the harness is built.
- **An importer joins nothing it is not sure of.** A wire end that an Altium wiring diagram does not place clearly stays
  open, which is an error nobody can confirm, and a row of a pin table that could mean two things is not taken.
- **A label's place is `where`, not `on`**, which YAML 1.1 reads as true. Files written by hand name wires by position, so
  a wire inserted above moves the labels below it; the editor writes ids.
- **The drawing is made of sheets by the engine** (`sheets.py`), not cut from one long one: a table that does not fit goes on
  to the next sheet and says where it came from, and each network has a set of its own.
- **The formboard is made in the editor**, because only the editor has the routed shapes. Lengths run from the centre of a
  branch point to the face of the housing the wires enter by.
- **Figures that are ours, not a standard's:** the length tolerance where none is stated (+3 mm or +2 %, whichever is more,
  and -0), nails no further apart than 60 mm and 8 mm from a branch point, ties every 40 mm. NASA-STD-8739.4A was read for
  where a sleeve ends and how close ties are; the IPC texts were not read.
- **No workmanship class is assumed**; the customer states it.

### The canvas

- **Every line is laid from poses** (`web/src/routing.ts`): each end has a place and a heading, and between two of them the
  line is straights and arcs no tighter than 14 units plus half the bundle. Such a line always exists, so no layout breaks
  the rule. Staying clear of housings comes second: where there is no room for both, the run is marked.
- **The canvas is a picture.** Moving or turning a connector changes no length. Of two runs that cross, the later in the
  file lies on top.
- **What has not changed is kept as the same object** (`keep.ts`), from the design and from each new report, so that an edit
  draws only what it changes. In a browser an edit of the author or the cut allowance in MOVE-IIIa took about 390 ms, and
  the report after it about 340 ms more. It is 17 ms now, and nothing after it takes 50 ms (published build, medians of 7).
- **A check is fast enough as it is.** For MOVE-IIIa (241 wires) in the built page: the engine starts in 1.5 to 1.8 s, the
  first report takes about 1 s, and the one after a change 0.24 s (0.30 s at most; 0.09 s in Python itself). Ten edits
  sent at once are all answered after 2.4 s. The limit for doing something about it was one second for a report, so
  reports that are out of date are not skipped, and nothing is kept from one to the next. `tools/engine_speed.js` measures
  it again (2026-12-23, a computer with 16 threads).
- **A large System view opens with its networks closed**: more than 30 boxes in several networks, and never a network with a
  box someone has placed. Which are open is not saved.

### Publishing the editor

- **Only a commit whose CI passed is published**, and always the newest such commit on `main`, so one that finishes late
  does not replace a newer one.
- **The offline cache takes in a build whole or not at all.** GitHub Pages lets a file be reused for ten minutes, so each
  file is checked against its build. Files of other builds are kept while a page may still need them.

## Checking a change

`python -m pytest` in the root; `npm test` and `npm run build` in `web/`. [CLAUDE.md](../CLAUDE.md#tests) has them in
parts that run at once. The browser tests (`npm run e2e`) run in CI, with Playwright's own Chromium. CI also compares the
WireViz and KiCad readers with those programs.

MOVE-IIIa is the real harness to measure against: 99 connectors, 54 segments, 241 wires and 7 networks as one design, and
220 wires as converted from its cable list, whose known cuts are 25,182.8 mm.

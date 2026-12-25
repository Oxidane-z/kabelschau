# Changelog

What changed for someone who uses the editor or the Python package. The number after a line is its pull request.

## 0.3.0 (not released yet)

### Read this first if you used 0.2.0

- Designs saved by 0.2.0, and harnesses it kept in the browser, open as before and give the same cut list and bill of
  materials, but for what the next two lines say. 0.3.0 does not write a newer format unless a design uses something new:
  boards need format 3, shield ends, pin names or mates format 4, and cables bought finished, coaxial cables and twisted
  wires format 5.
- **What a design of 0.2.0 counts otherwise now.** A cable bought finished is one item, not one for each end, and its
  wires, shields and joints are no longer bought again. Cables of one type that differ in cores, gauge or shield are
  separate lines. With one part number for both that is an error. The totals of wire to cut leave out the cores of cables. A
  wire sent `via` a run goes along it once, so it can come out shorter, or longer by another way. A wire that comes out
  0 mm long, such as a jumper without an extra length, is an error, and the test table also lists the nets that must be
  apart.
- **What is written by hand is read as it is written.** In a file written by hand, 0.2.0 took a part number `0012345`, a
  revision `1.10`, a signal `ON` or a length `0100` for another number, or for yes. If its editor saved such a file since,
  check the part numbers in it: the zeros are gone.
- **Do not open a file of format 3, 4 or 5 in 0.2.0.** It does not refuse it: its editor opens the file without the
  sections it does not know and saves it without them, its command line only warns, and its cut list has the wires of a
  cable you buy finished. Editors published between the two versions read formats 3 and 4, since 23 December 2026 also 5,
  and refuse a number they do not know.
- **A review saved before has to be made again**, because the checks have changed. A single finding you confirmed stays
  confirmed as long as what it is about has not changed. (0.2.0 had neither; the editor published since then has.)
- **A design that may not be made yet gives no cut list or other manufacturing table**, in the editor and on the
  command line. An error, a supply joined to a ground, or a missing length, gauge or colour that nobody has confirmed
  is enough. Its drawing and formboard come out as drafts, stamped NOT FOR MANUFACTURE (`kabelschau draw --draft`).
  [#10], [#11]
- **A terminal that may not fit now has to be settled first.** A terminal named by hand was never checked, and of two
  that take the same gauge the first was taken in silence. Now a named one that does not take the wire's gauge or
  insulation, that the housing does not list, or that differs from what another wire in the pin names, and a choice
  between two that both fit, each wait for you to correct or confirm them. A design with one of these gives no cut list
  until then. [#16]
- **Two wires named as a differential pair have to be twisted together, or somebody has to say why not.** `CAN_H` and
  `CAN_L`, `USB_D+` and `USB_D-` or `RS485_A` and `RS485_B` between the same two places are such a pair. A wire on a
  connector for coaxial cable that is not in a coax waits for you too. A design with one of these gives no cut list until
  it is changed or confirmed. [#23]
- **Cut lists and wire ends exported before may list wires inside cables that are bought finished.** Export them again.
  [#11]
- The tables saved as CSV have more columns, some of them in front or in between: read them by their headings. The bill
  of materials has `find`, `refs` and `missing`, and the part number of a terminal, seal or plug in `part` too, the cut list `mm2` and the terminal at each end.
- A file is judged by its content. One with only a name, or with one key given twice, is refused instead of opening as
  an empty or altered harness. [#2], [#4]

### New in the editor

- **The panels of a wire and of a segment fit on the screen.** A wire shows its ends, signal, colour, size and cut length;
  a segment its length, covering and wires, one line each. Everything else is in closed groups that say what is set in
  them, as `Twist: T1, with W2`. One with a problem in it has a mark, and a problem that leads there opens it. Explanations
  open with a small `?`. A click on a wire in a segment's list goes to its fields, which are no longer in the list itself.
  A part number is given in the Parts list; the panels show one that is given, and do not ask for one.
- **The other panels are as short.** A connector shows its name, model and pins, with turning as two small buttons, and
  what else it is joined to in closed groups. With nothing selected there are the title block, the cut allowance and the
  labels; the list of gestures is in Help.
- **One field says what a wire is.** `Wire` takes the place of AWG, mm² and the insulation diameter, in the panels, in the
  problem list and where boards are wired. It reads `28`, `0.5 mm²`, `28 0.9 mm` or `UL1061 28`. With a type it knows, the
  diameter that decides the terminal comes along, from the maker's data sheet. It offers what the design uses and what was
  used before. Two types of one gauge are two lines in the cut list. In a list of harnesses a line that names its type is not
  asked for the insulation.
- **The length of a segment is typed on the canvas:** click it, or press F2 on the segment. Tab goes on to the next segment
  without one.
- **The wires are typed in their table, as in a spreadsheet:** signal, colour, what wire it is, both ends, cable
  and extra length, by the arrows, Enter, Tab and Delete, with a block copied and pasted, also from and to a spreadsheet.
  The last row makes a wire from its two ends. A paste with one cell wrong is not taken, and each such cell is named. One command does the same for a
  program (`wires.set-rows`). A wire is now selected by the first cell of its row.
- **The Problems tab counts what is to be settled**, not how often it is met with: a new harness with four wires that have
  no gauge and no length says 2, not 10.
- **Shorter menus.** Export has the package, the drawing, the formboard and a group with the single files. The paper is asked
  for in one small dialog, which remembers it and shares it with the package. File has the examples and what is rare under
  More.
- **D-Sub connectors:** 9, 15, 25 and 37 ways, plug and socket, with crimp contacts or solder cups (NorComp). Each is seen on
  its mating face. A board connector gets the other gender offered. A solder cup lacks no terminal: its wire ends say soldered.
- **JST XH** (2.5 mm, 2 to 10 circuits) **and Micro-Fit 3.0** (Molex 43025, two rows, 2 to 12 circuits), with their terminals. A board connector
  with an XH or a 43045 header gets the housing offered. Micro-Fit is seen on its mating face, latch up; the note of each says where
  pin 1 is on the mating face and on the wire side.
- **A connector is shown from both its sides**, the one its wires go in and the one that meets the other half, each the mirror
  image of the other: where pin 1 is, the number of each pin, the colour of its wire, and the latch or key that tells which way up it
  is held. `Both faces` in the panel of a connector has them, and a larger view with the signals. D-Sub, Gecko, JST XH,
  GH, PH, SH (and Qwiic) and ZH, PicoBlade, Pico-Lock, Micro-Lock Plus and Micro-Fit 3.0 have them, read from their makers'
  drawings; where no drawing was read there is only the table of pins. A program asks `connector.faces`.
- **A connector that is in no list is made from its name.** `New…` in Parts, or the button under a search that finds nothing,
  reads pins, rows and pitch from a name as `Mini-Fit 2x4 4.2 mm`. With several rows you pick the picture that is counted as
  on its drawing. It is drawn with each pin in its place, and kept in My library. `style.add` and `style.set` take `rows`,
  `counted`, `pin_1` and `pitch_mm`.
- **A connector's shell on a KiCad board is no pin**, also where it is soldered to a ground: the pads `0` or `SH` of a D-Sub,
  and `MP`, `SH` or `S1` of others. The housing is found, no wire is proposed for the shell, and the harness can be made. A
  saved design that has it as a pin keeps it.
- **A tab on a signal such as `PERST` stays a pin** on an Altium board. It was taken for one on the protective earth, `PE`.
- **Parts begins with the models used last.** Wire-to-board comes first in the catalogue, and RF coaxial is one line at its
  end until it is opened or something in it is searched for.
- **A harness between boards is made in two steps:** the connectors, then the length and the wires. Where one housing is
  known to mate each connector and nothing speaks against it, the dialog opens on the second. Wires by the same net name are
  one line that opens the table; wires by a rule, doubtful ones and pins that could still get a wire stay in sight.
- Explanations in the dialogs and in the tables under the canvas open with a `?` too, and what stays as it is, as the
  connectors of a revised board with no change, is one line with its count.
- An intact package from a newer version is said to be from one, and no longer called changed.
- **From two boards to a harness.** Open two KiCad 9 or 10 boards (`.kicad_pcb`, `.net`) or Altium boards (`.PcbDoc`),
  pick a connector on each, take a recommended housing and check the wires it proposes. [#5], [#14]
- **The dialogs that wire boards ask for the gauge and colours of the wires**, for all at once or one by one, offer only
  gauges the housings have terminals for, and say what will still be missing before you go on. [#19]
- The two dialogs also ask for the wires' insulation diameter, and say which diameters the terminals at both ends
  take. One that no terminal takes is refused with the reason. [#19]
- **Wires between nets whose names differ** are proposed too, by fixed rules: a serial TX with an RX, `+3V3` with
  `VDD_3V3`, two grounds, `I2C1_SDA` with `SDA`. Each says which rule it is from, and one switch takes them all out. What
  fits in more than one way is listed and left to you. [#15]
- **Altium harness wiring diagrams** (`.WirDoc`) open as a design to be completed, after a list of what is in doubt and
  what is left out. They have no lengths. They were not compared with Altium's own wiring list. [#15]
- **When a board is revised**, Update from boards lists each difference with the wires and tests it touches, and takes
  only what you choose. A connector that is not fitted, another part or another pin type is a difference of its own.
  [#6], [#9], [#10], [#14]
- **More boards in one harness**, and a System view of the boards and what joins them. Pick a net to light its wires.
  [#10]
- **The System view shows one thing at a time beside the diagram**: a list, a board or a pin. The diagram keeps at least
  half the window from 1024 pixels up. A design without boards says why its connectors are shown, and offers to add a
  board. All networks open or close at once. [#19]
- **Names and signals on the canvas are no longer cut without a sign.** They end after a whole word with "…", show as
  much as there is room for and more as you zoom in, and give the full text under the pointer. [#19]
- **A click on a problem, a table row or a net goes there.** It is selected, the inspector opens on it, and it comes into
  view large enough to read, also from the System view and with the tables open. In a large harness such a click seemed
  to do nothing before. [#19]
- **The first page says how a harness can start**: from KiCad or Altium boards, empty, or from a file, and which files
  each takes. Files can be dropped anywhere on it. [#20]
- **Problems are grouped by what is missing**, what keeps the harness from being made first, each with a short title in
  plain words. A click or Enter on one goes to the field that is missing, ready to type. Where several wires lack the
  same thing, one value can be given to all of them. [#20]
- **Several wires at once.** Select them with Ctrl or Shift and click, with a frame, in the cut list, or from the context
  menu by connector, segment, cable or net, and give them a gauge, insulation diameter, colour, signal, cable or extra
  length together. One undo takes it back. [#20]
- **Ctrl+F finds** connectors, wires, cables, signals, nets and part numbers in the design, and goes there. Pressed twice,
  it is the browser's own search. [#20]
- **The tables under the canvas are in five tabs**: Problems, Wires (cut list, ends, labels, nets), Parts list (the bill of
  materials), Tests and build, Calculations. The canvas makes room for them, and their height can be dragged. [#20]
- **Narrow windows**, down to a phone's: the name of the design and Export stay in the top bar, what has no room is in the
  File menu or under More, and a panel that was hidden for lack of room comes back when there is room. [#20]
- **By keyboard and with a screen reader.** Tab goes to the canvas, the arrow keys go from thing to thing, Enter opens it in
  the inspector and Esc comes back. Each thing is named with what it joins and what it lacks. Dialogs, menus and tables
  keep the keyboard and give it back to where it was. [#20]
- The wires and pins in the inspector, the table of pins, and the boards, lines and networks of the System view can be used
  by keyboard too. A pin's place on the picture of a connector can be given in numbers. [#21]
- **Pairing two wires says first what a cable would lose**, and does it only when you say so. [#21]
- **What is deleted is no longer selected or lit**, and a drag that is given up leaves the design as it was. A field in the
  connector library is one step to undo, not one for each letter. [#21]
- The help card also names the keys for Select (V) and Harnesses (L). [#19]
- In a window 960 to 1300 pixels wide the name of the design has room again, and Export is not cut off. [#19]
- **Electrical checks.** Say what a pin is (supply, ground, voltage, drive, pair) and the checks find a supply on a
  ground, 5 V on a 3.6 V input, two outputs on one net, a swapped pair, a missing pull-up or logic levels that do not
  meet, also through a board. A finding that only needs a look is confirmed with a name and a reason. [#10], [#11], [#13]
- **WireViz harnesses** open in the editor, and a design can be saved as a WireViz copy, with the maker and part number of
  each wire of a bundle. Both list what they leave out first. [#3], [#4], [#10], [#13]
- **Pin tables from CSV**: File > Import a pin table takes signals, colours, sizes and where wires go into the open
  harness, after showing what each row would do and why a row is not taken. [#15]
- **Cables bought finished**: say which connectors are on one cable, with its part number and the length you order. It is
  one item to buy, nothing of it is cut or crimped, and one that is too short for its run is an error. [#15]
- **Part numbers for wire, cables and coverings.** The bill of materials adds up the length of each, says what a row still
  lacks, and takes a number for all the wires in a row at once. [#15]
- **Before a manufacturing package is made, its dialog says what the design still lacks**: whether it may be made, the
  nets that could not be judged, the rows of the bill of materials that cannot be ordered yet, and the review. A click
  goes to each, with the cursor in the field that is empty. None but the first makes the package a draft.
- The Parts list takes the part number of a housing and of an extra part too.
- **Terminals by insulation diameter.** The connector library says which diameters each crimp terminal of Molex, JST and
  Harwin takes, from the makers' own sheets. Give a wire's outer diameter and the terminal that fits is chosen; where it
  is not given, Problems says once for each terminal that this was not checked. Models already in a design
  stay as they are until you press Take the catalogue's figures, under Manage in Parts. [#16]
- **Coaxial cables.** A wire drawn to an RF connector is a coax from the start, in a cable of its own, and any single wire
  can be made one. Choose one of 28 types, such as RG178, RG316 or 1.13 mm, and its impedance, diameter and least bend
  radius come from a maker's data sheet. The catalogue's Würth RF connectors have their impedance too. It is asked for no gauge and no colour, and the bill of materials lists it by type and
  impedance. [#23]
- **Coax is checked**: a centre conductor joined to its shield is an error. A connector that is not made for the cable,
  impedances that differ, a joint in the middle and a shield that goes nowhere wait for you to correct or confirm them.
  The tests of a harness check the shield from shell to shell, and against the centre conductor. [#23]
- **Twisted wires.** Twist wires together in the inspector or the canvas menu, several pairs in one cable too, and say how
  long one turn is. With that and the insulation diameters the wires are cut longer by what the turns take up. [#23]
- **Replace a connector with another model.** In the inspector and in the menu of a connector: it shows for each pin where
  its wire goes, by the same name or else the same number, which terminal it takes there, and what would be lost. A wire
  whose pin is gone waits for you to give it another or to leave its end open. Ids, labels and lengths stay.
- **Choosing another model in the inspector no longer leaves wires on pins that are not there.** Where a pin has no
  certain place in the new model, it opens the dialog that asks where to.
- **Pairs are checked**: twisted wires that take different ways, a pair whose wires are cut to different lengths, and a
  pair that is not twisted together wait for you to correct or confirm them. [#23]
- **A differential pair of loose wires is two twisted wires now**, and no cable in the bill of materials any more. Two
  cores of one cable can be a pair within it. Cables marked as a pair before stay as they are. [#23]
- **Wiring boards knows both**: between two RF connectors each wire is a coax, and two pins that a board declares as a
  differential pair are twisted together unless you switch that off. [#23]
- An Altium harness wiring diagram keeps its twists, several in one cable too, and an old cable list its coax and what it
  says is twisted. MOVE-IIIa says that its nine RF cables are coaxial. [#23]
- On the canvas, twisted wires wind round each other, and a coax is a centre conductor in its sheath. Hover over one to
  read what it is. Where there is no room for the turns, a small mark says that the wires are twisted. [#23]
- **Soldered wire ends**: File > Soldered wire ends makes connectors with one pin loose ends that are soldered, so they are
  no longer counted as housings to buy. It asks before a confirmation lapses. [#15]
- **Large designs answer at once.** In MOVE-IIIa (99 connectors, 241 wires) an edit in the inspector took 0.4 s, and the
  check after it held the page up as long again. Now neither can be noticed. [#15]
- **The System view uses its width and shows a large system by network**, each of which opens and closes. It has zoom, and its
  links no longer pass behind boxes. [#15]
- **When the checking engine does not start**, the System view and Problems say why and start it again. If a newer editor was
  published in the meantime, they save your work and load that. [#15]
- **Build status**: Tests and build > Build status shows, filters and sets how far each run is, and counts each network; the assembly
  summary counts each project. It changes no check and no review. [#15]
- **Manufacturing package**: one ZIP with the formboard and drawing as PDF, a list of every pin, `BOM.xlsx`, cut list,
  wire ends, labels, tests, the design and checksums. Given an earlier design it also lists what changed. [#13]
- **Review and release**: a release freezes a design with its package, and a later change starts the next revision. [#13]
- **Calculations**: loop resistance, voltage drop, loss, mass and bend radius, from figures you give. What is missing is
  named, not assumed. [#13]
- **Formboard 1:1** on A4 or A3 sheets: every run at its length, with nail and tie marks, coverings and a table of every
  cavity.
- **Wire ends**: the terminal for each end by the wire's gauge and its insulation, how far to strip, and what shares a
  crimp. [#16]
- **Labels** on runs and wire ends, with their text filled in and a CSV to print them from.
- **Loose wire ends**, shield ends, pins named by the housing, and connectors mated without a wire. [#10], [#13]
- 159 cable connectors of Würth Elektronik's RF series, and a catalogue filed by kind. [#1]
- MOVE-IIIa, a CubeSat's whole harness, as an example: File > Load MOVE-IIIa.
- The editor works without a network once it has been opened, the checking engine included. [#4]
- **Harnesses from a list**, under File, reads a table of all cables of a system and the files of its boards, says which lines
  are certain and why each other one waits, and makes the certain ones into cables in one step. The pins and the plugs of a
  line that waits can be settled there, and the list is kept in the design for what is made later.
- **Harnesses are made again when the list or a board changes**, in the same dialog. Give the list again, or open it after Update from boards: it
  shows what will be made or changed, what needs you, and how many cables are unchanged. What only the list or a board changed is ticked.
  What you changed stays, and what both changed is asked. A wire keeps its id, label and colour, also on another pin or at another
  connector. A cable whose line is gone stays until you take it out. All you take is one step, which one undo takes back.

### New in the drawing and the tables

- **The drawing comes on sheets of A3 or A4**, with a border, title block, sheet numbers and a revision table, one set for
  each network. A table that is too long goes on to the next sheet. Export > Drawing sheets saves each as an SVG file and all
  as one PDF; on the command line it is `kabelschau draw --sheets FOLDER --paper A4`. Without `--sheets`, `-o` writes them
  into one SVG, one below the other. [#15]
- **What is missing for a quote** is listed on the last sheet: lengths, gauges, part numbers, quantities, tolerance and
  workmanship. [#15]
- **Coax and twisted wires** are named on the drawing, the formboard and in the tables, with type and impedance, and with
  the length of a turn or that it is not given. The notes list what is twisted by hand. A package has `Twists.csv` where
  there are twisted wires, `Cables.csv` has the columns `kind` and `impedance_ohm`, and the cut list ends with `twist`.
  [#23]
- Find numbers with balloons, numbered notes, a row of cavities under each pin table, and the length tolerance and
  workmanship you state.
- Wire sizes in mm² as well as AWG, never converted from one to the other. [#3], [#4]
- The command line saves a design as the editor does, one line for each item, so a diff reads the same. [#7]

### Corrected

- Two tabs no longer overwrite each other's harnesses, a harness that could not be saved is reported with a download,
  text being typed is not lost, and what a malformed file has is kept and listed. [#12]
- A late reply of the engine changes only the harness it was asked for. [#8]
- A harness that a newer editor kept in the browser, or put in a package, in a format this one does not know was opened
  without a word and saved with a lower format number. It is left as it is now, and named.
- Two connectors of a sheet used twice in KiCad are told apart. [#9]
- A wire routed `via` a segment was measured over it twice. Wire bought equals wire cut. A cable that a wire names but
  that does not exist is an error. Seals are counted where no terminal is given. [#11]
- Cables that differ only in gauge are separate lines of the bill of materials. [#10]
- Extra items of a design split into its networks are counted once, not once in each project. An item can name its
  `network`; one that names none goes into the first project, which says what it is for.
- Two supplies of the same voltage on one net are no longer called verified until it is said which supply each is, as two
  that are not the same one may fight each other. [#21]
- `CAN_H` joined to `CAN_P`, or a line to one with the name of its bus written after it (`SDA` and `SDA_I2C1`), is no
  longer asked about. [#15]
- Rewiring two connectors keeps each wire's cable, core, terminals, route and labels where only the far ends move. [#10]
- Every bend on the canvas has a least radius, a folded run is as long on the formboard as its segment says, and sheets
  past column Z have names of their own. [#10]
- Of two versions of the editor published within minutes, the browser could keep a mix that stayed blank without a
  network.
- A design that keeps a list of connections is opened and saved with that list as it is, and no longer taken for a WireViz
  file.
- A connector on the canvas is only the connector: the white or black box round its picture is gone, in the light and the
  dark look, and its lines stay clear when it is drawn small.
- **A part number, terminal or number of pins changed by hand on a model of the catalogue stays when the design is
  opened again.** It went back to the catalogue's, and nothing said so. Only the picture is brought up to date now.
- When the browser has no room left, changing between light and dark no longer empties the page. A connector model that
  could not be kept in your library is said not to be, and Reload the page says why it does not reload.
- A release that the checking engine stops in the middle of ends with a word, and no longer holds the page without end.

### For programs and AI

- **What the editor does can be called by name**, as `window.kabelschau.execute('board.harness', {…})` in its page: reading
  boards and files, every edit the canvas, the inspector and the library make, the problems found, moving the view, and
  every file it exports. An answer says what was made, what else went with it, and why something was refused.
  `docs/commands.md` lists the commands with their arguments. Each change is one step that a person sees and can undo.
  Nothing outside the page can reach it. [#19]
- **Everything the editor does to a design is a command now**, also placing a part, a drag, the places in the System view, pin
  tables and the examples. Tests compare the menus, keys and bars with the list. [#21]
- **More is said in the answers**: `project.undo` and `project.redo` say what is different now, so that it can be seen whose
  step it was. `issues.list` says how many nets the electrical rules can say nothing of. A file that is refused lists what
  stands in its way, and `executeAll` names the call that was refused, as `calls[1]`, counted from 0. A colour code
  that is not known, or an insulation diameter the terminals do not take, is noted when it is given. [#21]
- **The same said of many wires in one step**, with `wires.set`: gauge, insulation diameter, colour and more, for wires
  by their ids, for all of a cable, connector, pin, run or signal, or for all that have none yet. [#19]
- **A list of connections**: `connections.read` says what each line of it is and why it waits, `connections.take` keeps
  it, settles a line that waits (`settle`), and makes the cables of those that are certain (`make`). `connections.compare`
  says what the list or a board changed for the cables that are made, and `connections.take` takes what is chosen of it (`choose`).
- **A program cannot sign.** Confirming a finding, recording a review and making a release are refused with
  `needs-person`, and so is opening a file that brings such a statement with it, unless it is left out. [#19]

### For Python programs

- `Design.report()` also carries the wire ends, labels, system, electrical verdicts, calculations and whether the design
  may be made, and how far each run is built. A wire without a gauge has `awg: None` in it, no longer an empty text.
  `kabelschau.wireviz`, `kabelschau.kicad`, `kabelschau.altium_wiring`, `kabelschau.pintable`, `kabelschau.soldered`,
  `kabelschau.changes` and `kabelschau.revision` take and return plain data.
- `report.schema.json` in the package describes the report, and a test holds the two together. `kabelschau.bridge` has all
  that the editor asks of the engine, as data in and data out. [#19]
- Each problem in the report says whether it keeps the design from being made (`blocks`) and, where something is missing,
  what has to be given (`needs`) and which problems come of the same lack (`cause`). Codes, messages and confirmations
  stay as they were. [#19]
- No command was added. `kabelschau check` and `kabelschau summary` also count the build status, where a design has one.

## 0.2.0 (2026-12-18)

- Bill of materials, continuity test table and title block, in the editor, on the drawing and on the command line.
- Every harness in one ZIP, and an assembly compared with the design it was split from.
- A run that passes through a housing is marked over its whole width.
- Older conversions whose cables take another cable's run are listed for review.

## 0.1.1 (2026-12-18)

- True length: the layout redrawn so that every run is as long on screen as its segment says.
- A harness split into its networks, each a project of its own, and their cut lists added up again.
- The version in the toolbar, and a link that reports an issue with it.

[#1]: https://github.com/Oxidane-z/kabelschau/pull/1
[#2]: https://github.com/Oxidane-z/kabelschau/pull/2
[#3]: https://github.com/Oxidane-z/kabelschau/pull/3
[#4]: https://github.com/Oxidane-z/kabelschau/pull/4
[#5]: https://github.com/Oxidane-z/kabelschau/pull/5
[#6]: https://github.com/Oxidane-z/kabelschau/pull/6
[#7]: https://github.com/Oxidane-z/kabelschau/pull/7
[#8]: https://github.com/Oxidane-z/kabelschau/pull/8
[#9]: https://github.com/Oxidane-z/kabelschau/pull/9
[#10]: https://github.com/Oxidane-z/kabelschau/pull/10
[#11]: https://github.com/Oxidane-z/kabelschau/pull/11
[#12]: https://github.com/Oxidane-z/kabelschau/pull/12
[#13]: https://github.com/Oxidane-z/kabelschau/pull/13
[#14]: https://github.com/Oxidane-z/kabelschau/pull/14
[#15]: https://github.com/Oxidane-z/kabelschau/pull/15
[#16]: https://github.com/Oxidane-z/kabelschau/pull/16
[#19]: https://github.com/Oxidane-z/kabelschau/pull/19
[#20]: https://github.com/Oxidane-z/kabelschau/pull/20
[#21]: https://github.com/Oxidane-z/kabelschau/pull/21
[#23]: https://github.com/Oxidane-z/kabelschau/pull/23

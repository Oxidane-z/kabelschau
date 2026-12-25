# Kabelschau

Kabelschau is a wire harness editor that runs in the browser. You place connectors and branch
points, give each run its length and wire pin to pin; it works out every wire's route and cut
length and gives you what a harness is built from: a drawing, a full-size formboard, a bill of
materials, a cut list, what to do to every wire end, and a continuity test table.

It is for small harnesses of signal connectors (JST, Molex Pico-Lock, PicoBlade and Micro-Fit, Harwin Gecko,
Dupont, D-Sub), built in-house or by a small shop. A design is one YAML file that reads well in a diff.
There is no server and no account: a design never leaves your machine.

**[Open the editor](https://oxidane-z.github.io/kabelschau/)** and choose **Load the demo**.

![The editor with the demo harness: parts on the left, the canvas, and the table of wires](https://raw.githubusercontent.com/Oxidane-z/kabelschau/main/docs/img/editor.png)

## What you get

| | |
|---|---|
| **Checks as you draw** | A pin that does not exist, a wire with no way through, a gauge or an insulation no terminal of the connector takes, two wires too thick for one terminal, a wire with no gauge or colour, a misspelt field. Each says where it is. |
| **Coax and twisted wires** | A wire between RF connectors is a coax, with the impedance, diameter and least bend radius of its type from a maker's data sheet, held against the connectors on it. Wires can be twisted together, several pairs in one cable, and are cut longer by what the turns take up. A differential pair that is not twisted is asked about. |
| **Electrical checks** | A supply on a ground, 5 V on a 3.6 V input, two outputs on one net, a swapped pair, from the boards' nets and from what you say a pin is. |
| **Cut list** | Every wire with its route and length, plus the allowance you set. In the editor it is typed in as a spreadsheet is, and rows are pasted from and to one. |
| **Wire ends** | Which terminal to crimp on each end, chosen by the wire's gauge and its insulation from those the connector model lists, and how far to strip. Where two fit, or one named by hand does not, you are asked. |
| **Bill of materials** | Housings, terminals and cavity plugs; wire, cables and coverings by part number, or by gauge, colour and type without one; cables bought finished; splices, labels and your own extra parts. A row that cannot be ordered yet says what it lacks. Rows are numbered; the drawing's balloons refer to them. |
| **Test table** | The continuity checks to make on the finished harness, and the pins that must stay open. |
| **Drawing** | The layout drawn square with every run dimensioned, a pin table and a row of cavities per connector, the tables above, numbered notes and what is missing for a quote, on A3 or A4 sheets with a title block, a set for each network. SVG and PDF. |
| **Formboard 1:1** | The layout at full size on A4 or A3 sheets, to lay the wires on. |
| **Calculations** | Loop resistance, voltage drop, loss, mass and bend radius, from figures you give. What is missing is named, not assumed. |
| **From your boards** | A harness planned between two KiCad or Altium boards, and compared again when a board is revised. An Altium harness wiring diagram opens as a design to be completed. |
| **Build status** | How far each run is, from not started to installed, counted for each network. |

![The first sheet of a drawing: the layout with dimensions and find numbers, the pin tables and the title block](https://raw.githubusercontent.com/Oxidane-z/kabelschau/main/docs/img/drawing.png)

![One sheet of the formboard: dimensions, nail and tie marks, a covering from start to stop](https://raw.githubusercontent.com/Oxidane-z/kabelschau/main/docs/img/formboard.png)

## Start

1. [Open the editor](https://oxidane-z.github.io/kabelschau/). **Load the demo** shows a finished
   harness; **File > New harness** starts an empty one.
2. Press `/` and search Parts by family, model or part number. Drag two connectors onto the canvas.
   What you used last comes first. The catalogue is filed by kind (wire-to-board, D-Sub, cable assemblies,
   RF coaxial), then by family; RF coaxial, one line at the end that opens, holds Würth Elektronik's cable
   connectors from MMCX and U.FL-size UMRF to N-type. **New…** makes one that is in no list from its name,
   as `Mini-Fit 2x4 4.2 mm`. **Both faces** in the inspector shows a connector from the side the wires go
   in and from the side that mates: D-Sub, Gecko and the wire-to-board housings of JST and Molex, read from their makers' drawings.
3. Drag from a pin of one to a pin of the other. That makes the wire and, if there is none yet, the
   segment between the two connectors.
4. Click the segment's label and type its length in millimetres; `Tab` goes on to the next segment without one.
   Select the wire, or several with `Ctrl` and click, say which wire it is (`28`, `0.5 mm²`, or `UL1061 28`, which brings
   the insulation diameter) and pick a colour.
5. Look at **Problems** at the bottom: a click on one goes to what is missing. When it is empty, take
   what you need from **Export**:
   **Manufacturing package** is everything at once.

Add a **branch node** from Parts where the harness forks, and a splice on it where wires join.
Let a wire go over open canvas to leave its end loose, and say in the inspector how it is finished.
**File > Save as YAML** writes the file; open it again with **File > Open**. The browser also keeps
your work between visits. **File > Open** also imports a WireViz harness, and **File > More >
Save a WireViz copy…** writes one; both list what they leave out first ([docs/compatibility.md](https://github.com/Oxidane-z/kabelschau/blob/main/docs/compatibility.md)).

Two tabs share what the browser keeps: each takes in what the other changed, and a harness changed in
both is kept twice, the second as "… (conflicting copy)". A harness that could not be saved, or that
can no longer be read, is reported until that is put right, and can be downloaded.

**File > Open** also reads KiCad 9 and 10 boards (`.kicad_pcb`) and netlists (`.net`), and Altium
boards (`.PcbDoc`, [what is read](https://github.com/Oxidane-z/kabelschau/blob/main/docs/compatibility.md#altium)). Choose two, of either, or one twice,
and **Plan a harness between boards…**: pick the connector on each, take a recommended
housing from the library (each says why it mates), check the wires it proposes, and give the length you
measured and, if you know them, the gauge and colours of the wires. Between two RF connectors each wire is a coax, and
two pins that a board declares as a differential pair can be wired twisted. The harness opens as a new design that keeps what each board said about its connector.
When a board is revised, open it the same way and choose **Update from boards…**: it lists each
difference with the wires and continuity tests it touches, and takes only what you choose, as one step
you can undo.

Wires are proposed between nets of one name, and by fixed rules between nets whose names differ: a serial
line that transmits with one that receives, `+3V3` with `VDD_3V3`, two grounds, `I2C1_SDA` with `SDA`. Each of
those says why, and one switch takes them all out. Where more than one net fits, none is chosen.

An Altium harness wiring diagram (`.WirDoc`) opens too, after a list of what it holds, what is in doubt and
what is left out. It has no lengths, so the design is there
[to be completed](https://github.com/Oxidane-z/kabelschau/blob/main/docs/compatibility.md#a-harness-wiring-diagram). A wire end the file does not place
clearly stays open until you join it.

The checking engine is Python run in the browser (Pyodide, about 11 MB, served with the editor: it
fetches nothing from any other site). The first load takes a moment; drawing, opening and saving work
before it is up, and the checks, the tables and the exports need it. Once opened, the editor and its
engine also work offline. Pyodide is MPL-2.0, PyYAML MIT.

## What it does not do

Read this before you send anything to a manufacturer.

- **It is early.** The format ([docs/format-v2.md](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md)) is a draft and may change, though
  each version so far opens the files of those before it. The project is young and has one maintainer.
  [CHANGELOG.md](https://github.com/Oxidane-z/kabelschau/blob/main/CHANGELOG.md) says what changed.
- **Part numbers of wire, cables and coverings are yours to give.** None are built in. Until you give one the
  BOM says "AWG 28 RD", with the type of the wire if you named one, and that a part number is missing. How a splice is made
  is not described: add what your shop uses for it as extra `parts`.
- **What is read from Altium has not been compared with Altium's own lists**: no board with a netlist it
  exported, no wiring diagram with its wiring list
  ([what was checked](https://github.com/Oxidane-z/kabelschau/blob/main/docs/compatibility.md#altium)). Compare the pins with your schematic before you build.
- **Shield termination is described only as where each end goes.** A shield end is terminated on a
  pin or a splice, or insulated, or not given ([format 4](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md#the-ends-of-a-cables-shield));
  how it is made (pigtail, ferrule, braid folded back) is not described.
- **No true connector views.** Housings on the formboard are outlines of nominal size, and the
  drawing's row of cavities says which wire goes where, not what the housing looks like. Find pin 1
  by the marking on the housing itself.
- **No workmanship class is assumed.** State yours in `meta.workmanship`, and your tolerance in
  `meta.length_tolerance`; otherwise the drawings print +3 mm or +2 %, whichever is more, and -0.
- **The formboard has not been checked on paper** by the maintainers. Print at 100 % and measure
  the 100 mm scale and the two diagonals it gives before you build on it.
- Terminal data comes from makers' pages and distributors;
  [what was not verified](https://github.com/Oxidane-z/kabelschau/blob/main/tools/connectors/research/terminals.md) is listed.

A design that may not be made yet (an error, a wire that joins a ground and a supply, or a net
mismatch, a missing length or a missing gauge nobody has confirmed) gives no cut list or other manufacturing table; its drawing and
formboard are drafts, to look at, stamped NOT FOR MANUFACTURE (on the command line, `draw --draft`).
See [Ready to be made](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md#ready-to-be-made).

**File > Review and release…** keeps a record of what was sent: a person reviews the design as it is,
and the release freezes it with its package and checksums. A later change starts a new revision,
which lists the wires and tests it changed. The review is a name and a reason typed in, not a
signature. See [Reviewed, released, and the next revision](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md#reviewed-released-and-the-next-revision).

## Working in the editor

**Keys.** `Ctrl+F` find something in the design · `/` search Parts · `R` rotate the selected connector · `F` fit the drawing · `Shift+F`
fit the group of the selected wire or connector · `I` inspector · `T` all pin tables · `L` the list
of harnesses · `Esc` leave a mode · `?` all keys. Without a mouse: `Tab` to the canvas, then the arrow
keys go from thing to thing, `Enter` opens one in the inspector and `Esc` comes back.

**Parts.** A set of common connectors is built in, drawn from the makers' CAD models with their
part numbers and terminals (see [tools/connectors](https://github.com/Oxidane-z/kabelschau/blob/main/tools/connectors/README.md)). You can add your
own models, with a photo or render on which each pin is marked, keep them in a library that every
design in the browser shares, and export the library to a file.

**Wiring.** Drag pin to pin, or wire two connectors 1 to 1 or 1 to N in one step. Rewiring two
connectors that are wired already shows what changes before it is made. Where only the pins at the
far end change, each wire keeps its id, size, cable, core, route, terminals and labels; anything
more (wires added or taken away, a cable of pairs made again) is listed wire by wire, and a shield
joint another cable also uses is never taken away. Moving or rotating a connector changes the
picture only: lengths are the ones you enter on the segments.

**Folds.** A run can be folded over as a flat cable is. Drag a fold by its diamond, hold `Alt` to
override the clearance to housings, double-click the diamond to place it again.

**True length.** The button beside the zoom controls redraws the layout so that every run is as
long on screen as its segment says, at one scale. Runs marked **NTS** cannot be shown to length, or
have none. `Esc` returns to your own layout. Nothing in the file changes.

**Pin tables.** File > More > Import a pin table reads a CSV with a row for each pin: the pin, and any of its
signal, colour, size and where the wire goes. The columns are recognised by English or German headings,
and you can correct them. It shows what each row would do, lists every row it does not take with the
reason, and is one step you can undo ([what a table may hold](https://github.com/Oxidane-z/kabelschau/blob/main/docs/compatibility.md#pin-tables-csv)).

**Cables bought finished.** For a cable that comes with its connectors on, select one of them, pick its
other end under **Finished cable** in the inspector, and give its part number and length. It
is one item in the bill of materials, and nothing of it is cut or crimped. A cable too short for its run
is an error; one with length left over is for you to confirm.

**Soldered wire ends.** A wire soldered to a cell, an antenna or a pad has no connector to buy: draw it as a
loose end that is soldered. In a design that has a connector with one pin there instead, File >
More > Soldered wire ends lists these connectors and makes the ones you tick loose ends.

**Build status.** **Tests and build > Build status** at the bottom shows how far each run is (not started, arrived, to
crimp, crimped on one side, crimped, installed), filters by it, sets it for all you tick, and counts
each network. It records what has been done, so it changes no check, and
[a review stays valid](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md#how-far-building-is).

**Labels.** A printed label goes on a segment or on a wire end: add one from the inspector or the
right-click menu, drag a segment's label along its run, or put one on every wire end in one step
from the design overview. Export > Single files > Labels to print (CSV) lists them with their text filled in.

**Formboard.** Export > Formboard asks for the paper and gives a ZIP with one SVG per sheet and the whole board as one
file. Every run is as long as its segment says, bent no tighter than its bundle allows, with a
dimension, pairs of nail marks, tie marks on bare runs and its covering from start to stop. Each
connector has its wires fanned out and a table of what goes in every cavity. Lengths run from the
centre of a branch point to the datum line of a housing, the face its wires enter by. Sheets
overlap by 10 mm and carry marks to join them by, and the names of the sheets beside them. Columns
are named A to Z, then AA, AB and on, so no two files in the ZIP have one name.

**Manufacturing package.** Export > Manufacturing package saves one ZIP with everything a harness is
made from: the formboard as a PDF at full size on A4 or A3, the drawing, a list of every pin, the bill
of materials as an Excel file, the cut list, wire ends, labels and tests, the design, and a manifest
with a checksum of each. Give it an earlier design, or an earlier package, and it also lists what
changed and which tests to make again. While the design is not ready it is a draft, and every page and
table says so. Open or drop a package in the editor to check that it is complete and unchanged.

### Several networks as separate projects

Open a v1 cable list or a newly converted whole design. In **Harnesses** (L), click **Split into
7 networks** for MOVE-IIIa. The original remains a snapshot. Each network has its own canvas,
undo history and YAML file. In any child, open **Assembly summary** to recalculate totals from
the current projects, switch networks or download **Combined CSV**. While the original is still
in the list, the summary also shows every wire that differs from it. Conversion, splitting and
summaries use the Python engine. Previously converted files without network labels need the
original cable list for splitting.

To keep an editable directory on disk, run these commands from the repository root.

```
kabelschau convert examples/move-iiia/cables.yaml --name MOVE-IIIa -o whole.yaml --split-dir networks
kabelschau summary networks --against whole.yaml
```

`--against` lists the wires the network projects have added, removed or changed since the split, and
for a changed one each field with what it was and is, such as `mm2 0.25 -> 0.5` or
`to_terminal 503765-0098 -> 503765-0099`. `-o combined.csv` also writes the combined cut list, once every
network may be made: this cable list gives no gauges or colours, so first give them, or confirm what is missing.
**File > Save all harnesses (ZIP)** downloads every design in the editor at once, with the
projects of an assembly in one folder that `kabelschau summary` reads once unpacked.

Use an empty output directory. You can open all seven network files together in the editor.
Save edited networks back to their respective files before running the CLI summary again.
See [network membership and totals](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md#network-projects).

## The file

A design is YAML: connectors, a topology of nodes and segments, splices, and wires from pin to pin.

```yaml
kabelschau: 2
name: Sensor lead
connectors:
  - { id: J1, label: Controller, pincount: 2 }
  - { id: J2, label: Sensor, pincount: 2 }
topology:
  segments:
    - { id: S1, between: [J1, J2], length_mm: 150, covering: braid }
wires:
  - { id: W1, from: J1.1, to: J2.1, signal: 5V,  color: RD, awg: 28 }
  - { id: W2, from: J1.2, to: J2.2, signal: GND, color: BK, awg: 28 }
```

[docs/format-v2.md](https://github.com/Oxidane-z/kabelschau/blob/main/docs/format-v2.md) describes every field and every check.

## The engine, for scripts and for AI tools

The checks and tables come from a Python package, the same code the editor runs in the browser.
Everything it derives is plain data:

```python
from kabelschau.design import Design

d = Design.load("examples/picolock-demo/harness.yaml")
report = d.report()          # issues, routes, cut_list, bom, ends, labels, test_table, ... as JSON
for issue in report["issues"]:
    print(issue["level"], issue["code"], issue["where"], issue["message"])
```

It needs Python 3.9 or newer, and is not on PyPI yet, so install it from a copy of this repository:

```
git clone https://github.com/Oxidane-z/kabelschau
cd kabelschau
pip install -e .
```

The same is then on the command line. Without `-o file.csv` a table is printed:

```
kabelschau check     examples/picolock-demo/harness.yaml
kabelschau cutlist   examples/picolock-demo/harness.yaml
kabelschau bom       examples/picolock-demo/harness.yaml
kabelschau testtable examples/picolock-demo/harness.yaml
kabelschau ends      examples/picolock-demo/harness.yaml
kabelschau draw      examples/picolock-demo/harness.yaml -o harness.svg
```

The editor is where new work goes; the formboard, the label list and the manufacturing package are
exports of the editor only.

## Run the editor yourself

It needs Node 22.12 or newer. From a copy of this repository:

```
cd web
npm install
npm run dev
```

Then open http://localhost:5174. The first start fetches one file of the engine (PyYAML, 0.5 MB) from
Pyodide's release and checks it. It is a static site: `npm run build` puts it in `web/dist`.

## Cable diagrams (the first tool)

Kabelschau began as a renderer of point-to-point cables, and still is one: from a list of cables it
draws each connector as a schematic socket with its mating plug and each cable as a bundle of
parallel wires, one SVG per wiring network.

```
pip install -e .            # PyYAML only
pip install -e ".[photos]"  # + Pillow, for correctly proportioned reference photos

kabelschau list   examples/move-iiia/cables.yaml
kabelschau render examples/move-iiia/cables.yaml -o out/
kabelschau render examples/move-iiia/cables.yaml -o out/ --network SUS --accent "#B03060"
```

`render` writes one SVG per network (cables that share no endpoint are separate networks); `--all`
puts every cable in one diagram. Wires of a cable stay parallel through every bend, a connector
carrying several cables is drawn once with each cable fanning out, crossings stay inside the
cable's labelled box, and twisted pairs, coax, folded cables, stripes and reference photos are
drawn.

```python
import kabelschau

harness = kabelschau.load("cables.yaml")
for name, svg in harness.render().items():
    open(kabelschau.slug(name) + ".svg", "w", encoding="utf-8").write(svg)

svg = kabelschau.from_dict({"cables": [...]}).render_all()   # or from data in memory
```

A cable list can be turned into a branching design: see the network projects above.

### Its input format

```yaml
cables:
  - id: K1                          # shown on the cable box
    from: { system: EPS, connector: Picolock 4c, cref: c-eps-j1 }
    to:   { system: OBC, connector: Picolock 4c }
    length_mm: 120                  # optional; scales the drawn run
    awg: 28                         # optional; sets wire stroke width
    wires:
      - { from_pin: 1, to_pin: 1, color: RD, label: 5V }
      - { from_pin: 2, to_pin: 2, color: BK, label: GND }

connectors:                         # optional: name and style the connectors referenced by `cref`
  - { id: c-eps-j1, designator: EPS J1, style_ref: cs-pico4 }

styles:                             # optional: reusable connector models (or keep them in a
  - id: cs-pico4                    # separate connectors.yaml next to this file)
    model: Picolock 4c 1mm pitch
    pincount: 4
    housing_photo: photos/pico4-housing.png   # relative to the harness file
    socket_photo: photos/pico4-socket.png
```

**Cable fields**

| Field | Meaning |
|---|---|
| `id` | Cable name. |
| `from`, `to` | The two ends: `system` (the name shown, and what groups cables into networks), `connector` (model text, used if no style is referenced), `cref` (connector id). |
| `wires` | One entry per conductor: `from_pin`, `to_pin`, `color`, `label`, `gauge`. Missing pins are numbered automatically. No `wires` means one conductor. |
| `signal` | Label for the conductors when they have no `label` of their own. |
| `length_mm` | Scales the drawn cable run. |
| `awg` / `gauge` | Wire thickness. |
| `twisted` | `true` twists the conductors pairwise in pin order; a list of pin pairs (`[[1, 2], [3, 4]]`) twists just those. |
| `coax` | Force coax rendering on or off. Auto-detected from RF connector families (SMA, MMCX, U.FL, …) or a `type` containing `coax`. |
| `fold` | `true` draws the cable folded back on itself; on a hub, `up` / `down` picks the side. |

Other keys are ignored, so a harness file can carry its own bookkeeping (status, part numbers, notes).

**Connector identity.** Every cable end is its own connector unless ends share a `cref`. Two cables
that plug into the same physical connector must name the same `cref`; nothing is merged by name.

**Colours.** Two-letter DIN/IEC codes (`RD`, `BK`, `BU`, `GN`, …), four letters for a striped wire
(`WHBN`), or hex (`#rrggbb`, `#rrggbb:#rrggbb` for striped). Wires without a colour get one from a
palette, consistent per signal name.

### Theme

`render(theme={...})`, or `--accent`, `--accent-light`, `--accent-mid`, `--font` on the command line.
Keys: `accent`, `accent_light`, `accent_mid`, `ink`, `grey`, `font`, `palette`, `coax_sheath`.

The default font is Montserrat. The SVG only names the font, so it must be installed wherever the
SVG is displayed or converted; otherwise the viewer substitutes one and labels may not fit their boxes.

## Examples

- `examples/picolock-demo/harness.yaml`: the demo the editor loads. Seven connectors, two branch
  points, three splices, labels.
- `examples/branch-demo/harness.yaml`: a smaller branching design.
- `examples/move-iiia/` is the harness of MOVE-IIIa, a student CubeSat: 54 cables in 7 networks, the
  largest a hub with 31 cables. It is also the test fixture: `tests/snapshots/` holds its expected
  output.

`examples/move-iiia/harness.yaml` is the same harness as one complete branching design, built from
the cable list by `python tools/examples/move_iiia.py`: connector ids a shop can read (`CDH-4.17`),
every housing with its part number and crimp terminal, the pin maps the cable list gives in its
comments, a gauge and a colour on every crimped wire, a label on every cable, and the RF and Samtec
cables described as cables. Open it in the editor with **File > More > Load MOVE-IIIa**. Colours follow
one rule: black is the return, red the supply, I2C is SDA blue and SCL yellow, and every other wire
takes brown, orange, yellow, green, blue, violet, grey, white in pin order, so no two wires of a
cable share a colour. What the builder assumes rather than reads is listed at the top of the file.
Three runs have no length, four coaxes soldered to an antenna do not say where their shield goes, and two RS-485
pairs do not say that they are twisted, as in the cable list, so it is not ready to be made until those are given
or confirmed. The wires soldered to the antennas and the battery are still
written as connectors with one pin, and the Samtec cables do not say which length is ordered.

## Development

```
pip install -e ".[dev]"
pytest

cd web
npm install
npm test          # the editor's own tests
npm run build     # type check and build the static site into web/dist
npm run e2e       # browser checks of the built editor (Playwright)
```

`npm run e2e` needs a browser once: `npx playwright install chromium`, or set `PW_CHANNEL=chrome`
to use an installed Chrome. Each test runs in a browser context of its own.

See the [development plan](https://github.com/Oxidane-z/kabelschau/blob/main/docs/development-plan.md) for what is open and in which order,
and [publishing](https://github.com/Oxidane-z/kabelschau/blob/main/docs/publishing.md) for how the editor gets onto its site, and an earlier build back.
CI tests Python 3.9 and 3.13, compares the WireViz and KiCad readers with those programs, and tests and
builds the editor. When it has passed on `main`, the Pages workflow publishes the editor, if the
repository has Pages enabled with GitHub Actions as its source; it can also be started by hand, and then
publishes the newest commit that passed.

The snapshot tests compare the example's output byte-for-byte. After an intended rendering change,
refresh them with `KABELSCHAU_UPDATE_SNAPSHOTS=1 pytest` and review the SVG diff.

Questions and problems: [open an issue](https://github.com/Oxidane-z/kabelschau/issues/new).

## License

MIT — see [LICENSE](https://github.com/Oxidane-z/kabelschau/blob/main/LICENSE).

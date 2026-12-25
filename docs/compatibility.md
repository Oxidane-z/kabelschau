# Files from other tools

Kabelschau decides what a file is from its content, not its name (`kabelschau.file_format.detect`
and its twin in the editor; a file that is not text is an Altium document, if it is one, and the
engine says which: `detect_bytes`). It opens its own designs (format 2) and cable lists (format 1,
converted on opening). It imports WireViz harnesses, and writes a copy of a design as one. It
reads the connectors of KiCad boards and netlists and of Altium boards, to plan a harness between two
boards and to update a harness when a board is revised, imports an Altium harness wiring diagram, and
recognises a KiCad or an Altium schematic, saying what to open instead. Why designs stay YAML rather than a native S-expression format:
[format-evaluation.md](format-evaluation.md).

| WireViz | |
| --- | --- |
| **Readable** | Connectors, cables and bundles, wires with their cores, colours, gauges and labels, pin labels, shields joined at both ends or at one (format 4), fan-out, lengths, BOM items, title, part number and notes |
| **Editable** | Everything read becomes an ordinary design: edit it like any other |
| **Writable** | All of the above, from any design (File > More > Save a WireViz copy). What a WireViz file cannot say is listed first; see below |
| **Kept only in Kabelschau** | Branch points and shared runs, splices (written as one-pin connectors), terminals, seals and mating parts, coverings, printed labels, allowance, a wire's extra length, positions and pictures |
| **Refused on reading** | Loops, split wires, a mating arrow at the start or end of a connection, a pin name with a dot or a space, cables back to their own connector, cables with more than two ends |

| KiCad | |
| --- | --- |
| **Readable** | From a board (`.kicad_pcb`) or a netlist (`.net`, KiCad's S-expression format) of KiCad 9 or 10: each part's reference, value, footprint, part number and maker, and each pin's net, function and type; pins marked not connected; mounting pads and holes |
| **Editable** | Nothing in the board: a harness made between two boards is an ordinary design, and keeps what each board said about its connector as read. More boards can be added to it (Add to this harness). A revised board is compared with that record, and only the differences chosen are taken (Update from boards) |
| **Writable** | Nothing: KiCad files are only read |
| **Kept only in Kabelschau** | The boards a harness plugs into (`devices`), which harness connector mates which board connector and pin to pin (`bindings`): format 3, see [format-v2.md](format-v2.md#format-3-the-boards-a-harness-plugs-into) |
| **Refused on reading** | A schematic (`.kicad_sch`: export its netlist, or open the board), KiCad's XML netlist and other netlist formats, anything that is not a complete S-expression |

| Altium | |
| --- | --- |
| **Readable** | From a board (`.PcbDoc`): each part's reference as written on the board, comment, footprint, part number and maker, its place in the schematic, and each pin's net; tabs, shells and holes, apart from the pins. From a harness wiring diagram (`.WirDoc`): connectors, pins, wires, cables, splices, and where they are drawn ([below](#a-harness-wiring-diagram)) |
| **Editable** | As for KiCad: a harness made from it is an ordinary design, and a revised board is compared with the record. A wiring diagram becomes an ordinary design |
| **Writable** | Nothing: Altium files are only read |
| **Not in the file** | Whether a part is fitted (variants are kept in the project), what a pin does, and whether a pin is meant to be unconnected |
| **Refused on reading** | A schematic (`.SchDoc`: open the board), libraries, a board saved as text, and a board that is cut short or damaged |

## WireViz

The editor opens a WireViz file (`.yml` or `.yaml`) with **File > Open**. Before anything opens, a list
shows what the file holds (connectors, cables, wires) and everything that is left out or changes
on the way. **Open** makes a new design of it; the WireViz file is only read. There is no command
for it. From Python:

```python
from kabelschau.wireviz import import_wireviz

result = import_wireviz(text, name="harness")
result["document"]   # a format 2 design (4 when it says what format 2 cannot), or None when refused
result["issues"]     # [{level, code, where, message, refs}], the shape of Design.report()["issues"]
result["sourceMap"]  # where each connector, cable, wire, shield end and mate came from in the WireViz file
result["summary"]    # {connectors, cables, wires}
```

An issue of level `error` refuses the whole file: no design is made from a harness that is only
partly understood. A `warning` says what was left out or changed form. None of these warnings
changes which pins a wire joins.

### Which WireViz

The syntax of WireViz 0.4.1. The file is parsed with PyYAML, as WireViz parses it. The editor runs
the same Python code in the browser, and loads PyYAML (served with the editor) the first time a
WireViz file is opened or written.
This matters because PyYAML follows YAML 1.1: `ON`, `NO`, `YES` and `OFF` are true and false, and
`001` is the number 1. A pin labelled `ON` is shown as `True` here, as it is in WireViz, with a
warning (`yaml-1.1`).

The importer was written for Kabelschau from WireViz's documentation and its behaviour, and
contains no WireViz code. WireViz is GPL-3.0 and Kabelschau is MIT. For the same reason, WireViz's
example files are not kept in this repository. `tests/test_wireviz_reference.py` compares the import
with WireViz itself, on WireViz's 16 examples and 8 tutorial files, and has WireViz read every
copy Kabelschau writes. It runs only where both are installed (CI does):

```
pip install wireviz==0.4.1
git clone --branch v0.4.1 --depth 1 https://github.com/wireviz/WireViz <dir>
WIREVIZ_SRC=<dir> pytest tests/test_wireviz_reference.py
```

All 24 files import with exactly the connections WireViz reads: every wire with its cable,
core, and the connector and pin at each end (by the pin's name where the connector names its pins),
every wire and shield connected at one end with that end, and every mate with its pins and direction.

Both ways, the reference test compares the records WireViz reads from a file with those it reads
from the copy Kabelschau writes of it: each connection (cable, core, the connector and pin at each
end, or at its one end), each mate, each connector's pins and what it is, each cable's wire count,
shield, gauge, length, colours and what it is, and the other materials of WireViz's bill of
materials with their quantities.

| The 24 files | How many | Which |
| --- | --- | --- |
| Imported | 24 | all |
| Written back the same: WireViz reads every record of the copy as of the file | 22 | demo01, demo02, ex01 to ex14 but ex05 and ex09, tutorial01 to tutorial08 |
| Imported with something left out, which the import names: a preview, not a copy | 2 | ex05: the type (I2C) of the wires of two bundles (`not-kept`). ex09: X1 lists 13 of its 25 pins, out of order; the copy lists all 25 in order (`pins`) |
| Refused | 0 | |

The 2 previews need what the format does not have: a type for each wire of a bundle (ex05), and which
cavities of a connector are listed, in what order (ex09).

ex14 is written back the same in every record WireViz reads, but its copy comes with a warning (a wire
whose signal is not its pin's label, `signal`), so `strict=True` refuses it; the other 23 it writes.

### How a WireViz harness becomes a design

| WireViz | Kabelschau |
| --- | --- |
| A connector (a template) | A style with the template's name: `type, subtype` as its model, `manufacturer` and `mpn` as its maker and part, its pin count, and `pinlabels` as the style's pin names (`signals`) |
| `pins` with names (`[T, R, S]`, `[z2, b2, ...]`) | The style's `pins`, in their order (format 4): wires end on the pins by those names. Pins that are all numbers are cavities by number, as before |
| A connector used in a connection, also `T.NAME` and auto-numbered `T.` | A connector of that style. A template used several times gives several connectors with one style |
| A connector that is defined but in no connection | Not imported (WireViz does not draw it either); warning `unused-definition` |
| A cable | A run (segment) named after it, with the cable's length in mm (from m, cm, mm, in or ft). A length of 0 or none is unknown. Plus a `cables` entry with what it is bought as: its type, shield, maker, part and `cores` (its `wirecount`, though a wire is connected at neither end); a bundle has no entry, and each of its wires has its own `manufacturer` and `mpn` as its `maker` and `part` |
| A cable whose `type` or `category` says coax | A cable of that type, as any other: WireViz has no field for the kind of a cable, and a name is no proof. Choose **Coax** for it in the editor |
| A cable that fans out to several connectors at one end | A branch node where it splits, and runs of 0 mm from there to each connector, so every wire keeps the cable's length as in WireViz. Warning `fan-out`: give those runs their real lengths |
| A wire of a cable | A wire `W1-3` (cable W1, core 3) from pin to pin, with `cable`, `core`, `via` (the cable's runs), its colour (`GNYE` becomes `GN/YE`), and the cable's gauge |
| Gauge in AWG | `awg` |
| Gauge in mm² (also a number without a unit) | `mm2`, not converted to AWG |
| `color_code` (DIN, IEC, BW, TEL, TELALT, T568A, T568B) | The colours of that code, repeated or cut to the wire count |
| `wirelabels` | The wire's `label` |
| A pin label on both ends of a wire (or on one) | The wire's `signal`, when the labels agree. Where they differ (`TX` to `RX`), no signal |
| A shield connected at both ends | A wire `W1-s` of the cable, `core: s`, with no colour or gauge; warning `shield` |
| A shield connected at one end | Kept as that end of the cable's shield, terminated on its pin: `shield_ends: [{to: A.3}]` (format 4). No wire is made for it, and nothing is assumed of the other end, which the file does not give |
| A wire connected at one end only | A wire of the cable with a loose end (`loose_ends`), `W1-3-B` for the far end of core 3 of W1 (`-A` for the near one). It is where the other wires of that end of the cable go, or at a branch point of its own, `W1-B`, so the wire has the cable's length. Warning `loose-end`: WireViz does not say how it is finished, and neither does the design |
| A mating arrow, `-` (`-->`, `<--`, `<->`, `--`) | A mate pin to pin (format 4): `mates: [{from: X2, to: X3, direction: forward, pins: {1: 1, 2: 2}}]`, one per pair of connectors, each row's pins; `<` and `>` as its direction. No wire is made for it |
| A mating arrow, `=` (`==>`, `<=>`, ...) | A mate of the two connectors as a whole, with no `pins`: which pin meets which is not given, so nothing is joined |
| `additional_bom_items` and `additional_components` | `parts`, with quantities from `qty_multiplier` worked out once (warning `bom`) |
| `metadata.title`, `metadata.pn`, `metadata.notes` | The design's name, `meta.part_number`, `meta.notes` |

### What is refused (errors)

- `pin-name`: a pin name Kabelschau cannot keep: one with a dot or a space, or, among named pins, a
  number other than its own place (`pins: [B, 1]`), which would send a crimp to the wrong cavity.
- `mate`: a mating arrow at the start or the end of a connection set, or in a column with cables,
  and a pin mated twice (a pin meets one other).
- `loops`: jumpers between pins of one connector.
- `split-wire`: one wire joined to two pins at the same end.
- `loopback`: a cable from a connector back to itself.
- `cable-ends`: wires that cannot all be laid between two ends of one cable.
- `invalid-wireviz`: what WireViz itself would refuse, such as an attribute it does not know, a pin
  that does not exist, a label used for two pins, a wire number above the wire count, or entries
  of a connection set that list different numbers of connections.
- `bad-designator`: a name with `.` or a space, under a template separator other than `.`.
- `parse-error`, `not-wireviz`, `too-large` (over 1 MB), `too-complex` (nesting deeper than 64,
  more than 200 000 values counting each repeat of an anchor, or ranges naming more than that), and
  `not-readable`.
- `invalid-result`: the design made from the file does not pass Kabelschau's own checks. This
  should not happen; please report it with the file.

### What is left out (warnings)

`appearance`: colours, images, and what WireViz shows or hides, of connectors, cables and the
drawing (`options`, `tweak`). `not-kept`: notes, a connector's or cable's own part number (`pn`) and
supplier, the type of a bundle's wires, gauges and lengths in units not listed above, and
unused wires (the cable keeps their count in `cores`) and cables. `cable-spec-conflict`: two cables
with one `manufacturer` and `mpn` but different gauges, wire counts or shields; the design opens with
this error, to resolve before its bill of materials is used. `pins`: pins listed out of order keep their numbers, and the ones left out
show as unused. `unknown-section`: a top-level key that is not a WireViz section.

Nothing in the file is fetched, opened or run: an image path stays a path that is not read.

### Writing a WireViz copy

**File > More > Save a WireViz copy…** writes the open design as a new WireViz file, `<name>.wireviz.yml`.
The design stays as it is. Before anything is saved, a list shows what the copy holds and
everything it leaves out or changes. From Python:

```python
from kabelschau.wireviz import export_wireviz

result = export_wireviz(design)       # a format 2 design, as a dict
result["text"]       # the file, or None when the design has errors
result["data"]       # the same as mappings and lists
result["complete"]   # True when nothing but positions and pictures is left out
result["issues"]     # [{level, code, where, message, refs}]
result["summary"]    # {connectors, cables, bundles, wires}
result["mixed"]      # [{cable, sizes: [{gauge, wires}]}]: cables whose wires differ in size

# a cable whose wires differ in size, written with one of their sizes, the loss accepted
export_wireviz(design, gauges={"C1": "24 AWG"}, accept_loss=True)

# only a copy that says all the design says; otherwise no text, and the error not-equivalent
# names each thing the copy would leave out or change
export_wireviz(design, strict=True)
```

A cable `type` that says only what WireViz shows of the cable itself (`Cable, 2 x 24 AWG`, as the
import names a cable that has no type) is not written, so that WireViz does not show it twice.

A WireViz cable has one gauge. A cable (or bundle) whose wires differ in size, such as one core of
22 AWG and one of 24 AWG, is not written: the copy is refused with `mixed-gauge`, which names each
size and its wires, in the same words whatever the order of the wires. To write it anyway, choose one
of its sizes and accept that the other wires lose theirs: in the editor, the copy lists such cables
with a size to choose for each and a box to tick; from Python, `gauges` and `accept_loss=True`. The
copy then has a warning `gauge` naming each wire that reads back with the chosen size. A cable of one
size is written with it and reads back with it.

| Kabelschau | WireViz |
| --- | --- |
| A connector | A connector of its id: its model as `type`, the style's maker and part as `manufacturer` and `mpn`, its pin count, or its style's pin names as `pins` (with numbers for the cavities past them); wires end on the pins by name |
| The style's `signals`, and each wire's `signal` | `pinlabels`: a pin's label is its model's signal, else the signal of the wires at it; read back, a wire whose two pins agree gets the signal again |
| A cable in `cables` | A cable of its id: `type`, `manufacturer`, `mpn`, `shield`, `cores` as its `wirecount` (or its highest core, if more); its wires' gauge (`24 AWG`, `0.5 mm2`), colours (`GN/YE` becomes `GNYE`, `#ff8000` stays), labels and the length of their run in metres |
| A coax (`kind: coax`) | A cable with its `type` and a `shield`. That it is a coax, and its impedance, are not written (`not-written`): the one `category` WireViz knows is `bundle` |
| Wires twisted together (`twist`), and the pitch and the pair of a twist | Not written (`not-written`): WireViz has no word for a twist, in a cable or in a bundle |
| A wire's `core` | The wire number in the cable; `core: s` is the shield, `s` in the connection |
| An end of a shield, terminated (`shield_ends: [{to: A.3}]`) | A connection set of the connector's pin and the cable's `s`, with no other side: `[{A: [3]}, {W1: [s]}]`. An insulated end, and a terminal named on an end, are not written (`not-written`): WireViz has no way to say them |
| A wire with a loose end | A connection set with one side: `[{J1: [1]}, {W1: [1]}]`. How the end is finished, its strip length and what it goes to are not written (`not-written`), nor is a loose end no wire is on, or a shield brought to one |
| Wires whose `cable` names a run | A bundle of that name |
| `maker` and `part` of a wire in a bundle | The bundle's `manufacturer` and `mpn`: one where all its wires have the same, else a list with one for each. Those of a core of a cable are not written (`not-written`) |
| `finished_cables` | Not written (`not-written`): the connectors and wires of such a cable are written as if made here |
| Other wires | Bundles of the wires that take the same way and have the same size, named after their run where it is one |
| A splice | A connector of style `simple` with one pin that the spliced wires join (warning `splice`) |
| A mate | A connection set of the two connectors and an arrow: `[{X2: [1, 2]}, -->, {X3: [1, 2]}]` pin to pin, `[X1, ==>, X2]` as a whole; `<` and `>` as its direction |
| `parts` | `additional_bom_items`; a note `for J1, J2` becomes `designators` |
| The name, `meta.part_number`, `meta.notes` | `metadata.title`, `metadata.pn`, `metadata.notes` |

Every value WireViz's YAML 1.1 would take for something else is quoted: a pin label `ON` is written
`'ON'` and reads back as ON. Warnings say what was left out: `runs` (branch points and runs shared by
cables: each WireViz cable is one run with one length), `not-written` (with the field: terminals,
seals, mating parts, coverings, labels, allowance, a wire's extra length, revision, author, date,
fields and sections of your own), `length` (a cable whose wires run different lengths, or 0 mm, which
WireViz takes for no length; a length that is not given is no loss), `gauge` (a cable written with the
size chosen for it), `colour`, `signal`,
`renamed` (a cable named like a connector, or with a `.` in its name), `pin-name` (a wire end on a
pin its connector's model does not name, written after the model's pins; read back, it is a cavity
of its own), and `cable-ends` and `loopback` for what WireViz reads but Kabelschau's reader refuses. A design with errors is not
written (`design-errors`), nor one with a cable of several sizes and no size chosen (`mixed-gauge`).

`tests/test_wireviz_export.py` writes every example and reads it back with the same connections,
colours, sizes and lengths; the reference test has WireViz 0.4.1 read the same files.

## KiCad

The editor reads a KiCad board (`.kicad_pcb`) or its netlist (`.net`) with **File > Open**, one or
several at a time. A board is not a design: it is where a harness plugs in. The list of chosen files
shows each board with its connectors, and **Plan a harness between boards…** opens a dialog in two steps: the
connectors with their housings (1 and 2 below), then the wires and the length (3 and 4). Where one housing is known to
mate each connector and nothing speaks against it, it opens on the second step. What is certain is one line that opens;
what a person has to look at is in sight:

1. **The two ends.** For each, a board and one of its connectors. A part counts as a connector by its
   reference (`J`, `P`, `X`, `CN`, `CON`, `XS`, `XP`, `XJ`, `JK` and a number) or its footprint library
   (`Connector…`), unless it is a mounting hole, test point, fiducial, net tie, jumper or logo; the
   dialog says which. Any other part with pins can be chosen too, further down the same list. One board may be
   both ends: as one board (a loop between two of its connectors) or as two boards of the same design.
   A board read once is a design. Each end is on one physical board of it, so a loop is one device
   with two connectors, and two boards of one design are two devices (`fc` and `fc-2`), each with its
   own J1. One connector at both ends is always two boards.
2. **The housing on the harness**, recommended from the connector library: a model whose `mates`
   names a series that the board's part number starts with, or that its footprint's name contains,
   with the board connector's pin count, and preferred when the pitch in the footprint name
   (`_P1.00mm`) matches too. Each recommendation says why. Any model with that many pins can be
   chosen, or none: a plain connector stands in. The board's own connector is never a harness part.
3. **The wires**, one per board pin, each to a pin of the other end or to none. They are proposed
   between pins on nets of the same name, after the sheet path (`/I2C_SDA` matches `I2C_SDA`), never
   from a net KiCad named itself (`Net-(…)`) or a pin marked not connected. **Pin to pin** and
   **None** start over. A wire on a pin the board marks not connected, or between nets of different
   names, is marked. A net name only proposes a wire: it proves nothing about voltage, direction
   or what joins the two boards.

   Nets left over are then matched **by rules**, though their names differ: a transmit line and a
   receive line (`UART1_TX` and `DBG_RX`, on a serial line, not on CAN or USB), two supplies whose
   names give one voltage (`+3V3` and `VDD_3V3`), two grounds, and one signal written two ways or named
   with and without its bus (`I2C1_SDA` and `SDA`). A word that every signal of a connector has
   (`MOSI_FLASH`, `MISO_FLASH`, …) may be left out. Each such wire says that the names differ and which
   rule proposed it, and one switch takes them all out. Where a net fits more than one other, none is
   chosen: the dialog lists them. A supply is never matched with a ground, another voltage, or a
   supply whose name gives none.
4. **The length**, which you measure. It is never taken from the boards.

**Create harness** opens a new design: the two housings, one run, the wires (with the net name as
the signal where both ends agree), and the boards in it as format 3. The connector inspector then
shows, for each harness pin, the board pin it mates and the net on it.

### A revised board: Update from boards

Open the revised board, or the board and its netlist, with **File > Open**. While the open design
records boards, the list of files offers **Update from boards…**. The dialog compares each board
with what the design recorded about it, and changes nothing until **Apply**, which can be undone
in one step.

- **Which board is which.** Each board the design records is compared with the chosen board that
  has the same file name. Failing that, the board with most of its recorded connectors'
  paths, and failing that, the board with the same title. You can choose another board, or
  "Not compared". A board made from a copy of another keeps its paths, so a board found by them under
  another file name is said to be either a revision or such a copy (`other-file`), and one that is the
  file of another device in the design is only offered, never taken. A board that has the file name but
  none of the paths is reported too (`other-board`). Two boards of one design, or two boards that both have a J1, are compared
  separately: one never takes another's connectors.
- **Which connector is which.** Each recorded connector is matched to the board connector at its
  whole KiCad path: the sheet instances down to the symbol (`/<sheet>/<symbol>`). A sheet used twice
  puts one symbol on the board twice, at two paths that end the same way, and each connector is the
  one at its own path, in whatever order the board lists them. A reference is only ever a candidate.
  When the path is gone, or none was recorded, connectors with the same reference, or the same
  footprint and pins, are candidates. One that shares all three is taken, where it is the only
  candidate or no path was recorded, and the dialog says so. With anything less, you
  choose which it is, or that it is not on the board.
- **A connector recorded without its sheet.** A design may record a connector by its symbol's uuid
  alone, without the sheet it was on. On a board where one connector's path ends in that uuid, it
  fits the record (the same footprint and pins), and no other recorded connector ends so, that
  connector is taken, and the dialog says it was recorded without its sheet. Otherwise every
  connector whose path ends so is listed, with its sheet and its path, and you choose. Nothing is
  taken for you. Applying records the whole path, as a detail.
- **What changed.** Each difference is listed with the harness wires on the pins it touches and the
  continuity tests that name those pins:

  | Difference | Its default | What taking it does |
  | --- | --- | --- |
  | Renamed (J1 is now J7) | taken | Changes the recorded reference. The harness keeps its ids, wires, lengths, colours and labels |
  | Details (value, maker, KiCad path, the function and type of a pin no wire meets) | taken | Changes the record; no wire meets these |
  | Fitted or not (the board marks J1 Do not populate, or no longer does) | kept where wires end on it; taken where none do, or where the board now fits it | Records what each file says. Taken where wires end on it, the checks refuse the manufacturing outputs until the wires are off it or the board fits it; where the board's files disagree, until a person confirms it is fitted |
  | Nets moved between pins (5V and GND swapped) | kept | Records the new nets, or, with **Re-pin the harness to follow**, also moves each wire to the pin its net is on now, where those pins are free |
  | Net changed on a pin | kept | Records the new net. The pin's function and type stay as recorded |
  | Pin function or type, on a pin a wire meets (an input now an output) | kept | Records the new one and what it `was`. One per pin. The checks then report it on the wire until a person confirms that the harness still fits it |
  | Pin gone | kept | Drops the pin from the record and the binding. Its wire stays, and the checks then say it meets no board pin |
  | New pin | kept | Adds it to the record, and to the binding where the housing has that pin free |
  | Different part | kept | Records the new part and footprint. It lists every wire on the harness connector, says whether its housing is known to mate the new part, and names the housings that do; changing the harness's housing is yours to do. Taken, a housing not known to mate it is reported until a person confirms it does |
  | Not on the board | kept | Forgets what the harness connector plugs into. The connector and its wires stay |

  A difference that a wire meets is kept as recorded unless you take it. A revised board is not
  what the harness is checked against until you say so. No wire is ever removed. **Take all from
  the boards** takes every difference, these too, but cannot make the harness one that may be made:
  a connector not fitted, a pin's new function or type and a part not known to mate stay in
  Problems, and the dialog says so before you apply. When every
  difference of a board is taken, the board's files become the record's source. A board the same as
  its record shows no difference.
- **What it does to each wire.** Under a difference that wires meet, each of those wires is shown
  end by end, followed along the bindings: the harness pin, the board pin it meets, and that pin's
  net as recorded and on the board now; with **Re-pin the harness to follow**, the pin it moves to.
  Beside it, what the wire then faces: whether its net joins a ground and a supply, or names that do
  not match (the checks in [the format](format-v2.md#what-a-net-is-given-as-and-whether-that-agrees)).
  Kept, the record stays and the design is checked against it, so the checks do not say the
  harness fits the revised board; the dialog says what the revised board means for the wire as
  wired, and comparing again shows the same. Taken without moving a wire, the checks report each
  wire that now joins a ground and a supply, on every check, until it is re-pinned: comparing again
  shows no difference, because the record is the board now, but the problem stays.
- **Following a board.** **Re-pin the harness to follow** is offered only where each net moved to
  exactly one pin, no two nets moved onto one pin, every pin it moves is bound to the harness
  connector, and no wire is already on a pin a wire moves to. It moves only the wire ends, and
  nothing else of any wire: ids, colours, gauges, signals, lengths, terminals and labels stay. The
  whole update is one step, which one undo takes back.
- **Before anything is made.** While a wire joins a ground and a supply, or wires end on a
  connector the board does not fit, the cut list, the bill of materials and the other manufacturing
  tables are refused, and a drawing or a formboard is a draft stamped NOT FOR MANUFACTURE
  ([format-v2.md](format-v2.md#ready-to-be-made)). Names that only differ, a pin's new function or
  type, a housing not known to mate its board connector, and a board whose files disagree on fitting
  may be confirmed in Problems, one at a time, with who and why; the confirmation is void once the
  board, the wiring, the names, the housing or the part change. The connector inspector shows whether
  the board fits a board connector, as each file says, and what a pin was.
- **Changing your mind.** Choosing another board or connector compares again, and forgets every
  difference you chose to take or keep: those were choices about the other comparison. **Apply**
  waits for the new one. An update that is still being worked out when you close the dialog is
  dropped. It is also dropped if the harness has been changed or closed in the meantime, even if
  you then open it again: the update only ever goes into the harness it was worked out from, and
  only as that harness was.

### More boards: Add to this harness

Open a board with **File > Open** while a harness is open, and the list of files offers **Add to
this harness…**. Choose the board connector and its housing, which board it is on, the harness
connector it is wired to, where its run starts (that connector, or a branch node) and the run's
length; the wires are proposed by net name and by rules, as for a new harness, against what each
harness pin carries (the net of the board pin it mates, or its wire's signal, which does not say which
board transmits: no transmit line is matched by it). A pin that has a wire already takes a second one,
as a bus does.

- **Which board it is on.** By default a new board: a board of a design the harness has already is
  another physical board of it (`sensor-2` beside `sensor`, or the id you give), with its own
  connector, wires and tests. Choosing a board in the harness adds another connector of that board;
  a connector already in the harness is refused.
- **Nothing else changes.** The new connector goes beside its run on the canvas; nothing else moves.
  Adding is one step you can undo, and goes only into the harness it was worked out from.
- **What the checks then find.** A board connector the board does not fit, a housing not known to
  mate it, or names that do not match are added all the same and reported in Problems, as for a
  harness between two boards. A harness whose only problems are such findings can still have a
  board added; one with an error of its own cannot.

The **System** view (beside Harness in the top bar) shows the boards, the harness connectors that
mate none, and a line for each two of them some net joins. Pick a network, a net, a connection, a
board or a pin of a board (Ctrl-click adds) to see its wires; **Show in harness** lights exactly those
wires, and **Terminations and tests** opens **Wires > Ends** with their ends, and from there the continuity
tests through them. Drag the boxes to lay the system out; where they are is saved with the design
(`system_view`) and changes nothing else.

From Python:

```python
from kabelschau import kicad

r = kicad.read_board(text, "fc.kicad_pcb")   # {format, board, issues, summary}
r = kicad.read_board_bytes(data, "obc.PcbDoc")   # the same, from a file's bytes: a KiCad file or an Altium board
both = kicad.combine([board, netlist])        # {boards, issues}: a board and its netlist as one
kicad.housings(part, styles)                  # [{style, model, maker, part, pincount, basis, score}]
kicad.mates(style, part)                      # (basis, score): why a housing mates a board part, or ("", 0)
kicad.propose_wires(part_a, part_b)           # {pairs: [{a, b, net, other?, basis}], unclear: [{a, b, basis}], unmatched: {a, b}}
kicad.board_harness(spec, styles)             # {format: "kabelschau-3", document, issues}
kicad.add_board(doc, spec, styles)            # {format, document, added, issues}: one more board connector, wired to `to`
kicad.compare(doc, boards, links, styles)     # {devices, interfaces, changes, issues, ready, token}: what a revised board changes
kicad.apply_update(doc, boards, links, decisions, styles, token)   # {format, document, applied, kept, issues}

from kabelschau import rules
rules.board_pin(design, "fc-J1.1")            # the board pin a harness pin meets, or None
rules.net_role("+3V3", "passive")             # {role: "supply", volts: 3.3, why}
rules.check(design)                           # what the electrical rules find, net by net and connector by connector (also Design(doc).risks)
rules.dnp_state(interface["dnp"])             # "yes" (not fitted), "no", "conflict" or "unknown"
rules.mating(design, connector, interface)    # {state: "mates" | "unverified", why}
rules.confirm(doc, fingerprint, by, why, date)    # {document, issues}: a person's confirmation of one review finding
Design(doc).release()                         # {formal, blocking, review, confirmed, void, summary, message}
```

A board's part is `{ref, value, footprint, part, maker, uuid, connector, why, pins, mechanical, shell,
dnp, dnp_by}`, where `dnp` is true (not fitted), false (fitted) or null (not known) and `dnp_by` what each
file says, by its format (`{kicad-pcb: false}`): a board in KiCad 9's format or later says it with
the footprint's `dnp` attribute, a netlist from Eeschema 9 or later with the symbol's `dnp` field, and
an older file says nothing. A part on a sheet below the root also has `sheet` (the sheet's name, as
KiCad gives it), and each pin is `{pin, state, net, function, type}`. `uuid` is the part's KiCad path: on a board the footprint's
`path`, in a netlist the symbol's sheet path and uuid. Paths are compared whole, whatever their case
or slashes. Pin numbers stay text (`A1`, `MP`). Pads with the
same number are one pin. `state` says which of these the pin is:

| `state` | The pin |
| --- | --- |
| `net` | is on a named net |
| `unnamed` | is on a net the board's program named itself: KiCad's `Net-(…)`, Altium's `NetC4_1` |
| `nc` | is marked not connected: KiCad's `unconnected-(…)` net, or a pin type `…+no_connect` |
| `none` | is on no net |
| `conflict` | has pads on different nets (`pad-net-conflict`), or a board and its netlist disagree (`source-conflict`): both are kept, with where each came from |

A non-plated hole, a pad with no number, and a pad numbered `MP`, `MH` or `SH` on no net are
mounting pads, listed apart as `mechanical`. So are the pads of a KiCad connector's shell and its
mounting tabs where they are on a net. Such a pad is named `MP`, `MH`, `SH`, `SHELL`, `SHIELD` or `S`,
with a number or without; all other pads of the connector are numbered from 1 without a gap; and it is
on a ground, the chassis or no net, or its symbol calls the pin a shield or a mounting pin. On a D-Sub
such a pad, and one numbered `0`, is the shell whatever it is on. Anything less certain stays a pin: a
signal on `S1`, the cooling pad `0` of an IC, a module's pads. `shell` keeps what was read of these pads,
as pins are, with the number of `pads`; it is left out where there are none. A design that has recorded
such a pad as a pin keeps it, and is told only what changed on it.

The part number is the part's first field named
`MPN`, `Manufacturer Part Number`, `MFR Part Number`, `MFR PN`, `MFR No`, `Part Number` or `PN`,
whatever the case, spaces and punctuation; the maker likewise, from `Manufacturer`, `MFR`,
`Manufacturer Name`, `Maker` or `MFG`.

`combine` takes a board and a netlist as one board when at least half of the netlist's symbols are
on the board, by their whole KiCad paths. Each footprint is paired with the symbol at its path, and
only those left over by reference. Where they disagree, nothing is overwritten:
`only-on-board`, `only-in-netlist`, `ref-mismatch` (a part renamed on one side) and `dnp-conflict`
(fitted in one, not in the other: `dnp` is null, `dnp_by` keeps both) are warnings, and
a pin on different nets in each is a `conflict` that keeps both. Other issues: `parse-error`,
`not-kicad`, `schematic` (errors), and `untested-version` for a board not written in KiCad 9's
(20241229) or KiCad 10's (20260206) format, or a netlist not from Eeschema 9 or 10, which is read
all the same.

`board_harness` takes `{name, length_mm, boards, ends: [{board, instance, ref, device, connector,
housing}] x 2, pairs: [[pin, pin], …]}`. A pair may have a third item, what its wire
is: `{awg or mm2, od_mm, color}`, `od_mm` being the diameter over the insulation; what is not given stays
unset and the checks ask for it. `add_board` takes the same. `boards` lists each board once. An end's `board` is its index in that list, and its `instance` says which physical board of that design it is on. Two ends with one
board and one instance, or one `device`, are on one board; otherwise they are on two. A board is known
by what it holds, so the request means the same once copied as JSON. A board may also be given in
the end itself, as before. It warns `no-length`, `no-housing`, `nc-pin` and `pin-order` (pins that are
not all numbers are given harness pins 1, 2, 3… in natural order), and refuses `bad-spec` (among
others: a connector wired to itself, one device given two different boards, one instance given two
devices, an index not in `boards`), `pin-twice`, `bad-awg`, `bad-mm2`, `bad-gauge` (both sizes given), `bad-od`,
`unknown-color`, and `no-terminal-for-gauge` or `no-terminal-for-diameter` where no terminal of a housing
takes the gauge or the insulation.

`compare` leaves the design as it is.
- `links` makes the choices the dialog offers:
  `{devices: {device id: board index or null}, interfaces: {interface id: reference, KiCad path or ""}}`.
- Each connector it lists (`interfaces`) has `candidates` while it waits to be chosen:
  `{ref, same, path, sheet}`, where `same` says what it shares with the record (`KiCad uuid`,
  `KiCad path`, `reference`, `footprint`, `pins`).
- Each change is `{id, kind, device, interface, connector, message, pins, wires, tests, options,
  default, affected}`. `kind` is one of `ref`, `dnp`, `details`, `moved`, `net`, `pin-type`, `pin-gone`,
  `pin-new`, `part` and `gone`, and `options` is among `keep`, `accept` and `follow`. A `dnp` change
  has `old` and `new` (`{format: dnp}`, as recorded and as the boards say) and meets every wire on
  the harness connector; a `pin-type` change, one per wired pin, has `old` and `new` (`{function,
  type}`, only what changed); a `part` change meets every wire on the harness connector, and has
  `mating` (`rules.mating` with the new part: `{state, why}`) and `housings`. A `details` change
  lists in `roles` the pins no wire meets whose function or type it records.
- `affected` lists each wire in `wires`: `{wire, signal, ends, tests, as_wired, followed}`. Each end
  is `{end, at}`, the harness pin, with `{device, ref, pin, was, now}` where it meets a board pin
  (its net as recorded and as the boards compared say now) and `follow: {at, pin, net}` where
  following re-pins it. `tests` are the continuity tests naming its ends. `as_wired` is what the
  electrical rules find on its net with every change taken and the wires where they are, and
  `followed`, given where the change can be followed, with every change that can be followed
  followed: `{rule, severity, message}`, or null where they find nothing; of what they find, what
  speaks to the change first (for a `dnp` change `dnp-wired` or `dnp-conflict`, for a `pin-type`
  change `pin-type-changed`, for a `part` change `mating-unverified`).
- `ready` is false while a connector waits to be chosen (`matched-twice` and `bad-link` are errors).
- `token` names the comparison: the design, each board compared (its files, their versions and the
  tools that wrote them), the choices in `links`, and every difference found. It is the same in
  every Python process.

`apply_update` makes the changes named in `decisions` (`{change id: option}`; the others take their
default) on a copy of the design. It refuses `not-ready` and `bad-decision`, and refuses
`invalid-result` if the result would fail a check the design passed. What the electrical rules find
(`power-conflict`, `net-mismatch`, `dnp-wired`, `dnp-conflict`, `pin-type-changed`,
`mating-unverified`) is not refused: taking a board as it is now is the person's
choice, and the design's checks then report what it means for the wiring. `board_harness` likewise
makes a harness that joins a ground and a supply if the pairs given say so, and its checks report it. Given the `token` of the
comparison the decisions were made on, it compares again first, and if the token is not the same it
refuses `stale-comparison` and changes nothing. The editor always sends it.

### Which KiCad

KiCad 9 and 10, whose formats differ where it matters: KiCad 9 numbers its nets in a table and on
each pad (`(net 3 "GND")`), KiCad 10 writes the name only (`(net "GND")`). Older boards are read the
same way, with `untested-version`. Tracks, zones, drawings and 3D models are passed over without
being built, so a 6 MB board reads in under a second.

`tests/fixtures/kicad` holds two small boards of our own, written as KiCad 9 and KiCad 10 write
them, with their netlists. It also holds a revision of each:
- `fc-rev-c.kicad_pcb`: J1 renamed J7, with its +3V3 and GND swapped.
- `sensor-rev-b.kicad_pcb`: a 3-pin header where the 4-pin J1 was, and J2 placed again with a new
  uuid. The reference test (`tests/test_kicad_reference.py`, run in CI by
`tools/kicad_reference.sh` with KiCad's own Docker images, 9.0.9 and 10.0.9) has `kicad-cli`
export KiCad's demo projects and these boards, then checks that:

- on every board, which pins share a net is exactly as in KiCad's IPC-D-356 list of its pads;
- in every netlist, each pin's net is the one KiCad's XML netlist of the same schematic names;
- KiCad opens our boards, and KiCad 10's saving them again changes nothing the reader reads;
- on `complex_hierarchy`, whose sheets are used twice, each connector whose path ends like another's
  is told apart: a harness between two of them compares again with no change, in KiCad's order and
  reversed, and with its netlist each footprint pairs with the symbol at its path.

The demos are GPL, so they are fetched there and never kept in this repository. Without KiCad the
test is skipped, and the reader is unverified against KiCad.

## Altium

An Altium board (`.PcbDoc`) is opened, planned with, added to a harness and compared after a revision as
[a KiCad board](#kicad) is, and one harness may join a board of each. Altium is not needed. What
differs is what the file says:

- **References** are the ones written on the board. A sheet used several times has one designator in
  the schematic and one on the board for each use (`J1 A`, `J1 B`), and the board's are taken. Several
  parts with the same reference are told apart by the schematic's, or by their order in the file
  (`J? (1)`), with `duplicate-ref`.
- **Which part is a connector** is told by its reference, as for KiCad, or by how the part is described:
  its description, library part, comment or footprint says connector, header, socket and the like. The
  dialog says which. Any other can be chosen too, further down the same list.
- **A part's path** is its unique id in the schematic below those of its sheets (`/<sheet>/<symbol>`). A
  part placed on the board alone has none, and is known by its reference, footprint and pins.
- **Nets Altium named itself**, after one of their pins (`NetC4_1`), propose no wire and are given no
  role. Nothing in the file marks such a net: it is known by its name, where that is `Net`, a part on the
  net and a pin. In a design its pins are recorded with `auto: true`.
- **An overbar** is written as KiCad writes it: `I\N\I\T\` is read as `~{INIT}`.
- **Tabs.** Altium's footprints often number the tabs that hold a connector to the board after its
  contacts, as pads 5 and 6 of a 4-pin connector. At most four pads that come after the contacts, are of
  another size, and are on no net, a ground or the chassis are read as tabs, listed apart from the pins,
  and named in the list of files (`tabs`). A tab on any other net stays a pin.
- **Fitted or not** is not known, so the checks say so where it matters. A pin has no function or type.

Issues: `tabs`, `duplicate-ref`, `pad-net-conflict`, `no-parts` (a panel holds other boards: open the
board itself), `untested-version`; and errors, with which nothing is read: `damaged-file` (cut short,
its parts in a circle, or fewer records than it says it has), `unsupported-format` (another Altium
document) and `unknown-structure` (another program's file).

### Which Altium

The binary `.PcbDoc` of Altium Designer 20.0 to 24.4, by the newest feature of the format that the file
uses; `source.version` keeps it. Others are read the same way, with `untested-version`.

The layout was worked out from boards, and no code is taken from another reader. The tests build their
own boards (`tests/altium_board.py`), and no board made in Altium is in this repository. The reader was
compared by hand with real boards of several designs: with a second reading of the same files written
apart from it, and, where a design has one schematic sheet, with the wiring drawn on it. It has not been
compared with a netlist exported by Altium, and nothing in CI checks it against Altium.

### A harness wiring diagram

**File > Open** on a `.WirDoc` lists what the diagram holds, what is in doubt and what is left out. **Open**
then makes an ordinary design of it, laid out as the diagram is. From Python:

```python
from kabelschau.altium_wiring import import_wiring
r = import_wiring(open("loom.WirDoc", "rb").read(), name="loom")
r["document"], r["issues"], r["summary"]      # a design, or None; what to know of it; how many of what
```

| In the diagram | In the design |
| --- | --- |
| Connector | A connector. Its comment is the model, or its library name where it has none; its part number and manufacturer are taken from its parameters, and its description is the model's note. One drawn in several parts is one connector |
| Pin | A cavity: a number is the cavity of that number, any other designator is the name of one (format 4). A pin's name, where it is not its designator, is its signal |
| Wire | A wire with its designator, its colour and its gauge. Between each two places there is one run, for all the wires between them |
| Cable | A cable with its type (comment), part number and manufacturer. One drawn at several places is one cable |
| Splice | A splice at a branch point |
| Shield, twist | Around all the wires of a cable, the cable's own. A shield around all the wires of a run of loose wires is the run's covering. Other wires twisted together, loose or of one cable, are a twist (`T1`, format 5): a cable may so hold several pairs. A twist around wires that are not all in one cable, or that are in another twist, is listed and not kept, and so is any other shield |
| No-connect | At the end of a wire, an open end (`loose_ends`) with no finish given. On a pin, listed: the pin is one with no wire |
| Connections the project asks for | Listed where no wire makes them |
| Title, revision, author, date, text | The design's name, `meta`, and its notes |

- **It opens to be completed.** A diagram has no lengths, so no run has one. A gauge is taken only with
  its unit (`22 AWG`, `0.5 mm2`): Altium writes 0 where none is given, and a bare number is listed and left out. A colour is
  the wire's parameter, never the colour of the line, which can differ. The checks (`no-length`, `incomplete-wire`)
  hold formal output back until these are filled in or confirmed.
- **An end in doubt is not joined.** The file says three times what a wire's end is on: by its unique id, by
  the place it is drawn at, and in the list of what it is on. Where they do not agree, or the thing is
  of a kind the reader does not know, the wire keeps an open end there with `finish: unresolved`. That is the error
  `bad-loose-end`, which cannot be confirmed: drag the end to its pin, or choose how it is finished.
- **Nothing is left out silently.** Records of an unknown kind are counted with their number and their text,
  and so are unknown fields of a wire, splice, no-connect, cable, shield or twist (`unknown-record`, `unknown-field`).
  Parameters that are not kept are named.
- **No cable is taken for a coax.** Nothing known of these files, and nothing in Altium's documentation of the wiring diagram,
  says which kind a cable is; a comment such as `RG316` is only its type. Choose **Coax** for it in the editor.
- Any component is read as a connector: a fuse or a lamp placed on a diagram is one too. A name with a dot or a space is
  changed (`renamed`), and two things with one designator are kept apart (`duplicate-ref`). A drawing of more than one
  sheet is several files, each a design of its own.

**What this was checked against.** The layout of the file was worked out from two diagrams saved by Altium
Designer, of minor versions 6 and 11 of the format; any other is read with `untested-version`. In both, all
the ends of all 40 wires (one cable, one splice, one shield and one twist among them) agree in the three places,
and every no-connect is on a wire's end or on exactly one pin. Neither has text, a covering, a tap, a wire break, a
shield joined to a pin, crimps or other parts of a cavity, a connector in several parts, a wire of two colours
or a connector turned over. How a file has these is not known: the reader is written to list what it does not know and to
leave such an end in doubt, but this is tried on made-up records only. Altium itself was not used: no design was compared with Altium's own wiring
list, and Altium has not opened the diagrams the tests make (`tests/altium_diagram.py`). No diagram made in Altium is
in this repository.

## Pin tables (CSV)

**File > More > Import a pin table** reads a CSV file with a row for each pin into the open harness: the pin, and
any of its signal, colour, size and where the wire goes. A row says more of the wire its pins have, or
adds one. The dialog shows what each row would do before anything changes, and the import is one undo step.

- **The file.** Comma, semicolon or tab, found out or chosen; a first line `sep=;`; UTF-8 with or
  without a byte order mark, UTF-16 as Excel's "Unicode text", else Windows-1252, which it says. Quoted
  cells may hold the delimiter, quotes and line breaks. A workbook (`.xlsx`) is not a table: save it as CSV.
- **The columns** are recognised by English and German headings (`Pin`, `Net`, `Farbe`, `Querschnitt`,
  `Ziel`) in the first ten lines, and can be corrected. A column that is not recognised is not read.
- **The pins** are of the connector chosen, or of the one a row names, by its id or label. Where a wire goes
  is a pin (`J2.1`, also `J2:1` or `J2-1`, or a connector and a pin in two columns), a splice or a loose end.
- **A size** has its unit in the cell or the heading, `AWG 26` or `0,5 mm²`; for one without, the person
  says which. A size in one unit takes the place of one in the other.
- **An empty cell**, or one with only a dash, changes nothing.

A row is not taken, and is listed with its reason, if it names a pin, connector, colour or size that is
none or could be two (`bl` is blue or black); if its pin has a wire to somewhere else that the table does
not list; if several wires join its two pins; if it is another row's wire over again; or if it has more
cells than the heading, as with a decimal comma that is not in quotes. No connector is made. Where a wire
goes to a place no run reaches yet, a run without a length is added, and said.

A cell is text: a formula is kept as it is written and nothing in it is run or fetched.

From Python, `kabelschau.pintable.pin_table(doc, data, choices)` returns the table as read, what each row
is and the `edits`, as plain data. It changes nothing; the edit itself is `takePinTable(doc, edits)` in
`web/src/pinTable.ts`, which needs no interface.

## A list of connections (CSV)

**File > Harnesses from a list** reads a table with a row for each cable of a system: which connector of which board it
joins to which. It shows which lines are certain and why the others wait, makes the certain ones into cables, and keeps the
list and its boards in the design ([format-v2.md](format-v2.md#the-list-a-system-is-made-from)), all as one undo step.

- **The file**, or cells pasted from a spreadsheet, is read as a pin table is (above). A cell is text, and nothing in it is run.
- **The columns** are `ID`, `From board`, `From connector`, `To board`, `To connector`, which it needs, and `Kind`, `Gauge`, `Length`,
  `Insulation`, `Type`, `Pins` and `Note`. An end may be one cell, `fc.J3`. English and German headings are known, all in one
  table (`COLUMNS` in `src/kabelschau/connections.py`), and can be corrected. A column that is not known is named and left alone.
- **A size, a length and a diameter** need their unit, in the cell or the heading. One without, and a word or number that could
  be two things (`cable`, `1.200 m`), is not taken, and the line waits. An empty cell is said to be not given, and not filled in.
- **The boards** are KiCad's or Altium's. Which file is which board of the list is asked. A file of the same name is proposed,
  and one file may be several boards. All its connectors are recorded. A board without a file is recorded by its name, and
  its lines wait. A board the design has stays as it is: a difference is said, and is for Update from boards.
- **Reading it again** brings each line up to date, by its id. One the list no longer has stays until you take it out. For the cables that are made
  it is [compared](#when-the-list-or-a-board-changes).

A line is certain when nothing is open about it. Else it waits, with every reason there is:

| Code | It waits because |
| --- | --- |
| `bad-line` | a cell cannot be used, an end is missing, or the id is there twice |
| `no-board`, `no-connector` | the board has no file, or the file has no such connector |
| `not-fitted` | the connector is not fitted, or the board's files disagree about it |
| `names-open` | the nets do not say which pins go together: give them in `Pins` |
| `pin-taken` | a wire of the harness, or a line above, is on the pin already |
| `no-housing`, `several-housings` | no connector model of the library mates the connector, or more than one does |
| `kind-differs` | the kind does not fit the connectors, such as loose wires between two for coaxial cable |
| `no-terminal` | no terminal of the housing takes the wire, or its size, or the type of a coax, is not given |
| `insulation-missing` | the terminals take only some diameters, and the wire's is not given |

A net left over at one end only stops nothing, and is named. That names agree is a hint and no proof.

**Settling a line.** Where the pins, the plug or both are open, the line has a table of its pins and a choice of connector models:
those that mate, and any other with as many pins. What you settle is kept with the line. It goes before the list and the
names, and is forgotten when the list gives the line other ends or pins. One board connector takes one plug, so the model chosen
for one line holds for the others there. Everything else is put right in the list or the boards.

**Making the cables.** Each certain line becomes a run of its length between two connectors, with its wires:

- A connector that is there already is used again, with pins of its own for each cable. One on a finished cable is not shared.
- `twisted` twists each declared differential pair by itself, and the other wires together. `coax` makes each wire the conductor of
  a coax of the `Type`. `finished` makes one bought cable, with `Type` as its part number.
- What the list leaves out stays open. The wires get a colour only if you ask for it: that of their pins, black for a ground,
  red for a supply, and the others in turn.

### When the list or a board changes

Each value of a cable that is made is compared three ways: what it was made with, what it is now, and what the list and the boards want.

| Since it was made | What happens |
| --- | --- |
| only the list or a board changed it | it is offered, with a tick |
| only you changed it | it stays, and is named under "differs from the list" |
| both, to the same | nothing |
| both, to different values | you are asked. It stays as it is until you take the list's |

- **A board** first goes through Update from boards. The list then says which wires that moves, makes possible or takes away.
- **A wire** is known by its nets, then by its pins. So it keeps its id, label, colour and size on another pin, with another net
  name, and at another connector, where its plug goes along if nothing else is on it. That plug keeps its name, so it gets a label that
  says where it goes now ("for sensor-B.J4"), if it has none.
- **Loose and twisted** change the twist only. To or from a coax or a finished cable, the cable goes and a new one is made.
- **A length** is not taken where you led the cable over branch points: nobody can say which run is longer now.
- **A line that is gone**, one with another id and the same ends, and a name that is another connector now are asked. A wire you took out
  stays out, and one you added is never touched. If something new wants its pin, that waits.
- **An empty cell** is no word: nothing is compared with it. The colours are yours, as no list says them.
- What you confirmed or reviewed lapses by the rules there are. How much is said before you take anything.
- Where the new cables close a loop, each wire says which way it runs (`via`), those that were there before too.
- New cables are drawn beside the connector they start at, or below the drawing. Nothing that is there moves.
- A made line is not changed by reading the list again. Change its cable in the harness.

The package dialog says how many cables of the list are not made. That holds nothing back.

From Python, `kabelschau.taking.take(doc, spec, boards, styles, data)` returns the design with the list, and what each line is.
With `make` in `spec` it has the cables too. What a coax, a twist and a finished cable are, the colours and the places on the
canvas are the editor's, in `web/src/made.ts` and `web/src/boards.ts`.

# Design format, version 2 (branching harnesses)

Status: **draft.** There is a model, validation, a cut list, a bill of materials, a continuity
test table and a manufacturing drawing. The editor in `web/` reads and writes this format.

A design describes one harness in three layers. You author the layers; routes, lengths, nets and
the cut list are computed from them.

```yaml
kabelschau: 2
name: Branch demo

# 1. components ---------------------------------------------------------------------------------
styles:                                   # reusable connector models
  - { id: pico4, model: Picolock 4c 1mm pitch, pincount: 4 }

connectors:                               # the connectors of this harness
  - { id: J1, style: pico4, label: Power board }
  - { id: J2, model: Some 2-pin, pincount: 2 }      # a style is optional

# 2. topology: what the harness looks like --------------------------------------------------------
topology:
  nodes:                                  # branch points; connectors are nodes already
    - { id: B1 }
  segments:                               # a run between two nodes
    - { id: S1, between: [J1, B1], length_mm: 150 }
    - { id: S2, between: [B1, J2], length_mm: 80 }
    # fold: [x, y]   optional, set in the editor: where a flat cable is folded over on this run.
    #                It turns there and its wires come out in the opposite order.

# 3. connectivity: what is joined to what ---------------------------------------------------------
splices:                                  # a joint inside the harness, located at a node
  - { id: SP1, at: B1, label: GND splice }
# loose_ends:                             # optional: wire ends in no connector, see below
#   - { id: LE1, at: B1, finish: tinned, strip_mm: 5 }

wires:
  - { from: J1.1, to: J2.1, signal: 5V,  color: RD, awg: 26 }
  - { from: J1.2, to: SP1,  signal: GND, color: BK, awg: 26 }
```

Run `kabelschau check design.yaml` to validate a file and `kabelschau cutlist design.yaml` for the
cut list. `examples/branch-demo/harness.yaml` is a complete example.

## Rules

**How values are read.** Every value is read as the text it is written as, and then by what its
field holds (`src/kabelschau/fields.json`, which the command line and the editor both read), so a
file means the same in both. Ids, part numbers, signals and wire ends stay text exactly as written:
`part: 0123` keeps its zero, `from: J1.10` is pin 10, `signal: ON` is ON. A number field (lengths,
gauges, pin counts) is a number when it reads as one; a flag (`shield`, `twisted`, `prebuilt`) takes
`true`/`false`, `yes`/`no` or `on`/`off`. A field of your own keeps its text unless it reads back the
same as a number, true/false or null. A key given twice in one mapping is refused; `<<: *anchor`
merges another mapping in. A wire end that is not text (data handed in as JSON) is `bad-endpoint`.

**How they are written.** The command line and the editor write the same text: one line per item, and
in quotes whatever another YAML reader would take for something else (`'01'`, `'1e3'`, `'ON'`,
`'2026-12-22'`, `'a?b'` inside braces), whether that reader follows YAML 1.1 or 1.2. A text with a line
break stays on its line, in double quotes: `"first\nsecond"`.

**Ids of new items.** The editor numbers a new item one above the highest number of its kind that the
design has, still names anywhere, or had before something was deleted (remembered in the browser, not
in the file). Deleting an item takes along what cannot be without it: its wires, labels, binding,
mates and shield ends, and a cable with its last wire. A wire's `via` that named it stays and is an
error (`bad-via`), because without it the wire would take another way and be cut to another length.

**Your own fields and sections.** Fields the format does not know are kept on every item, and
sections it does not know (a revision log, notes) are kept too: the editor writes them back after
the known sections, at the top where the file had them, and keeps them so in the copy the browser
holds between visits. Start them with `x-` to be safe from the `unknown-key` check.

**What the editor cannot use.** A section that is not a list, a wire with no far end or a connector
with no id cannot be drawn. The editor lists it in Problems and keeps it: it is saved where it was and
as it was, and the checks report the same errors in the saved file. A field that could not be used and
has been given a value since keeps what it was in the item's `x-unread`.

**Positions.** The editor stores where each connector and node sits on its canvas as `pos: [x, y]`.
It is layout only; nothing is computed from it, and a file without positions is laid out on opening.

**Drawing hints.** `pos: [x, y]` places a connector or node on the editor's canvas, and a connector's
`exit` (`up`, `right`, `down` or `left`) is the side its wires leave from. A style with a picture has
its own `exit` (the side of the picture the cable leaves), and a connector using it is turned with
`rot` (0, 90, 180 or 270 degrees clockwise) instead. None of these affect the model.

**What to order.** A style may carry `maker` and `part` (the manufacturer's part number), `terminal`,
`seal`, `plug` and `mates`, and `prebuilt: true` if it only comes as a finished cable assembly. The
bill of materials counts one terminal and one seal for every pin that holds a wire and one
`plug` for every numbered pin that holds none. A `seal` is counted whether or not a terminal is given.
A cable described in `cables` may carry a `part` too, and so may a wire cut from a reel (`maker`, `part` on the
wire) and a covering (`covering_maker`, `covering_part` on its segment). The bill of materials adds up the
length of each part number, whatever its wires or runs are called; two colours of one number are two
lines. A row that cannot be ordered yet says what it lacks in `missing`: its `part` number, or a `length`.
Two sizes of wire under one number are an error (`wire-spec-conflict`). A number on a core of a cable, or on
a wire inside something bought, orders nothing (`part-not-ordered`, warning).

**Finished assemblies.** Two connectors of a `prebuilt` style, or of two with the same `maker` and
`part`, are the ends of one bought assembly when wires join them; where there are more of them, those
with the most wires between them are paired first (`ambiguous-assembly`, a warning, where the count
does not tell). The wires between its two ends (straight, or
through splices at them) come with it: they are not bought or cut, and need no size or colour. A
wire from one assembly to another is made here like any other.

**Cables bought finished.** The same can be said of any connectors, with what the cable is ordered as (format 5):

```yaml
finished_cables:
  - { id: FC1, ends: [K25A, K25B], maker: Samtec, part: ARC6-08-12.0-LU-LU-3-1, length_mm: 305 }
```

`ends` are the connectors on it, and the node where it ends in bare leads, if it does; two at least. It is one
item with that part number: two of one length are quantity 2, two lengths are two lines. Its connectors, its
wires and the splices only it is in are not counted, cut, stripped or crimped; a bare lead that is finished
here still is. `length_mm` is the length it is ordered in, never worked out from its run. If that differs
from its run by more than 1 mm the checks say so: `finished-short` (error, cannot be confirmed) for one that
does not reach, `finished-length` (for review) for one with length left over. `incomplete-finished` (for
review): it has no part number, or no length. `idle-finished-cable` (warning): no wire runs between its
ends. For a cable known only by its `prebuilt` models the length is not given: where its part number is only
a pattern (`ARC6-08-xx.x`) or missing, cables with runs of different lengths are different rows, each
lacking a `length`.

**What a wire is.** Every wire is one of three: `inside` a finished cable, a `core` of a cable in `cables`, or
`loose`. `Design.wire_classes()` says which, and the bill of materials, the cut lists, the wire ends, the
checks and the package all go by it (`class` in the rows of `report()["cut_list"]`).

**Which wire it is.** A wire may name its `type`, as a cable does. Its figures stand beside it, and everything is worked
out from them:

```yaml
wires:
  - { id: W1, from: J1.1, to: J2.1, type: UL1061, awg: 28, od_mm: 0.89, color: RD }
```

The type is a name. No check looks it up, none asks for one, and one that nobody knows is as good as any. The cut list, the wire to
cut and the bill of materials name it, and tell wires of one size and colour apart by it. `wires.json` has the figures of
common types in their sizes: the editor writes them to the wire when a type and a size are given, and a line of a list of connections that
names one is not asked for its insulation. A kabelschau from before `type` keeps the field, says that it does not know it, and reads the figures as always.

**Terminals by gauge.** Where a housing takes different crimp terminals for different wire, list them:

```yaml
styles:
  - id: plug4
    terminals:
      - { part: T-FINE,  awg: [28, 32], od_mm: [0.5, 0.9], strip_mm: 1.5 }
      - { part: T-HEAVY, awg: [22, 26], od_mm: [0, 1.6], strip_mm: 2.0, seal: SEAL-9 }
```

`awg` is one size or the range a terminal takes, and `od_mm` the diameters over the insulation it takes, in mm:
always two numbers, `[0, to]` where the maker gives only the largest. Without one of them the terminal is for any
wire in that respect. Each pin gets the terminal that takes its wire, by its gauge and by its insulation (`od_mm` of
the wire, also of a core of a cable, whose own insulation is meant). Two wires in one pin share one terminal,
chosen for the thicker of them. `terminal: T-1` (with `seal` and `strip_mm` beside it) is the
short form of a list with one entry for every wire. A wire can name its own with `from_terminal`
or `to_terminal`. Pins of a `prebuilt` style get none. Nor do those of a style that lists none and whose
`model` or `family` says "solder cup": their wire ends say `soldered`.

**Whether a terminal fits.** The one chosen from the list and one a wire names are held against the same figures.
What stands against a terminal is reported, and what is not known is said to be unknown:

| Code | | |
|---|---|---|
| `no-terminal-for-gauge`, `no-terminal-for-diameter` | error | None in the list takes the wire's gauge, or the diameter of its insulation. |
| `terminal-choice` | for review | Several in the list take the wire. The first is in the lists until the wire's `od_mm` decides, a wire names one, or a person confirms that it is the first. |
| `terminal-misfit` | for review | A wire names a terminal that does not take its gauge or its insulation. |
| `terminal-not-listed` | for review | A wire names a terminal its housing does not list. Not where the housing lists none. |
| `terminal-conflict` | for review | The wires in one pin name different terminals. |
| `terminal-diameter-unknown` | warning | The terminal has a range and the wire no `od_mm`: once for each terminal, with its wires. It stops nothing. A diameter estimated from the gauge is only named as a reason to measure. |

What is for review keeps the design from being made until it is settled, or confirmed with a reason
([Ready to be made](#ready-to-be-made)). There is one finding for all pins of a connector model in a network that have the
same doubt. Two wires in one terminal fill it together: none of them is reported as too thin for it.

**Wire size.** A wire's size is `awg`, or `mm2` (its cross-section in mm²), not both. A size in mm²
is kept as mm², never rounded to an AWG: the cut list, the wire ends and the totals carry `awg` and
`mm2` as numbers (one of them empty) and `gauge` as text (`AWG 24`, `0.5 mm²`), and the bill of
materials counts the wire by it. A terminal listed for AWG 22 to 26 takes any wire whose
cross-section lies between those of AWG 26 and AWG 22, so a wire given in mm² gets its terminal too.
A bundle's diameter is estimated from each wire's AWG, or from its cross-section.

**Cores.** A wire of a cable may say which core of it it is, `core: 3`, counted from 1, or `core: s`
for the cable's shield (drain), as WireViz writes them. Two wires of one cable cannot be the same
core. A cable in `cables` may carry `maker` beside `part`, and `cores`, the number of cores it is
bought with, used or not (from 1; a core numbered above it, or more wires than cores, is an error).

**Labels.** Top-level `labels` lists what is printed and stuck on the harness:

```yaml
labels:
  - { text: "{part_number} rev {revision}", where: S1, at_mm: 30, kind: wrap, part: TL-12 }
  - { text: "{wire} {here}", where: W7.from }
```

`where` is a segment, or one end of a wire (`W7.from`, `W7.to`). `at_mm` is the distance along it:
from the segment's first end, or from that end of the wire. Without it a label sits in the middle
of its segment, or 20 mm from the wire end. `kind` is `flag` (the default), `sleeve` or `wrap`.
Words in braces are filled in: `{wire}`, `{signal}`, `{color}`, `{here}` (the pin or splice at
that end), `{there}` (the far one), `{from}` and `{to}` on a wire end; `{segment}`, `{from}` and
`{to}` on a segment; `{part_number}`, `{revision}` and `{name}` on either. A label with a `part`
(and `maker`) is counted in the bill of materials. Labels get ids `L1`, `L2`, ... by position
unless they carry an `id`.

**Extra parts.** Top-level `parts` adds lines to the bill of materials that nothing else implies:
`- { item: "Cable tie, 100 mm", qty: 6 }`, with optional `part`, `maker`, `unit` and `note`.

**Title block.** Top-level `meta: { part_number: H-001, revision: B, author: ..., date: ... }` is
printed in the drawing's title block, and `meta.notes` (a list) above its standard notes.
`meta.length_tolerance` (text, such as `+5/-0 mm`) is printed on the drawing and the formboard in
place of the default, +3 mm or +2 %, whichever is more, and -0. `meta.workmanship` (text, such as
`IPC/WHMA-A-620 Class 2`) is printed as a note; nothing is assumed where it is absent. The title block says
"not given" for each of these that is.

Every row of the bill of materials has a `find` number, which the drawing's balloons refer to, and
`refs`, the connectors, pins, wires, cables, segments, splices or labels it is used for.

**Pictures.** A style may carry `image` (a data URL), `image_size: [w, h]` and `pin_at`, a map from
pin to `[x, y]` as fractions of the picture's width and height. The editor writes these; the model
ignores them. A style with `image_size` and `pin_at` and no `image` is drawn as a plain housing of that
shape with each pin in its place: so the editor writes a connector made from a few figures. Its `rows` and
`pitch_mm` say what it was made from. An older version draws it with its pins in one row.

**Other keys** on any item are kept as they are, so a design can carry its own bookkeeping, such as
a `status` or a `note` on a segment.

**Ids.** Connector, node, splice and loose end ids share one namespace and may not contain `.` or spaces.
Segment and wire ids are optional (`S1`, `S2`, … and `W1`, `W2`, … by position).

**Topology is a graph.** Loops and parallel segments are allowed: anything you can build, you can
describe. A node is usually a branch point but may sit mid-run, for example to place a splice or
split a segment into two lengths. A wire takes the **shortest** path between its ends (by length,
then by fewest segments), unless it has `via`: a list of node or segment ids it must pass, in
order. It then takes the shortest way that uses each in turn. A segment in `via` is run along once:
the wire does not turn back over the one it was just asked to use unless there is no other way on, as
for a stub. At a node in `via` it may turn round.

**Wire ends** are `CONNECTOR.PIN`, a splice id or the id of a loose end. Pins are numbers or names (`J1.A1`). A numbered
pin beyond the connector's `pincount` is an error. A number is a cavity however it is written:
`J1.01`, `J1.001` and `J1.1` are cavity 1, so wires there count as sharing it (a double crimp, a
crowded pin, one terminal), and the cut list, test table and bill of materials name it `J1.1`. A
name is kept as written: `J1.A1` and `J1.A01` are two pins. A style can name its cavities in order
(`pins: [T, R, S]`, format 4, below); on such a connector a name and its number are one cavity. Harness
pins in a binding are read the same way.

**Coaxial cables.** A cable of `cables` with `kind: coax` is one centre conductor in a shield that is part of
the line (format 5):

```yaml
cables:
  - { id: K1, kind: coax, type: RG316, impedance_ohm: 50, od_mm: 2.5, min_bend_mm: 15 }
wires:
  - { id: W1, from: J1.1, to: J2.1, signal: RF_IN, cable: K1 }
```

Its one wire is the centre conductor. That has no `awg`, `mm2` or `color` to give: the cable's `type` or `part`
number says what is bought. A coax has a shield without saying `shield: true`. At a connector of the category
`RF coaxial` the shield is on the shell by itself, and nothing is written for that; the shell is no pin, and is
called `J1.shell` where a test names it. At any other end (a pin header, a splice, a loose end) the shield is
terminated like that of any cable, in `shield_ends` or with a wire of `core: s`. `src/kabelschau/coax.json` has
the common types with their impedance and their makers' figures; the editor copies them into the design when a
type is chosen, and a design may give others. Its `min_bend_mm` is for a cable that is bent once, when it is
installed: one that is bent again and again needs a larger radius. Without `od_mm` the diameter of its run is not known, and nothing is
estimated for it. A connector model lists the types it is made for in `cables`, as a list or as one text with `/`
between them (`RG178/RG196`), and its `impedance_ohm`.

The checks hold a coax against the connectors it is on:

| Finding | What it says | |
|---|---|---|
| `coax-shorted` | its centre conductor and its shield are on one net | error, cannot be confirmed |
| `coax-connector` | a connector on it is not made for its type | for review |
| `coax-impedance` | its impedance and that of a connector or of the coax it goes on in differ. Not where a connector is made for its type and the figure is that of the type: RG55 has 53.5 Ω | for review |
| `coax-joint` | its centre conductor is joined in a splice | for review |
| `coax-shield` | at one end its shield goes nowhere | for review |
| `not-coax` | a wire that is not in a coax is on a connector for one | for review |

Two more are no findings to confirm. `coax-unchecked` (warning) keeps nothing from being made: the type is not in the
table, or the connector model does not say what it takes or names a cable that is not in the table, so the two could
not be held against each other. `bad-coax`
is an error where a coax has more than one centre conductor, and a warning where a `kind` is not known.

A cable without `kind` is read as before, whatever its `type` says.

**Wires twisted together** name one group in `twist`: loose wires, or cores of one cable, which may so hold
several pairs (format 5). `twists` has what else is known of a group, and only of those of which something is:

```yaml
wires:
  - { id: W1, from: J1.1, to: J2.1, signal: CAN_H, awg: 24, color: YE, twist: T1 }
  - { id: W2, from: J1.2, to: J2.2, signal: CAN_L, awg: 24, color: GN, twist: T1 }
twists:
  - { id: T1, pitch_mm: 20, pair: true }
```

`pitch_mm` is the length of one full turn. `pair: true` says that the two wires are a differential pair. Loose
wires stay what they are bought as; that they are twisted is work, not a part. A cable whose cores are all
twisted together, or that is one pair, says so itself with `twisted` and `pair`, as before. `bad-twist` (error): the
wires of a group are not in one cable, a pair has not two, or the pitch is no length. `idle-twist` (warning):
fewer than two wires are in it. For review are `twist-apart` (its wires take different ways), `pair-length` (the
two wires of a pair are cut to different lengths) and `pair-not-twisted` (two wires that are declared or named as a
differential pair are not twisted together).

Two wires between the same two places are taken for a differential pair when their pins declare it (`pair`,
`polarity`), or when their names are equal but for one of these: `_P`/`_N` or `+`/`-` at the end, `DP`/`DM` (`DN`),
`H`/`L` after CAN, `A`/`B` or `Y`/`Z` after RS485 or RS422. Supplies, grounds and the leads of a load (`LED+`, `MOTOR-`)
are never one. Wires inside a finished cable are left out.

Loose wires of a group are cut longer than their run by what their turns take up: the run times
`sqrt(1 + (pi * d / pitch)^2)`, before the allowance. `d` is the mean `od_mm` of a pair, and `od / sin(pi / n)` for n
wires. It takes the `pitch_mm` and the `od_mm` of every wire. Where one is missing nothing is added, `take_up_percent`
in the report's `twists` is null, and the drawing says that the cut lengths leave it out. Loose wires are twisted by
hand, and the drawing says so in its notes. Cores of a cable, and wires inside a finished cable, are bought as they are.

The editor writes a differential pair as a twist with `pair: true`. `pair` on a cable is still read, and says that the
whole cable is one pair. A wire that goes into or out of a cable without the others leaves its twist, and a twist with
one wire left is removed. The canvas draws the wires of a twist, and the cores of a cable that is `twisted` or a `pair`,
winding round each other. The turns drawn are not to scale: `pitch_mm` does not change them.

**One signal to several places** can be built two ways, and they are different things to make:

- a **splice** — wires joined at a point in the harness. Declare it in `splices`, give its node,
  and end each wire on it.
- a **double crimp** — two wires in one terminal. Write two wires that share a pin.

More than two wires on one pin is a warning.

**Loose ends.** A wire end that goes to no connector is declared in `loose_ends`, and the wire names it by
its id. An end that is missing, misspelt or only names a node stays an error, so none is taken for loose by
mistake. This is the one way to write a wire end without a housing, left free or soldered to something:

```yaml
topology:
  nodes: [{ id: B1 }]                     # where it is, so that its run has a length
  segments: [{ id: S1, between: [J1, B1], length_mm: 200 }]
loose_ends:
  - { id: LE1, at: B1, finish: tinned, strip_mm: 5 }
  - { id: LE2, at: B1, finish: soldered, strip_mm: 2, goes_to: cell 1 + }
  - { id: LE3, at: B1 }                   # nothing more is known of it
wires:
  - { from: J1.1, to: LE1 }
  - { from: J1.2, to: LE2 }
  - { from: J1.3, to: LE3 }
```

`at` is the node or connector it hangs at. `finish` is `cut`, `stripped`, `tinned`, `soldered` or
`insulated`; `strip_mm` the length of conductor bared (not with `cut` or `insulated`, and not added to the
cut length: the allowance is, as at any end); `goes_to` what it is joined to outside the harness, in
words. What is left out is shown as not given, never worked out. Loose ends at one node are not joined;
each is the end of one wire (or of one cable's shield, `shield_ends: [{to: LE1}]`). Two wires soldered to
one pad are two ends with the same `goes_to`: the pad joins them, not the harness.

A loose end takes no terminal, seal or housing and the bill of materials counts nothing for it. It is in the
wire ends table (`kind: loose`, with its `finish` and `goes_to`), in a table of its own on the drawing, and
in the test table under its id, with how a tester reaches it by hand (`probe`). A load may take its current
in or out at one (see "Calculations"); no contact is counted there. A reader from before
`loose_ends` reports `bad-endpoint` for each wire on one and refuses to make anything from the design, so
the format's number is not raised for it.

Older designs have a connector with one pin where a wire is soldered on, and a housing is then counted for
it. Nothing in the file tells such a one from a ring terminal, so none is changed by itself:
`kabelschau.soldered.candidates(doc)` lists the one-pin connectors, with those that speak of solder first and why one
cannot be a soldered end (it has a part number, it mates a board), and `convert(doc, connectors)` rewrites
those chosen. Each becomes a node with its id, and each wire on it ends in a loose end there, `finish: soldered`,
that `goes_to` what the connector's label said; runs, routes and lengths stay. If a confirmation would lapse by
it, nothing is changed until `accept_loss` is given. In the editor: File > More > Soldered wire ends.

**Cables.** Wires with the same `cable` are the cores of one multi-core cable, which the top-level
`cables` list describes: `{id: C1, type: "2-core 26 AWG", shield: true, twisted: true}`. A `cable`
may instead name a segment: these are loose wires, grouped by the run they were listed with, as a
converted cable list has them. Any other name is an error (`unknown-cable`). The
cores of a cable should all take the same route. A core may traverse the same chain of segments
in reverse without triggering a split warning.

The bill of materials adds up cable by what is bought: its type, and its spec, which is the number
of cores (`cores`, else the wires in it), the sizes of its cores with their unit, shield, twist and
pair. Two `Control` cables of 2 x 24 AWG and 2 x 28 AWG are two lines, each with its spec as a note,
never one line of their summed length. Cables with a `part` number are bought by it: every cable with
the same `maker` and `part` must have the same spec, else `cable-spec-conflict` (error).

**Coverings.** A segment may name what goes over the bundle there: `covering: braid`. The lengths
are totalled per covering and part number.

**Allowance.** Top-level `allowance: {per_end_mm: 10, percent: 3}` adds to every wire's length when
it is cut, and a wire's own `extra_mm` adds to that wire only (a service loop, say):

    cut = routed x (1 + percent / 100) + 2 x per_end_mm + extra_mm

## What is derived

| | |
|---|---|
| **Route** | The segments a wire runs through: the shortest path between the nodes of its two ends. |
| **Length** | The sum of `length_mm` along the route. Unknown if any segment on it has no length. |
| **Nets** | The groups of pins joined by wires and splices, named after the wires' `signal`. |
| **Segment load** | Which wires run through each segment. |
| **Cut list** | One row per wire: ends, colour, gauge, routed length, cut length, route, and the terminal at each end. The drawing and the CSV leave out the wires inside a finished assembly (`report()["prebuilt_wires"]`), which are not cut. |
| **Wire to cut** | The loose wire by part number and colour, or by gauge and colour without one, as the bill of materials buys it: no core of a cable in `cables`, which is cut with its cable (the drawing's CABLES table), and no wire inside a finished assembly. |
| **Wire ends** | `kabelschau ends`: one row per end of a wire made here with its pin, splice or loose end, terminal, seal, strip length, the other wires crimped into the same terminal, what the end is on (`kind`), and the `finish` and `goes_to` of a loose end. Then one row per empty cavity with the `plug` that closes it, where the model names one. |
| **Bundle diameter** | Per segment, from the wires' and cables' `od_mm` where given, else estimated from the wires' AWG (typical insulated diameters, packed), and the minimum bend radius: the largest `min_bend_mm` given, or 6 diameters for what gives none. The estimates are a rule of thumb, not a measurement. |
| **Calculations** | `report()["calculations"]` (`calc.py`): resistance, voltage drop and loss of each load, wire mass, and bundle diameters and bend radii, each with its sources and what is missing. In the editor: the Calculations tab. See "Calculations" below. |
| **Coverings, cables** | The length of each covering, and of each cable (its longest core), to order. |
| **Bill of materials** | `kabelschau bom`: connectors by model, terminals, seals and cavity plugs, loose wire and cable by part number, or by gauge and colour and by type and spec without one (both as cut), coverings, splices and `parts`. A terminal, seal or plug has its part number as `item` and as `part`. `missing` says what a row still lacks to be ordered. The cores of a described cable are not counted again as loose wire. A finished cable (`finished: true`; of `finished_cables`, or its ends `prebuilt` and joined by the wires inside it) is one thing to buy, noted with its ends and length; those wires are in no cut list, wire ends table or total. `refs` lists where each row is used. |
| **Labels** | One row per label with its text filled in, its kind, where it is and its distance. In the editor: **Wires > Labels** and Export > Single files > Labels to print (CSV). |
| **Test table** | `kabelschau testtable`: per net, a continuity check from its first pin to each of its others; every numbered pin without a wire is listed as `open`. `probe` says how a loose end is reached, by hand. Then one `isolated` row per net of several pins: its first pin joins no pin of another net. With the `open` rows that is every check between nets, without a row for every two of them (`report()["isolation"]`). |
| **Changes** | What a design changes against an earlier one (`changes.py`): wires, pins, parts and everything else that decides what is made, each field before and after, and the checks that are new, gone or to make again. |
| **System** | One connectivity graph of the boards and the harness (`graph.py`; `report()["system"]`): each board pin a harness pin meets, with its net on the board; each harness pin and splice, with the net it is on; each wire, with its route; the nets with every pin and wire in them; each continuity test with the wires it goes through; what joins each two boards; and the network projects the segments are labelled with. The editor's System view draws it. See "The system" below. |
| **Drawing** | `kabelschau draw`: all of the above on sheets of A3 or A4, with the layout drawn square and dimensioned. Runs are drawn in proportion where the labels leave room, but the sheets are not to scale. A segment that closes a loop is drawn dashed. See "The drawing" below. |
| **Missing for a quote** | `report()["missing_for_quote"]` (`quote.py`), and on the drawing's last sheet: what a harness maker needs and the design does not say, `{need, code, where, message, confirmed}`. Lengths, gauges and colours come from the checks, and part numbers, order lengths and open totals from the bill of materials (`missing`); then terminals left open, insulation diameters, the terminals of housings whose model names none (none is missing where the model or its family says "solder cup"), open quantities, tolerance, workmanship, part number, revision, and how many to make, which no design says. It stops nothing: whether a design may be made is `release` alone. |
| **Before an export** | `report()["readiness"]` (`readiness.py`): what an export still lacks, in four answers beside each other: whether the design may be made and how many problems are in the way; the nets the electrical rules could not decide on, and whether they were applied at all; each row of the bill of materials that cannot be ordered yet, with what it lacks (a part number, a length, a quantity) and the `needs` that say where that is given, as those of a problem do; and the review. Only the first holds something back. A row without a part number is no problem of the design. |

## Checks

Errors (the affected wire or segment is dropped from the results): duplicate or malformed ids,
unknown style, segment end or splice location; a wire end that is not a pin, splice or loose end; a
loose end with an unknown finish, a strip length where nothing is bared, or two wires (`bad-loose-end`); a
pin out of range; a wire with no route between its ends; a `via` that names nothing; a `cable` that
names neither a cable nor a run (`unknown-cable`); a `pincount` that is not a whole number from 1 (to
10000), such as `4p` (`bad-pincount`); a wire made here whose cut length is 0 mm (`zero-cut`: give a jumper
between two pins of one connector its `extra_mm`); an allowance that is not a number; a malformed terminal (`bad-terminal`); a label that names no segment or wire end, has no text, an
unknown kind or an unknown word in braces (`bad-label`); a wire of a gauge none of its
connector's listed terminals takes (`no-terminal-for-gauge`), or whose insulation none does
(`no-terminal-for-diameter`). Where a reference names nothing but is
nearly a name the design has, the message says which.

Warnings: a segment without a length (see [Ready to build](#ready-to-build)); a segment of 0 mm, or a wire of
0 mm that is cut to the allowance alone (`zero-length`); more than two wires on a pin; a splice joining
fewer than two wires; a loose end no wire is on (`idle-loose-end`); a connector with no wires; a segment no wire runs through; one net carrying signal
names that differ (`signal-conflict`, see [What a net is given as](#what-a-net-is-given-as-and-whether-that-agrees));
a segment shorter than its bundle's minimum bend radius; a cable whose cores take different
routes; wires whose `cable` names a run joining their two ends but which are routed another way
(`cable-off-run`, see below); a wire without `awg` on a connector with several terminals to choose
from (`terminal-needs-gauge`); wires that together are more copper than their shared terminal's
thickest gauge (`double-crimp-area`); wires whose insulation diameter is not given, where their terminal
takes a range (`terminal-diameter-unknown`); a label placed past the end of its segment or wire
(`label-off-run`); a wire with no `via` that could run more than one way between its ends, because
another way is as short or a length on the way is missing (`ambiguous-route`). That happens only
where runs form a loop, or two runs join the same ends; give the wire a `via`.

### What a problem says

`Design.report()["issues"]` lists every problem, none merged or left out. Beside its `level`, `code`, `where` and
`message`, and what a finding of the rules adds, a problem says:

* `blocks`: whether it keeps the design from being made. Always there.
* `needs`: what a person has to give, a list of `{kind, id, field}`. Only where something is missing or has to be
  given otherwise.
* `cause`: a name shared by all problems that come of one lack. There exactly where `needs` is.

```json
{"level": "warning", "code": "terminal-needs-gauge", "where": "fc-J1.2", "message": "...", "blocks": false,
 "cause": "wire-size:W1", "needs": [{"kind": "wire", "id": "W2", "field": "awg"}]}
```

An interface may rely on this:

* **Problems of one `cause` are one question.** A new harness of four wires between two boards has nine problems: at
  each of eight pins the terminal waits for the gauge, and four wires have neither gauge nor colour. All nine have the
  cause `wire-size:W1`, as the ninth needs what each of the others does. What the group needs is all `needs` of its
  problems together, each once.
* **What one cause needs, no other does.** So two groups never ask for the same field of the same item.
* The name is for telling causes apart. It is made of the first thing the group needs, so it is the same each time
  a design is checked and changes when that is given. Do not take it apart: `needs` says what is needed.
* A confirmed finding is no problem, but it still holds the others of its cause together.
* `kind` is the section of the format in the singular, and `id` and `field` are as written there:

  | `kind` | `field` |
  |---|---|
  | `wire` | `type`, `awg`, `mm2`, `color`, `od_mm`, `from_terminal`, `to_terminal`, `from`, `to`, `via`, `cable`, `extra_mm`, `min_bend_mm`, `part` |
  | `segment` | `length_mm`, `between`, `covering_part` |
  | `connector` | `style`, `finished_cable`; the second is no field of the file: a finished cable is to be described, with this connector as an end |
  | `style` | `mates`, `terminals`, `cables`, `part` |
  | `cable` | `type`, `shield`, `shield_ends`, `min_bend_mm`, `part` |
  | `twist` | `pitch_mm` |
  | `finished_cable` | `part`, `length_mm`, `ends` |
  | `interface` | `part`, `pins` |
  | `binding` | `pins`; its `id` is the interface |
  | `mate` | `pins`; its `id` is the two connectors, `J1-J2` |
  | `pin` | `volts`, `pull_up`; its `id` is the pin, `J1.3` |
  | `splice` | `at` |
  | `loose_end` | `at`, `finish` |
  | `load` | `supply`, `return` |
  | `label` | `text`, `where` |
  | `part` | `item`, `part` |
  | `confirmation` | `rule`, `fingerprint`, `by`, `why`: for a person to sign |
  | `review` | `by`, `why`, `fingerprint`, `rules`: for a person to sign |
  | `parent` | `revision`, `source_sha256` |
  | `design` | `kabelschau`, the version at the top of the file |

  An item that lacks its id has the `field` `id` and is itself named `""`; a part and a confirmation, which have none, are
  named by their place, `parts[0]`. There can be more kinds and fields later: show a problem whose need you do not know
  without a way to the field.
* A need names the usual field, and another may do as well. For `awg` that is `mm2`, which is named itself where the size
  is written so. The terminal's name (`from_terminal`, `to_terminal`) settles which terminal it is without a gauge or a
  diameter, but not that the wire has none: that stays a problem of its own.
* The field may hold a value already: one that cannot be read, or one that does not fit, such as a gauge no terminal of
  the housing takes.
* A problem without `needs` is a contradiction or a mistake: its message says what is wrong, and `where` and `refs` lead to
  it.
* **A design may be made exactly if no problem `blocks`**: that is `release.formal`. An error in the design blocks, and so
  does a finding until it is settled or, where it can be, confirmed. The `level` does not tell: a finding that waits for a
  person is a `warning` and blocks (`incomplete-wire`), and other warnings do not. For a release a design also has to have
  a revision of its own and a review that holds. Those are no problems: `release.needs` says them
  (see [Reviewed, released, and the next revision](#reviewed-released-and-the-next-revision)).

## Converting a point-to-point cable list

`kabelschau convert cables.yaml -o design.yaml` creates one segment per cable. Each conductor
has both `cable: K1` and `via: [K1]` for a source cable named K1. This keeps its length even
when another cable connects the same pair of connectors or a shorter path crosses other runs.
Removing `via` restores shortest-path routing. A shielded cable is also described in `cables`, with its
`type`, `shield` and `twisted`, and is then bought and cut as a cable; the wires of any other stay
loose wire. A cable of one wire with `coax: true`, or with a `type` that is a coax, is one (`kind: coax`). What
`twisted: true`, a list of pin pairs in it, or a `twist` on the wires says becomes twisted wires (`twist`). A design with
either is of format 5, any other of format 2. A wire's own `awg` or `gauge` is used before its cable's. The design is written as the editor saves it, one
item a line, so a diff of a converted file reads like one of a file saved in the editor.

For files converted before this change, `kabelschau check` warns `cable-off-run` for each affected
cable, and the editor offers **File > Review cable routes**: it shows each cable's current route
and length beside its own run and sets `via` only on the ones you tick, as one undoable step.
You can also rerun the conversion on the original cable list or add `via` by hand. Check the route and length columns in the cut
list before using it. Existing v2 designs can intentionally route a cable across several segments.

The converter stores a legacy fold request in `fold_hint` (`auto`, `up` or `down`). Once the
connectors have positions, the editor resolves the hint into a single `fold: [x, y]` point.
It also reads older conversions with `fold: true`, `fold: up` or `fold: down` directly.
Moving or removing a fold does not change `length_mm` or the wire's route.

## Network projects

Conversion assigns each segment a `network` from the same grouping as `kabelschau list`.
Cable endpoints sharing system names form a network, named after its busiest endpoint.
This keeps separate plugs on the same board together. A physical connector shared between
different networks blocks a split until the conflicting endpoint names are resolved.

`convert --split-dir` writes independent v2 designs alongside the requested whole file.
Each child carries `assembly` metadata with a shared `id`, assembly `name`, original `network`
and expected `networks`. Keep that metadata when saving edits. Segments without an `id` are given the one
they have by position in the whole design, so that `via` and labels name the same segment. Repeated splits receive separate
assembly IDs. The editor detaches duplicates so they cannot silently increase the totals.
An extra item of `parts` is bought once: it goes with the project of the `network` it names, or, naming none,
into the first project with the note `for all of <assembly>`.

Summaries use only the child designs. They recalculate routes and allowances within each
network, then concatenate the cut lists with a leading `network` column. Unknown cut lengths
stay blank and are counted separately; wires inside a finished assembly are in neither the CSV nor
the totals. Missing projects prevent full export. Duplicate or
mixed assembly members are rejected. The original whole file is unchanged by child edits.

`kabelschau summary networks --against whole.yaml` compares the projects with the design they were
split from. Wires are matched by network and id, which a split keeps, and reported as added,
removed or changed with each field that differs and what it was and is: the ends, signal, colour,
size (`awg`, `mm2`), cable, cut length, route and the terminal at each end (`from_terminal`,
`to_terminal`, as the cut list has them, so a terminal replaced on a connector model counts at every
end it is crimped on). Values are compared as what they mean: `mm2: 0.50` is 0.5. The editor's
**Assembly summary** shows the same list, from the same comparison (`kabelschau.assembly.compare`).
Networks with no project are left out.

## Format 3: the boards a harness plugs into

A design that records the boards its connectors mate is written `kabelschau: 3`: format 2 with two
more sections. Everything else is as above. A design without them is still written as format 2, so
an older Kabelschau opens it. A version that does not know a format refuses the file rather than opening it
without its boards, with one exception: **0.2.0 does not refuse it.** Its editor opens the file without the sections
it does not know and saves it without them, and its command line only warns. Do not open a file of format 3 or
later in 0.2.0. Format 2 stays readable.

```yaml
kabelschau: 3
name: fc J1 to sensor J1
styles: [...]
connectors:
  - { id: fc-J1, style: jst-sh-04 }
  - { id: sensor-J1, style: jst-sh-04 }
...
devices:                                  # the boards, as they were read
  - id: fc
    name: Flight computer
    source: { file: fc.kicad_pcb, format: kicad-pcb, version: '20241229', tool: pcbnew 9.0 }
    sources: [...]                        # when read from a board and its netlist together
    interfaces:                           # the board's connectors this design uses
      - id: fc-J1
        ref: J1
        uuid: /f0c00000-0000-4000-8000-000000000001
        footprint: Connector_JST:JST_SH_SM04B-SRSS-TB_1x04-1MP_P1.00mm_Horizontal
        part: SM04B-SRSS-TB(LF)(SN)
        maker: JST
        dnp: { kicad-pcb: false, kicad-netlist: false }   # fitted, as each file read says
        pins:                             # pin numbers are text
          - { pin: '1', net: +3V3, function: Pin_1, type: passive }
          - { pin: '2', net: /I2C_SDA, type: output, was: { type: input } }   # until a person confirms it
          - { pin: '4', nc: true }        # marked not connected on the board
          - { pin: '3', nets: [/A (fc.kicad_pcb), /B (fc.net)] }   # the board's files disagree
        mechanical: [MP, MP]              # mounting pads, not pins
bindings:                                 # which harness connector mates which board connector
  - { interface: fc-J1, connector: fc-J1, pins: { '1': 1, '2': 2, '3': 3, '4': 4 } }   # board pin: harness pin
```

An interface is a record of what the board said when it was read; only taking a revised board
([Update from boards](compatibility.md#a-revised-board-update-from-boards)) changes it.
A pin's `auto: true` says that the board's program named its net, where the name does not show it (Altium's
`NetC4_1`; KiCad's `Net-(…)` does): such a net proposes no wire and has no role.
Its pin numbers are the board's pad numbers, as text: `01`, `1` and `A1` are three pins, never one,
and each meets the harness cavity its binding maps it to, and nothing else.

`dnp` says whether the board fits the connector, as each file read says, by the file's format:
`true` where KiCad marks it Do not populate (on the board, the footprint's `dnp` attribute; in a
netlist, the symbol's `dnp` field), `false` where a file that can say so does not mark it. A board
written before KiCad 9's format (20241229), or a netlist from before Eeschema 9, cannot say, and
gives nothing. Read together: all `true` is not fitted, all `false` is fitted, both is a conflict,
and none, or no `dnp` at all (a design recorded before this was kept), is not known. Not known is
never taken for fitted or not fitted, and nothing is inferred from a part's value or its fields.

A pin's `was` holds its `function` or `type` before a revised board's was taken, where a wire meets
it. It stays until the board's pin is as it was again, and the checks report the change until a
person confirms that the harness still fits it ([What a board connector is now](#what-a-board-connector-is-now)).
The board's connector is not a harness part and is not in the bill of materials: the harness
connector bound to it is. A connector is bound to at most one interface, and an interface to at most
one connector. Deleting a connector in the editor removes its binding, and the interface if nothing
else is bound to it.

Errors: `missing-id` and `duplicate-id` for devices and interfaces; `bad-interface` (a pin with no
number, listed twice, or pins that are not a list; a `dnp` that is not `true` or `false` for each
file is only a warning, and is read as far as it can be; a pin's `nets` that is not a list);
`bad-source` (warning: a `source` that is no mapping, or `sources` that is no list of them); `bad-binding` (an interface or connector that
does not exist, an interface or connector bound twice, a board pin not on the interface, a harness
pin bound to two board pins); `pin-out-of-range` (a harness pin the connector does not have).
Warnings, for each wire end on a bound connector: `nc-pin` (it meets a pin the board marks not
connected), `board-conflict` (it meets a pin the
board's files disagree about); `dnp-unwired`, for a bound connector the board does not fit, or whose
files disagree on it, when nothing is on it (with a wire or a mate, the checks below report it); and
`format-version` when a file has devices or bindings but does not say `kabelschau: 3`.

### What a net is given as, and whether that agrees

Each net of the harness (the pins and splices its wires and mates join) is given names: by the board,
the net of each board pin it meets as the interface recorded it; by a connector's model, what it says a
pin that meets no board pin is (`signals`, or the pin's name in `pins`, where that is a ground, a supply
or a line of a bus); and by the harness, the `signal` of each of its wires. A board pin is found from a
wire end along the binding of its connector: harness pin, board pin, the net recorded for that pin.
Names are read whether or not a design has boards. Where two are not ordinarily one net, the checks
report it on the net's first wire, or on its first pin where it is only mated:

- `power-conflict` (error): one name is a ground and another a supply, or two are supplies with
  different voltages. The wiring has to be fixed.
- `net-mismatch` (warning): the names differ in another way that a person has to settle (`I2C_SDA` and
  `I2C_SCL`, `CAN_H` and `SPI_CLK`; `+5V` and `VBUS`, which does not say its voltage), two pins are both
  transmit lines, or both receive lines on a net where nothing transmits, or a pin the net meets is on
  no net, marked not connected, or on nets the board's files disagree on.
- `signal-conflict` (warning): only the signals of its wires differ, in the same sense.

These ask no one: one name written two ways (without KiCad's sheet path, so `/I2C_SDA` is `I2C_SDA`,
without case, and without a leading `+`); a ground and a ground (`GND` and `AGND`); supplies whose names
give the same voltage (`+5V`, `5V0`, `EPS_5V`); a transmit line and a receive line (`TX` or `TXD` with
`RX` or `RXD`; `MOSI` goes to `MOSI`); and names that differ only by a prefix that names the bus or a
board of the design (`I2C_SDA` and `SDA`, but not `I2C1_SDA` and `I2C2_SDA`), or name the bus or its number
after the line (`SDA_I2C7`, `SCLK_7`). `CAN_H` and `CAN_L` are written `CAN_P` and `CAN_N` as well. `VBUS` is
not taken to be 5 V: name it `VBUS_5V`, or declare its `volts`.

Names are hints, but what is declared about the pins (see
[Electrical rules](#electrical-rules-what-each-pin-is-declared-as)) lifts a conflict of theirs only where
it refutes it: both pins are declared `ground`, or both `supply-out` or `supply-in` with `volts` that
overlap. `passive`, `input` or another signal's role, or a supply without `volts`, leaves it. A pin
declared a ground or a supply is judged as that against a pin with only a name.

Where wires end on a pin of a bound connector that no board pin is bound to, and every board pin left over
is one ground or one supply, that is what it can meet, and it is judged as that. Two connectors mated as
a whole join no pins, but are reported on the first of them: `power-conflict` where a pin of one would join
a ground and a supply whichever pin it met, `net-mismatch` where the pins of one number would not agree.

Nothing about this is saved in the design: it is worked out from `devices`, `bindings` and `wires`
each time the design is checked, so in the editor after every change, when a design is opened, and
before anything is exported. Each finding lists the board pins of the net (device, interface,
reference, pin, and the wires on it), each name and where it came from (the board pin and the
board file and version it was read from, or the wire whose signal it is), and a fingerprint of
exactly that: the rule, the wires (or the mates, with no wire), each board pin with its net, type and
files, each signal, and whatever is declared about the pins.

A name's role is read from the name and the board pin's type, and only from usual names, word by word:

| Role | Names |
| --- | --- |
| ground | `GND` with any letters round it (`AGND`, `PGND`, `GNDA`, `SIG_GND`), `VSS`, `RTN`, `RETURN`, `GROUND`, `0V`; whatever supply it is named after (`5V_GND`, `GND_5V`, `VBAT_RTN`), and the negative side of one (`BAT-`, `VBAT-`) |
| supply | a voltage, `+3V3`, `3.3V`, `+5V`, `-12V`, `1V8`, `+5VA`; or a rail, `VCC`, `VDD` (and `VCCA`, `VCCIO`, `VDDA`, `VDDIO` …), `VEE`, `VPP`, `VBAT`, `VBUS`, `VSYS`, `VIN`, `VMOT`, `PWR`, `POWER`, `BAT+`, `+BATT`, `V+`; with other words round it (`EPS_5V`, `3V3_SENS`, `USB_5V`, `EPS_PWR`) |
| other | any other name |
| unknown | no net, a name the board's program made from a pin (`Net-(…)`, `unconnected-(…)`, or one recorded with `auto`), a ground or supply name on a pin whose type is a signal (`input`, `output`, `bidirectional`, `tri_state`, `open_collector`, `open_emitter`), any other name on a `power_in` or `power_out` pin, a `no_connect` pin |

A word that makes a name a signal about the rail, or at its level, makes it other: `EN`, `SENSE`, `GOOD`,
`PG`, `FB`, `REF`, `DET`, `RST`, `ADC`, `SDA` and the like (`5V_EN`, `PWR_GOOD`, `VIN_SENSE`, `LOW_BAT`,
`SDA_3V3`, `GND_SENSE`). A rail's voltage is the one its name gives (`VDD_1V8`, `VBUS_5V`). Two supplies are in
conflict only when both voltages are known and they differ; `+3V3` with `VCC` is a `net-mismatch`. A
name the table does not list is never taken for power, so a power net with an unusual name is
reported as a mismatch at most. The words are listed in `src/kabelschau/names.py`.

### What a board connector is now

More checks look at each harness connector bound to a board connector, also worked out each
time and never saved:

- `dnp-wired` (error): wires end on a harness connector whose board connector the board does not
  fit. It cannot be confirmed: the wires come off it, or the board fits it.
- `dnp-conflict` (warning): the same, where the board's files disagree on whether it is fitted.
- `pin-type-changed` (warning): a wire meets a board pin whose function or type a revised board
  changed (its `was`), reported on the wire.
- `mating-unverified` (warning): the harness connector is not known to mate the board connector:
  no housing is chosen (a plain connector stands in), the housing has another number of pins, or its
  `mates` is empty or names nothing the board's part number or footprint has
  ([Which housing](compatibility.md#kicad)). Reported on the connector.
- `unbound-pin` (warning): wires end on pins of the harness connector that no board pin is bound to, so
  what they meet is not known. One finding for the connector, on the first of the wires.

A mate on the connector counts as a wire on it does.

Each finding lists the wires on the connector (or the pin), and its fingerprint covers exactly what it
is about: for `dnp-wired` and `dnp-conflict`, the device, interface and connector, what each file says
and the wires; for `pin-type-changed`, the pin, its function and type now and `was`, and the wires;
for `mating-unverified`, the connector's housing (its model, maker, part number, `mates` and pin
count, or the plain connector's), the board connector's part number, footprint and pins, and the
binding; for `unbound-pin`, the pins, the wires, the board's pins and the binding. A different housing, part or footprint, or another binding, makes another finding, and a
confirmation of the old one is void. A reference renamed, or a board file read again, is not.

### Confirmations

A `net-mismatch` may be right: a sensor that names its pins from its own side, or a rail named two
ways on two boards; so may a pin's new type, a housing the library says nothing about, a board's
files that disagree on fitting, a wire with no gauge that is cut to fit on the vehicle, or a differential pair that
needs no twist over a few millimetres. A person who has checked it says so, and the design keeps it:

```yaml
confirmations:
  - {rule: net-mismatch, wires: [W2], fingerprint: 5e1f0c2a9b7d3e48, by: A. Tester, why: The sensor names its pins from its own side., date: '2026-12-22'}
```

A confirmation confirms exactly what was found: the finding with its `rule` and `fingerprint`. It
holds only while the checks find exactly that again. Once the wiring, a board pin's net or type, a
board's file or version, a wire's signal or what is declared about its pins changes, the finding has another fingerprint and the
confirmation is void: `confirmation-void` (warning) says so, and the finding is reported again
until it is confirmed again or fixed. A `power-conflict` or a `dnp-wired` cannot be confirmed: a
confirmation of one is void, and the error stays. `by` and `why` are needed; a confirmation without them, a rule or a
fingerprint is ignored (`bad-confirmation`, warning). Each finding is confirmed on its own: there
is no confirming all of them at once. `wires` is for the reader, and for a split, which keeps a
confirmation with the project of its wires (one naming no wire of any project stays in each).

In the editor, Problems has **Confirm…** on each finding that may be confirmed: who, and why, both
needed. Findings of one cause are in one line, which opens to them; each is still confirmed by itself. What is confirmed is listed below the problems, with **Withdraw**; a void confirmation has
**Remove**. Each is one step that can be undone. From Python,
`kabelschau.rules.confirm(doc, fingerprint, by, why, date)` returns the design with the confirmation,
and refuses `cannot-confirm`, `no-such-finding` and `bad-confirmation`.

### Ready to be made

A design may be made when it has no error of its own (the checks above), no finding of a rule that
blocks (`power-conflict`, `dnp-wired`, `finished-short`, and the electrical rules marked block below), and no finding of
a rule for review (`net-mismatch`, `signal-conflict`, `dnp-conflict`, `pin-type-changed`,
`mating-unverified`, `unbound-pin`, `domain-mismatch`, `declared-vs-board`,
`no-pull-up`, `pull-up-conflict`, `logic-high`, `logic-low`, `bend-estimate`, `finished-length`, `incomplete-finished`, `terminal-choice`, `terminal-misfit`,
`terminal-not-listed`, `terminal-conflict`, and what is still to be given,
`no-length` and `incomplete-wire`, see [Ready to build](#ready-to-build)) left unconfirmed. The MOVE-IIIa
example is such a design: three of its runs have no length and eight coax wires no gauge or colour, so
it gives no cut list until they are given or confirmed. A net with not enough data does not stop it:
it is not verified, and `kabelschau check` and Problems say so. Until then, every manufacturing output
refuses with the same
sentence, from the engine (`Design.release()`: `{formal, blocking, review, confirmed, void, summary,
message}`), such as "Not for manufacture: fix the wiring of W1 and W4 (power-conflict, which cannot
be confirmed); confirm or fix W2 (net-mismatch)." Refused, nothing is written:

| Output | When the design may not be made |
| --- | --- |
| `cutlist`, `bom`, `testtable`, `ends`; Export > Single files > Cut list, Bill of materials, Wire ends, Labels to print, Continuity test table | refused (exit 1) |
| `summary -o`; the assembly's Combined CSV | refused while any project may not be made |
| `draw`; Export > Drawing, and under Single files Manufacturing drawing and Print | `draw` refuses unless given `--draft`; the editor saves a draft (`…-drawing-draft.svg`, `…-drawing-A4-draft.zip`). Every sheet of a draft is stamped NOT FOR MANUFACTURE with what stands in the way (`2 TO FIX, 1 TO CONFIRM`), and its notes say what to do |
| Export > Formboard | a draft (`…-formboard-A4-draft.zip`), every sheet stamped |
| Export > Manufacturing package | a draft (`…-package-draft.zip`): see below |
| The design itself (Save, Save all, the YAML) | always saved, with its confirmations |
| A WireViz copy | refused while the design has errors, a `power-conflict` among them |

**The manufacturing package** is one ZIP made from one checked copy of the design: `Formboard.pdf` (1:1 on A4
or A3), `Drawing.pdf` (its sheets on A3 or A4, and each as an SVG file too if asked), `ICD.pdf` (every pin of every connector with its net, wire, far end and terminal),
`Changes.pdf` when an earlier design is given, `BOM.xlsx`, `Cutlist.csv`, `Cables.csv` (each cable to
cut, once), `Termination.csv` (the wire ends),
`Labels.csv`, `Continuity.csv` (the test table), `Source.yaml` and `manifest.json` with the SHA-256 of each.
A table has the same columns and rows as exported alone or by the command line (`tables.json`). A pin has
the same name in all of them. What is left out, and what is not to scale, is in the manifest's `notes`.
In a draft each file name but `Source.yaml` and `manifest.json` ends in `-draft`, each page is stamped,
each table has a first column NOT FOR MANUFACTURE filled in every row, and the manifest has
`status: draft` and a `warning`. If any file fails, there is no package. Opening a package in the editor
checks it against its manifest. The checksums show a file changed or lost; they do not show who made it.

`kabelschau check` prints each finding with its rule (`… (rule over-voltage)`), lists what is
confirmed, by whom and why, each net with not enough data and what it needs, how many nets the
electrical rules verified (`electrical rules: 4 net(s): 3 verified, 1 error`) and on how many the logic
levels were not checked, and ends with the same sentence, or "Ready for manufacture as far as the checks can tell."

### Reviewed, released, and the next revision

A design that may be made is **checked**. A person's review of it makes it **reviewed**, and a reviewed
design can be **released**; one that may not be made is a **draft**. The engine says which
(`Design.release()`: `state`, the `next` one and what it `needs`), and `kabelschau check` prints it. None
of the exports above asks for a review or a release.

```yaml
review:
  by: R. Viewer
  why: Compared with the pinout of both boards.
  date: '2026-12-23'
  fingerprint: d36204e732efe3eb        # of the design
  rules: e8e5644eaa414a57              # of the rules it was checked by
  exceptions:                          # the findings confirmed then, as in confirmations
    - {rule: net-mismatch, wires: [W2], fingerprint: 5e1f0c2a9b7d3e48, by: A. Tester, why: The sensor names its pins from its own side., date: '2026-12-22'}
parent:                                # the release this design is a new revision of
  name: Sensor cable
  revision: A
  source_sha256: 5b0c…                 # of the design's file in its package
  package_sha256: 91fe…
```

A review is of exactly one design, one set of rules and the exceptions confirmed then. When any of the
three is another, it is void: `review-void` (warning) says which, and it has to be reviewed again.

- `fingerprint` is of everything in the design that decides what is made: its wires, ends, terminals, the
  models its connectors use, lengths, boards and what was read from them, mates, labels, loads, name and
  title block, and every field Kabelschau does not know. Left out are where things are drawn (`pos`, `rot`,
  `exit`, `flip`, `fold`, a model's pictures, `system_view`), how far building is (a segment's `status`), the
  models no connector uses, the format's number, and `confirmations`, `review` and `parent` themselves. Moving a part voids nothing.
- `rules` is of the code that checks a design and works out its tables, so it is another id whenever a
  rule is added, taken away or changed. A newer Kabelschau may ask for a review again for a change that
  judges nothing.

A review needs `by`, `why`, `fingerprint` and `rules`, else it is ignored (`bad-review`, warning); a
`parent` needs a `revision` and one of the checksums (`bad-parent`, warning). A design needs a revision
in its title block to be reviewed, and not that of its parent. A split drops both, as no project is the
design that was reviewed; so does **Duplicate** in the editor. Both are optional, and do not make a
design format 4: an older Kabelschau keeps them as sections it does not know.

In the editor, **Review and release** (File, or the state beside the name) shows the state and what is
in the way, and takes the review: who, and why. **Release and download the package** freezes the design
as it is then, has it checked once more, and writes its package, whose manifest has the review, the
fingerprint and rules, the parent, the board files, the version of Kabelschau and an id of its connector
library, with a checksum for each file. The browser keeps each release apart from the drafts, by name
and revision. It is written once: neither an edit nor another tab writes over it. It opens read-only,
downloads as the same bytes, and can be verified against its checksums. The downloaded package is the
copy to rely on. When the browser cannot keep a release, the editor says so; a package can be added back
later.

**New revision** copies a release into a new draft with the next revision (`A`, `B`; `1.2`, `1.3`), its
`parent`, and no review. Findings confirmed stay so while the checks find exactly them. Against its
parent, a revision lists each wire that differs and how, the continuity tests to do (new, gone, or
to repeat because a wire on the way is not as it was), everything else that differs with the wires
it touches, and the changes in the bill of materials.

From Python: `kabelschau.revision.review(doc, by, why, date)` and `new_revision(doc, parent, taken)` return
`{document, issues}`, and `kabelschau.changes.difference(parent_doc, doc)` what changed, as plain data.

A split into network projects keeps each binding with its connector and each device with the
interfaces bound in that project; a device bound in none stays in every project. A WireViz copy
leaves devices and bindings out, and says so (`not-written`).

### The drawing

`kabelschau draw design.yaml --sheets FOLDER [--paper A4]` and Export > Drawing write an SVG file for each
sheet (the editor one PDF of them as well); `-o` and Export > Single files > Manufacturing drawing write all of them in one SVG, one
below the other. In code: `kabelschau.drawing.sheets(design, date, paper, releases)`, a list of `{sheet, of, network, svg}`,
and `draw(...)` with the same arguments.

- A sheet is landscape A3 (the default) or A4, with a border, a title block (name, part number, revision, date, author, length
  tolerance, workmanship, sheet n of m) and no text smaller than 2.5 mm (7 pt). Print it at 100 %.
- A design whose segments name a `network` has a set of sheets for each, then one for what is bought for all of them.
- A set starts with its layout, separate runs side by side. What is too large for a sheet is cut at a node, and both
  parts say on which sheet the other is. A connector names the sheet of its pin table, and that the sheet of its layout.
- A table goes on in the next column and on the next sheet under the same headings, and says where it comes from and
  goes. The bill of materials names the sheets each number in a circle is on, and the cut list the FIND number of each wire.
- A cable bought ready-made has one number, at each of its ends. The pin table of a connector on it has the cable's part number,
  not the housing's, and no row of cavities.
- A text too long for its place ends in "…" there and is a note in full.
- REVISIONS has what is recorded and nothing else: this revision and its state, with its review while that holds, and
  the release it was made from (`parent`). With the `releases` kept in the editor it also has their dates, who
  released them and why, and what each was made from.
- MISSING FOR A QUOTE is last (see "What is derived").

### The system

The boards, the harness and its wires are one thing, and the design holds each fact about them once.
The connectivity graph is derived from them, never written: `Design.report()["system"]`, or
`kabelschau.system.connectivity(doc)`. For the harness above:

```yaml
devices:   [{ id: fc, name: Flight computer, board: fc.kicad_pcb, instances: [fc],
              interfaces: [{ id: fc-J1, ref: J1, connector: fc-J1, pins: 4 }], connectors: [fc-J1] }, ...]
connectors: [{ id: fc-J1, device: fc, interface: fc-J1, network: null }, ...]
nodes:                       # each harness pin that has a wire or meets a board pin, and each splice
  - { id: fc-J1.2, kind: pin, connector: fc-J1, pin: '2', device: fc, interface: fc-J1,
      board_pin: { pin: '2', net: /I2C_SDA, function: Pin_2, type: passive },   # as recorded, every key
      board_net: /I2C_SDA, splice: null, at: fc-J1, network: null, net: I2C_SDA, wires: [W2],
      shields: [], mates: [] }
edges:     [{ id: W2, kind: wire, from: fc-J1.2, to: sensor-J1.3, route: [S1], length_mm: 250, cable: null,
              signal: I2C_SDA, network: null, net: I2C_SDA }, ...]
copper:    []                # what a board joins itself: { id: 'hub:SIG', kind: board, device: hub, net: SIG, nodes: [hub-J1.1, hub-J2.1] }
nets:      [{ name: I2C_SDA, nodes: [fc-J1.2, sensor-J1.3], pins: [...], splices: [], wires: [W2],
              mates: [], shields: [], signals: [I2C_SDA], devices: [fc, sensor],
              board_pins: [{ node: fc-J1.2, device: fc, interface: fc-J1, pin: '2', net: /I2C_SDA }, ...] }, ...]
tests:     [{ net: I2C_SDA, from: fc-J1.2, to: sensor-J1.3, expect: continuity, wires: [W2] }, ...]   # what each check proves
links:     [{ id: 'device:fc|device:sensor', between: [{ device: fc }, { device: sensor }],
              interfaces: [fc-J1, sensor-J1], connectors: [fc-J1, sensor-J1],
              nets: [+3V3, I2C_SDA, I2C_SCL, GND], wires: [W1, W2, W3, W4] }]
networks:  [{ name: CDH, segments: [...], nodes: [...], connectors: [...], splices: [...], wires: [...],
              devices: [...] }, ...]                  # the `network` labels of the segments
issues:    []                                         # partial-graph when the design has errors
```

A net is a group of harness pins and splices joined by wires and mates, named as in the test table.
Format 4 adds to the graph and changes nothing in it. Two pins mated pin to pin (`mates`) are joined
by an edge of `kind: mate`, not `wire`: its id is `X2.1=X3.1`, it has no route, length, cable or
signal, and says which mate it is (`mate: X2-X3`, `direction`). A net through a mate is one net, which
lists its `mates` beside its `wires`; a node lists the mates at it. Connectors mated as a whole join
no pins and make no edge. A shield terminated on a pin at one end (`shield_ends`) makes that pin a
node holding it (`shields: [W1.s]`), in the shield's net, with no edge: it joins nothing else. A
link and `path` list the `mates` on the way apart from the `wires`; a test lists only the wires. Board nets
of the same name on two boards are never joined by their name: only wires and mates join them. Devices read from
the same board files are physical boards of one design (`instances`), each with its own id, pins and
wires. A link joins two places, a place being a board or a harness connector that mates none, where
some net reaches both without passing a pin of a third; its `wires` are those on the way.
`tests` is the test table with the wires each continuity check goes through (for an `open` check, the
wires on its pin). `system.path(graph, a, b)` gives the nodes and wires from one node to another, or
`no-path` / `unknown-node`.

`copper` lists the harness pins each board joins by its own copper: pins of one board (one device, not
its other instances) that it says are on the same net, on one connector or several. A pin the board puts
on no net or on several, one not connected (`nc`, or KiCad's `no_connect` and `unconnected-(…` nets), and
the pins of a connector the board does not fit join nothing. It is apart from `edges`, and the nets, links, networks,
tests and everything made are the harness's alone. Only the electrical rules go through it, and
`system.path(graph, a, b, through=True)`, which then lists the `boards` it passes
(`{device, net, from, to}`).

`system_view` is where the editor's System view draws each board and each connector that mates no
board, in its own units. It is layout, like a connector's `pos`: moving a box changes nothing else, and
a design without it is drawn in a default arrangement. With several system networks the view frames
the boxes of each, and closes a network to one box; which are closed is not kept, and the boxes of a
closed one get no place here. A split keeps with each project the places of its own boards and
connectors; a WireViz copy leaves it out.

```yaml
system_view:
  devices: { fc: [40, 120], sensor: [360, 40], sensor-2: [360, 220] }
  connectors: { X3: [200, 320] }
```

### Electrical rules: what each pin is declared as

What a pin is, the voltages it puts on its net or is rated for, its supply domain, how it drives, the
differential pair it is half of, its pull-up and its logic levels are declared by a person, each optional. They are kept with the pin
they are about: a board pin keeps them beside what its board said, and a harness connector that mates
no board keeps them in `electrical`, a row per pin:

```yaml
devices:
  - id: fc
    interfaces:
      - id: fc-J1
        ref: J1
        pins:
          - {pin: '1', net: +3V3, type: passive, role: supply-out, volts: [3.2, 3.4], domain: 3V3}
          - {pin: '2', net: /I2C_SDA, type: passive, role: bidirectional, volts: [0, 3.6], drive: open-drain, pull_up: {volts: 3.3, domain: 3V3}}
          - {pin: '3', net: /UART_TX, role: output, volts: [0, 3.3], drive: push-pull, voh: 2.4, vol: 0.4}
          - {pin: '5', net: /CAN_P, role: bidirectional, drive: push-pull, pair: CAN, polarity: P}
connectors:
  - id: X1
    pincount: 2
    electrical: [{pin: '1', role: supply-in, volts: [3, 5.5], domain: 3V3}, {pin: '2', role: ground}]
```

| Field | Holds |
| --- | --- |
| `role` | `supply-out` (gives a supply), `supply-in` (takes one), `ground`, `output`, `input`, `bidirectional`, `passive` (passes the net on), `nc` (not to be connected) |
| `volts` | `[min, max]`, or one number for both. For a `supply-out`, an `output` and a push-pull `bidirectional` pin, what it puts on the net; for a `supply-in`, an `input` and a `bidirectional` pin, what it is rated for. For an open-drain `output`, what its net may be pulled up to; until a pull-up is declared, the net is taken to reach it |
| `domain` | the supply domain the pin belongs to, any text (`3V3`, `VBAT`) |
| `drive` | `push-pull`, `open-drain` (an open collector too) or `tri-state` |
| `pair`, `polarity` | the differential pair (any text) and which half, `P` or `N`; each needs the other |
| `pull_up` | the pull-up its board has on the net at this pin: `{volts, domain}`, what it pulls up to (either or both), or `true` where there is one and that is not known |
| `voh`, `vol` | the lowest level an `output` or `bidirectional` pin drives as a high, and the highest it drives as a low, in volts |
| `vih`, `vil` | the level an `input` or `bidirectional` pin reads as a high from, and as a low up to, in volts |

They are the person's, not the board's: reading a board again keeps them on each pin whose net has not
changed, also when its new function or type is taken (`was`), or, for a pin that moved, takes them from
the pins that had its new net, when those agree; and a split keeps them with their pins. From KiCad only one thing counts as declared: a pin whose type has
`no_connect` is `nc`; the editor says what another type (`open_collector`, `output`, `power_in`) usually
means, and declares nothing from it. A value the rules do not know is left out of them and said (`bad-pin-data`,
warning). `role` decides which rules a pin takes part in; without it, a pin is not enough data.

The rules look at each net of the harness, and follow it through a board to the other connectors its
copper joins (`copper`, above): a 5 V output on one board that reaches a 3.3 V input on another through
a third is found, on both nets (`nets`), with the board on its `path` (`boards`). Nets of the same name
on two boards, or on two instances of one board, are never joined by name. Two pins that one board's
copper alone joins are not compared: that is the board's own design. A fault is found once, at its
nearest pins, not again from every board its net runs on to, unless what was found differs. Each finding names its two pins (or one), each pin's evidence (what is declared,
or `board` for a KiCad `no_connect`; its board net, type, file and version), its net, and the `path`
between the two pins: every pin, splice and wire on the way (`system.path`), so that a finding on a net
through a splice lists each wire it passes through. A net through a mate (format 4) is one net, so
what a pin is declared as meets the pins across the mate as across a wire, and the `path` lists the
`mates` on the way (`P.1=S.2`) beside the wires. A shield terminated on a pin is held there as a wire
end is: on a pin declared `nc` it is `nc-wired`. Its fingerprint covers the rule, the wires and
boards on the path and each pin's evidence with the board files it came from; a review finding is
confirmed as above, and a change to any of it voids the confirmation. A pull-up and the logic levels are
covered only for the rules that read them, so declaring one voids no confirmation of another rule.

| Rule | Severity | Found when |
| --- | --- | --- |
| `nc-wired` | block | a wire is on a pin declared `nc` (or KiCad `no_connect`); it replaces the `nc-pin` warning for that pin |
| `supply-to-ground` | block | a supply pin (out or in) and a ground are on one net |
| `supply-conflict` | block | two `supply-out` pins whose voltages do not overlap, or whose domains differ. Of two with voltages that overlap and a domain not given, the net is `not-enough-data`: they may be two supplies that fight |
| `over-voltage` | block | a pin puts more on the net than another is rated for (`5 V on a pin rated at most 3.6 V`) |
| `under-voltage` | block | a pin puts less on the net than another is rated for |
| `drive-conflict` | block | a push-pull output with another pin that drives the net: an output or bidirectional pin, push-pull or open-drain, a supply or a ground. Open-drain pins on one net are a legal bus |
| `pair-polarity` | block | the P of a pair is joined to an N (the pair is matched by the half's `pair`, not by the net's name) |
| `domain-mismatch` | review | two pins of different supply domains, or a pull-up to another domain than a pin's, where no voltages are declared to decide it |
| `declared-vs-board` | review | what is declared about a pin is not what its board says: a pin KiCad marks `no_connect` declared otherwise, a pin on a net named like a ground declared anything but `ground`, one on a net named like a supply declared anything but a supply (`passive` and `input` too), a supply's voltages that leave out its net name's voltage |
| `no-pull-up` | review | only open-drain pins drive the net, every pin on it is declared, and none has a pull-up |
| `pull-up-conflict` | review | two pull-ups to voltages that do not overlap, or to different domains |
| `logic-high` | review | an output's high (`voh`, or on an open-drain net the lowest its pull-up pulls up to) is below the high another pin needs (`vih`) |
| `logic-low` | review | an output's low (`vol`) is above the low another pin needs (`vil`) |

A rule blocks where what is declared is wrong whatever a person says of it: a part over its rating, or
two that fight. A pull-up to more than a pin is rated for is therefore an `over-voltage`. The last four
are for review, as a person may know what the design does not hold: a pull-up on a part not listed,
the resistors' values, or a lighter load than the datasheet gives its levels at.

Each net is given a verdict, in `Design.report()["system"]["nets"][].erc`
(`{state, rules, missing, unchecked, through}`): `error` (a block finding), `review` (a review finding not confirmed),
`confirmed`, `not-enough-data` (a rule could not be decided: `missing` lists each pin and what it
needs, such as "a role" or "its voltages"), or `verified`, only when every rule could be decided and
none found anything. `through` lists the boards that carry the net on, and to which nets; a pin not
declared there holds this net back too, and its entry in `missing` names its `net`. The logic levels
are the exception to "every rule": they are optional, so while no pin on the net declares one, the rule
is named in `unchecked`, was not made, and does not hold the net back, and a net verified before they
could be declared still is. Once one pin declares `voh` or `vih` (`vol` or `vil`), the net needs the
others of that check.
A finding about a board connector (`dnp-wired`, `dnp-conflict`,
`pin-type-changed`, `mating-unverified`, `unbound-pin`) counts on each net whose wires it names or that
has a pin of the connector. Unknown is never shown as verified. The name rules (`power-conflict`,
`net-mismatch`) run on every net, whatever is declared on it; two pins the rules above block are not
reported twice.

In the editor, the System view's pin table of a board (or of a connector on no board) shows each pin's
declaration and its net's verdict; picking a pin opens its fields, and each change is checked again at
once. Problems shows each finding with its rule id, the same as `kabelschau check`; clicking one goes to
the field it needs, if it names one, or else shows the harness with the wires of its path lit. One that
goes through a board says its way.

Limits: the name rules read each net of the harness on its own, not through a board. A split's projects
are each checked with the connectors they have, so a way through a board into another project is found
only in the whole design. What lies between two connectors of a board on different nets of it (a series
resistor, a level shifter, a regulator) is not known.

## Format 4: what a format 3 reader would drop

A design is written `kabelschau: 4` when it says something an older Kabelschau would read past
without a word, losing what it means: today, the ends of a cable's shield, the names a style gives
its pins, and connectors mated with no wire (`mates`). Everything else is as in format 3. A design without them is still written as format 2 or 3,
so an older Kabelschau opens it; a format 4 file it refuses (an unknown version; 0.2.0 does not, see format 3). Formats 2 and 3 stay
readable, and a file opened in one of them is saved in it again unless something of format 4 is
added. A file that has either under an older number opens with the warning `format-version`, and is
saved as 4. `confirmations`, `review`, `parent`, `system_view` and a board connector's `dnp` do not make a design format
4: a reader that drops them keeps every wire, pin and net. Without `confirmations` it reports each
finding again, without `system_view` it lays the boxes out itself, and without `dnp` it takes each
board connector as fitted, as it did before `dnp` was read. Nor do `loads` and the figures under
"Calculations", which change no wire, pin or net.

**Format 5** is a design with `finished_cables`, a cable of `kind: coax`, or wires with a `twist`: an older
Kabelschau would cut and crimp the wires of a cable that is bought, and buy its connectors; it would ask for the
gauge of a coax, and leave wires side by side that belong twisted together. The part numbers of wires and coverings and the `network` of an extra
item do not raise the number: without them the same is made, and the bill of materials says less.

### The ends of a cable's shield

A shield joined at both ends is a wire of its cable, `core: s`, from one end to the other (above).
Any other end is listed on the cable, each on its own, in `shield_ends`:

```yaml
cables:
  - id: W1
    shield: true
    shield_ends:
      - { to: A.3 }                 # terminated on pin A.3 (or a splice id); the end is at A
      - { to: A.3, terminal: T-1 }  # ... with the terminal crimped on it, if it is not chosen
      - { at: B, insulated: true }  # insulated and left floating at B
```

An end the cable does not list is not given, and nothing is assumed of it: neither that it is
insulated nor that it is joined to anything. `at` is the node that end of the cable is at; a
terminated end is at its pin's connector or its splice's node unless it says otherwise.

A terminated end holds its pin as a wire end does, and is a conductor of its own (`W1.s`), not a
wire: no wire is cut for it, and it adds nothing to the cut list, the cable list or the runs. The pin
counts as populated (no cavity plug; one terminal, chosen as for a wire, though a shield has no size
to choose by: name it with `terminal`, or the check `terminal-needs-gauge` says so); it is a double
crimp with any wire on the same pin; it has its own row in the wire ends (`wire: W1.s`, `end:
shield`). In the nets, the pin joins the shield (`shields: [W1]`), and nothing at the cable's other
end: the test table lists a pin with only the shield on it as `open`, and a cavity at the other end
as `open` as before. The drawing lists the shield in the connector's pin table and fills its cavity.

Errors (`bad-shield`): `shield_ends` that is not a list, on a cable not marked `shield: true`, or on a
cable whose shield is already a wire; an end that is both terminated and insulated, has neither `to`
nor `at`, or a value of `insulated` that is not true or false; two ends at one node, more than two
ends, or two terminated ends (write the shield as a wire of the cable instead). A `to` that names no
pin or splice is `bad-endpoint` or `pin-out-of-range`, as for a wire; an `at` that names no node is
`unknown-node`. Warning `shield-off-end`: an end at a node where none of the cable's wires ends.

The editor has a row for each end in the inspector of any wire of the cable: not given (the end is
not in the file), insulated, or on a pin. A second end put on a pin makes the shield the wire it then
is (`core: s`) and takes `shield_ends` away; turning the shield off takes its ends with it, and says
so first. Each is one undo step.

### Pins named by their model

A housing that names its pins (a phone plug's tip, ring and sleeve; the rows of a DIN 41612 header)
lists the names in its style, cavity 1 first:

```yaml
styles:
  - { id: trs, model: 3.5 mm plug, pins: [T, R, S] }      # pincount 3, from the names
  - { id: f48, model: F48, pincount: 48, pins: [z2, b2, d2, z4] }   # cavities 5 to 48 by number
wires:
  - { id: W1, from: K.T, to: X.1 }      # K.T and K.1 are one cavity
```

A wire end names a cavity by its name or by its number: on a connector of style `trs`, `K.T` and
`K.1` are one cavity, so two wires there are a double crimp, and the cut list, test table, wire ends
and bill of materials name it `K.T`. Cavities past the names are named by their number. Without
`pins`, nothing changes: numbers are cavities and other names are pins of their own, as above. The
cavity plugs, the open rows of the test table and the drawing's pin tables go through the cavities
by their names.

Errors: `bad-pins` on the style for a list that is not a list of names, a name that is empty or has
a dot or a space, a name that is a number other than its own cavity's (`pins: [T, 1]`), a name given
to two cavities, or more names than `pincount`. `ambiguous-pin` on a wire whose end names a pin its
style gives to two cavities: the end names neither, and the error says which cavities it could be.
An end that names no cavity is `bad-endpoint`, which lists the style's names.

The editor names the pins of a model in the connector library, for every connector of that model.
Wire ends, bindings, shield ends, mates, loads and `electrical` rows stay on the cavity they were on:
one that still finds it is left as written (`K.1` stays `K.1` when cavity 1 is named `T`), and one
written by a name that changed takes the new name, or the number where the name is taken away.
`pin_at` marks may be under a cavity's name or its number; the editor writes the number.

### Connectors mated with no wire

A plug in its socket, or a ferrule put in a screw terminal, joins two connectors with no wire
between them. Each such pair is a mate, after the wires:

```yaml
mates:
  - { from: X2, to: X3, direction: both, pins: { 1: 1, 2: 2 } }   # pin to pin: X2.1 meets X3.1
  - { from: F1, to: X4, direction: forward, pins: { 1: 2 } }      # a ferrule in terminal 2
  - { from: X1, to: X2 }                                          # mated as a whole
```

Two pins mated pin to pin conduct: they are one net, so the test table checks through the mate. A
pin mated with no wire of its own is in its mate's net, takes no cavity plug, and is not listed as
`open`. A mate is no wire: it adds nothing to the cut list, the runs, the wire ends, the terminals or
the double crimps. Connectors mated as a whole, with no `pins`, join nothing, as which pin meets which
is not given; a mated connector is not `unwired-connector`. `direction` is which way the mate is drawn,
as WireViz draws its arrows: `forward` (from `from` to `to`), `back`, `both`, or `none` (the default).

Errors (`bad-mate`, on the `from` connector): a connector that is not one, a connector mated to
itself, an unknown `direction`, `pins` that is not a mapping, or a pin mated twice. A pin that is not
one of its connector's is `bad-endpoint` or `pin-out-of-range`, as for a wire. Splitting a design by
networks keeps each mate with its connectors, and refuses one across two networks.

The editor mates two connectors from the inspector of either: 1 to 1 by cavity over the pins the
smaller one has, pin by pin, or as a whole. It writes each pin by the name of its cavity, and keeps no
change that would mate a pin twice. A finding on a net with no wire in it (two boards mated directly)
is on the first pin of the net, and names the mate.

## Calculations

What the calculations need beyond the wiring is given in optional fields. They need no newer format
number: an older Kabelschau keeps them, and only leaves the calculations out.

```yaml
topology:
  segments:
    - {id: S1, between: [J1, J2], length_mm: 1000, bend_radius_mm: 25}    # the radius it is installed at
cables:
  - {id: C1, ohm_per_m: 0.05, g_per_m: 35, od_mm: 6.4, min_bend_mm: 30}
wires:
  - {id: W1, from: J1.1, to: J2.1, ohm_per_m: 0.02, g_per_m: 10, od_mm: 1.6, min_bend_mm: 25}
loads:
  - {id: LD1, name: Fan, supply: [J1.1, J2.1], return: [J2.2, J1.2], amps: 2, contact_ohm: 0.01}
```

**Whose figure counts.** `ohm_per_m` is of one conductor: a wire's own comes first, else that of the
cable it is a core of (not for the shield, `core: s`). `g_per_m`, `od_mm` and `min_bend_mm` of a cable
described in `cables` are of the whole cable and count once; figures of that kind on its cores never
stand in for them; the `od_mm` of a core is what its terminal is chosen by. A wire whose `cable` is not described is a loose wire, as in the bill of materials.
The figures are not part of what is ordered: they change no line of the bill of materials. But two
cables with one maker and part number that give different figures are `cable-spec-conflict`.

**A load** is a direct current through two pairs of pins: `supply` from the source to the load, `return`
from the load to the source. The way is followed through wires, splices and mated pins. Each wire counts
at its **cut** length, with allowance and extra; the routed length is shown beside it. `contact_ohm` is
the resistance of one contact; without it the result says contact resistance is left out. Joints at
splices are taken as having none, which the result says too. All loads draw at once, so a wire shared by two carries
both. A pin fed from the same wire with no load on it leaves that wire's current unknown: give it a
load, of `amps: 0` if it draws nothing. Wires side by side share a current in a way the design does not
say, and the format has no field for it, so those results stay unknown.

**Unknown** is null, with a list `missing` of what would be needed. A mass total is null while the mass
of any wire or cable is unknown; `known_g` is the sum of the others.

Checks: `bad-figure` (error), a figure that is not a number above 0, or a `bend_radius_mm` below 0;
`bad-load` (error), a load without two pins each way, or with a current or contact resistance that is
not a number from 0; `load-path` (warning), a load whose pins no wires join. `bend-radius` (error, cannot
be confirmed), a segment bent tighter than a given `min_bend_mm` allows; `bend-estimate` (for review,
can be confirmed), one bent tighter than the estimate for what gives none. Both count in "Ready to be made".

## How far building is

A segment may say how far building it is, in `status`: `not-started`, `arrived`, `to-crimp`,
`crimped-1side`, `crimped` or `installed`, in that order, as the cable list has them. `convert` carries
them over. Any other word is kept, shown and counted as written, without a finding; a segment without
one is counted as not given, not as not started.

```yaml
topology:
  segments:
    - {id: K01, between: [J1, J2], length_mm: 130, network: CDH, status: crimped}
```

It is what has been done, not what is to be made. So it is in no check, `Design.release()` is the same
with any status, and it is left out of the fingerprint: a review stays valid while the harness is built.
`Design.report()["build"]` (`progress.py`) has the status of each segment and the counts of each network;
a split keeps them, and the assembly summary counts each project. `kabelschau check` and `summary` print
the counts where a segment has a status. In the editor, **Tests and build > Build status** at the bottom shows, filters
and sets them, for one segment or all that are ticked. A run copied on the canvas starts without one.

## The list a system is made from

A design may keep the list its cables come from ([compatibility.md](compatibility.md#a-list-of-connections-csv)): a row
for each cable, from one board connector to another. It needs no newer format number.

```yaml
connections:
  source: {file: cables.csv}
  boards: {fc: flight-computer}                   # a board the list calls otherwise than its id in devices
  insulation: {28 AWG: 0.95}                      # od_mm of every wire of a size, where a row gives none
  rows:
    - {id: K01, from: fc.J1, to: sensor-A.J1, kind: twisted, awg: 28, length_mm: 350}
    - {id: K02, from: fc.J2, to: receiver.J1, pins: "1-4, 2-3", unread: {gauge: "28"}}
    - {id: K03, from: fc.J8, to: sensor-A.J4, awg: 28, settled: {pins: "1-1, 2-3", to: jst-zh-03}}
devices:                                          # every connector of a board, used or not
  - {id: receiver, interfaces: [{id: receiver-J1, ref: J1}]}       # no file: known by name only
```

- **A row** has what its line said: `from` and `to` are a board and its connector, `kind` is `loose`, `twisted`, `coax` or
  `finished`, then `awg` or `mm2`, `length_mm`, `od_mm`, `type`, `pins` (`straight`, or pairs) and `note`. What the list
  leaves out is not there. `unread` has the cells that could not be taken, as they were written, by their column.
- **`made`** is what was made of a row: `runs`, `ends` with `connector` and `style`, and `wires` with `id`, `from`, `to`, `nets`,
  `awg` or `mm2` and `color`. It is written when the cable is made, and stays as it is when the design changes, so that what a person
  changed can be told from what the list or a board changed. Only taking a changed list over it, change by change, brings it and its row
  up to date. Wires and runs that it names lend their number to no new one.
- **`settled`** is what a person decided of a row that would wait: `pins`, as pairs or `straight`, and `from` and `to`, the id of the
  connector model at that end. It goes before the list and the names of the nets. It goes away when the list gives the row
  other ends or pins.
- **Whether a line can be made is not in the file.** It is worked out from the design each time, as findings are:
  `Design.report()["connections"]` has each line as `made`, `waits` with its reasons, or `open`, as far as can be said without a
  library of housings, and how many are not made. What is wrong with the section itself is `bad-connections` (warning).
- **It is in no other check**: a design may be made, or not, as it would be without the list, and the list is left out of the
  fingerprint. A split puts each row with its cable, and one that is not made into the first part. A board connector that no cable meets is only a record. It raises no finding, and where a revised board
  differs there, Update from boards takes the board's unless you say otherwise.
- Another section of this name, a list of lists, is WireViz's. A file with that is read as a WireViz file.

## Not in the format yet

- How a current divides between wires that run side by side (see "Calculations").

- Connector pictures at any angle other than quarter turns.
- What a soldered end is soldered to, as something the design knows (a pad of a board, say). `goes_to` holds
  it in words. The MOVE-IIIa example still writes its six soldered ends as one-pin connectors, which the bill
  of materials counts; File > More > Soldered wire ends makes them loose ends.
- The part number of a finished cable worked out from its length: it is given with `part`, whole.

## Ready to build

A design with no problems should be one that can be cut and bought. So, besides the checks above:

- `bad-awg` (error): a wire's `awg` is not a number from 0 to 50.
- `bad-mm2` (error): a wire's `mm2` is not a number above 0. `bad-gauge` (error): a wire has both
  `awg` and `mm2`.
- `bad-core` (error): `core` is neither a whole number from 1 nor `s`, or two wires of one cable are
  the same core, or a cable's `cores` is not a whole number from 1, or is fewer than its wires or
  its highest core; a warning when the wire is in no cable, or is core `s` of a cable not marked
  `shield: true`.
- `cable-spec-conflict` (error): two cables with the same `maker` and `part` differ in cores, sizes,
  shield, twist or pair. A cable without `cores` may have more cores than the wires in it.
- `no-length` (warning, for review): a segment that wires pass through has no `length_mm`. One finding for
  the segment, with its wires; not where every wire is of a pre-built assembly whose cable has a part number.
- `incomplete-wire` (warning, for review): wires have no `awg` or `mm2`, or no `color`. One finding, on the
  first of them, for all the wires of a network that lack the same. Not missing are those of a wire inside a
  pre-built cable assembly (from one of its ends to another), or of a cable's shield, and what the cable
  gives its cores: both with a `part`, the gauge where its `type` names one (`2 x AWG 26`), the colour
  by the number of the `core`.

  Until they are given, or a person confirms one with a reason ("cut to fit on the vehicle"), the design
  gives no cut list: see [Ready to be made](#ready-to-be-made).
- `unknown-color` (warning): `color` is neither a hex colour nor known codes (`RD`, or `RD/WH`
  for a stripe).
- `unknown-key` (warning): a field that is nearly the name of a known one, such as `colour` or
  `lenght_mm`. It is ignored as written, and the message says which field was probably meant.
  Fields unlike any known one are kept and ignored without a message, so a file may carry notes of
  its own; start them with `x-` to be safe from this check.

A design with errors still gives a drawing and a formboard, to look at, but both are drafts,
stamped NOT FOR MANUFACTURE; from the command line, `draw --draft` (see
[Ready to be made](#ready-to-be-made)).

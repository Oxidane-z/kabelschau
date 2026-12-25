# All harnesses from a list of connections, made again without losing work

A design. The owner approved it on 2026-12-24, with all of [section 9](#9-decided) as proposed.
**Built so far: parts 1 to 3** of [section 11](#11-how-it-is-built-afterwards): reading the list, making its cables, and making them again when the
list or a board changes. They come with 0.3.0. The boards' outlines (part 4) come after it.

Today a person picks the two connectors of every cable. With this a list says which connectors are joined, the boards say what
is on their pins, and all harnesses are made at once. Lists and boards change, and people work on what was made. So the
question comes first: how is it all made again without undoing what a person did?

## 1. The idea in five sentences

1. The design keeps what the list said when it was read last, as it already keeps what each board said.
2. Beside each line it keeps what was made of it: which wires, on which pins, with which gauge, colour and length.
3. When the list comes again, each value is compared three ways: what was made, what the design has now, what the list wants now.
4. What only the list changed is offered, what only a person changed stays, and what both changed is asked.
5. No line, wire or value ever goes away without being shown first, and one undo takes a whole step back.

*Why keep what was made, and not mark what a person touched?* A mark has to be set by every edit there is and will be, and is
missing after an edit by hand in the file or in an older editor. A value that was kept can always be compared. It also
stays right when the rules for wires get better: the new rules are not taken for a person's change.

## 2. Who says what

| | The list | The boards | Rules, from both | A person |
|---|---|---|---|---|
| Which connectors are joined | **says** | | | may correct |
| Loose, twisted, coax or bought finished | **says** | a pair or an RF connector must agree | | may correct |
| Gauge, length, insulation, note | **says** | | | may correct |
| Pins, nets, part number, fitted or not | | **say** | | declares roles |
| Which pin goes to which pin | may say (`pins`) | | **propose**, by net names and the fixed rules | **decides** where it is open |
| The housing at each end | | | **propose**, from `mates` | **decides** where there are several or none |
| Colours | | | **propose**, as today | may change |
| Terminals | | | the engine, by gauge and insulation | may pick |
| Branch points, routes, coverings, labels, splices, places on the canvas, build status, confirmations, reviews | | | | **only a person** |

What stands in the last row is never touched by making again.

## 3. One design for the whole system

All cables of the list go into **one design**, which may hold many separate harnesses: MOVE-IIIa does already, with 7 networks. Then a
board is recorded once, the System view shows it with everything on it, and a revised board is compared once for all cables.
For making, the design is split into network projects, as today. Each takes the lines of its own cables along; made again is only the whole.

- A **line** is one cable between two board connectors.
- Two lines on one board connector share its housing, so they make one branched harness. That is no special case.
- A **board** in the list is a physical board: `sensor-A` and `sensor-B` may both come from `sensor.kicad_pcb`. Which file belongs to
  which name is asked once and kept (`devices`).
- A board **without a file** (a battery, a bought unit) is allowed. Its connector has no pins that are known, so a line to it waits
  until someone gives the housing and the pins, by hand or with a pin table.

## 4. The list

One line a cable, pasted from a spreadsheet or read from CSV. Headings in English or German, in any order, as pin tables are read.

| Column | Needed | What it holds |
|---|---|---|
| `id` | yes | The name of the cable, as on its label: `K01`. It is how a line is known again |
| `from board`, `from connector` | yes | `fc`, `J3` |
| `to board`, `to connector` | yes | `sensor-A`, `J1` |
| `kind` | | `loose`, `twisted`, `coax`, `finished` |
| `gauge` | | With its unit, in the heading or the cell: `28 AWG`, `0.5 mm²` |
| `length` | | With its unit likewise: `350 mm`. The length to be cut or ordered, along the cable |
| `insulation` | | The diameter over the insulation in mm. Without it no terminal is certain. Not needed where `type` names a wire that is known here |
| `type` | | What it is: the type of the wire (`UL1061`), the coax (`RG178`), or the finished cable's part number |
| `pins` | | Empty: by net names. `straight`: pin 1 to pin 1 and so on. Or pairs: `1-4, 2-3` |
| `note` | | Kept, shown, and never interpreted |

- The whole list is checked before anything is made. A line in doubt says why, and the others can go on.
- **An empty cell stays unknown and is named.** An empty `kind` makes separate wires and is listed as not given.
- A number without a unit, a word that could mean two things, or an `id` used twice is not taken: the line says so.
- A cell is text. No formula is run, nothing is looked up.
- A column that is not known is named and otherwise left alone.
- **The spreadsheet stays the user's.** The editor never writes into it. It can export the list as it stands in the design, so
  that the two can be brought together.

The columns are checked against the first real list. Until then they are those of made-up lists, and a heading that is not known can be said by hand.

## 5. What is certain, and what waits

A line is **certain** when all of this holds. Then it is made with the others at one press.

1. Both boards and both connectors are found, and the board fits them.
2. Each net belongs to exactly one net at the other end, by one name or by one of the fixed rules, or `pins` says it all.
3. Nets left over are only on one side. They are named. Left over on both sides, they might belong together, so the line waits.
4. For each end exactly one housing is known to mate it, with the right number of pins.
5. For each wired pin a terminal takes the wire's gauge and insulation. For a coax, the connectors are made for its type.
6. `kind` does not contradict the boards: `coax` between RF connectors, `twisted` where at least two wires go.

Every other line **waits**, in a list of its own, with its reason and the way to settle it. Reasons have stable codes, for programs:

| Code | Means | Settled by |
|---|---|---|
| `no-board`, `no-connector` | No file for the board, or no such reference on it | choosing it, or giving housing and pins |
| `not-fitted` | The board does not fit the connector | another connector, or the board |
| `names-open` | Nets that fit in more than one way, or are left over on both sides | the table of pins, as for two boards today |
| `no-housing`, `several-housings` | None known to mate, or more than one | choosing one |
| `no-terminal`, `insulation-missing` | No terminal takes this wire, or that cannot be said | gauge, insulation or housing |
| `kind-differs` | The list and the boards contradict each other | the list, or a person |
| `pin-taken` | Another line uses the pin already | the table of pins |
| `bad-line` | A cell cannot be read, an `id` is there twice, an end is missing | the list |

Which lines wait is worked out on every check and never saved, like findings. A line that waits is in the design, so
nothing is lost when the editor is closed. A design with such a line is **not complete**: the export says how many lines were not made.

**Certain is not signed.** That names agree is a hint and no proof, now as before. The checks run on what was made, and a
person confirms and reviews. An AI may read a list and make the certain lines, and signs nothing.

## 6. How a thing is known again

| Thing | Known by | If that fails |
|---|---|---|
| **Line** | its `id` | A new `id` with the two ends of one that is gone is offered as renamed. A person says yes |
| **Board** | the name in the list, tied once to a recorded board | asked |
| **Board connector** | its path in the KiCad or Altium file, which is kept, not its reference | as in Update from boards |
| **Wire** | what follows here | |

A wire carries a net, and boards move nets between pins. So within its cable a wire is known, in this order, by

1. the same nets at both ends, on the same pins: nothing changed;
2. the same nets at both ends, each there once: the same wire, on **other pins**. It keeps its id, label, gauge and colour;
3. the same pins, where a net was renamed: the same wire with **another net name**;
4. none of it: the old wire is **gone** and there is a **new** one, with a new id. An id is never used twice, as today.

Where several pins have one net, as grounds do, step 1 settles those on the same pins and the rest go in pin order.

**J1 is now another connector.** If the list says `J1`, and the board has renamed what was J1 to J7 and has a new J1, then the
list and the path contradict each other. That is always asked: is the cable meant for J7, as it was, or for the new J1?

## 7. When they disagree

The rule for every single value, with **made** what was made of it last, **design** what is there now, **list** what the list wants now:

| Since it was made | What happens |
|---|---|
| nothing changed | nothing is shown |
| only the list changed | offered, and ticked |
| only the design changed | stays. The line says "differs from the list", and that is no problem |
| both, to the same | nothing to decide, the record is brought up to date |
| both, to different values | **asked**. The design's stays unless the person takes the list's |

And for what is more than a value:

| Case | What happens |
|---|---|
| **New line** | made if it is certain, else it waits |
| **Line gone from the list** | shown, and kept unless ticked. Taken away are its wires and its run, and a housing only if nothing else uses it |
| **Wire a person took out** | stays out. The line says "without FAULT, taken out here" and offers it again |
| **Wire a person added** | never touched. If something new wants its pin, that waits |
| **Another connector at one end** | the replacement with mapped pins, by nets first: wires keep id and label, and what has no place is asked |
| **Another kind** | loose to twisted and back changes the twist only. To or from coax or finished, the cable is made anew: shown as one gone and one new |
| **Length, where a person has led the cable over branch points** | not taken by itself, as nobody can say which run grew. The line shows both lengths |
| **A board says another net** | first through Update from boards, as today. Then the lines are compared again, for wires that are possible now |
| **Something was confirmed or reviewed** | it lapses exactly where today's rules say so, because its fingerprint changes. The preview says how many will |

**An example.** `K01` was made 350 mm long, in 28 AWG, with W1 to W4. A person sets W3 to green and the length to 380 mm. Then the list comes
again with 26 AWG and 400 mm, and the sensor board has SDA and SCL swapped:

| | Made | Design | List and board | Shown |
|---|---|---|---|---|
| Gauge | 28 | 28 | 26 | offered, ticked |
| Length | 350 | **380** | 400 | asked: 380 here, 400 in the list |
| Colour of W3 | yellow | **green** | no word | stays green |
| W3 (SDA) | pin 3 | pin 3 | pin 4 | offered: W3 moves to pin 4 and stays green |

**One way of working for all of it.** Read, preview, choose, take: as Update from boards does it. The preview has three parts: *will be made or changed*,
*needs you*, and *unchanged* (only a number). Giving up changes nothing. Taking is one step that one undo takes back. If the
design has changed since the preview, nothing is done and it is compared again.

## 8. What the file gets

Optional fields, and **no new format number**. This was tried with the editor of the 0.3.0 branch: it keeps sections and fields it does not
know, in files and in drafts, and its engine says about `connections` only that it does not know it. If an older editor or a
person changes the design, the record stays as it was, so the comparison sees the change as what it is.

```yaml
connections:                                # the list, as it was read last
  source: { file: cables.csv }
  rows:
    - id: K01                               # what the line said. A cell that was empty is not here
      from: fc.J3
      to: sensor-A.J1
      kind: twisted
      awg: 28
      length_mm: 350
      made:                                 # what was made of it. A line that waits has none
        runs: [S1]
        ends: [ { connector: fc-J3, style: jst-gh-04 }, { connector: sensor-A-J1, style: jst-gh-04 } ]
        wires:
          - { id: W1, from: fc-J3.1, to: sensor-A-J1.1, nets: [+5V, VCC_5V], awg: 28, color: RD }
    - id: K08
      from: fc.J8
      to: sensor-A.J4
      settled: { pins: "1-1, 2-3", from: jst-zh-03 }        # what a person decided where the list and the boards leave it open
devices:
  - id: sensor-A
    outline: [[0, 0], [50, 0], [50, 30], [0, 30]]      # the board's edge, in mm, as seen from its top side
    cutouts: [[[20, 10], [25, 10], [25, 15]]]
    holes: [[3, 3, 3.2]]                    # x, y, diameter
    interfaces:                             # every connector of the board, also one that no cable uses
      - id: sensor-A-J1
        at: [10, 5]
        rot: 90
        side: bottom
        box: [8, 3, 12, 7]                  # its size on the board
        pin1: [9, 4]
```

- **The board's outline and the places** are decided here so that the file changes once. They are read from KiCad and Altium later (step 6). All in mm,
  x to the right, y down, from the upper left corner of the outline. An arc becomes short straight pieces, no more than 0.1 mm off.
- They are for looking at only. No length comes from them, no check reads them, and they are in no fingerprint. A moved
  connector is a *detail* in Update from boards. A board without them stays a box.
- **All connectors of a board are recorded**, not only the used ones, so that a line can be added later without the board's file. The engine takes
  that already: a recorded connector that no cable uses raises no finding.
- **Size.** A wire's record takes about 100 bytes. For a system with 250 wires and 12 boards that is well under 100 kB.

**Inside.** Python reads the list, says what is certain, and compares: data in, data out, with a token as `compare` has it. It makes new cables, as it
makes the harness between two boards today. TypeScript carries out what was chosen on what is there, with the functions the commands have already (the
replacement of a connector among them), and does the layout. New commands: `connections.read`, `connections.compare`, `connections.take`, `connections.export`. Nothing is
written twice, and there is no new command for the command line.

## 9. Decided

By the owner on 2026-12-24, all as proposed.

1. **One design for the whole system**, split only for making? **Yes.** The other way, a file for each cable, would record each board many times.
2. **Both changed a value: whose stays?** **The design's**, until a person takes the list's. What someone corrected at the bench is worth more
   than an old cell.
3. **A line gone from the list: is its cable kept?** **Yes**, until someone ticks it. A row is quickly deleted by accident.
4. **An empty `kind`:** **separate wires**, listed as "kind not given".
5. **Is the column `pins` wanted?** **Yes**, optional. Without it, each cable between boards whose nets have different names is settled by hand.
6. **Is `insulation` in the list, or asked once for each gauge?** **Both:** asked once for each gauge, and a cell goes before it.

## 10. Not in it

- No guess: nothing is chosen between two that fit, and no language model matches names.
- No branch points or bundles made from the list. A person lays them, and they stay.
- No lengths from board places, no 3D, no writing into the spreadsheet, KiCad or Altium.

## 11. How it is built afterwards

Each a pull request of its own, after approval. Each leaves an editor that is complete in itself.

1. Reading and checking the list, with the record in the file. The lines and why they wait can be seen; nothing is made.
2. Making the certain lines in one step, and settling one that waits in the table of pins there is.
3. Making again: the comparison, the preview and taking it. **Done** (2026-12-25), see [below](#what-part-3-decided).
4. The boards' outlines and places, then the views that use them.

*Done when* a made-up system of four boards and ten cables, changed in every way of [section 7](#7-when-they-disagree), keeps every change a person made. The first real
list goes through the same steps after that. For parts 1 to 3 this holds, as a test: `web/tests/commands/connectionsAgain.test.ts`, with
each case by itself in `tests/test_remaking.py`.

### What part 3 decided

The file got no field, and no other number. Where the sections above leave something open, or it came out otherwise:

- **`connections.compare` and a longer `connections.take`** are the commands. `compare` gives each change an id, as `K01:length`, and `take` gets in `choose`
  what is taken or kept of them, with the token. `connections.export` is not built: no one has asked for it yet.
- **Not answered is not kept.** What was asked and not answered is asked again when the list is read again. `keep` writes the list's value into the
  record, and from then on the line only "differs from the list".
- **An empty cell is no word.** A value the list does not give is not compared, also when it gave one before.
- **Size, insulation and type of a wire are one change**, as the diameter goes with the size. If no terminal takes the new one, it waits.
- **A cable that has to be made anew** is one change, not one gone and one new. It is offered if nobody changed the cable, else asked, and says
  what would go with it. The wires of the new one have new ids, and it stands where the old one stood.
- **A wire the list crosses otherwise by `pins`** is a new one by [section 6](#6-how-a-thing-is-known-again), as its nets are others. The old one goes only
  after a question if a person changed it.
- **A wire a person made that is just what the list wants** becomes the wire of the line, and nothing is asked.
- **Two wires never come to one pin.** A change that would do that waits, or is asked if another choice makes room. So two whole cables that swap
  their connectors in the list both wait, each for the pins of the other: a person swaps them in the design, and the record follows.
- **A wire a person twisted with those of a cable** is named, and asked about, before the cable's twist goes.
- **"J1 is now another connector"** needs the board's file beside the list, as Update from boards does not record a new connector. Without it the line
  says that the board has another name for it now. The question comes back each time until the list or a person says which.
- **A plug goes along to another connector** if nothing but the cable is on it. Else the run and the wires go to the plug that is there, or a new
  one. A plug that goes along keeps its id, `sensor-B-J3`, although it is for J4 now. The formboard shows that name, so the plug gets
  the label "for sensor-B.J4", unless a person gave it one. If others go through that run too, it waits. A terminal chosen by hand that does not fit the new housing is asked.
- **Bringing the record up to date in silence** happens only with a take that was compared. A program that calls `connections.take` without
  `choose`, as before, changes nothing of a line that is made.

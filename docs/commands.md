# Commands

<!-- Made by web/scripts/commands.mts from the command catalogue. Do not edit it: change the command, and run
     `node scripts/commands.mts` in web/. -->

Everything the editor does to a design is a command: a name and arguments, as plain JSON. A program calls the same
commands as the buttons do. This page lists them all; `catalogue()` answers the same list as data, with the
arguments of each as JSON Schema.

## Calling them

In the page of the editor, a script that runs there finds them on `window.kabelschau`:

```js
kabelschau.catalogue()
await kabelschau.execute('design.get', { sections: ['connectors', 'wires'] })
await kabelschau.executeAll([
  { id: 'wire.set', args: { id: 'W1', color: 'RD' } },
  { id: 'wire.set', args: { id: 'W2', color: 'BK' } },
])
```

It works on the design that is open. What a call changes goes in as one step, which a person can undo. If the design
was changed while the call was at work, nothing is put in, and the answer is a refusal with the code `changed`. There is
no connection to the outside: nothing is listened to, and nothing leaves the page.

In Node, the same functions take what they work with as their first argument, and answer the new design in `doc`:

```ts
import { execute } from './src/commands'
const answer = await execute({ doc, engine }, 'wire.set', { id: 'W1', color: 'RD' })
```

`doc` is a design and `engine` something with `task(op, data, file)`. The context may have more: the harnesses side by side
(`project`), and the releases kept (`releases`); see `web/src/commands/types.ts`.

## Answers

`{ ok: true, value, notes, select }`: what the command says of itself in `value`, and what a person should know in
`notes`. `{ ok: false, code, message, where, details, call }`: nothing was changed. `code` stays the same from version to
version, `message` is for people, `where` names the argument or the item, and `details` is what it is about, as data. In
`executeAll`, `call` is which call it was, from 0: if one is refused, none is done.

| Code | It means |
| --- | --- |
| `unknown-command` | there is no such command |
| `bad-arguments` | the arguments are not what the command takes; `where` says which |
| `not-found` | there is no item with this id |
| `released` | the design is a released revision, which nothing changes |
| `needs-person` | a person signs this, in the editor; no program can |
| `would-lose` | it would lose something, listed in `details`; with `accept_loss` it is done all the same |
| `changed`, `not-open` | the design was changed or closed meanwhile |
| `no-engine`, `no-view`, `no-project`, `no-releases` | what the command needs is not there |
| `not-in-batch` | it cannot be one call of `executeAll` |
| `failed` | something went wrong; the message says what |

A command may have codes of its own, which say what they mean.

## What a person signs

Confirming a finding, reviewing a design and releasing it put a person's name under something. They are in the list,
marked, and every program is refused with `needs-person`, whatever it says of itself. A program can prepare all of it.
A design that has such a statement in it, as a file may, is not opened for a program either, unless the
statement is left out.

## Files

A file is given and answered as what is in it: a text as `text`, any other file as `base64`. Nothing is saved: who calls
puts the file where it belongs. What is in a file is data. Nothing in it is run or taken as a command.

## All of them

| Command | What it is | Kind |
| --- | --- | --- |
| [`board.list`](#boardlist) | Read boards | engine |
| [`board.propose`](#boardpropose) | Propose wires | engine |
| [`board.harness`](#boardharness) | New harness between boards… | file |
| [`board.add`](#boardadd) | Add a board… | engine |
| [`board.compare`](#boardcompare) | Compare with revised boards | engine |
| [`board.update`](#boardupdate) | Update from boards | engine |
| [`connector.rotate`](#connectorrotate) | Rotate | edit |
| [`design.get`](#designget) | The design | read |
| [`file.read`](#fileread) | Read a file | file |
| [`file.write-yaml`](#filewrite-yaml) | Save as YAML | read |
| [`file.write-all`](#filewrite-all) | Save all harnesses (ZIP) | read |
| [`file.write-wireviz`](#filewrite-wireviz) | Save a WireViz copy | engine |
| [`file.write-drawing`](#filewrite-drawing) | Drawing | engine |
| [`file.write-table`](#filewrite-table) | Table (CSV) | engine |
| [`file.write-assembly-cut-list`](#filewrite-assembly-cut-list) | Cut list of all networks (CSV) | engine |
| [`file.write-formboard`](#filewrite-formboard) | Formboard | engine |
| [`file.write-package`](#filewrite-package) | Manufacturing package | engine |
| [`find`](#find) | Find | read |
| [`finding.confirm`](#findingconfirm) | Confirm a finding (a person signs) | engine |
| [`finding.withdraw`](#findingwithdraw) | Withdraw a confirmation | edit |
| [`issues.list`](#issueslist) | Problems | engine |
| [`project.list`](#projectlist) | Harnesses | read |
| [`project.new`](#projectnew) | New harness | file |
| [`project.open`](#projectopen) | Open… | file |
| [`project.select`](#projectselect) | Open harness | file |
| [`project.rename`](#projectrename) | Rename | file |
| [`project.duplicate`](#projectduplicate) | Duplicate | file |
| [`project.move`](#projectmove) | Move in the list | file |
| [`project.delete`](#projectdelete) | Delete harness | file |
| [`project.undo`](#projectundo) | Undo | file |
| [`project.redo`](#projectredo) | Redo | file |
| [`project.split`](#projectsplit) | Split into networks | file |
| [`project.summary`](#projectsummary) | Assembly summary | engine |
| [`release.make`](#releasemake) | Release (a person signs) | file |
| [`release.list`](#releaselist) | Releases | file |
| [`release.revise`](#releaserevise) | New revision | file |
| [`release.changes`](#releasechanges) | What this revision changed | engine |
| [`report.get`](#reportget) | The report | engine |
| [`review.record`](#reviewrecord) | Review this design (a person signs) | engine |
| [`review.withdraw`](#reviewwithdraw) | Withdraw the review | edit |
| [`view.reveal`](#viewreveal) | Go to | view |
| [`view.get`](#viewget) | What is on the screen | view |
| [`view.fit`](#viewfit) | Show everything | view |
| [`view.zoom`](#viewzoom) | Zoom | view |
| [`view.show`](#viewshow) | Show or hide | view |
| [`view.open`](#viewopen) | Harness or System | view |
| [`view.tool`](#viewtool) | Select or pan | view |
| [`view.look`](#viewlook) | Light or dark look | view |
| [`view.select`](#viewselect) | Select | view |
| [`view.dialog`](#viewdialog) | Open a dialog | view |
| [`view.find-part`](#viewfind-part) | Find a part | view |
| [`view.back`](#viewback) | Close | view |
| [`wire.set`](#wireset) | Change a wire | edit |

The kinds:

- `edit` makes a new design from the open one, as one step to undo
- `engine` asks the checking engine; if it changes the design, that is one step to undo
- `file` is about files, or the harnesses side by side; it is called by itself, not in `executeAll`
- `read` answers what is in the design, and changes nothing
- `view` moves what is on the screen; it needs the editor, and is called by itself

## Board

### board.list

Read boards: kind `engine`.

Says what is on KiCad or Altium boards a harness may plug into: for each board its connectors, with what each pin carries, and the connector models that mate them ("housings", best first, and why). A board has no lengths. Read this first; then board.propose or board.harness.

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `all` (true or false): true to list every part with pins, for a connector that was not recognised as one

### board.propose

Propose wires: kind `engine`.

Proposes wires between two connectors, by the names of their nets, and by rules between nets of different names that belong together. A name only ever proposes a wire: "basis" says why. "unclear" lists nets that fit in more than one way, which nothing chooses between. "sizes" are the AWG sizes a terminal of both housings takes, and "insulation_mm" the diameters over the insulation, as [from, to] in mm, where their terminals take only some. To make them, give them as "wires" to board.harness or board.add, changed as needed.

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `a` (object, needed): the first connector: one of a board as {board, ref}, or one of the open harness as {connector}
  - a connector on a board:
    - `board` (whole number, 0 or more, needed): which board, by its place in what board.list answers, from 0
    - `ref` (text, needed): the reference of the connector on that board, as J1
  - a connector of the open harness:
    - `connector` (text, needed): its id, as X1
- `b` (object, needed): the second connector: one of a board as {board, ref}, or one of the open harness as {connector}
  - a connector on a board:
    - `board` (whole number, 0 or more, needed): which board, by its place in what board.list answers, from 0
    - `ref` (text, needed): the reference of the connector on that board, as J1
  - a connector of the open harness:
    - `connector` (text, needed): its id, as X1
- `rules` (true or false): false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given

### board.harness

New harness between boards…: kind `file`.

Makes a harness between two board connectors and opens it: in place of the open harness if that is empty, otherwise beside it. Its connectors know which board pin each meets, so that the checks see what a wire joins. What is not given stays open, and the answer lists it in "missing": the length, and the gauge, insulation and colour of the wires.

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `ends` (list of object, needed): the two connectors it joins, two of them
  - `board` (whole number, 0 or more, needed): which board, by its place in what board.list answers, from 0
  - `ref` (text, needed): the reference of the connector on that board, as J1
  - `housing` (text): the id of the connector model that plugs into it, as board.list offers them, or any other model of the library with that many pins. If not given, the best match is taken; "" for none yet
- `wires` (list of object): the wires to make, each from ends[0] to ends[1]. If not given, those that board.propose proposes. A pin of ends[1] takes one wire
  - `from` (text, needed): the pin of ends[0]
  - `to` (text, needed): the pin of ends[1]
  - `color` (text): its colour, as its code: BK, RD, BU, YE, GN, WH…
  - `awg` (whole number, 0 or more): its AWG size
- `rules` (true or false): false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given
- `awg` (whole number, 0 or more): the AWG size of every wire that has none of its own
- `od_mm` (number, more than 0): the diameter over the insulation of every wire, in mm, measured or from its data sheet. A terminal takes only some: board.propose answers which in "insulation_mm", and the engine refuses another. If it is not given, whether the terminals take the wires stays open
- `colours` (true or false): true to give each wire a colour that has none of its own: the usual one of the connector's pins, black for a ground, red for a supply, and the others in turn
- `length_mm` (number, more than 0): the length of the run in mm. No board says it: if it is not given the harness has none, and cannot be made until it has
- `name` (text): its name; made of the boards and connectors if not given
- `one_board` (true or false): true where both ends are on one physical board. Two ends on one board file are otherwise on two boards of that design

### board.add

Add a board…: kind `engine`.

Adds one more board connector to the open harness, on a run of its own, and wires it to a connector the harness has: a third board, another board of a design it has already, or another connector of a board it has. As board.harness, it leaves open what is not given.

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `end` (object, needed): the board connector to add
  - `board` (whole number, 0 or more, needed): which board, by its place in what board.list answers, from 0
  - `ref` (text, needed): the reference of the connector on that board, as J1
  - `housing` (text): the id of the connector model that plugs into it, as board.list offers them, or any other model of the library with that many pins. If not given, the best match is taken; "" for none yet
  - `device` (text): which physical board it is on: the id of a board in the harness (devices in design.get) that was read from the same file, or a new id for another one. A new board named after its file if not given
  - `name` (text): what a new board is called
- `to` (text): the harness connector it is wired to, as X1. If not given, the one whose nets fit best
- `at` (text): the connector, splice or branch point its run starts from; the connector in "to" if not given
- `wires` (list of object): the wires to make, each from the harness connector to the board connector. If not given, those that board.propose proposes. A pin of the board connector takes one wire
  - `from` (text, needed): the pin of the harness connector
  - `to` (text, needed): the pin of the board connector
  - `color` (text): its colour, as its code: BK, RD, BU, YE, GN, WH…
  - `awg` (whole number, 0 or more): its AWG size
- `rules` (true or false): false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given
- `awg` (whole number, 0 or more): the AWG size of every wire that has none of its own
- `od_mm` (number, more than 0): the diameter over the insulation of every wire, in mm, measured or from its data sheet. A terminal takes only some: board.propose answers which in "insulation_mm", and the engine refuses another. If it is not given, whether the terminals take the wires stays open
- `colours` (true or false): true to give each wire a colour that has none of its own: the usual one of the connector's pins, black for a ground, red for a supply, and the others in turn
- `length_mm` (number, more than 0): the length of the run in mm. No board says it: if it is not given the harness has none, and cannot be made until it has

### board.compare

Compare with revised boards: kind `engine`.

Compares revised boards with what the open harness has recorded about them, and changes nothing. Each of "changes" has an id, what is different, the wires and tests it meets, what may be done about it ("options": keep the record, accept the board's, or follow: re-pin the harness so that each wire keeps its net) and which of them is taken if nothing is said ("default"). Where "ready" is false, "interfaces" says which connector has to be chosen, in "links". Then call board.update with the "token".

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `links` (object): which board and connector each recorded one is, where board.compare asks or found another one than it should
  - `devices` (object; each value: whole number or null): by the id of the recorded board: the board to compare it with, by its place in the list; null not to compare it
  - `interfaces` (object; each value: text): by the id of the recorded board connector: the reference it has now, or its path where two have one reference; "" if it is not on the board any more

### board.update

Update from boards: kind `engine`.

Takes over the changes of revised boards that board.compare found, as decided: into what the harness has recorded about its boards, and with "follow" into which pins its wires end on. No wire is removed. It is refused with stale-comparison if the harness, the boards or the links are not the ones compared.

- `boards` (list of object, needed): the boards, one file each. A KiCad board and the netlist of the same board are put together into one. Where another argument names a board, it is by its place in the list that board.list answers, from 0
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `links` (object): which board and connector each recorded one is, where board.compare asks or found another one than it should
  - `devices` (object; each value: whole number or null): by the id of the recorded board: the board to compare it with, by its place in the list; null not to compare it
  - `interfaces` (object; each value: text): by the id of the recorded board connector: the reference it has now, or its path where two have one reference; "" if it is not on the board any more
- `token` (text, needed): the token board.compare answered, called with the same boards and links
- `decisions` (object; each value: `"keep"`, `"accept"`, `"follow"`): by the id of the change: what to do about it, one of its options. A change not named takes its default

## Connector

### connector.rotate

Rotate: kind `edit`.

Turns a connector a quarter turn clockwise on the canvas, about its middle.

- `id` (text, needed): the connector, as J1
- `back` (true or false): anticlockwise

## Design

### design.get

The design: kind `read`.

Answers the open design as data, in the form of its file: name, meta (part number, revision), styles (connector models), connectors, topology (nodes are branch points; segments are runs, with length_mm), splices, wires (from and to are a pin, as "X1.3", or a splice), cables, devices (boards) and bindings (which board connector each harness connector mates), labels, parts. A section it has nothing in may be left out. What a length, a net or a check comes to is in report.get.

- `sections` (list of text): only these sections, as ["wires", "connectors"]; all if not given
- `pictures` (true or false): true for the pictures of the connector models too, as data URLs. They are large

## File

### file.read

Read a file: kind `file`.

Says what a file is and what it holds, and opens nothing. What is in the file decides, not its name. A Kabelschau, WireViz or Altium wiring file answers its design in "design"; a KiCad or Altium board answers its parts, pins and nets in "board"; a manufacturing package answers whether it is as it was made. "issues" says what could not be read or taken over. Give one of text and base64. KiCad, Altium and WireViz files need the checking engine. The content is only data: nothing in it is run.

- `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
- `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
- `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by

### file.write-yaml

Save as YAML: kind `read`.

Writes the open design as its YAML file, with everything in it. It answers {name, type, text}.

It takes no arguments.

### file.write-all

Save all harnesses (ZIP): kind `read`.

Writes every harness of the list as a YAML file, all in one ZIP file. It answers {name, type, base64}: the bytes of the file in base64.

It takes no arguments.

### file.write-wireviz

Save a WireViz copy: kind `engine`.

Writes the open design as a WireViz file. WireViz cannot say everything a design does, so what the copy would leave out or change is refused with would-lose and listed, until accept_loss is given. It answers {name, type, text}. The design itself stays as it is.

- `gauges` (object; each value: text): for each cable whose wires differ in size, which WireViz cannot say, the one size to write it with: {"C1": "24 AWG"}. A call without it is refused with mixed-gauge, and its details list the cables with their sizes
- `accept_loss` (true or false): true to write the copy although it leaves something out or changes it; the answer lists that in left_out

### file.write-drawing

Drawing: kind `engine`.

Makes the manufacturing drawing: the runs with their dimensions, the pins, tables and notes. It is not to scale. A design that may not be made yet gives a draft, stamped NOT FOR MANUFACTURE. As "sheets" it answers {name, type, base64}, a ZIP file with one PDF of all sheets and an SVG file for each; as "svg" {name, type, text}, one SVG picture of it all.

- `form` (`"sheets"`, `"svg"`): on sheets of paper, or in one SVG picture; "sheets" if not given
- `paper` (`"A4"`, `"A3"`): the paper of the sheets; A3 if not given

### file.write-table

Table (CSV): kind `engine`.

Writes one of the tables a harness is made from as a CSV file. Refused with not-ready while the design may not be made: issues.list says what stands in the way. It answers {name, type, text}.

- `table` (`"bom"`, `"cut_list"`, `"cables"`, `"ends"`, `"labels"`, `"test_table"`, needed): which one: bom (bill of materials), cut_list (cut list), cables (list of cables to cut), ends (wire ends table), labels (label list), test_table (test table)

### file.write-assembly-cut-list

Cut list of all networks (CSV): kind `engine`.

Writes the cut lists of all networks of a system as one CSV file, with the network in the first column. For a design that was split into networks. It answers {name, type, text}.

It takes no arguments.

### file.write-formboard

Formboard: kind `engine`.

Makes the formboard: the layout at full size, cut into sheets of paper to print at 100 % and build on. It answers {name, type, base64}: the bytes of the file in base64. The ZIP file has an SVG file for each sheet and one of the whole board. A run without a length is drawn dashed and listed in not_to_scale. A design that may not be made yet gives a draft.

- `paper` (`"A4"`, `"A3"`): the paper of the sheets; A4 if not given

### file.write-package

Manufacturing package: kind `engine`.

Makes the whole manufacturing package as one ZIP file: the formboard, the drawing, the interfaces, the bill of materials, the cut list, wire ends, labels and tests, the design itself, and a list of their checksums. It answers {name, type, base64}: the bytes of the file in base64. A design that may not be made yet gives a draft (formal is false), and every file in it says so. A package is not a release: a person makes that.

- `paper` (`"A4"`, `"A3"`): the paper of the formboard; A4 if not given
- `drawing_paper` (`"A4"`, `"A3"`): the paper of the drawing; A3 if not given
- `drawing_svg` (true or false): true to add each sheet of the drawing as an SVG file too
- `previous` (object): an earlier design, as a YAML file or a package: the package then lists what has changed against it
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by

## Find

### find

Find: kind `read`.

Finds connectors, wires, cables, signals, parts, runs ("segment"), splices and boards of the open design by a text: an id, a label, a signal, a pin, a model or a part number. Upper and lower case are the same. An id that is exactly the text comes first, then ids that start with it, then anything it is in. Each answer has the kind, the id and the item itself; the ids are what the other commands take.

- `text` (text, needed): what to look for
- `kinds` (list of `"connector"`, `"wire"`, `"cable"`, `"signal"`, `"part"`, `"segment"`, `"splice"`, `"board"`): only these kinds; all if not given
- `limit` (whole number, 1 or more): how many to answer at most, 50 if not given; "total" says how many there are

## Finding

### finding.confirm

Confirm a finding: kind `engine`, **a person signs this**.

Only a person can do this, in the editor: a program is refused with needs-person. Records that a person looked at one finding that needs a review and says why it is right. It holds only while the checks find exactly that. A program can say which findings wait for it (issues.list), or change the design so that there is none.

- `fingerprint` (text, needed): the finding, by its fingerprint in issues.list
- `by` (text, needed): the name of the person who signs
- `why` (text, needed): why it is right as it is

### finding.withdraw

Withdraw a confirmation: kind `edit`, takes something away.

Takes away a person's confirmation of a finding, which then waits for a review again. Only a person can confirm it anew.

- `fingerprint` (text, needed): the confirmed finding, by its fingerprint in "confirmed" of issues.list

## Issues

### issues.list

Problems: kind `engine`.

Has the open design checked and lists what is wrong or missing. "state" is how far it is: draft, checked, reviewed or released; "needs" says what the next step takes, and "may_be_made" whether manufacturing files are formal. An issue has a level, a code, where it is and a message. One with person_can_confirm waits for a person: a program can change the design so that it goes, but cannot confirm it. "confirmed" are the findings a person confirmed. The counts are of all issues, whatever is asked for.

- `level` (`"error"`, `"warning"`): only these
- `code` (text): only those with this code
- `where` (text): only those about this item, by its id: a wire (W3), a connector (X1, with its pins), a run (S2), a splice

## Project

### project.list

Harnesses: kind `read`.

Lists the harnesses kept side by side, in their order: the id, name, revision and size of each, and which one is open. Every other command works on the open one.

It takes no arguments.

### project.new

New harness: kind `file`.

Adds an empty harness after the open one, and opens it. It starts with the connector models of the harness that was open.

- `name` (text): its name; "Untitled harness" if not given. A number is added where another harness has that name

### project.open

Open…: kind `file`.

Opens a design from the content of a file, or from data. It takes the place of the open harness if that is empty, and otherwise becomes a new one beside it. Give one of design, text and base64. To see what a file holds without opening it, use file.read. A board is not a design: see board.list and board.harness.

- `design` (object): a design as data, as design.get and file.read answer it
- `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
- `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
- `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
- `accept_loss` (true or false): true to open a WireViz file or an Altium wiring diagram although not all of it can be taken over. Without it the call is refused with would-lose, which lists what is left out or changed
- `without_signatures` (true or false): true to leave out the review and the confirmed findings in the file. Only a person can bring those in, so a program is refused with needs-person if there are any and this is not given

### project.select

Open harness: kind `file`.

Opens another harness of the list. The commands called after it work on that one.

- `id` (text, needed): the harness, by its id in project.list

### project.rename

Rename: kind `file`.

Gives a harness of the list another name, as one step of its own undo. It need not be the open one.

- `id` (text, needed): the harness, by its id in project.list
- `name` (text, needed): the new name

### project.duplicate

Duplicate: kind `file`.

Adds a copy of a harness after it, named "… copy", and opens the copy. The copy is a design of its own: it has no review, and is no revision of a release.

- `id` (text, needed): the harness, by its id in project.list

### project.move

Move in the list: kind `file`.

Moves a harness to where another one is in the list. Only the order changes.

- `id` (text, needed): the harness, by its id in project.list
- `to` (text, needed): the id of the harness whose place it takes

### project.delete

Delete harness: kind `file`, takes something away.

Deletes a harness from the list, with its undo. It cannot be brought back. The editor always has one open: after the last one is deleted there is an empty one.

- `id` (text, needed): the harness, by its id in project.list
- `accept_loss` (true or false): true to delete a harness that has something in it; without it that is refused with would-lose

### project.undo

Undo: kind `file`.

Takes back the last step made in the open harness, whoever made it, a person or a program.

It takes no arguments.

### project.redo

Redo: kind `file`.

Makes again the step that undo took back last in the open harness.

It takes no arguments.

### project.split

Split into networks: kind `file`.

Makes a harness of its own of each network of the open design, and adds them to the list. The open design stays as it is. For a design whose runs name the network they are in, as a converted cable list does.

It takes no arguments.

### project.summary

Assembly summary: kind `engine`.

Sums up all networks of the system the open design is one of: connectors, runs, wires and length of each, the wires to cut, what is missing, whether all may be made, and, if the design they were split from is still in the list, what has changed against it.

It takes no arguments.

## Release

### release.make

Release: kind `file`, **a person signs this**.

Only a person can do this, in the editor: a program is refused with needs-person. Freezes the open design, which has to be reviewed, with its manufacturing package, and keeps both. A release is never changed or written over. It answers the package as {name, type, base64}, a ZIP file: that is the copy to rely on.

It takes no arguments.

### release.list

Releases: kind `file`.

Lists the releases kept, newest first: the name, revision, date, who reviewed it and why, and the checksums of its package.

It takes no arguments.

### release.revise

New revision: kind `file`.

Makes a new design from a release, with the next revision, and opens it. The release stays as it is. The new one has no review; findings confirmed stay confirmed while the checks find exactly them.

- `revision` (text, needed): the revision of the release to start from, as in release.list
- `name` (text): the name of the release; that of the open design if not given

### release.changes

What this revision changed: kind `engine`.

Compares the open design with the release it was made from: the wires, tests, parts and other items added, removed or changed. The release has to be kept here.

It takes no arguments.

## Report

### report.get

The report: kind `engine`.

Has the open design checked and worked out, and answers that: issues, release (whether it may be made), nets, cut_list (the length of each wire), bom (what to buy), test_table (continuity), ends (what to crimp), segments (bundle diameters), calculations (voltage drop, mass) and more. It is large: ask for the sections needed. For the issues alone, issues.list says more.

- `sections` (list of `"issues"`, `"release"`, `"nets"`, `"routes"`, `"segment_load"`, `"double_crimps"`, `"cut_list"`, `"prebuilt_wires"`, `"cut_cables"`, `"cut_summary"`, `"segments"`, `"coverings"`, `"cables"`, `"bom"`, `"test_table"`, `"isolation"`, `"ends"`, `"plugs"`, `"labels"`, `"system"`, `"calculations"`, `"missing_for_quote"`, `"build"`): only these sections; all if not given

## Review

### review.record

Review this design: kind `engine`, **a person signs this**.

Only a person can do this, in the editor: a program is refused with needs-person. Records that a person reviewed the open design as it is now, in place of a review before. It has to be free of errors, with every finding confirmed and a revision of its own; "needs" in issues.list says what is missing. The review holds only while the design stays as it is.

- `by` (text, needed): the name of the person who signs
- `why` (text, needed): what was reviewed, and why it is right

### review.withdraw

Withdraw the review: kind `edit`, takes something away.

Takes the review of a person out of the open design, which then has to be reviewed again before a release.

It takes no arguments.

## View

### view.reveal

Go to: kind `view`.

Goes to something in the harness: selects it, opens the inspector on it, and brings it into view if it is out of view or too small to read. From the System view it goes to the harness.

- `target` (text or null or object, needed): what to go to: an id as the problems name it; an item as {kind, id}; the way of some wires as {wires}; null to select nothing
  - either:
    - `kind` (`"connector"`, `"node"`, `"segment"`, `"wire"`, `"splice"`, `"loose"`, `"pin"`, needed): what it is
    - `id` (text, needed): as J1; a pin as J1.3
  - either:
    - `wires` (list of text, needed): the wires to light
    - `mates` (list of text): two pins mated without a wire, as J1.1=J2.1
- `inspect` (true or false): false to leave the inspector closed if it is
- `zoom` (`"fit"`, `"if-hidden"`, `"none"`): fit: as large as it goes; none: leave the view as it is; if-hidden if not given: only where it is needed

### view.get

What is on the screen: kind `view`.

Says what the person has on the screen: the view, what is selected or lit, the zoom, what is shown beside the canvas, and the open dialog.

It takes no arguments.

### view.fit

Show everything: kind `view`.

Shows the whole harness as large as it goes. In the System view, the whole system.

- `group` (true or false): true for only what is joined to the selection

### view.zoom

Zoom: kind `view`.

Zooms about the middle of the view. Give one of to and by.

- `to` (number, more than 0): the zoom; 1 is 100 %
- `by` (number, more than 0): times the zoom there is; 1.25 is a step closer

### view.show

Show or hide: kind `view`.

Shows or hides what stands beside the canvas, the pin tables of every connector, or the harness at true length.

- `what` (`"inspector"`, `"parts"`, `"harnesses"`, `"pin-tables"`, `"true-length"`, needed): parts and harnesses share one place: showing one hides the other
- `on` (true or false): true to show, false to hide; the other of the two if not given

### view.open

Harness or System: kind `view`.

Goes to the harness (its connectors, runs and wires) or to the system (the boards, and what joins them).

- `view` (`"harness"`, `"system"`, needed): which

### view.tool

Select or pan: kind `view`.

What dragging on the canvas does: select, or move the view.

- `tool` (`"select"`, `"hand"`, needed): which

### view.look

Light or dark look: kind `view`.

The colours of the page.

- `look` (`"light"`, `"dark"`, needed): which

### view.select

Select: kind `view`.

Selects connectors and nodes together, to be moved, lined up, copied or deleted. The view stays as it is: view.reveal goes to one item, of any kind.

- `ids` (list of text): connectors and nodes, as J1 and B1; none to select nothing
- `all` (true or false): true for all of them

### view.dialog

Open a dialog: kind `view`.

Opens a dialog for the person, in place of the one that is open, or closes it. A person reviews and releases in "releases".

- `dialog` (`"help"`, `"library"`, `"releases"`, `"package"`, `"pin-table"`, `"soldered-ends"`, `"route-fixes"`, `"none"`, needed): which; none to close

### view.find-part

Find a part: kind `view`.

Opens the parts, with the cursor in their search.

It takes no arguments.

### view.back

Close: kind `view`.

Closes what is on top, one thing at a time, as Escape does: the dialog, True length, a menu, what is lit, then the selection.

It takes no arguments.

## Wire

### wire.set

Change a wire: kind `edit`.

Changes what is given of one wire and leaves the rest. null, or an empty text, takes a value away.

- `id` (text, needed): the wire, as W1
- `signal` (text or null): the name of its signal
- `color` (text or null): a colour code, as RD or GNYE
- `awg` (number or null): its size as AWG; a wire has this or mm2, not both
- `mm2` (number or null): its size as a cross-section in mm²
- `cable` (text or null): the id of the cable it is a core of
- `via` (list of text or null): ids of the nodes and segments it has to pass, in order; none for the shortest way
- `extra_mm` (number or null): length added to the way it takes, in mm
- `from_terminal` (text or null): part number of the terminal at its first end, in place of the one chosen by size
- `to_terminal` (text or null): the same at its other end

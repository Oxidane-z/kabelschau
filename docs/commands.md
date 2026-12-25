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
`notes`. `select` is what the editor selects when a person gives the command, mostly what was made; `null` is nothing.
For a program it only says so, and what is selected on the page stays as it is, but for what is gone: call `view.reveal`
or `view.select` to show it to a person. `{ ok: false, code, message, where, details, call }`: nothing was changed. `code` stays the same from version to
version, `message` is for people, `where` names the argument or the item, and `details` is what it is about, as data. In
`executeAll`, `call` is which call it was, from 0, and the message begins with it, as `calls[1] (wire.set)`: if one is
refused, none is done.

| Code | It means |
| --- | --- |
| `unknown-command` | there is no such command |
| `bad-arguments` | the arguments are not what the command takes; `where` says which |
| `not-found` | there is no item with this id |
| `released` | the design is a released revision, which nothing changes |
| `needs-person` | a person signs this, in the editor; no program can. The message says what a program can do in its place |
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
| [`cable.set`](#cableset) | Change a cable | edit |
| [`cable.shield`](#cableshield) | Say whether a cable is shielded | edit |
| [`cable.shield-end`](#cableshield-end) | Say what a shield does at one end | edit |
| [`cable.figures`](#cablefigures) | Give the figures of a cable | edit |
| [`coax.types`](#coaxtypes) | Types of coaxial cable | read |
| [`connections.read`](#connectionsread) | Read a list of connections | engine |
| [`connections.compare`](#connectionscompare) | Compare the cables with a list | engine |
| [`connections.take`](#connectionstake) | Take a list of connections | engine |
| [`connector.add`](#connectoradd) | Add a connector | edit |
| [`connector.set`](#connectorset) | Change a connector | edit |
| [`connector.rotate`](#connectorrotate) | Rotate | edit |
| [`connector.connect`](#connectorconnect) | Wire to another connector | edit |
| [`connector.delete`](#connectordelete) | Delete connector | edit |
| [`connector.replacement`](#connectorreplacement) | What another model would do | read |
| [`connector.replacement-check`](#connectorreplacement-check) | What the checks make of another model | engine |
| [`connector.replace`](#connectorreplace) | Replace with another model | edit |
| [`connector.faces`](#connectorfaces) | Both faces of a connector | read |
| [`design.rename`](#designrename) | Rename the design | edit |
| [`design.set`](#designset) | Change the title block | edit |
| [`design.allowance`](#designallowance) | Change the cut allowance | edit |
| [`design.route-fixes`](#designroute-fixes) | Find wires beside their run | engine |
| [`design.fix-routes`](#designfix-routes) | Send wires along their run | engine |
| [`design.remove-unread`](#designremove-unread) | Remove what was kept and not used | edit |
| [`design.get`](#designget) | The design | read |
| [`design.readiness`](#designreadiness) | What an export still lacks | engine |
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
| [`finished.add`](#finishedadd) | Say that a cable is bought finished | edit |
| [`finished.set`](#finishedset) | Change a finished cable | edit |
| [`finished.delete`](#finisheddelete) | Made here, not bought finished | edit |
| [`issues.list`](#issueslist) | Problems | engine |
| [`items.delete`](#itemsdelete) | Delete | edit |
| [`items.duplicate`](#itemsduplicate) | Duplicate | edit |
| [`items.move`](#itemsmove) | Move | edit |
| [`items.align`](#itemsalign) | Line up | edit |
| [`label.add`](#labeladd) | Add a label | edit |
| [`label.set`](#labelset) | Change a label | edit |
| [`label.wire-ends`](#labelwire-ends) | Label the wire ends | edit |
| [`label.delete`](#labeldelete) | Remove a label | edit |
| [`layout.tidy`](#layouttidy) | Tidy up the layout | edit |
| [`load.add`](#loadadd) | Add load | edit |
| [`load.set`](#loadset) | Change a load | edit |
| [`load.delete`](#loaddelete) | Remove load | edit |
| [`loose.add`](#looseadd) | Add a wire with a loose end | edit |
| [`loose.set`](#looseset) | Change a loose end | edit |
| [`loose.join`](#loosejoin) | Put a loose end in a connector | edit |
| [`loose.delete`](#loosedelete) | Delete with its wire | edit |
| [`loose.candidates`](#loosecandidates) | Find connectors that are soldered ends | engine |
| [`loose.from-connectors`](#loosefrom-connectors) | Make connectors soldered wire ends | engine |
| [`mate.set`](#mateset) | Mate two connectors | edit |
| [`mate.delete`](#matedelete) | Remove the mate | edit |
| [`node.add`](#nodeadd) | Add a branch node | edit |
| [`node.delete`](#nodedelete) | Delete node | edit |
| [`part.give`](#partgive) | Give a part number | edit |
| [`pin.declare`](#pindeclare) | Declare what a pin carries | edit |
| [`pins.read-table`](#pinsread-table) | Read a pin table | engine |
| [`pins.import-table`](#pinsimport-table) | Import a pin table | engine |
| [`project.list`](#projectlist) | Harnesses | read |
| [`project.new`](#projectnew) | New harness | file |
| [`project.open`](#projectopen) | Open… | file |
| [`project.example`](#projectexample) | Load an example | file |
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
| [`segment.add`](#segmentadd) | Add a segment | edit |
| [`segment.set`](#segmentset) | Change a segment | edit |
| [`segment.fold`](#segmentfold) | Fold this run | edit |
| [`segment.unfold`](#segmentunfold) | Remove the fold | edit |
| [`segment.delete`](#segmentdelete) | Delete segment | edit |
| [`segments.status`](#segmentsstatus) | Say how far building is | edit |
| [`splice.add`](#spliceadd) | Add splice here | edit |
| [`splice.set`](#spliceset) | Change a splice | edit |
| [`splice.delete`](#splicedelete) | Delete splice | edit |
| [`style.add`](#styleadd) | New model | edit |
| [`style.set`](#styleset) | Change a model | edit |
| [`style.terminal`](#styleterminal) | Change a terminal of a model | edit |
| [`style.terminal-delete`](#styleterminal-delete) | Remove a terminal of a model | edit |
| [`style.pin-names`](#stylepin-names) | Name the pins of a model | edit |
| [`style.delete`](#styledelete) | Delete model | edit |
| [`style.take`](#styletake) | Take a model from the library | edit |
| [`style.catalogue-figures`](#stylecatalogue-figures) | Take the catalogue's figures | edit |
| [`style.place`](#styleplace) | Take a model and add a connector | edit |
| [`system.place`](#systemplace) | Place boxes in the System view | edit |
| [`twist.set`](#twistset) | Change a twist | edit |
| [`view.reveal`](#viewreveal) | Go to | view |
| [`view.get`](#viewget) | What is on the screen | view |
| [`view.fit`](#viewfit) | Show everything | view |
| [`view.zoom`](#viewzoom) | Zoom | view |
| [`view.show`](#viewshow) | Show or hide | view |
| [`view.dock`](#viewdock) | Open a table | view |
| [`view.open`](#viewopen) | Harness or System | view |
| [`view.tool`](#viewtool) | Select or pan | view |
| [`view.look`](#viewlook) | Light or dark look | view |
| [`view.select`](#viewselect) | Select | view |
| [`view.dialog`](#viewdialog) | Open a dialog | view |
| [`view.find-part`](#viewfind-part) | Find a part | view |
| [`view.back`](#viewback) | Close | view |
| [`wire.add`](#wireadd) | Add a wire | edit |
| [`wire.set`](#wireset) | Change a wire | edit |
| [`wire.detach`](#wiredetach) | Detach an end of a wire | edit |
| [`wire.pair`](#wirepair) | Pair two wires | edit |
| [`wire.unpair`](#wireunpair) | Take a wire out of its pair | edit |
| [`wire.delete`](#wiredelete) | Delete wire | edit |
| [`wire.types`](#wiretypes) | Types of wire | read |
| [`wire.coax`](#wirecoax) | Make a wire a coax | edit |
| [`wire.uncoax`](#wireuncoax) | Make a coax a loose wire | edit |
| [`wire.figures`](#wirefigures) | Give the figures of a wire | edit |
| [`wire.share-figures`](#wireshare-figures) | Give the other wires of this size its figures | edit |
| [`wires.set`](#wiresset) | Change several wires | edit |
| [`wires.find`](#wiresfind) | Find wires | engine |
| [`wires.set-rows`](#wiresset-rows) | Change wires row by row | edit |
| [`wires.twist`](#wirestwist) | Twist together | edit |
| [`wires.untwist`](#wiresuntwist) | Untwist | edit |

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

Makes a harness between two board connectors and opens it: in place of the open harness if that is empty, otherwise beside it. Its connectors know which board pin each meets, so that the checks see what a wire joins. What is not given stays open, and the answer lists it in "missing": the length, and the gauge, insulation and colour of the wires. Between two connector models for coaxial cable (category "RF coaxial") each wire is the centre conductor of a coax of its own, and has no gauge, insulation or colour. The type of the coax is given only where one known type alone fits both, and is otherwise in "missing".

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
  - `net` (text): as board.propose answers it. It may be left in, and is not read
  - `other` (text): as board.propose answers it. It may be left in, and is not read
  - `basis` (text): as board.propose answers it. It may be left in, and is not read
- `rules` (true or false): false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given
- `twist_pairs` (true or false): false to leave wires side by side that a board declares as the two halves of a differential pair ("pair" and "polarity" of its pins). Otherwise such two are twisted together and marked as a pair. True if not given
- `type` (text): what kind of wire every one is, as UL1061. With its size it brings the diameter over the insulation and the other figures that are known of it: as wires of the open design have them, or from the data sheet of a type that wire.types lists
- `awg` (whole number, 0 or more): the AWG size of every wire that has none of its own
- `od_mm` (number): the diameter over the insulation of every wire, in mm, above 0, measured or from its data sheet. Where a type is given it is that of the size in awg, and need not be given if it is known. A terminal takes only some: board.propose answers which in "insulation_mm", and the engine refuses another. If it is not given, whether the terminals take the wires stays open
- `colours` (true or false): true to give each wire a colour that has none of its own: the usual one of the connector's pins, black for a ground, red for a supply, and the others in turn
- `length_mm` (number, more than 0): the length of the run in mm. No board says it: if it is not given the harness has none, and cannot be made until it has
- `name` (text): its name; made of the boards and connectors if not given
- `one_board` (true or false): true where both ends are on one physical board. Two ends on one board file are otherwise on two boards of that design

### board.add

Add a board…: kind `engine`.

Adds one more board connector to the open harness, on a run of its own, and wires it to a connector the harness has: a third board, another board of a design it has already, or another connector of a board it has. As board.harness, it leaves open what is not given. Between two connector models for coaxial cable (category "RF coaxial") each wire is the centre conductor of a coax of its own, and has no gauge, insulation or colour. The type of the coax is given only where one known type alone fits both, and is otherwise in "missing".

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
  - `net` (text): as board.propose answers it. It may be left in, and is not read
  - `other` (text): as board.propose answers it. It may be left in, and is not read
  - `basis` (text): as board.propose answers it. It may be left in, and is not read
- `rules` (true or false): false to propose wires only between nets of one name, and not between nets of different names that belong together by a rule, as TX to RX. Only counts where wires are not given; true if not given
- `twist_pairs` (true or false): false to leave wires side by side that a board declares as the two halves of a differential pair ("pair" and "polarity" of its pins). Otherwise such two are twisted together and marked as a pair. True if not given
- `type` (text): what kind of wire every one is, as UL1061. With its size it brings the diameter over the insulation and the other figures that are known of it: as wires of the open design have them, or from the data sheet of a type that wire.types lists
- `awg` (whole number, 0 or more): the AWG size of every wire that has none of its own
- `od_mm` (number): the diameter over the insulation of every wire, in mm, above 0, measured or from its data sheet. Where a type is given it is that of the size in awg, and need not be given if it is known. A terminal takes only some: board.propose answers which in "insulation_mm", and the engine refuses another. If it is not given, whether the terminals take the wires stays open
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

## Cable

### cable.set

Change a cable: kind `edit`.

Says what a cable is, and leaves the rest. null, or an empty text, takes a value away. Its shield has commands of its own, and its diameter, bend radius and mass are given with cable.figures.

- `id` (text, needed): the cable, as C1
- `kind` (`"coax"`, `null`): coax for a coaxial cable: one centre conductor, in a shield that is part of the line. It has to have one wire, which then has no gauge or colour (wire.coax says more). null for any other cable
- `type` (text or null): what it is, as 2-core shielded. For a coax, its type, as RG316: one that coax.types lists brings its impedance, diameter and least bend radius with it, in place of those of the type before. What was given otherwise stays, and a note says so
- `impedance_ohm` (number or null, more than 0): of a coax: its nominal impedance, in ohm
- `twisted` (true or false): whether its cores are twisted
- `pair` (true or false): whether its two cores are a differential pair
- `maker` (text or null): who makes it
- `part` (text or null): its part number, to order it by
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### cable.shield

Say whether a cable is shielded: kind `edit`.

Says that a cable has a shield, or has none. What the shield does at each end goes with it. A coax always has one, which cannot be taken away.

- `id` (text, needed): the cable, as C1
- `on` (true or false, needed): whether it has one
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### cable.shield-end

Say what a shield does at one end: kind `edit`.

Says what the shield of a cable does where the cable ends: on a pin or splice, insulated and left floating, or not given. A shield that is on a pin at both ends is a wire of the cable (core s): with the second end that wire is made, and value.wire is its id. At a connector for coaxial cable the shield of a coax is on the shell by itself, and nothing is said of that end.

- `id` (text, needed): the cable, as C1
- `at` (text, needed): the end of the cable: the connector or node its wires end at, as J1. An empty text for an end that a file gives no place
- `on` (text): the pin or splice it is on, as J1.3 or SP1
- `insulated` (`true`): true if it is cut back and insulated there
- `not_given` (`true`): true to take away what is said of this end
- `terminal` (text or null): part number of the terminal crimped on it, where it is on a pin

### cable.figures

Give the figures of a cable: kind `edit`.

Gives what the calculations need of one cable. From its datasheet or a measurement: what is not known is left out, and shown as unknown or estimated. null takes a value away.

- `id` (text, needed): the cable, as C1
- `ohm_per_m` (number or null, more than 0): resistance of each core (not the shield), in ohm per metre
- `g_per_m` (number or null, more than 0): mass of the whole cable, in grams per metre
- `od_mm` (number or null, more than 0): outer diameter of the whole cable over its insulation, in mm
- `min_bend_mm` (number or null, more than 0): the least radius the whole cable may be bent to, in mm

## Coax

### coax.types

Types of coaxial cable: kind `read`.

Lists the types of coaxial cable whose figures are known here: type is the name that wire.coax and cable.set take, "also" has other names of the same cable, impedance_ohm its impedance, od_mm its diameter, min_bend_mm the least radius it may be bent to, and source the data sheet they are from. A figure that is left out is not known here. With a connector or a wire, "fits" says of each type whether the connectors for coaxial cable there are made for it: true, false, or null where a connector model does not say. value.connectors are those, with what each model is made for as its maker writes it. A design may use any other type too.

- `connector` (text): only this connector is asked about, as J1
- `wire` (text): the connectors at both ends of this wire are asked about, as W1

## Connections

### connections.read

Read a list of connections: kind `engine`.

Reads a list of the cables of a system and says what connections.take would do with it, and changes nothing. The list has a line for each cable: its id, the board and connector it comes from, the board and connector it goes to, and any of kind (loose, twisted, coax, finished), wire size, length, insulation, type, pins and note. Headings are known in English and German. A size or length needs its unit, in the heading or in the cell. value.lines has each line with its state: certain (all that is needed to make it is known), waits, or made. "reasons" are all that is open on a line that waits, each with a code and in words: bad-line (a cell that cannot be used), no-board, no-connector, not-fitted, names-open (the nets do not say which pins go together), pin-taken, no-housing, several-housings, kind-differs, no-terminal, insulation-missing. "wires" are the pins it would join, "left" the nets no wire takes, "not_given" what the list leaves out: that is never filled in. "ends" have the pins of both connectors and the connector models that mate them: with these a person can settle names-open, pin-taken, no-housing and several-housings, in "settle". value.boards says for each board of the list which file it is, and in "proposed" a file of the same name. value.sizes are the wire sizes whose insulation is asked for. Refused if it cannot be read as a list; "list" in the details then has its columns. For example {"text": "ID;From board;From connector;To board;To connector;Gauge (AWG);Length (mm)\nK01;fc;J1;sensor-A;J1;28;350", "boards": [{"name": "fc.kicad_pcb", "text": "(kicad_pcb …)"}, {"name": "sensor.kicad_pcb", "text": "(kicad_pcb …)"}], "ties": {"fc": "fc.kicad_pcb", "sensor-A": "sensor.kicad_pcb"}, "insulation": {"28 AWG": 0.95}}.

- `text` (text): the list as text: CSV with commas or semicolons, or cells copied from a spreadsheet. If neither text nor base64 is given, the list the design has is looked at again, with the boards and choices given now
- `base64` (text): instead: the bytes of the CSV file in base64, for one that is not in UTF-8
- `name` (text): the file name of the list, as cables.csv. The design keeps it
- `delimiter` (text): what stands between two cells: "," or ";" or a tab. Found out if not given
- `heading` (whole number, 0 or more): the line with the headings, from 1; 0 for none. Found out if not given
- `columns` (object): which column has what, counted from 0: {"id": 0, "from_board": 1}. As the headings say if not given; a column that is not named is not read
  - `id` (whole number, 0 or more): a name for the cable, each once
  - `from_board` (whole number, 0 or more): the board it starts at
  - `from_connector` (whole number, 0 or more): the connector there, as J3
  - `to_board` (whole number, 0 or more): the board it goes to
  - `to_connector` (whole number, 0 or more): the connector there
  - `from` (whole number, 0 or more): both in one cell, as fc.J3
  - `to` (whole number, 0 or more): both in one cell
  - `kind` (whole number, 0 or more): loose, twisted, coax or finished
  - `gauge` (whole number, 0 or more): the size of its wires, in AWG or mm²
  - `length` (whole number, 0 or more): with its unit: mm, cm or m
  - `insulation` (whole number, 0 or more): the diameter over the insulation of a wire
  - `type` (whole number, 0 or more): the type or part number of the cable
  - `pins` (whole number, 0 or more): straight, or pairs as 1-4, 2-3
  - `note` (whole number, 0 or more): kept, and not read
- `boards` (list of object): the files of the boards, KiCad or Altium, each with its file name. One file may be several boards of the list. A board the design has needs no file again
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `ties` (object; each value: text or null or object): which file each board of the list is, by its name in the list: {"fc": "fc.kicad_pcb", "receiver": null}. A board not named here has no file, or is the one of that name in the design; the answer names a file with the same name in "proposed", and does not take it by itself
- `insulation` (object; each value: number, more than 0 or null): the diameter over the insulation in mm for every wire of a size, where a line does not give its own: {"28 AWG": 0.95}. null forgets it. Measured or from the data sheet of the wire
- `remove` (list of text): the ids of lines to take out that the list no longer has. A line something was made of stays
- `settle` (object; each value: null or object): what a person decided of a line that waits, by its id: {"K08": {"pins": "1-1, 2-3", "from": "jst-zh-03"}}. It goes before the list and the names of the nets, and is kept with the line until the list gives it other ends or pins. null forgets it
- `renamed` (object; each value: text): lines that only have another id in the list now, by the new one: {"K11": "K05"}. connections.compare names those that may be, and a person says so

### connections.compare

Compare the cables with a list: kind `engine`.

Says what connections.read says, and what has changed for the cables that were made of a list: against the list given now, or, without one, the list the design has, against its boards. It changes nothing. value.changes has each value that is not the same any more, with an id, the line, and three texts: "made" is what it was made with, "design" what it is now, "list" what the list and the boards want. "state" is offered (only the list changed), asked (both changed, or a person has to look: the design stays unless the list is taken), differs (only the design changed, by a person: it stays, and may be brought back), or waits (it cannot be done, "message" says why). "options" are what connections.take can be told of it in "choose": take is what the list says, keep the design as it is, which is then not asked again. "what" is gauge, type, length, kind, ends (another connector), moved (a wire on other pins), named (its net has another name), wire-new, wire-gone, wire-out (a person took it out), cable-out, remade (the cable goes, and a new one is made), gone (the line is no longer in the list), pins or cells. value.renamed are lines that may only have another id: say so in "renamed", and compare again. value.open are lines with a change that waits for what a person settles, with their pins and connector models, for "settle". value.lapse is how much of what a person confirmed or reviewed would have to be confirmed again after "choose" and "make" as given here, or after all that is offered. value.token is for connections.take, called with the same list, boards and choices.

- `text` (text): the list as text: CSV with commas or semicolons, or cells copied from a spreadsheet. If neither text nor base64 is given, the list the design has is looked at again, with the boards and choices given now
- `base64` (text): instead: the bytes of the CSV file in base64, for one that is not in UTF-8
- `name` (text): the file name of the list, as cables.csv. The design keeps it
- `delimiter` (text): what stands between two cells: "," or ";" or a tab. Found out if not given
- `heading` (whole number, 0 or more): the line with the headings, from 1; 0 for none. Found out if not given
- `columns` (object): which column has what, counted from 0: {"id": 0, "from_board": 1}. As the headings say if not given; a column that is not named is not read
  - `id` (whole number, 0 or more): a name for the cable, each once
  - `from_board` (whole number, 0 or more): the board it starts at
  - `from_connector` (whole number, 0 or more): the connector there, as J3
  - `to_board` (whole number, 0 or more): the board it goes to
  - `to_connector` (whole number, 0 or more): the connector there
  - `from` (whole number, 0 or more): both in one cell, as fc.J3
  - `to` (whole number, 0 or more): both in one cell
  - `kind` (whole number, 0 or more): loose, twisted, coax or finished
  - `gauge` (whole number, 0 or more): the size of its wires, in AWG or mm²
  - `length` (whole number, 0 or more): with its unit: mm, cm or m
  - `insulation` (whole number, 0 or more): the diameter over the insulation of a wire
  - `type` (whole number, 0 or more): the type or part number of the cable
  - `pins` (whole number, 0 or more): straight, or pairs as 1-4, 2-3
  - `note` (whole number, 0 or more): kept, and not read
- `boards` (list of object): the files of the boards, KiCad or Altium, each with its file name. One file may be several boards of the list. A board the design has needs no file again
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `ties` (object; each value: text or null or object): which file each board of the list is, by its name in the list: {"fc": "fc.kicad_pcb", "receiver": null}. A board not named here has no file, or is the one of that name in the design; the answer names a file with the same name in "proposed", and does not take it by itself
- `insulation` (object; each value: number, more than 0 or null): the diameter over the insulation in mm for every wire of a size, where a line does not give its own: {"28 AWG": 0.95}. null forgets it. Measured or from the data sheet of the wire
- `remove` (list of text): the ids of lines to take out that the list no longer has. A line something was made of stays
- `settle` (object; each value: null or object): what a person decided of a line that waits, by its id: {"K08": {"pins": "1-1, 2-3", "from": "jst-zh-03"}}. It goes before the list and the names of the nets, and is kept with the line until the list gives it other ends or pins. null forgets it
- `renamed` (object; each value: text): lines that only have another id in the list now, by the new one: {"K11": "K05"}. connections.compare names those that may be, and a person says so
- `make` (true or false or list of text): true to make every line that is certain into a cable, or the ids of those to make. None is made if not given
- `choose` (true or false or object): what is taken of the changes connections.compare found: true for all that are offered, or for each by its id one of its options, {"K01:length": "keep", "K01:gauge": "take"}. One that is not named stays as it is, and is there again when the list is read again

### connections.take

Take a list of connections: kind `engine`.

Takes a list of the cables of a system into the design, and records each board it names with all its connectors and their nets. The list has a line for each cable: its id, the board and connector it comes from, the board and connector it goes to, and any of kind (loose, twisted, coax, finished), wire size, length, insulation, type, pins and note. Headings are known in English and German. A size or length needs its unit, in the heading or in the cell. With "make", the lines that are certain are made into cables in the same step: a connector for each board connector that has none yet, a run of the length in the list, and its wires, twisted, as a coax or as a finished cable where the list says so. A line that waits is made once what it waits for is given, in a later call; the list need not be given again. Read the same list again when it has changed: a line is known by its id and brought up to date, and one the list no longer has stays, named in "gone", until it is in "remove". A line something was made of stays as it is, unless "choose" says what of its cable is to change: connections.compare finds that, and its "token" goes with it. It is refused with stale-comparison if the design, the list or the boards are not what was compared. A wire that is changed so keeps its id, label and colour, and what a person changed stays where nobody chose the list. A board the design has stays as it is, and a difference is said: board.update takes it. connections.read, with the same arguments, says beforehand what each line is, and has an example. value has in "made" what this call made, in "changed" the ids of the changes it took, and the ids of the lines that are still certain, that wait, and that are gone from the list.

- `text` (text): the list as text: CSV with commas or semicolons, or cells copied from a spreadsheet. If neither text nor base64 is given, the list the design has is looked at again, with the boards and choices given now
- `base64` (text): instead: the bytes of the CSV file in base64, for one that is not in UTF-8
- `name` (text): the file name of the list, as cables.csv. The design keeps it
- `delimiter` (text): what stands between two cells: "," or ";" or a tab. Found out if not given
- `heading` (whole number, 0 or more): the line with the headings, from 1; 0 for none. Found out if not given
- `columns` (object): which column has what, counted from 0: {"id": 0, "from_board": 1}. As the headings say if not given; a column that is not named is not read
  - `id` (whole number, 0 or more): a name for the cable, each once
  - `from_board` (whole number, 0 or more): the board it starts at
  - `from_connector` (whole number, 0 or more): the connector there, as J3
  - `to_board` (whole number, 0 or more): the board it goes to
  - `to_connector` (whole number, 0 or more): the connector there
  - `from` (whole number, 0 or more): both in one cell, as fc.J3
  - `to` (whole number, 0 or more): both in one cell
  - `kind` (whole number, 0 or more): loose, twisted, coax or finished
  - `gauge` (whole number, 0 or more): the size of its wires, in AWG or mm²
  - `length` (whole number, 0 or more): with its unit: mm, cm or m
  - `insulation` (whole number, 0 or more): the diameter over the insulation of a wire
  - `type` (whole number, 0 or more): the type or part number of the cable
  - `pins` (whole number, 0 or more): straight, or pairs as 1-4, 2-3
  - `note` (whole number, 0 or more): kept, and not read
- `boards` (list of object): the files of the boards, KiCad or Altium, each with its file name. One file may be several boards of the list. A board the design has needs no file again
  - `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
  - `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
  - `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by
  - `board` (object): a board as file.read answers it, in place of the file
- `ties` (object; each value: text or null or object): which file each board of the list is, by its name in the list: {"fc": "fc.kicad_pcb", "receiver": null}. A board not named here has no file, or is the one of that name in the design; the answer names a file with the same name in "proposed", and does not take it by itself
- `insulation` (object; each value: number, more than 0 or null): the diameter over the insulation in mm for every wire of a size, where a line does not give its own: {"28 AWG": 0.95}. null forgets it. Measured or from the data sheet of the wire
- `remove` (list of text): the ids of lines to take out that the list no longer has. A line something was made of stays
- `settle` (object; each value: null or object): what a person decided of a line that waits, by its id: {"K08": {"pins": "1-1, 2-3", "from": "jst-zh-03"}}. It goes before the list and the names of the nets, and is kept with the line until the list gives it other ends or pins. null forgets it
- `renamed` (object; each value: text): lines that only have another id in the list now, by the new one: {"K11": "K05"}. connections.compare names those that may be, and a person says so
- `make` (true or false or list of text): true to make every line that is certain into a cable, or the ids of those to make. None is made if not given
- `choose` (true or false or object): what is taken of the changes connections.compare found: true for all that are offered, or for each by its id one of its options, {"K01:length": "keep", "K01:gauge": "take"}. One that is not named stays as it is, and is there again when the list is read again
- `token` (text): needed with choose: the token connections.compare answered, called with the same list, boards and choices
- `colours` (true or false): true to give the wires that are made a colour: the usual one of the connector's pins, black for a ground, red for a supply, and the others in turn. A list does not say any

## Connector

### connector.add

Add a connector: kind `edit`.

Adds a connector: of a model of the design (style), or a plain one (pins). A model that is bought as a finished cable comes with both its ends, the segment between them and the wires its maker puts in it. value.connector is its id, value.far that of the other end.

- `style` (text): the id of a model in the design; style.take puts one there
- `pins` (whole number, 1 or more): the number of pins of a plain connector, up to 200
- `label` (text): what it is, as Power board J3
- `exit` (`"up"`, `"right"`, `"down"`, `"left"`): the side its wires leave from on the canvas; the editor turns it towards its first run if not given
- `at` (object): where its middle goes, whatever is there. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down
- `near` (object): it goes to the free place nearest to this; to the middle of the drawing if neither is given. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down

### connector.set

Change a connector: kind `edit`.

Changes what is given of one connector and leaves the rest. Another model is taken here only where every pin stays at its number and nothing is lost: each wire is then in the cavity it was in, whatever the model calls it. Otherwise it is refused with needs-replace: connector.replace does it, with a map of the pins.

- `id` (text, needed): the connector, as J1
- `label` (text or null): what it is, as Power board J3; null for none
- `style` (text or null): the id of a model in the design; null for a plain connector with as many pins as it has now
- `pins` (whole number, 1 or more): the number of pins, up to 200; only of a plain connector, since a model has its own
- `exit` (`"up"`, `"right"`, `"down"`, `"left"`): the side its wires leave from on the canvas

### connector.rotate

Rotate: kind `edit`.

Turns a connector a quarter turn clockwise on the canvas, about its middle.

- `id` (text, needed): the connector, as J1
- `back` (true or false): anticlockwise

### connector.connect

Wire to another connector: kind `edit`.

Wires two connectors pin by pin, by a mapping, over the pins the smaller one has. Where they are wired otherwise, it is wired anew: a wire that only moves to another pin of `to` keeps its id and all it has. value says what is added, moved, removed and changed. A segment is made between them only if neither has one yet (value.segment). If either has one, none is made, even where nothing leads from one to the other: a note then says which wires have no way, and segment.add makes them one.

- `from` (text, needed): the first connector, as J1
- `to` (text, needed): the second, as J2; only wire ends at this one are moved
- `mapping` (text): straight (1 to 1, 2 to 2), reversed (1 to N, 2 to N-1), or for the two ends of a finished cable the name of one of the ways its maker wires it. If not given: as they are wired now, else the first on offer
- `dry_run` (true or false): true to change nothing, and only answer what it would do
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### connector.delete

Delete connector: kind `edit`, takes something away.

Deletes a connector, with its wires, runs, labels, mates and loads. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the connector, as J1

### connector.replacement

What another model would do: kind `read`.

Says what connector.replace would do with another model in place of the one a connector has, and changes nothing. value.rows is each pin with something on it: its wires, the new pin it goes to (to), and how that was found: by the same name (name), else the same number (number), as given (given), or none, where a person has to say. to is null for a pin that is left open, and is not there while it is not settled. value.unsettled names those pins, value.map is the map of the others, to be completed and given to connector.replace. value.lost is what would be taken away, or joined, and wants accept_loss there; value.wrong is what cannot be. What the connector plugs into stays at the number of its pin.

- `id` (text, needed): the connector, as J1
- `style` (text or null): the new model, by its id in the design; null for a plain connector with as many pins as it has now
- `catalogue` (text): instead: a model of the catalogue, by its part number (503764-0401) or its id
- `model` (object): instead: a whole model, as another design or a library file has it under styles
  - `id` (text, needed): its id, which no other model of the design may have
- `pins` (object; each value: text or null): where what is on each pin goes, by the pin of the old model: {"1": "1", "2": "3", "4": null}. The value is a pin of the new model, or null to leave the ends of its wires open. The shield of a coax that is on the shell of the old connector is named "shell". A pin that is not named goes by the rules

### connector.replacement-check

What the checks make of another model: kind `engine`.

Has the design checked as connector.replace would leave it, and changes nothing. value.pins says for each pin of the old model that is settled which crimp terminal of the new one its wire takes ("" while there is none), and in says what the checks find there: that none fits, or what is not known. value.says is what they find of the connector itself, as whether it is known to mate its board.

- `id` (text, needed): the connector, as J1
- `style` (text or null): the new model, by its id in the design; null for a plain connector with as many pins as it has now
- `catalogue` (text): instead: a model of the catalogue, by its part number (503764-0401) or its id
- `model` (object): instead: a whole model, as another design or a library file has it under styles
  - `id` (text, needed): its id, which no other model of the design may have
- `pins` (object; each value: text or null): where what is on each pin goes, by the pin of the old model: {"1": "1", "2": "3", "4": null}. The value is a pin of the new model, or null to leave the ends of its wires open. The shield of a coax that is on the shell of the old connector is named "shell". A pin that is not named goes by the rules

### connector.replace

Replace with another model: kind `edit`.

Puts another model in place of the one a connector has, as one step. The connector keeps its id, label and place, and every wire its id, label, size and way. A model of the catalogue, or one given whole, is taken into the design in the same step. Look at it first with connector.replacement. It is refused with unsettled-pins while a pin with something on it has no place, and details.pins names them. What is taken away or joined is refused with would-lose until accept_loss is true: the ends of wires left open (value.loose_ends), two pins that go to one, terminals named by hand for the old model, and what the connector meets of a board at a pin it no longer has. Other connectors of the old model keep it.

- `id` (text, needed): the connector, as J1
- `style` (text or null): the new model, by its id in the design; null for a plain connector with as many pins as it has now
- `catalogue` (text): instead: a model of the catalogue, by its part number (503764-0401) or its id
- `model` (object): instead: a whole model, as another design or a library file has it under styles
  - `id` (text, needed): its id, which no other model of the design may have
- `pins` (object; each value: text or null): where what is on each pin goes, by the pin of the old model: {"1": "1", "2": "3", "4": null}. The value is a pin of the new model, or null to leave the ends of its wires open. The shield of a coax that is on the shell of the old connector is named "shell". All pins with something on them have to be named; if pins is not given at all, they go by the rules, as value.map of connector.replacement has them
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### connector.faces

Both faces of a connector: kind `read`.

Says where the pins of a connector are seen from the side its wires go in (value.wire) and from the side that meets the other half (value.mating), one the mirror image of the other: where the first pin is, and the rows from above, each from the left. value.held is which way up it is held in both, value.from the drawing of its maker that was read, value.unsure what that drawing does not say. value.known is false where no drawing was read: do not work out one face from the other or from the picture then, go by the numbers on the housing.

- `id` (text, needed): the connector, as J1

## Design

### design.rename

Rename the design: kind `edit`.

- `name` (text, needed): the new name, as the drawing and the files carry it

### design.set

Change the title block: kind `edit`.

Changes what the manufacturing drawing says of the design and leaves the rest. null, or an empty text, takes a value away.

- `part_number` (text or null): the part number of the harness
- `revision` (text or null): its revision, as A
- `author` (text or null): who drew it
- `date` (text or null): the date on the drawing, as 2026-05-01
- `length_tolerance` (text or null): what a length may be off by, as printed: ±10 mm
- `workmanship` (text or null): the standard and class to build to, as printed: IPC/WHMA-A-620 class 2
- `notes` (list of text or null): the notes printed on the drawing, a text each, in place of those there are

### design.allowance

Change the cut allowance: kind `edit`.

What every wire is cut longer by than the way it takes.

- `per_end_mm` (number or null, 0 or more): added at each end of a wire, in mm; null for none
- `percent` (number or null, 0 or more): and in percent of its length; null for none

### design.route-fixes

Find wires beside their run: kind `engine`.

Lists the runs whose wires take another way: wires named after a run (their cable is its id) that are routed by a shorter one beside it. For each: run, wires, current (the segments they take now), currentMm and runMm. Changes nothing.

It takes no arguments.

### design.fix-routes

Send wires along their run: kind `engine`.

Sends the wires that design.route-fixes lists along their own run, by their via. value.wires are those changed.

- `runs` (list of text): the runs to do it for, as S1; all that are listed if not given

### design.remove-unread

Remove what was kept and not used: kind `edit`, takes something away.

Removes one thing the file has that the editor cannot use, and has kept to write it back as it was: a wire with no far end, a field of the wrong kind. It is then gone from the file too. value.alike is how many more there say the very same: two connectors with one id can. Call it again for each.

- `where` (text, needed): where it is, as wires[3] or W1: awg. A call with a place that has none answers with all there are
- `says` (text): what stands there, where several that differ are at one place
- `nth` (whole number, 1 or more): which of those that say the very same, in the order of the file; the first if not given

### design.get

The design: kind `read`.

Answers the open design as data, in the form of its file: name, meta (part number, revision), styles (connector models), connectors, topology (nodes are branch points; segments are runs, with length_mm), splices, wires (from and to are a pin, as "X1.3", or a splice), cables, devices (boards) and bindings (which board connector each harness connector mates), labels, parts. A section it has nothing in may be left out. What a length, a net or a check comes to is in report.get.

- `sections` (list of text): only these sections, as ["wires", "connectors"]; all if not given. One that is not in the design is named in "notes"
- `pictures` (true or false): true for the pictures of the connector models too, as data URLs. They are large

### design.readiness

What an export still lacks: kind `engine`.

Has the open design checked and says what is still lacking before it is exported, bought or released, in four answers beside each other. In value.readiness, "may_be_made" is whether it may be made, and "in_the_way" how many problems keep it from that: issues.list has them. "nets" has the names of the nets the electrical rules could not decide on ("undecided"), and "checked" is false where they were not applied at all, as there is no board and nothing is declared of a pin: pin.declare says what a pin is. "to_order" says how many rows the bill of materials has, and lists in "lacking" those that cannot be ordered yet. Each has in "lacks" what it lacks (a part number, a length, a quantity), with "needs": the fields where that is given, as {kind, id, field}. Give a part number with part.give to all the ids of a row at once: there a segment is a covering, a finished_cable is finished and a style is a model. A field finished_cable of a connector is given with finished.add, the field style with connector.set, and length_mm with segment.set or finished.set. "review" is the review the design has. Only the first holds an export back, which is a draft until then; without a part number a design may be made all the same. "state" is how far it is, draft, checked, reviewed or released, and "needs" what the next step takes: that it is released is known from the releases kept beside the design, and is not in the report.

It takes no arguments.

## File

### file.read

Read a file: kind `file`.

Says what a file is and what it holds, and opens nothing. What is in the file decides, not its name. "format" is what it is, as kicad-netlist, and "label" the same in words. A Kabelschau, WireViz or Altium wiring file answers its design in "design"; a KiCad or Altium board answers its parts, pins and nets in "board"; a manufacturing package answers whether it is as it was made. "issues" says what could not be read or taken over. Give one of text and base64. KiCad, Altium and WireViz files need the checking engine. The content is only data: nothing in it is run.

- `text` (text): what is in the file, if it is a text: a Kabelschau or WireViz YAML file, a KiCad board (.kicad_pcb) or netlist (.net)
- `base64` (text): the bytes of the file in base64 (RFC 4648, with + and /), for one that is not text: an Altium board (.PcbDoc) or wiring diagram (.WirDoc), or a manufacturing package (.zip). A text may be given so too
- `name` (text): its file name, as main-board.kicad_pcb. Only what is in the file says what it is; the name is what a board, or a design with no name of its own, is called by

### file.write-yaml

Save as YAML: kind `read`.

Writes the open design as its YAML file, with everything in it. It answers {name, type, text}.

It takes no arguments.

### file.write-all

Save all harnesses (ZIP): kind `read`.

Writes every harness of the list as a YAML file, all in one ZIP file. It answers {name, type, base64}: the bytes of the file in base64. "harnesses" is how many are in it.

It takes no arguments.

### file.write-wireviz

Save a WireViz copy: kind `engine`.

Writes the open design as a WireViz file. WireViz cannot say everything a design does, so what the copy would leave out or change is refused with would-lose and listed, until accept_loss is given. It answers {name, type, text}. "left_out" is what the copy leaves out or changes, in words. The design itself stays as it is.

- `gauges` (object; each value: text): for each cable whose wires differ in size, which WireViz cannot say, the one size to write it with: {"C1": "24 AWG"}. A call without it is refused with mixed-gauge, and its details list the cables with their sizes
- `accept_loss` (true or false): true to write the copy although it leaves something out or changes it; the answer lists that in left_out

### file.write-drawing

Drawing: kind `engine`.

Makes the manufacturing drawing: the runs with their dimensions, the pins, tables and notes. It is not to scale. A design that may not be made yet gives a draft, stamped NOT FOR MANUFACTURE. As "sheets" it answers {name, type, base64}, a ZIP file with one PDF of all sheets and an SVG file for each; as "svg" {name, type, text}, one SVG picture of it all. "draft" is true for a draft, and "sheets" is how many sheets there are.

- `form` (`"sheets"`, `"svg"`): on sheets of paper, or in one SVG picture; "sheets" if not given
- `paper` (`"A4"`, `"A3"`): the paper of the sheets; A3 if not given

### file.write-table

Table (CSV): kind `engine`.

Writes one of the tables a harness is made from as a CSV file. Refused with not-ready while the design may not be made: "issues" in the details of the refusal is what stands in the way and what each lacks, as in issues.list. For a draft too, report.get answers what is in the tables as data: cut_list, bom, ends, labels, test_table. It answers {name, type, text}. "rows" is how many lines the table has, without the heading.

- `table` (`"bom"`, `"cut_list"`, `"cables"`, `"twists"`, `"ends"`, `"labels"`, `"test_table"`, needed): which one: bom (bill of materials), cut_list (cut list), cables (list of cables to cut), twists (list of twisted wires), ends (wire ends table), labels (label list), test_table (test table)

### file.write-assembly-cut-list

Cut list of all networks (CSV): kind `engine`.

Writes the cut lists of all networks of a system as one CSV file, with the network in the first column. For a design that was split into networks. Refused with not-ready while one of the networks may not be made: "networks" in the details of the refusal is which, and why. It answers {name, type, text}.

It takes no arguments.

### file.write-formboard

Formboard: kind `engine`.

Makes the formboard: the layout at full size, cut into sheets of paper to print at 100 % and build on. It answers {name, type, base64}: the bytes of the file in base64. The ZIP file has an SVG file for each sheet and one of the whole board. A run without a length is drawn dashed and listed in "not_to_scale", and "sheets" is how many sheets there are. A design that may not be made yet gives a draft, and a note says so.

- `paper` (`"A4"`, `"A3"`): the paper of the sheets; A4 if not given

### file.write-package

Manufacturing package: kind `engine`.

Makes the whole manufacturing package as one ZIP file: the formboard, the drawing, the interfaces, the bill of materials, the cut list, wire ends, labels and tests, the design itself, and a list of their checksums. It answers {name, type, base64}: the bytes of the file in base64. A design that may not be made yet gives a draft ("formal" is false), and every file in it says so. "sha256" is the checksum of the ZIP file, and "files" lists what is in it: name, bytes and about, what it is for. A package is not a release: a person makes that.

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

Finds what has a name in the open design by a text: an id, a label, a signal, a pin, a model or a part number. It finds connectors, wires, cables, signals, parts, runs ("segment"), splices, boards, branch nodes, loose ends ("loose"), printed labels and finished cables. Wires twisted together are found by the name of their group, as T1, too. Upper and lower case are the same. What is called exactly the text comes first, then what has exactly that written on it, then ids that start with it, then what has it in it: as a word, at the start of a word, anywhere. Each answer has the kind, the id and mostly the item itself; the ids are what the other commands take. The nets are not in the design: the engine works them out, and report.get answers them.

- `text` (text, needed): what to look for
- `kinds` (list of `"connector"`, `"wire"`, `"cable"`, `"signal"`, `"part"`, `"segment"`, `"splice"`, `"board"`, `"node"`, `"loose"`, `"label"`, `"finished-cable"`): only these kinds; all if not given
- `limit` (whole number, 1 or more): how many to answer at most, 50 if not given; "total" says how many there are

## Finding

### finding.confirm

Confirm a finding: kind `engine`, **a person signs this**.

Only a person can do this, in the editor: a program is refused with needs-person. Records that a person looked at one finding that needs a review and says why it is right. It holds only while the checks find exactly that. A program can change the design so that the checks do not find it any more. issues.list says which findings wait for a person (person_can_confirm), and view.dock {"table": "problems"} shows them where a person confirms them.

- `fingerprint` (text, needed): the finding, by its fingerprint in issues.list
- `by` (text, needed): the name of the person who signs
- `why` (text, needed): why it is right as it is

### finding.withdraw

Withdraw a confirmation: kind `edit`, takes something away.

Takes away a person's confirmation of a finding, which then waits for a review again. Only a person can confirm it anew.

- `fingerprint` (text, needed): the confirmed finding, by its fingerprint in "confirmed" of issues.list

## Finished

### finished.add

Say that a cable is bought finished: kind `edit`.

Says that connectors and what is between them come as one cable, bought ready-made: they are one thing to order, and nothing of it is cut or crimped here. value.finished_cable is its id.

- `ends` (list of text, needed): two or more places: connectors on it (J1), or nodes where it ends in bare leads (B1)
- `maker` (text or null): who makes it
- `part` (text or null): its part number
- `length_mm` (number or null, more than 0): the length it is ordered in, in mm

### finished.set

Change a finished cable: kind `edit`.

Changes what is given of one finished cable and leaves the rest. null takes a value away.

- `id` (text, needed): the finished cable, as FC1
- `ends` (list of text): two or more places: connectors on it (J1), or nodes where it ends in bare leads (B1)
- `maker` (text or null): who makes it
- `part` (text or null): its part number
- `length_mm` (number or null, more than 0): the length it is ordered in, in mm

### finished.delete

Made here, not bought finished: kind `edit`, takes something away.

Says that a cable is made here after all. Its connectors and wires stay, and each is bought and cut on its own. Its maker, part number and length go.

- `id` (text, needed): the finished cable, as FC1

## Issues

### issues.list

Problems: kind `engine`.

Has the open design checked and lists what is wrong or missing. "state" is how far it is: draft, checked, reviewed or released; "needs" says what the next step takes, and "may_be_made" whether manufacturing files are formal. An issue has a level, a code, where it is and a message. One with person_can_confirm waits for a person: a program can change the design so that it goes, but cannot confirm it. "confirmed" are the findings a person confirmed. "nets_not_judged" is how many nets the electrical rules can say nothing of, because what their pins are is not declared: that is no issue and holds nothing up, but such a net was not checked. pin.declare says what a pin is, and report.get has in its section system what each net needs. The counts are of all issues and nets, whatever is asked for.

- `level` (`"error"`, `"warning"`): only these
- `code` (text): only those with this code
- `where` (text): only those about this item, by its id: a wire (W3), a connector (X1, with its pins), a run (S2), a splice

## Items

### items.delete

Delete: kind `edit`, takes something away.

Deletes items of any kind, with everything that cannot be without them: a connector takes its wires, runs, labels, mates and loads with it. The answer lists all that went, by section, in value.gone.

- `ids` (list of text or object, needed): connectors (J1), nodes (B1), segments (S1), splices (SP1), loose ends (LE1), wires (W1), or a pin (J1.3) for all the wires and shields on it. An id that two of them have means the first of these
  - either:
    - `kind` (`"connector"`, `"node"`, `"segment"`, `"splice"`, `"loose"`, `"wire"`, `"pin"`, needed): what it is
    - `id` (text, needed): its id

### items.duplicate

Duplicate: kind `edit`.

Copies connectors and nodes, with the segments between two of them. Wires are not copied: they belong to the pins they are on. value.ids are the copies, in the order given, and value.segments the new segments.

- `ids` (list of text, needed): connectors and nodes, as J1 and B1
- `dx` (number): how far to the right of the originals, in canvas units; 40 if not given
- `dy` (number): how far below them; 40 if not given

### items.move

Move: kind `edit`.

Moves connectors and nodes on the canvas, all by the same amount. It changes the drawing only: no length and no wire.

- `ids` (list of text, needed): connectors and nodes, as J1 and B1
- `dx` (number, needed): to the right, in canvas units; negative to the left
- `dy` (number, needed): down; negative up

### items.align

Line up: kind `edit`.

Lines up connectors and nodes by their middles, or spaces them evenly. It changes the drawing only.

- `ids` (list of text, needed): two or more connectors and nodes, as J1 and B1
- `how` (`"left"`, `"center"`, `"right"`, `"top"`, `"middle"`, `"bottom"`, `"across"`, `"down"`, needed): left, center, right: one above the other; top, middle, bottom: side by side; across, down: evenly spaced between the outermost two, of three or more

## Label

### label.add

Add a label: kind `edit`.

Adds a printed label. value.label is its id.

- `where` (text, needed): what it is on: a segment (S1), or one end of a wire (W1.from or W1.to)
- `text` (text): what is printed. Words in braces are filled in: {part_number} {revision} {name}, on a segment {segment} {from} {to}, on a wire end {wire} {signal} {color} {here} {there} {from} {to}. If not given: {part_number} on a segment, {wire} {here} on a wire end
- `at_mm` (number or null, 0 or more): how far along it sits, in mm: from the first end of the segment, or from that end of the wire; null for the usual place
- `kind` (`"flag"`, `"sleeve"`, `"wrap"`): flag, sleeve or wrap; a flag if not given
- `part` (text or null): its part number, if it is bought
- `maker` (text or null): who makes it

### label.set

Change a label: kind `edit`.

Changes what is given of one label and leaves the rest. null takes a value away.

- `id` (text, needed): the label, as L1
- `text` (text): what is printed. Words in braces are filled in: {part_number} {revision} {name}, on a segment {segment} {from} {to}, on a wire end {wire} {signal} {color} {here} {there} {from} {to}
- `at_mm` (number or null, 0 or more): how far along it sits, in mm: from the first end of the segment, or from that end of the wire; null for the usual place
- `kind` (`"flag"`, `"sleeve"`, `"wrap"`): flag, sleeve or wrap; a flag if not given
- `part` (text or null): its part number, if it is bought
- `maker` (text or null): who makes it

### label.wire-ends

Label the wire ends: kind `edit`.

Adds a label to each end of the wires that has none yet, with the wire and the pin it goes to. value.labels are those added.

- `wires` (list of text): the wires, as W1; all of the design if not given

### label.delete

Remove a label: kind `edit`, takes something away.

- `id` (text, needed): the label, as L1

## Layout

### layout.tidy

Tidy up the layout: kind `edit`, takes something away.

Places every connector and node anew, each connected part from left to right. Where they were put by hand is lost. It changes the drawing only: no length and no wire.

It takes no arguments.

## Load

### load.add

Add load: kind `edit`.

Adds a direct current through known pins, for the voltage drop and the loss in the wires. value.load is its id.

- `supply` (list of text, needed): the way out, from the source to the load: two pins with a wire on them, or loose ends, as ["J1.1", "J2.1"]
- `return` (list of text, needed): the way back, from the load to the source: two pins with a wire on them, or loose ends, as ["J1.1", "J2.1"]
- `name` (text or null): what draws the current, as Fan
- `amps` (number or null, 0 or more): the direct current, in amperes
- `contact_ohm` (number or null, 0 or more): the resistance of one contact, in ohm; left out of the sum if not given

### load.set

Change a load: kind `edit`.

Changes what is given of one load and leaves the rest. null takes a value away. supply and return are given whole; an end that is given as it is now may be one without a wire.

- `id` (text, needed): the load, as LD1
- `supply` (list of text): the way out, from the source to the load: two pins with a wire on them, or loose ends, as ["J1.1", "J2.1"]
- `return` (list of text): the way back, from the load to the source: two pins with a wire on them, or loose ends, as ["J1.1", "J2.1"]
- `name` (text or null): what draws the current, as Fan
- `amps` (number or null, 0 or more): the direct current, in amperes
- `contact_ohm` (number or null, 0 or more): the resistance of one contact, in ohm; left out of the sum if not given

### load.delete

Remove load: kind `edit`, takes something away.

- `id` (text, needed): the load, as LD1

## Loose

### loose.add

Add a wire with a loose end: kind `edit`.

Adds a wire from a pin or splice that ends in no connector: left free, or soldered to something outside the harness. value has the ids of the wire, of its loose end, of the node it hangs at, and of the segment to that node if one was added.

- `from` (text, needed): the pin or splice it starts at, as J1.3 or SP1
- `at` (text or object, needed): the id of the node it ends at, or a point {x, y} for a new node there
  - a new node is put here for it to end at. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide:
    - `x` (number, needed): to the right
    - `y` (number, needed): down

### loose.set

Change a loose end: kind `edit`.

Says how a wire end in no connector is finished, and leaves the rest. null takes a value away: it is then shown as not given.

- `id` (text, needed): the loose end, as LE1
- `finish` (`"cut"`, `"stripped"`, `"tinned"`, `"soldered"`, `"insulated"`, `null`): what is done to it. cut and insulated bare no conductor, so its strip length goes
- `strip_mm` (number or null, 0 or more): how much of the conductor is bared, in mm; not for one that is cut or insulated
- `goes_to` (text or null): what it is joined to outside the harness, as cell 1 +

### loose.join

Put a loose end in a connector: kind `edit`.

Takes the wire that ends at a loose end to a pin or splice. The loose end is gone then; the wire keeps its id and all it has. value.wire is that wire, value.segment a segment added for it.

- `id` (text, needed): the loose end, as LE1
- `to` (text, needed): the pin or splice, as J2.1 or SP1

### loose.delete

Delete with its wire: kind `edit`, takes something away.

Deletes a loose end with the wire that ends there, which would otherwise end nowhere. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the loose end, as LE1

### loose.candidates

Find connectors that are soldered ends: kind `engine`.

Lists the connectors with one pin, any of which may stand for a wire soldered to something: with its label, model and wires, says_solder if its text says so, and in blocked why it cannot be made a loose end. Nothing in a file tells a solder pad from a ring terminal: a person knows. Changes nothing.

It takes no arguments.

### loose.from-connectors

Make connectors soldered wire ends: kind `engine`.

Makes connectors with one pin into what they stand for: each becomes a node of the same id, and each wire on it a loose end that is soldered there. They are no longer bought. Runs, routes and lengths stay. value.converted has the loose ends of each.

- `connectors` (list of text, needed): connectors that loose.candidates lists, and does not say are blocked
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

## Mate

### mate.set

Mate two connectors: kind `edit`.

Says that two connectors of the harness are plugged together, with no wire between them, and which pin meets which; or changes that. Pins that meet conduct, and nothing is cut or crimped for it.

- `from` (text, needed): one connector, as J1
- `to` (text, needed): the other, as J2
- `pins` (`"direct"`, `null` or object): direct: 1 on 1, 2 on 2, over the pins the smaller one has (so if not given, for two that are not mated yet); an object, as {"1": "3"}: the pin of from with the pin of to it meets, in place of all said before; null: they are mated, and which pin meets which is not known
- `nth` (whole number, 1 or more): which of their mates, from 1 in the order of the design, where a file has several between the same two

### mate.delete

Remove the mate: kind `edit`, takes something away.

Says that two connectors are not plugged together after all. Both stay.

- `from` (text, needed): one connector, as J1
- `to` (text, needed): the other, as J2
- `nth` (whole number, 1 or more): which of their mates, from 1 in the order of the design, where a file has several between the same two

## Node

### node.add

Add a branch node: kind `edit`.

Adds a branch node: a point where runs of the harness meet, or one ends with no connector. It joins no wires; a splice does. value.node is its id.

- `at` (object): where it goes, whatever is there. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down
- `near` (object): it goes to the free place nearest to this; to the middle of the drawing if neither is given. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down

### node.delete

Delete node: kind `edit`, takes something away.

Deletes a branch node, with the runs that end there and the splices and loose ends on it, and their wires. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the node, as B1

## Part

### part.give

Give a part number: kind `edit`.

Gives one maker and part number to several things that are bought: wires, cables, coverings, finished cables, connector models or extra parts. Of the two, one left out stays as it is. design.readiness lists what has no number yet, with the ids to give here: a row of the bill of materials goes off that list once all that it is made of has one. The number of a housing is that of its model, for every connector that has it, and that of a terminal is the terminal itself.

- `kind` (`"wire"`, `"cable"`, `"covering"`, `"finished"`, `"model"`, `"part"`, needed): what the ids are: covering is what is around a segment, model a connector model, part an extra part of the design
- `ids` (list of text, needed): wires (W1), cables (C1), segments for their covering (S1), finished cables (FC1), connector models by their id in the design, or extra parts by their place in the list, from 0 (parts[0])
- `maker` (text or null): who makes it; null for none
- `part` (text or null): its part number; null for none

## Pin

### pin.declare

Declare what a pin carries: kind `edit`.

Says what a pin is, for the electrical rules, and leaves the rest; null takes a value away. It is a statement about the part or the board, from its datasheet or schematic: what is not known is left out, never guessed. What the rules still need is then in report.get with sections ["system"]: nets[].erc.missing lists each pin and what it needs. value says where it is kept: with the pin of the board this one plugs into, or with the connector.

- `pin` (text, needed): the pin, as J1.3
- `role` (`"supply-out"`, `"supply-in"`, `"ground"`, `"output"`, `"input"`, `"bidirectional"`, `"passive"`, `"nc"`, `null`): what it is, as seen from the board or part: supply-out feeds the harness, supply-in is fed by it
- `volts` (number or null or list of number): the voltage it puts on its net, or is rated for: a number, or [lowest, highest]
- `domain` (text or null): the supply it belongs to, as 3V3_MCU: pins of one domain are powered together
- `drive` (`"push-pull"`, `"open-drain"`, `"tri-state"`, `null`): how it drives; open-drain is open collector too
- `pair` (text or null): the name of the differential pair it is half of, the same at both halves
- `polarity` (`"P"`, `"N"`, `null`): which half of the pair
- `pull_up` (true or false or null or object): the pull-up on the board: true where there is one and no more is known, or {volts, domain}, in place of all said of it before; false or null for none
  - either:
    - `volts` (number or null or list of number): the voltage it pulls up to
    - `domain` (text or null): the supply it pulls up to
- `voh` (number or null): the lowest high it drives, in volts
- `vol` (number or null): the highest low it drives, in volts
- `vih` (number or null): the level it reads as a high from, in volts
- `vil` (number or null): the level it reads as a low up to, in volts

## Pins

### pins.read-table

Read a pin table: kind `engine`.

Reads a pin table (CSV) and says what pins.import-table would do with it, and changes nothing. value.rows are the rows taken: does is add (a new wire), change or same, sets is what it sets. value.skipped are those not taken, with the reason. value.columns are the columns as they were read, in their order.

- `text` (text): the table as text, a row for each pin: the pin, and any of its signal, colour, size and where the wire goes (J2.1)
- `base64` (text): instead: the bytes of the file in base64, for one that is not in UTF-8
- `connector` (text): the connector the pins are of, as J1, where the table does not say
- `delimiter` (text): what stands between two cells: "," or ";" or a tab. Found out if not given
- `heading` (whole number, 0 or more): the line with the headings, from 1; 0 for none. Found out if not given
- `unit` (`"awg"`, `"mm2"`): the unit of a size that has none in the table
- `columns` (object): which column has what, counted from 0: {"pin": 0, "signal": 2}. As the headings say if not given; a column that is not named is not read
  - `connector` (whole number, 0 or more): connector
  - `pin` (whole number, 0 or more): pin
  - `signal` (whole number, 0 or more): signal
  - `color` (whole number, 0 or more): colour
  - `gauge` (whole number, 0 or more): size
  - `to_connector` (whole number, 0 or more): goes to: connector
  - `to` (whole number, 0 or more): goes to: pin

### pins.import-table

Import a pin table: kind `engine`.

Takes a pin table (CSV) into the design: a new wire for each row that joins two pins with none between them, and the signal, colour and size it gives for one that is there. An empty cell changes nothing, and no wire is removed. Call pins.read-table with the same arguments first to see it. value.added and value.changed are the wires, value.runs the segments added for wires to a place none reached, which have no length yet, value.skipped the rows not taken, with the reason.

- `text` (text): the table as text, a row for each pin: the pin, and any of its signal, colour, size and where the wire goes (J2.1)
- `base64` (text): instead: the bytes of the file in base64, for one that is not in UTF-8
- `connector` (text): the connector the pins are of, as J1, where the table does not say
- `delimiter` (text): what stands between two cells: "," or ";" or a tab. Found out if not given
- `heading` (whole number, 0 or more): the line with the headings, from 1; 0 for none. Found out if not given
- `unit` (`"awg"`, `"mm2"`): the unit of a size that has none in the table
- `columns` (object): which column has what, counted from 0: {"pin": 0, "signal": 2}. As the headings say if not given; a column that is not named is not read
  - `connector` (whole number, 0 or more): connector
  - `pin` (whole number, 0 or more): pin
  - `signal` (whole number, 0 or more): signal
  - `color` (whole number, 0 or more): colour
  - `gauge` (whole number, 0 or more): size
  - `to_connector` (whole number, 0 or more): goes to: connector
  - `to` (whole number, 0 or more): goes to: pin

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

### project.example

Load an example: kind `file`.

Opens one of the designs that come with the editor, to look at or to try things on. It takes the place of the open harness if that is empty, and otherwise becomes a new one beside it.

- `example` (`"demo"`, `"move-iiia"`, needed): demo: a sensor node with 7 connectors, branches, a splice, a shielded pair and a fold; move-iiia: the whole harness of a student satellite, 99 connectors and 54 cables in 7 networks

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

Takes back the last step made in the open harness, whoever made it, a person or a program. It answers what is different now, so that it can be seen whose step it was: the ids that came, went and changed, as {"came": {"wires": ["W3"]}}, and in "other" the names of further sections of the design, as design.get has them.

It takes no arguments.

### project.redo

Redo: kind `file`.

Makes again the step that undo took back last in the open harness. It answers what is different now, so that it can be seen whose step it was: the ids that came, went and changed, as {"came": {"wires": ["W3"]}}, and in "other" the names of further sections of the design, as design.get has them.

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

Only a person can do this, in the editor: a program is refused with needs-person. Freezes the open design, which has to be reviewed, with its manufacturing package, and keeps both. A release is never changed or written over. It answers the package as {name, type, base64}, a ZIP file: that is the copy to rely on. A program can see in "state" and "needs" of issues.list what is missing before a release. view.dialog {"dialog": "releases"} opens the dialog in which a person releases, and file.write-package makes a package that is no release.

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

Has the open design checked and worked out, and answers that: issues, release (whether it may be made), nets, cut_list (the length of each wire), bom (what to buy), test_table (continuity), ends (what to crimp), segments (bundle diameters), calculations (voltage drop, mass), system (the boards and what joins them; in each of its nets "erc" says what the electrical rules make of it, and what they still need) and more. It answers cut_list and bom for a draft too, of which file.write-table gives no file. It is large: ask for the sections needed. For the issues alone, issues.list says more.

- `sections` (list of `"issues"`, `"release"`, `"nets"`, `"routes"`, `"segment_load"`, `"double_crimps"`, `"cut_list"`, `"prebuilt_wires"`, `"cut_cables"`, `"twists"`, `"cut_summary"`, `"segments"`, `"coverings"`, `"cables"`, `"bom"`, `"test_table"`, `"isolation"`, `"ends"`, `"plugs"`, `"labels"`, `"system"`, `"calculations"`, `"missing_for_quote"`, `"readiness"`, `"build"`): only these sections; all if not given

## Review

### review.record

Review this design: kind `engine`, **a person signs this**.

Only a person can do this, in the editor: a program is refused with needs-person. Records that a person reviewed the open design as it is now, in place of a review before. It has to be free of errors, with every finding confirmed and a revision of its own. The review holds only while the design stays as it is. A program can see in "needs" of issues.list what is missing before a review, and put that right. view.dialog {"dialog": "releases"} opens the dialog in which a person reviews.

- `by` (text, needed): the name of the person who signs
- `why` (text, needed): what was reviewed, and why it is right

### review.withdraw

Withdraw the review: kind `edit`, takes something away.

Takes the review of a person out of the open design, which then has to be reviewed again before a release.

It takes no arguments.

## Segment

### segment.add

Add a segment: kind `edit`.

Adds a segment: a run of the harness that wires can take, from a connector or node to another, or to a new node. It adds no wire. value.segment is its id, value.node that of the new node.

- `from` (text, needed): the connector or node it starts at, as J1 or B1
- `to` (text): the one it ends at
- `at` (object): instead of to: a new node is put here for it to end at. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down
- `length_mm` (number or null, 0 or more): its length in mm; null for not known

### segment.set

Change a segment: kind `edit`.

Changes what is given of one segment and leaves the rest. null, or an empty text, takes a value away. The length of a wire is that of the segments it runs through.

- `id` (text, needed): the segment, as S1
- `length_mm` (number or null, 0 or more): its length in mm; null for not known
- `covering` (text or null): what is around it, as braid or heat-shrink 6 mm
- `covering_maker` (text or null): who makes the covering
- `covering_part` (text or null): its part number, to order it by
- `bend_radius_mm` (number or null, 0 or more): the radius it is bent to where it is installed, in mm: checked against the least its wires allow
- `status` (text or null): how far building it is: not-started, arrived, to-crimp, crimped-1side, crimped, installed, or a word of your own; null for not given

### segment.fold

Fold this run: kind `edit`.

Folds a run over, as a flat cable is: it turns a right angle there, and its wires come out in the opposite order. A run that is folded already is folded anew. value is where the fold is.

- `id` (text, needed): the segment, as S1
- `side` (`"up"`, `"down"`): which way the fold goes on the canvas; the freer one if not given
- `at` (object): instead of side: where the fold is. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down

### segment.unfold

Remove the fold: kind `edit`.

- `id` (text, needed): the segment, as S1

### segment.delete

Delete segment: kind `edit`, takes something away.

Deletes a run and the labels on it. Its wires stay, and take another way if there is one. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the segment, as S1

## Segments

### segments.status

Say how far building is: kind `edit`.

Gives several segments one build status.

- `ids` (list of text, needed): the segments, as S1
- `status` (text or null, needed): how far building it is: not-started, arrived, to-crimp, crimped-1side, crimped, installed, or a word of your own; null for not given

## Splice

### splice.add

Add splice here: kind `edit`.

Adds a splice: a joint of several wires. It joins nothing until wires end on it: wire.add takes its id as an end. value.splice is its id.

- `at` (text, needed): the connector or node it sits at, as J1 or B1
- `label` (text): what it is, as GND star

### splice.set

Change a splice: kind `edit`.

- `id` (text, needed): the splice, as SP1
- `label` (text or null, needed): what it is; null for none

### splice.delete

Delete splice: kind `edit`, takes something away.

Deletes a splice with the wires on it. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the splice, as SP1

## Style

### style.add

New model: kind `edit`.

Adds a connector model to the design, for connector.add. Look in the catalogue first: style.take has over 200 with their pins and terminals. If not given it is called New connector and has 4 pins. value.style is its id.

- `model` (text): what it is called, as Pico-Lock 1.00 mm, 4 circuits
- `pins` (whole number, 1 or more): how many pins it has, up to 200
- `rows` (whole number, 1 or more): in how many rows they stand, up to 10, for a model without a picture: it is then drawn as a plain housing with each pin in its place. Where they do not come out even, the first rows have one more, as a D-Sub has. Say with it how they are counted
- `counted` (`"along"`, `"across"`): how the pins of several rows are counted, seen from the side the wires go in, as the maker's drawing has it: along (1 2 3 above 4 5 6) or across (1 3 5 above 2 4 6)
- `pin_1` (`"left"`, `"right"`): where pin 1 of several rows is, seen the same way: at the top left, which it is if not given, or at the top right
- `pitch_mm` (number or null, more than 0): from one pin of a row to the next, in mm: the scale of the formboard
- `maker` (text or null): who makes it
- `part` (text or null): its part number, to order it by
- `prebuilt` (true or false): true if it comes only on a finished cable, which is bought and not made here
- `exit` (`"up"`, `"right"`, `"down"`, `"left"`, `null`): the side of the picture its cable leaves by; null for not known
- `category` (text or null): the kind of connector, by which the library sorts it. RF coaxial says that it is one for coaxial cable, whose shell is the outer conductor: a wire drawn to it is a coax
- `cables` (list of text or null): for a connector for coaxial cable: the types of cable it is made for, as ["RG174", "RG316"]
- `impedance_ohm` (number or null, more than 0): for a connector for coaxial cable: its nominal impedance, in ohm
- `terminals` (list of object or null): the crimp terminals it takes, in place of those listed now; null for none. The one for a wire is chosen by the size and the diameter of the wire
  - `part` (text, needed): its part number
  - `maker` (text): who makes it, if not the maker of the housing
  - `seal` (text): part number of the wire seal
  - `awg` (number or list of number): the wire it is for: one AWG size, or two for a range, as [22, 26]
  - `od_mm` (list of number, 0 or more): the diameters over the insulation it takes, in mm, as [0.8, 1.4]; [0, 1.4] where only the largest is known
  - `strip_mm` (number, 0 or more): how much of the wire is bared for it, in mm
- `picture` (object or null): a picture of it, looking into the wire side; the pins marked on the one before are gone. null for none
  - `data` (text, needed): a PNG or JPEG as a data URL: data:image/png;base64,…
  - `width` (whole number, 1 or more, needed): in pixels, up to 640
  - `height` (whole number, 1 or more, needed): in pixels, up to 640
- `pin_marks` (object or null; each value: object or null): where pins are on the picture, by pin: {"1": {"x": 0.25, "y": 0.5}} is a quarter from the left and half way down; null takes a mark away, and null in place of them all takes every mark away

### style.set

Change a model: kind `edit`.

Changes what is given of one model and leaves the rest, for every connector of the design that has it. null takes a value away.

- `id` (text, needed): the model, by its id in the design, as cs1
- `model` (text): what it is called, as Pico-Lock 1.00 mm, 4 circuits
- `pins` (whole number, 1 or more): how many pins it has, up to 200
- `rows` (whole number, 1 or more): in how many rows they stand, up to 10, for a model without a picture: it is then drawn as a plain housing with each pin in its place. Where they do not come out even, the first rows have one more, as a D-Sub has. Say with it how they are counted
- `counted` (`"along"`, `"across"`): how the pins of several rows are counted, seen from the side the wires go in, as the maker's drawing has it: along (1 2 3 above 4 5 6) or across (1 3 5 above 2 4 6)
- `pin_1` (`"left"`, `"right"`): where pin 1 of several rows is, seen the same way: at the top left, which it is if not given, or at the top right
- `pitch_mm` (number or null, more than 0): from one pin of a row to the next, in mm: the scale of the formboard
- `maker` (text or null): who makes it
- `part` (text or null): its part number, to order it by
- `prebuilt` (true or false): true if it comes only on a finished cable, which is bought and not made here
- `exit` (`"up"`, `"right"`, `"down"`, `"left"`, `null`): the side of the picture its cable leaves by; null for not known
- `category` (text or null): the kind of connector, by which the library sorts it. RF coaxial says that it is one for coaxial cable, whose shell is the outer conductor: a wire drawn to it is a coax
- `cables` (list of text or null): for a connector for coaxial cable: the types of cable it is made for, as ["RG174", "RG316"]
- `impedance_ohm` (number or null, more than 0): for a connector for coaxial cable: its nominal impedance, in ohm
- `terminals` (list of object or null): the crimp terminals it takes, in place of those listed now; null for none. The one for a wire is chosen by the size and the diameter of the wire
  - `part` (text, needed): its part number
  - `maker` (text): who makes it, if not the maker of the housing
  - `seal` (text): part number of the wire seal
  - `awg` (number or list of number): the wire it is for: one AWG size, or two for a range, as [22, 26]
  - `od_mm` (list of number, 0 or more): the diameters over the insulation it takes, in mm, as [0.8, 1.4]; [0, 1.4] where only the largest is known
  - `strip_mm` (number, 0 or more): how much of the wire is bared for it, in mm
- `picture` (object or null): a picture of it, looking into the wire side; the pins marked on the one before are gone. null for none
  - `data` (text, needed): a PNG or JPEG as a data URL: data:image/png;base64,…
  - `width` (whole number, 1 or more, needed): in pixels, up to 640
  - `height` (whole number, 1 or more, needed): in pixels, up to 640
- `pin_marks` (object or null; each value: object or null): where pins are on the picture, by pin: {"1": {"x": 0.25, "y": 0.5}} is a quarter from the left and half way down; null takes a mark away, and null in place of them all takes every mark away

### style.terminal

Change a terminal of a model: kind `edit`.

Changes what is given of one crimp terminal a model lists, and leaves the rest of it and the other terminals. Without nth it lists one more, which needs its part number. null takes a value away. value.nth is its place in the list.

- `id` (text, needed): the model, by its id in the design, as cs1
- `nth` (whole number, 1 or more): which of the terminals listed, from 1; one more if not given
- `part` (text): its part number
- `maker` (text or null): who makes it, if not the maker of the housing
- `seal` (text or null): part number of the wire seal
- `awg` (number or list of number or null): the wire it is for: one AWG size, or two for a range, as [22, 26]
- `od_mm` (list of number, 0 or more or null): the diameters over the insulation it takes, in mm, as [0.8, 1.4]; [0, 1.4] where only the largest is known
- `strip_mm` (number or null, 0 or more): how much of the wire is bared for it, in mm

### style.terminal-delete

Remove a terminal of a model: kind `edit`, takes something away.

Takes one crimp terminal from those a model lists. The ones after it are then one place further up.

- `id` (text, needed): the model, by its id in the design, as cs1
- `nth` (whole number, 1 or more, needed): which of the terminals listed, from 1

### style.pin-names

Name the pins of a model: kind `edit`.

Names the pins of a model as its housing does, such as T, R, S. What is on a pin stays on its cavity: J1.1 and J1.T are then the same pin.

- `id` (text, needed): the model, by its id in the design, as cs1
- `pins` (list of text or null, needed): the names, pin 1 first; an empty one goes by its number. null for all by number

### style.delete

Delete model: kind `edit`, takes something away.

Deletes a model that no connector of the design has.

- `id` (text, needed): the model, by its id in the design, as cs1

### style.take

Take a model from the library: kind `edit`.

Puts a connector model into the design, for connector.add: one of the catalogue that comes with the editor, or one given whole. value.style is its id. One of the catalogue that is in the design already stays as it is there.

- `catalogue` (text): a model of the catalogue, by its part number (503764-0401) or its id
- `style` (object): instead: a whole model, as another design or a library file has it under styles
  - `id` (text, needed): its id; a model of the design with the same id is replaced
- `keep_names` (true or false): true to keep the names the design gives its pins, where the new one names none
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### style.catalogue-figures

Take the catalogue's figures: kind `edit`.

Takes the wire sizes, insulation diameters and strip lengths of the terminals of every model from the catalogue, where it has the model and says otherwise. Which terminals are listed stays. value.styles are the models changed.

It takes no arguments.

### style.place

Take a model and add a connector: kind `edit`.

Puts a connector model into the design and adds a connector of it, as one step: style.take and connector.add in one. A model of the catalogue that is in the design already is used as it is there. One that is bought as a finished cable comes with both its ends, the segment between them and its wires. value.style and value.connector are their ids, value.far that of the other end.

- `catalogue` (text): a model of the catalogue, by its part number (503764-0401) or its id
- `style` (object): instead: a whole model, as another design or a library file has it under styles
  - `id` (text, needed): its id; a model of the design with the same id is replaced
- `keep_names` (true or false): true to keep the names the design gives its pins, where the new one names none
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what
- `at` (object): where the middle of the connector goes, whatever is there. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down
- `near` (object): it goes to the free place nearest to this; to the middle of the drawing if neither is given. The canvas is measured in its own units, x to the right and y down; a connector is about 180 wide
  - `x` (number, needed): to the right
  - `y` (number, needed): down

## System

### system.place

Place boxes in the System view: kind `edit`.

Says where the System view draws boards and connectors. It changes that drawing only, and nothing that is made. What is not given stays where it was put before; what was never put anywhere is laid out by the view, clear of the rest. A box is about 200 wide and 60 high.

- `boards` (object; each value: object): boards, each by its id in the design (devices): {"x": 340, "y": 40} is the top left corner of its box, x to the right and y down
- `connectors` (object; each value: object): connectors that mate with no board, each by its id: {"x": 340, "y": 40} is the top left corner of its box, x to the right and y down

## Twist

### twist.set

Change a twist: kind `edit`.

Says more of a group of wires twisted together, and leaves the rest. Which wires are in it is changed by wires.twist and wires.untwist.

- `id` (text, needed): the group, as T1
- `pitch_mm` (number or null, more than 0): the length of one full turn in mm, as made or as a drawing asks for it; null where it is not given
- `pair` (true or false): whether its two wires are a differential pair, which only two wires can be

## View

### view.reveal

Go to: kind `view`.

Goes to something in the harness: selects it, opens the inspector on it, and brings it into view if it is out of view or too small to read. From the System view it goes to the harness. With field, a person can type there at once: call it with the kind, id and field of what a problem needs. A way is lit, not selected, and stays lit until view.back or another way: value.selected is what is selected then, value.lit what was lit.

- `target` (text or null or object, needed): what to go to: an id as the problems name it; an item as {kind, id}; the way of some wires as {wires}; null to select nothing
  - either:
    - `kind` (`"connector"`, `"node"`, `"segment"`, `"wire"`, `"splice"`, `"loose"`, `"pin"`, `"loose_end"`, `"cable"`, `"twist"`, `"finished_cable"`, `"mate"`, `"label"`, needed): what it is, as needs of a problem names it too
    - `id` (text, needed): as J1; a pin as J1.3; a mate as J1-J2
  - either:
    - `wires` (list of text, needed): the wires to light
    - `mates` (list of text): two pins mated without a wire, as J1.1=J2.1
    - `label` (text): what the page calls it, as the net or the problem it is of; "Shown" if not given
- `field` (text): the field of the item to put the cursor in, as needs of a problem names it: awg, length_mm. Refused with no-field where the inspector has none, and says why
- `inspect` (true or false): false to leave the inspector closed if it is
- `zoom` (`"fit"`, `"if-hidden"`, `"none"`): fit: as large as it goes; none: leave the view as it is; if-hidden if not given: only where it is needed

### view.get

What is on the screen: kind `view`.

Says what the person has on the screen: the view, what is selected or lit, the zoom, what is shown beside the canvas, the table under it, and the open dialog. dock names the table and the height they have when the tables are open: they are open only if shown has dock.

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

Shows or hides what stands beside the canvas, the pin tables of every connector, the harness at true length, or the tables under the canvas (dock). What stands beside the canvas is remembered: a window too small for all of it hides some, and shows it again once it is larger.

- `what` (`"inspector"`, `"parts"`, `"harnesses"`, `"pin-tables"`, `"true-length"`, `"dock"`, needed): parts and harnesses share one place: showing one hides the other; which table the dock shows is said by view.dock
- `on` (true or false): true to show, false to hide; the other of the two if not given

### view.dock

Open a table: kind `view`.

Opens one of the tables under the canvas, or makes them higher or lower. The canvas has the room above them, and keeps what it needs: value says the height it came to. With row, a person can type the part number of that row at once, for all that it is made of. view.show closes them.

- `table` (`"problems"`, `"wires"`, `"parts-list"`, `"tests-and-build"`, `"calculations"`, `"cut-list"`, `"ends"`, `"labels"`, `"nets"`, `"tests"`, `"build"` or `"issues"`, `"cut"`, `"bom"`, `"calc"`, `"mfg"`): which; wires and tests-and-build open what was last looked at there
- `height` (number, more than 0): pixels, the row of tabs included
- `row` (whole number, 1 or more): a row of the parts-list that has no part number yet, by its number (find in bom, and in design.readiness). Refused with not-now where that is not to be given there, and says why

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

Selects connectors and nodes together, to be moved, lined up, copied or deleted, or wires, to be given a gauge or a colour at once. The view stays as it is: view.reveal goes to one item, of any kind.

- `ids` (list of text): connectors and nodes, as J1 and B1; none to select nothing
- `wires` (list of text): wires, as W1, with those or by themselves; wires.find lists them by what they have in common
- `all` (true or false): true for all connectors and nodes

### view.dialog

Open a dialog: kind `view`.

Opens a dialog for the person, in place of the one that is open, or closes it. "search" is the search in the design; a program finds things with find. "connections" is Harnesses from a list; a program has connections.read. A person reviews and releases in "releases". "replace-connector" gives a connector another model; a program does that with connector.replace. "new-connector" makes a model from a few figures; a program has style.add. "connector-faces" shows a connector from the side its wires go in and from the side that mates; a program has connector.faces.

- `dialog` (`"help"`, `"search"`, `"library"`, `"releases"`, `"package"`, `"pin-table"`, `"connections"`, `"soldered-ends"`, `"route-fixes"`, `"replace-connector"`, `"new-connector"`, `"connector-faces"`, `"none"`, needed): which; none to close
- `connector` (text): for replace-connector and connector-faces: which one, as J1. If not given, the one that is selected
- `style` (text or null): for replace-connector: the model to start with, by its id in the design; null for a plain connector. If not given, the person chooses it
- `name` (text): for new-connector: what it is called, as Mini-Fit 2x4 4.2 mm; pins, rows and pitch are read from it

### view.find-part

Find a part: kind `view`.

Opens the parts, with the cursor in their search.

It takes no arguments.

### view.back

Close: kind `view`.

Closes what is on top, one thing at a time, as Escape does: the dialog, True length, a menu, what is lit, then the selection.

It takes no arguments.

## Wire

### wire.add

Add a wire: kind `edit`.

Joins two ends by a wire. What is not given it takes from a wire on the same pin, or from the pinout of the connector's model. One to a connector for coaxial cable is a coax from the start, in a cable of its own: a note says so, and which type it is, or that the type is still to be given (cable.set). Such a wire takes no gauge and no colour. A segment is made between two connectors only if neither of them has one yet (value.segment). If either has one, none is made, even where nothing leads from one to the other: a note then says that the wire has no way, and segment.add makes it one. An end that is a loose end is joined instead: the wire that ended there goes on to the other end, and value.joined names the loose end that is gone; a connector there with no segment yet gets one to where the loose end was.

- `from` (text, needed): a pin (J1.3), a splice (SP1) or a loose end (LE1)
- `to` (text, needed): the other end, written the same way
- `signal` (text or null): the name of its signal
- `color` (text or null): its colour as a code: BK black, WH white, GY grey, PK pink, RD red, OG orange, YE yellow, GN green, TQ turquoise, BU blue, VT violet, BN brown, OL olive, LB light blue, BG beige, IV ivory, SL slate, CU copper, SN tin, SR silver, GD gold. Two with a stroke between them where it has a stripe, as GN/YE. A hex colour, as #ff8000, is taken too
- `type` (text or null): what kind of wire it is, as UL1061. With its size it brings the figures that are known of it, the diameter over the insulation first: as other wires of the design have them, or from the data sheet of a type that wire.types lists. What came with the type or size it had goes
- `awg` (number or null): its size as AWG, from 0 to 50. A wire has one size: this takes mm2 away
- `mm2` (number or null): its size as a cross-section in mm², in place of awg, which this takes away
- `od_mm` (number or null, more than 0): its diameter over the insulation in mm, measured or from its data sheet. With the size it decides which terminal fits
- `cable` (text or null): the id of the cable it is a core of, as C1. A name no cable has yet makes one: say what it is with cable.set
- `via` (list of text or null): ids of the nodes and segments it has to pass, in order; none for the shortest way
- `extra_mm` (number or null): length added to the way it takes, in mm
- `from_terminal` (text or null): part number of the terminal at its first end, in place of the one chosen by size
- `to_terminal` (text or null): the same at its other end

### wire.set

Change a wire: kind `edit`.

Changes what is given of one wire and leaves the rest. null, or an empty text, takes a value away.

- `id` (text, needed): the wire, as W1
- `signal` (text or null): the name of its signal
- `color` (text or null): its colour as a code: BK black, WH white, GY grey, PK pink, RD red, OG orange, YE yellow, GN green, TQ turquoise, BU blue, VT violet, BN brown, OL olive, LB light blue, BG beige, IV ivory, SL slate, CU copper, SN tin, SR silver, GD gold. Two with a stroke between them where it has a stripe, as GN/YE. A hex colour, as #ff8000, is taken too
- `type` (text or null): what kind of wire it is, as UL1061. With its size it brings the figures that are known of it, the diameter over the insulation first: as other wires of the design have them, or from the data sheet of a type that wire.types lists. What came with the type or size it had goes
- `awg` (number or null): its size as AWG, from 0 to 50. A wire has one size: this takes mm2 away
- `mm2` (number or null): its size as a cross-section in mm², in place of awg, which this takes away
- `od_mm` (number or null, more than 0): its diameter over the insulation in mm, measured or from its data sheet. With the size it decides which terminal fits
- `cable` (text or null): the id of the cable it is a core of, as C1. A name no cable has yet makes one: say what it is with cable.set
- `via` (list of text or null): ids of the nodes and segments it has to pass, in order; none for the shortest way
- `extra_mm` (number or null): length added to the way it takes, in mm
- `from_terminal` (text or null): part number of the terminal at its first end, in place of the one chosen by size
- `to_terminal` (text or null): the same at its other end

### wire.detach

Detach an end of a wire: kind `edit`.

Takes one end of a wire off its pin or splice and leaves it loose where it was, so that the wire keeps its length. A terminal named for that end goes. value.loose is the loose end.

- `id` (text, needed): the wire, as W1
- `end` (`"from"`, `"to"`, needed): which end of it

### wire.pair

Pair two wires: kind `edit`.

Makes two wires a differential pair: twisted together, as a group of the two whose id is value.twist (twist.set changes it). Loose wires stay loose wire in the parts list, and two cores stay in their cable, which may so hold several pairs. A core and a loose wire, or cores of two cables, leave their cables for it, with accept_loss. A pair either was in is no longer one. They have to run between the same two places. value.cable is there in its place for two that are a pair already as a whole cable marked so.

- `id` (text, needed): one wire, as W1
- `with` (text, needed): the wire that carries the other half of the signal, as W2
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### wire.unpair

Take a wire out of its pair: kind `edit`.

Makes the two wires of a pair single wires again: they are not twisted together any more, and cores stay in their cable. Where a whole cable is marked as the pair, that cable goes. To leave them twisted and say only that they are no differential pair, call twist.set with pair: false.

- `id` (text, needed): either wire of the pair, as W1
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### wire.delete

Delete wire: kind `edit`, takes something away.

Deletes a wire, with its labels, its loose ends, and a cable no other wire is in. The answer lists all that went, by section, in value.gone.

- `id` (text, needed): the wire, as W1

### wire.types

Types of wire: kind `read`.

Lists the types of wire whose figures are known here, each with its sizes: od_mm is the diameter over the insulation, which with the size decides the terminal, ohm_per_m the resistance, g_per_m the weight, and source the data sheet they are from. A figure that is left out is not known here. "used" are the wires this design has already. A design may use any other type too.

It takes no arguments.

### wire.coax

Make a wire a coax: kind `edit`.

Makes a wire the centre conductor of a coaxial cable, which is one conductor in a shield that is part of the line. A wire in no cable gets one of its own; one that is alone in its cable makes that a coax. The wire then has no gauge, colour, diameter, maker or part number: what is bought is the cable, by its type or part number (cable.set). A wire drawn to a connector for coaxial cable is one from the start. value.cable is the cable.

- `id` (text, needed): the wire, as W1
- `type` (text or null): the type of the cable, as RG316. One that coax.types lists brings its impedance, diameter and least bend radius with it; any other is kept as it is written, and has no figures. If not given, it is filled in only where one type alone is made for all the connectors it ends at
- `cable` (text): the name of its cable, as C1; the next free one if not given. Only for a wire in no cable
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### wire.uncoax

Make a coax a loose wire: kind `edit`.

Makes the centre conductor of a coaxial cable a single wire again. The cable goes, with its type and figures. The wire keeps its ends, its signal and its way, and needs a gauge and a colour then.

- `id` (text, needed): the wire, as W1
- `accept_loss` (true or false): true to go ahead although something is lost or in doubt. Without it such a call is refused with would-lose, and says what

### wire.figures

Give the figures of a wire: kind `edit`.

Gives what the calculations need of one wire. From its datasheet or a measurement: what is not known is left out, and shown as unknown or estimated. null takes a value away. Of a core of a cable only its resistance and diameter are its own.

- `id` (text, needed): the wire, as W1
- `ohm_per_m` (number or null, more than 0): resistance of its conductor, in ohm per metre
- `g_per_m` (number or null, more than 0): mass of the wire, in grams per metre
- `od_mm` (number or null, more than 0): outer diameter of the wire over its insulation, in mm
- `min_bend_mm` (number or null, more than 0): the least radius the wire may be bent to, in mm

### wire.share-figures

Give the other wires of this size its figures: kind `edit`.

Copies the figures of a wire to every other single wire of the same size, where it has none. value.wires are those that got some.

- `id` (text, needed): the wire they are taken from, as W1

## Wires

### wires.set

Change several wires: kind `edit`.

Changes the same thing of several wires, in one step, and leaves the rest of each. Say which by ids, or by where. null, or an empty text, takes a value away. value.wires are the wires meant, value.changed those that were not like that already. If no wire is meant it is refused.

- `ids` (list of text): the wires, as W1
- `where` (object): which wires: those that all of these are true of
  - `all` (`true`): true for every wire of the design
  - `cable` (text): the wires in this cable, as C1
  - `twist` (text): the wires twisted together in this group, as T1
  - `connector` (text): those with an end on this connector, as J1
  - `pin` (text): those on this pin, as J1.3
  - `segment` (text): those that run through this segment, as S1
  - `signal` (text): those with exactly this signal
  - `type` (text): those of this type, as UL1061
  - `net` (text): those on this net, which is all that is electrically joined: its name, as GND, or a pin on it, as J1.3. Only wires.find works that out: ask it, and give the ids to the other
  - `has_none` (list of `"size"`, `"awg"`, `"mm2"`, `"od_mm"`, `"color"`, `"signal"`, `"cable"`, `"via"`, `"extra_mm"`, `"part"`): those where none of these is given; size is awg and mm2 together
- `signal` (text or null): the name of its signal
- `color` (text or null): its colour as a code: BK black, WH white, GY grey, PK pink, RD red, OG orange, YE yellow, GN green, TQ turquoise, BU blue, VT violet, BN brown, OL olive, LB light blue, BG beige, IV ivory, SL slate, CU copper, SN tin, SR silver, GD gold. Two with a stroke between them where it has a stripe, as GN/YE. A hex colour, as #ff8000, is taken too
- `type` (text or null): what kind of wire it is, as UL1061. With its size it brings the figures that are known of it, the diameter over the insulation first: as other wires of the design have them, or from the data sheet of a type that wire.types lists. What came with the type or size it had goes
- `awg` (number or null): its size as AWG, from 0 to 50. A wire has one size: this takes mm2 away
- `mm2` (number or null): its size as a cross-section in mm², in place of awg, which this takes away
- `od_mm` (number or null, more than 0): its diameter over the insulation in mm, measured or from its data sheet. With the size it decides which terminal fits
- `cable` (text or null): the id of the cable it is a core of, as C1. A name no cable has yet makes one: say what it is with cable.set
- `via` (list of text or null): ids of the nodes and segments it has to pass, in order; none for the shortest way
- `extra_mm` (number or null): length added to the way it takes, in mm

### wires.find

Find wires: kind `engine`.

Lists the wires that something is true of, by their ids in value.wires, for wires.set and other commands that take ids. It knows the way of every wire, by its length, and the nets. Changes nothing.

- `where` (object, needed): which wires: those that all of these are true of
  - `all` (`true`): true for every wire of the design
  - `cable` (text): the wires in this cable, as C1
  - `twist` (text): the wires twisted together in this group, as T1
  - `connector` (text): those with an end on this connector, as J1
  - `pin` (text): those on this pin, as J1.3
  - `segment` (text): those that run through this segment, as S1
  - `signal` (text): those with exactly this signal
  - `type` (text): those of this type, as UL1061
  - `net` (text): those on this net, which is all that is electrically joined: its name, as GND, or a pin on it, as J1.3. Only wires.find works that out: ask it, and give the ids to the other
  - `has_none` (list of `"size"`, `"awg"`, `"mm2"`, `"od_mm"`, `"color"`, `"signal"`, `"cable"`, `"via"`, `"extra_mm"`, `"part"`): those where none of these is given; size is awg and mm2 together

### wires.set-rows

Change wires row by row: kind `edit`.

Changes several wires, each in its own way, and adds wires, in one step. A row with an id changes that wire, and leaves what it does not name. A row without one is a new wire, for which wire.add says what holds. All of it is done or nothing: if anything is wrong it is refused with the code bad-rows, and details.cells lists every wrong cell with its row (counted from 0), field, code and message. value.wires is the wire of each row, in order, value.added those that are new and value.changed those that are different now.

- `rows` (list of object, needed): the wires, each by a row of its own
  - `id` (text): the wire, as W1. If not given, the row is a new one
  - `from` (text or null): its first end: a pin (J1.3), a splice (SP1) or a loose end (LE1). On another pin of the same connector it keeps the terminal named for it; a label stays wherever it goes. null, or an empty text, leaves the end loose where it was
  - `to` (text or null): its other end, in the same way. A new wire needs both
  - `signal` (text or null): the name of its signal
  - `color` (text or null): its colour as a code: BK black, WH white, GY grey, PK pink, RD red, OG orange, YE yellow, GN green, TQ turquoise, BU blue, VT violet, BN brown, OL olive, LB light blue, BG beige, IV ivory, SL slate, CU copper, SN tin, SR silver, GD gold. Two with a stroke between them where it has a stripe, as GN/YE. A hex colour, as #ff8000, is taken too
  - `type` (text or null): what kind of wire it is, as UL1061. With its size it brings the figures that are known of it, the diameter over the insulation first: as other wires of the design have them, or from the data sheet of a type that wire.types lists. What came with the type or size it had goes
  - `awg` (number or null): its size as AWG, from 0 to 50. A wire has one size: this takes mm2 away
  - `mm2` (number or null): its size as a cross-section in mm², in place of awg, which this takes away
  - `od_mm` (number or null, more than 0): its diameter over the insulation in mm, measured or from its data sheet. With the size it decides which terminal fits
  - `cable` (text or null): the id of the cable it is a core of, as C1. A name no cable has yet makes one: say what it is with cable.set
  - `extra_mm` (number or null): length added to the way it takes, in mm
  - `via` (list of text or null): ids of the nodes and segments it has to pass, in order; none for the shortest way
- `dry_run` (true or false): true to change nothing, and only answer what it would do, or what is wrong

### wires.twist

Twist together: kind `edit`.

Twists two or more wires together, as a group with a name of its own (T1): loose wires, or cores of one cable, which may so hold several pairs. Loose wires stay loose wire in the parts list. If some of them are in one group already and the others in none, the others join that group. In any other case, and with pair: true, they are a new group of just these, and leave the ones they were in; a group with one wire left is gone, and the notes say so. value.twist is the group, value.wires all that are in it now.

- `ids` (list of text, needed): the wires, as W1
- `pitch_mm` (number or null, more than 0): the length of one full turn in mm, as made or as a drawing asks for it
- `pair` (true or false): whether its two wires are a differential pair, which only two wires can be

### wires.untwist

Untwist: kind `edit`.

Takes wires out of the groups they are twisted in. A group with one wire left is gone, with what was said of it. value.wires are those that were twisted with something, value.gone the groups that are no more.

- `ids` (list of text, needed): the wires, as W1; all of a group to undo it

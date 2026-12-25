# Connector pictures from CAD models

The editor's built-in connector library (`web/src/builtin/`) is made here: a line drawing of each
connector, true to scale, with every pin placed and the part number to order.

```
python tools/connectors/build.py path/to/models --sheet review.png
```

needs FreeCAD (headless `freecadcmd`; set `FREECADCMD` if it is not found), PyYAML and Pillow. JST XH and Micro-Fit 3.0 are drawn
without FreeCAD: with `--only` and their ids any folder will do for the models.

## Adding a connector

1. **Look it up.** On the manufacturer's page for the part, read the pin count, pitch, number of
   rows, crimp terminal and mating part, and add an entry to `catalogue.yaml`. Use the part number
   of the thing a harness maker buys (the cable-side housing, not the board header).
2. **Get the model.** Download the part's STEP file into a folder of your own, outside this
   repository. `build.py` looks for `<part number without dashes>.stp` anywhere below it.
   - Molex: the part page offers "STEP AP242" without signing in.
   - Harwin and Samtec ask for an e-mail address and agreement to their terms first.
   - Würth Elektronik: each product table row has a STEP download, no sign-in. The site turns
     scripts away, so download in a browser and rename to `<part number>.stp`.
   - Component Search Engine has most parts of every maker behind one free account; its zip
     holds the model as `3D/<part number>.stp`.
3. **Choose the view.** `python tools/connectors/build.py models --views <id> --sheet views.png`
   draws all six. Pick the one that shows the cavities, with the wires leaving at the bottom
   (`turns` rotates it). Look down on a single-row connector (`looking: across`, the default); look
   into the cavities of one with two or more rows (`looking: along`).
4. **Build and check.** `--sheet review.png` shows every drawing with its pin marks. Pins are a
   grid at the catalogued pitch, centred on the housing; say `pin1: right` if pin 1 is on the right
   (the housing's triangle marks it), and `offset_mm` if the pins are not centred. Compare with
   the datasheet before trusting it.

Each connector also gets a small three-quarter view (`<id>-iso.png`), the same line drawing seen
from a corner. The editor shows it beside the flat picture, because a face-on view cannot tell a
male half from a female one.

A connector with no model yet shows its `photo`, with no pins marked.

A generic connector with no one maker (the 2.54 mm "Dupont" jumper housing) is drawn from its
standard dimensions instead: `draw: dupont` with `gender`, `pins` and `rows`.

A D-Sub of standard density is drawn from the dimensions of MIL-DTL-24308 as well (`dsub.py`): `draw: dsub` with `gender` and
9, 15, 25 or 37 `pins`. It shows the **mating face**: pin 1 is at the top left of a plug and at the top right of a socket, and
the wire side of each is the mirror image. Its rows are of different length, with the pins of one between those of the other. Where the
sources and dimensions come from is in `research/dsub.yaml`. The parts are NorComp's. A connector with **solder cups** says so in
its `model` or `family` and lists no `terminals`: the editor then misses none (`terminals.soldered` in the engine).

JST XH (`draw: jst-xh`) and Micro-Fit 3.0 with two rows (`draw: micro-fit`) are drawn from the dimensions of their makers' drawings, in plain
Python: `crimp.py` has each as a few plain solids, `solids.py` draws them with the hidden lines left out, flat and from a corner. That is the way
for a housing whose drawing can be read and whose model cannot be had freely. What the drawing does not dimension was measured on it, is for the
looks only, and is marked so. The sources and what was left out are in `research/jst-xh.yaml` and `research/molex-micro-fit.yaml`.

- **XH** is seen on the side with the two ribs of its lock, wires down: circuit 1 is at the left. Ribs up, it is at the right of the mating
  face and at the left of the wire side.
- **Micro-Fit** is seen on its **mating face**, latch up, as Molex draws it: circuit 1 is at the bottom left, in the row away from the latch,
  and both rows are counted to the right. On the wire side, latch up, circuit 1 is at the bottom right and both are counted to the left.

## What is and is not in the repository

The manufacturers' CAD models are theirs and are **not** stored here. The drawings made from them
are. Check each manufacturer's terms for its models before publishing drawings of new parts.

## Harnesses that cannot be built by hand

`prebuilt: true` marks a connector that only comes as a finished cable assembly (Samtec's
high-speed cables, for one). The editor and the manufacturing drawing say so, and `part` is then
the assembly's part number.

## Checking pin order against the datasheet

The pin marks are put on by rule (`pin1`, `numbering`, `rows`, `turns`, `view` in `catalogue.yaml`),
not read from the model, so every part has to be checked once against the maker's drawing:

1. Find the maker's own drawing for the exact part number: the sales drawing (Molex `…_sd.pdf`),
   the customer drawing (Harwin) or the print (Samtec). A distributor's copy of that drawing
   is fine if the maker's site will not serve it: record its document number and revision.
   Distributor product pages and third-party pinouts do not count.
2. On the drawing, find the view that matches the catalogue's `view` (mating face, wire entry or
   top) by its features: latch, polarising ribs, keyway. Read off where circuit 1 is and which way
   the numbers run (and, for two rows, which row holds the odd numbers).
3. Compare with the built picture (`build.py --sheet review.png` puts them all on one sheet) and
   record the result in `pinout-evidence.yaml`: `verdict` (`matches`, `change`, `not-verified`),
   `pin1`, `numbering`, the `source` URL, what was `seen` on which sheet, and `confidence`. Where both faces were
   worked out, `mating_face` and `wire_side` say it for each, with the latch up.
4. For `change`, edit the entry in `catalogue.yaml`, rebuild, and look at the sheet again.
   `not-verified` parts keep their marks but should be treated as unchecked.

`web/src/builtin/faces.json` is what the editor shows as **Both faces**: which side the picture has (`shown`), the outline, what
tells which way up it is held (`marks`), the drawing that was read (`from`) and what that drawing does not say (`unsure`). `shown` is
`mating` or `wire` for a picture of that face. For a single row, whose picture is of a broad side with the wires down, it is `top`
if that side is held up and `underside` if it is the one below: tilted up, wires towards you, the wire side has the order of a
`top` picture. The other face is worked out as the mirror image, so an entry goes in only with a `matches` in
`pinout-evidence.yaml` that names the side, and for a broad side says `mating_face` and `wire_side`.
`tests/test_faces.py` holds one against the other.

A part is only "verified" when the drawing itself was read. A mating part's numbering follows the
header it plugs into, mirrored, so check each half on its own drawing.

## Series, and circuit counts nobody publishes a model of

A family that comes in many circuit counts is one `catalogue.yaml` entry with `counts: 2-10`: in its
text values `{n}` is the count and `{n:02}` the count on two digits, a value like `"=1.25*n+1.25"` is
worked out, and `each: {7: {...}, "5,8-10": {...}}` holds what differs for some counts.
`catalogue.py` writes the series out; `build.py` only ever sees single connectors. Adding a family is
one entry.

The pictures come from CAD, but for the families that are drawn from dimensions (above). Where the maker's model of one circuit count is missing, wrong or too
crude, `from: {part, pins}` makes the picture from another count's model: the two ends are kept and
the middle, which repeats every pitch, is lengthened or cut by whole pitches (`KP_STRETCH` in
`fc_extract.py`). The note shown in the editor says so. A housing with no model at all
(`draw: housing`) is built as plain boxes from `body_mm` and drawn the same way.

## RF coaxial connectors

Würth Elektronik's cable-side RF connectors are the standard set: MMCX, MCX, SMB, SMP, SMA,
RP-SMA, TNC, BNC and N-type, plus the UMRF plug (U.FL / MHF 1 size), which Würth sells only on
finished cables. `research/wurth-rf.yaml` lists every part, where it came from and what was left out
(board and panel connectors, adapters). In the editor they are under **RF coaxial**, one family per
series; every connector in the catalogue has a `category` like that, and the editor lists the
families under it.

- **One entry per look.** Würth makes most connectors for several cables (RG174/RG316/RG188,
  RG178/RG196, RG316 double braid, 1.13/1.32/1.37 mm micro-coax, RG58, RG142, RG402/RG405 for
  soldering), each with its own part number. Parts that look the same are one entry with
  `variants: [{part, cables}, ...]`: one connector each, named and ordered by its own part number,
  all showing the first one's picture (`picture`), with a note that says so. A different cable class
  (micro-coax, RG58) changes the ferrule enough to get its own entry and picture.
- **`cables` and `impedance_ohm`** are what a design's coax is held against (`src/kabelschau/coax.py`). Alternatives are parted by
  a slash, and every name is one of `src/kabelschau/coax.json`: a new one goes in there first, with its maker's figures, and its
  text into `tests/fixtures/coax-takes.json`. The impedance is left out where no sheet of the maker gives it.
- **Kits.** Würth's models are kits: every solid twice, and the ferrule, centre contact or cap lying
  loose beside the body. `fc_extract.py` drops repeated solids always; `parts: main` also drops
  what does not touch the largest one.
- **Knurling and threads** make the exact hidden-line drawing take an hour a view. `hlr: poly`
  asks FreeCAD's TechDraw for a coarse one instead (about half a minute); its outline is found
  afterwards from the drawing itself.
- **Seen from the side, cable down.** `iso: upright` stands the three-quarter view the same way, and
  `centre: row` puts the one pin mark on the cable barrel at `pin_y`, not in the middle of a
  right-angle body. Würth draws jacks along x (cable at -x: `view: "0,0,1/1,0,0"`) and plugs along z
  (`view: front`), with exceptions; `--views` shows which.
- **`--jobs N`** reads N models at once (a big TNC or N-type model needs up to 2 GB), and
  `--only` with the RF ids rebuilds just those.

Every run writes the catalogue's words as they are now (model, family, category, note, mates…) into
the entries it does not redraw, keeping their pictures and pins; `--only` with an id that is in no
entry does only that, without FreeCAD.

Pictures are saved as 16 greys, a fifth of the size of full colour.

`research/` holds what each family's entries were written from: part numbers, dimension tables and
circuit-1 position as read from the maker's catalogue sheet (`<family>.yaml`), and how each model's
view and pin order were matched to that sheet (`orient-<family>.yaml`). Models from Component Search
Engine are not all good: check the product name in the STEP header against the part number, and
look at the six views before trusting one.

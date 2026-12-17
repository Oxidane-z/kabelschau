# Connector pictures from CAD models

The editor's built-in connector library (`web/src/builtin/`) is made here: a line drawing of each
connector, true to scale, with every pin placed and the part number to order.

```
python tools/connectors/build.py path/to/models --sheet review.png
```

needs FreeCAD (headless `freecadcmd`; set `FREECADCMD` if it is not found), PyYAML and Pillow.

## Adding a connector

1. **Look it up.** On the manufacturer's page for the part, read the pin count, pitch, number of
   rows, crimp terminal and mating part, and add an entry to `catalogue.yaml`. Use the part number
   of the thing a harness maker buys (the cable-side housing, not the board header).
2. **Get the model.** Download the part's STEP file into a folder of your own, outside this
   repository. `build.py` looks for `<part number without dashes>.stp` anywhere below it.
   - Molex: the part page offers "STEP AP242" without signing in.
   - Harwin and Samtec ask for an e-mail address and agreement to their terms first.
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
   `pin1`, `numbering`, the `source` URL, what was `seen` on which sheet, and `confidence`.
4. For `change`, edit the entry in `catalogue.yaml`, rebuild, and look at the sheet again.
   `not-verified` parts keep their marks but should be treated as unchecked.

A part is only "verified" when the drawing itself was read. A mating part's numbering follows the
header it plugs into, mirrored, so check each half on its own drawing.

## Series, and circuit counts nobody publishes a model of

A family that comes in many circuit counts is one `catalogue.yaml` entry with `counts: 2-10`: in its
text values `{n}` is the count and `{n:02}` the count on two digits, a value like `"=1.25*n+1.25"` is
worked out, and `each: {7: {...}, "5,8-10": {...}}` holds what differs for some counts.
`catalogue.py` writes the series out; `build.py` only ever sees single connectors. Adding a family is
one entry.

Every picture comes from CAD. Where the maker's model of one circuit count is missing, wrong or too
crude, `from: {part, pins}` makes the picture from another count's model: the two ends are kept and
the middle, which repeats every pitch, is lengthened or cut by whole pitches (`KP_STRETCH` in
`fc_extract.py`). The note shown in the editor says so. A housing with no model at all
(`draw: housing`) is built as plain boxes from `body_mm` and drawn the same way.

`research/` holds what each family's entries were written from: part numbers, dimension tables and
circuit-1 position as read from the maker's catalogue sheet (`<family>.yaml`), and how each model's
view and pin order were matched to that sheet (`orient-<family>.yaml`). Models from Component Search
Engine are not all good: check the product name in the STEP header against the part number, and
look at the six views before trusting one.

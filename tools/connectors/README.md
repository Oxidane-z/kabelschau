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

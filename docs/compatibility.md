# Files from other tools

Kabelschau decides what a file is from its content, not its name (`kabelschau.file_format.detect`
and its twin in the editor). It opens its own designs (format 2) and cable lists (format 1,
converted on opening). It imports WireViz harnesses. It recognises KiCad boards, netlists and
schematics, and says that it cannot open them yet.

## WireViz

The editor opens a WireViz file (`.yml` or `.yaml`) with **File > Open**. Before anything opens, a list
shows what the file holds (connectors, cables, wires) and everything that is left out or changes
on the way. **Open** makes a new design of it; the WireViz file is only read. There is no command
for it. From Python:

```python
from kabelschau.wireviz import import_wireviz

result = import_wireviz(text, name="harness")
result["document"]   # a format 2 design, or None when the file is refused
result["issues"]     # [{severity, code, path, message, refs}]
result["sourceMap"]  # where each connector, cable and wire came from in the WireViz file
result["summary"]    # {connectors, cables, wires}
```

An issue of severity `error` refuses the whole file: no design is made from a harness that is only
partly understood. A `warning` says what was left out or changed form. None of these warnings
changes which pins a wire joins.

### Which WireViz

The syntax of WireViz 0.4.1. The file is parsed with PyYAML, as WireViz parses it. The editor runs
the same Python code in the browser, and fetches PyYAML the first time a WireViz file is opened.
This matters because PyYAML follows YAML 1.1: `ON`, `NO`, `YES` and `OFF` are true and false, and
`001` is the number 1. A pin labelled `ON` is shown as `True` here, as it is in WireViz, with a
warning (`yaml-1.1`).

The importer was written for Kabelschau from WireViz's documentation and its behaviour, and
contains no WireViz code. WireViz is GPL-3.0 and Kabelschau is MIT. For the same reason, WireViz's
example files are not kept in this repository. `tests/test_wireviz_reference.py` compares the import
with WireViz itself, on WireViz's 16 examples and 8 tutorial files. It runs only where both are
installed:

```
pip install wireviz==0.4.1
git clone --branch v0.4.1 --depth 1 https://github.com/wireviz/WireViz <dir>
WIREVIZ_SRC=<dir> pytest tests/test_wireviz_reference.py
```

19 of the 24 files import with exactly the connections WireViz reads: every wire with its cable,
core, and the connector and pin at each end. The other 5 are refused: two name pins by letters, and
three mate connectors without a wire.

### How a WireViz harness becomes a design

| WireViz | Kabelschau |
| --- | --- |
| A connector (a template) | A style with the template's name: `type, subtype` as its model, `manufacturer` and `mpn` as its maker and part, its pin count, and `pinlabels` as the style's pin names (`signals`) |
| A connector used in a connection, also `T.NAME` and auto-numbered `T.` | A connector of that style. A template used several times gives several connectors with one style |
| A connector that is defined but in no connection | Not imported (WireViz does not draw it either); warning `unused-definition` |
| A cable | A run (segment) named after it, with the cable's length in mm (from m, cm, mm, in or ft). A length of 0 or none is unknown. Plus a `cables` entry with its type, shield, maker and part; a bundle has no entry |
| A cable that fans out to several connectors at one end | A branch node where it splits, and runs of 0 mm from there to each connector, so every wire keeps the cable's length as in WireViz. Warning `fan-out`: give those runs their real lengths |
| A wire of a cable | A wire `W1-3` (cable W1, core 3) from pin to pin, with `cable`, `core`, `via` (the cable's runs), its colour (`GNYE` becomes `GN/YE`), and the cable's gauge |
| Gauge in AWG | `awg` |
| Gauge in mm² (also a number without a unit) | `mm2`, not converted to AWG |
| `color_code` (DIN, IEC, BW, TEL, TELALT, T568A, T568B) | The colours of that code, repeated or cut to the wire count |
| `wirelabels` | The wire's `label` |
| A pin label on both ends of a wire (or on one) | The wire's `signal`, when the labels agree. Where they differ (`TX` to `RX`), no signal |
| A shield connected at both ends | A wire `W1-s` of the cable, with no colour or gauge; warning `shield` |
| A shield connected at one end | Not kept; the cable stays shielded; warning `shield-end` |
| `additional_bom_items` and `additional_components` | `parts`, with quantities from `qty_multiplier` worked out once (warning `bom`) |
| `metadata.title`, `metadata.pn`, `metadata.notes` | The design's name, `meta.part_number`, `meta.notes` |

### What is refused (errors)

- `pin-name`: pins named other than 1, 2, 3, such as `A`, `T`, `z2`. Kabelschau numbers its pins,
  and renumbering them would send a crimp to the wrong cavity.
- `mate`: mating arrows (`-->`, `==>`, `<=>`). Connectors joined without a wire are not in the format.
- `loops`: jumpers between pins of one connector.
- `open-end`: a wire connected at one end only.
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
supplier, the part numbers of a bundle's wires, gauges and lengths in units not listed above, and
unused wires and cables. `pins`: pins listed out of order keep their numbers, and the ones left out
show as unused. `unknown-section`: a top-level key that is not a WireViz section.

Nothing in the file is fetched, opened or run: an image path stays a path that is not read.

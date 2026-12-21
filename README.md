# Kabelschau

Kabelschau draws each connector as a schematic socket with its mating plug, and each cable as a
bundle of parallel wires:

- **Parallel bundles** — the wires of a cable stay parallel at a constant spacing through every bend.
- **Hub fan-out** — a connector carrying several cables is drawn once, with each cable fanning out
  to its partner.
- **Crossings stay in the box** — when pins are reordered between the two ends, the wires cross
  inside the cable's labelled box, nowhere else.
- **Mating view** — the right-hand connector is drawn rotated 180°, as the two halves face each other.
- **Twisted pairs, coax, folded cables**, wire colours (DIN/IEC codes or hex), stripe colours, and
  stroke width by AWG.
- **Proportional length** — a cable's drawn run tracks its `length_mm`.
- **Reference photos** — a connector style can carry housing and socket photos, embedded in the SVG.

Status: **0.2.0, early.** The layout was tuned on one real harness (the example below). Expect rough
edges on harnesses shaped differently, and expect the input format to change.

## Install

Not on PyPI yet. From a checkout:

```
pip install -e .            # PyYAML only
pip install -e ".[photos]"  # + Pillow, for correctly proportioned reference photos
```

## Use

```
kabelschau list   examples/move-iiia/cables.yaml
kabelschau render examples/move-iiia/cables.yaml -o out/
kabelschau render examples/move-iiia/cables.yaml -o out/ --network SUS --accent "#B03060"
```

`render` writes one SVG per wiring network (cables that share no endpoint are separate networks);
`--all` puts every cable in one diagram.

```python
import kabelschau

harness = kabelschau.load("cables.yaml")
for name, svg in harness.render().items():
    open(kabelschau.slug(name) + ".svg", "w", encoding="utf-8").write(svg)

# or from data you already have in memory
svg = kabelschau.from_dict({"cables": [...]}).render_all()
```

## Branching harnesses

The diagrams above cover point-to-point cables. A second format describes a harness with a trunk
and branches: nodes, segments with lengths, splices, and pin-to-pin wires. Wire routes, lengths
and the cut list are computed from it, and `draw` makes the sheet to build it from: the layout
drawn square with every run dimensioned, a pin table per connector, the splices, the cut list, and
the cables and coverings to order. See [docs/format-v2.md](docs/format-v2.md).

```
kabelschau check     examples/picolock-demo/harness.yaml
kabelschau cutlist   examples/picolock-demo/harness.yaml
kabelschau bom       examples/picolock-demo/harness.yaml
kabelschau testtable examples/picolock-demo/harness.yaml
kabelschau ends      examples/picolock-demo/harness.yaml
kabelschau draw      examples/picolock-demo/harness.yaml -o harness.svg
```

`bom` lists what to buy: housings by part number, a crimp terminal for every populated pin and a
cavity plug for every empty one (where the connector model names them), wire by gauge and colour,
cables, coverings and any extra `parts`. `testtable` lists the continuity checks to make on the
finished harness, and the pins that must stay open. `ends` lists what to do to each wire end: which
terminal to crimp, chosen by the wire's gauge from those the connector model lists, and how far to
strip.

### Editor

[Open the editor](https://oxidane-z.github.io/kabelschau/) or
[report an issue](https://github.com/Oxidane-z/kabelschau/issues/new).

Use **True length** beside the zoom controls to compare segment lengths at a common
scale. The ruler tracks zoom. Measurements follow each routed centre line through
bends and folds. Connector symbols keep their diagram dimensions. Runs marked
**NTS** are outside the 0.5% tolerance or lack a positive length. Press **Esc** to
return to the original layout. The preview leaves YAML, cut lists and drawings unchanged.

Export > Formboard 1:1 gives the layout at full size to lay wires on: every run as long as its
segment says, in millimetres, cut into A4 or A3 sheets that overlap by 10 mm and say how they join,
plus the whole board as one file. Print at 100 % and measure the 100 mm scale on the sheet first.
Each run has a dimension from end to end and pairs of nail marks; each connector has its wires
fanned out to their pins and a table of what goes in every cavity (wire, colour, gauge, signal, far
end, terminal). Lengths run from the centre of a branch point to the datum line of a housing, the
face its wires enter by. Bends are drawn at the bundle's least bend radius in millimetres. A covering is drawn from where
it starts to where it stops, and a bare run has tie marks. Four marks A to D check that joined
sheets lie square. Connectors are
nominal outlines, not at the housing's size.

Printed labels go on a segment or on a wire end: add one from the inspector or the right-click menu,
drag a segment's label along its run, or put one on every wire end in one step from the design
overview. Export > Labels to print (CSV) lists them with their text filled in.

`web/` is a browser editor for branching designs: place connectors and branch nodes, join them
with segments, drag from pin to pin to wire them (or wire two connectors 1 to 1 or 1 to N in one
step). A connector model can carry a photo or render with each pin marked on it, so selecting a pin
shows where it is on the real part. Models can be kept in a library that every design in the
browser shares (and exported to a file), and a set of common connectors is built in, drawn from the
manufacturers' CAD models with their part numbers (see [tools/connectors](tools/connectors/README.md)). There is a light and a dark look. **Drawing**
saves the manufacturing drawing as SVG; **Print** opens it to print or save as PDF. It is a static app — the Python model above runs
in the browser through Pyodide, so there is no server and a design never leaves your machine.

```
cd web
npm install
npm run dev
```

The first load fetches Pyodide (about 10 MB) from jsDelivr; validation and the cut list appear once
it is up. Editing, opening and saving YAML work without it; the drawing needs it.

### Independent network projects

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
kabelschau summary networks -o combined.csv --against whole.yaml
```

`--against` lists the wires the network projects have added, removed or changed since the split.
**File > Save all harnesses (ZIP)** downloads every design in the editor at once, with the
projects of an assembly in one folder that `kabelschau summary` reads once unpacked.

Use an empty output directory. You can open all seven network files together in the editor.
Save edited networks back to their respective files before running the CLI summary again.
See [network membership and totals](docs/format-v2.md#network-projects).

### Canvas controls

Press `/` to search Parts by family, model or part number. Filter by pin count, then drag two
connectors onto the canvas. Drag from one pin to the other to add a wire. If neither connector
belongs to a segment yet, the editor also creates the first segment. Double-click its label to
set the physical length in millimetres.

Press `R` to rotate a selected connector, `F` to fit the drawing, `I` to toggle the inspector
and `T` to show all pin tables. Moving or rotating a connector changes the path on screen.
The cut list uses the segment lengths you enter.

On a large drawing, select a wire or connector and press `Shift+F` to fit its connected group.
Press `F` to return to the whole design. Drag a fold by its diamond, hold `Alt` to override
housing clearance or double-click the diamond to recalculate its position. Drawings with 30
or more segments preview the moving outlines and paths until you release the pointer.

## Input format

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

## Theme

`render(theme={...})`, or `--accent`, `--accent-light`, `--accent-mid`, `--font` on the command line.
Keys: `accent`, `accent_light`, `accent_mid`, `ink`, `grey`, `font`, `palette`, `coax_sheath`.

The default font is Montserrat. The SVG only names the font, so it must be installed wherever the
SVG is displayed or converted; otherwise the viewer substitutes one and labels may not fit their boxes.

## Example

`examples/move-iiia/` is the harness of MOVE-IIIa, a student CubeSat: 54 cables in 7 networks, the
largest a hub with 31 cables. It is also the test fixture — `tests/snapshots/` holds its expected
output.

`examples/move-iiia/harness.yaml` is the same harness as one complete branching design, built from
the cable list by `python tools/examples/move_iiia.py`: connector ids a shop can read (`CDH-4.17`),
every housing with its part number and crimp terminal, the pin maps the cable list gives in its
comments, a gauge and a colour on every crimped wire, a label on every cable, and the RF and Samtec
cables described as cables. Open it in the editor with **File > Load MOVE-IIIa**. Colours follow
one rule: black is the return, red the supply, I2C is SDA blue and SCL yellow, and every other wire
takes brown, orange, yellow, green, blue, violet, grey, white in pin order, so no two wires of a
cable share a colour. What the builder assumes rather than reads is listed at the top of the file.

## Development

```
pip install -e ".[dev]"
pytest

cd web
npm test          # the editor's own tests
npm run build     # type check and build the static site into web/dist
npm run e2e       # browser checks of the built editor (Playwright)
```

`npm run e2e` needs a browser once: `npx playwright install chromium`, or set `PW_CHANNEL=chrome`
to use an installed Chrome. Each test runs in a browser context of its own.

See the [editor development plan](docs/development-plan.md) for the latest checks and open work.
CI tests Python 3.9 and 3.13 and builds the editor. The Pages workflow publishes `web/dist`
when the repository has Pages enabled with GitHub Actions as its source. Otherwise it reports
the skipped deployment in the workflow summary.

The snapshot tests compare the example's output byte-for-byte. After an intended rendering change,
refresh them with `KABELSCHAU_UPDATE_SNAPSHOTS=1 pytest` and review the SVG diff.

## License

MIT — see [LICENSE](LICENSE).

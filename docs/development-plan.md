# Editor development plan

## Routing on the canvas: one rule for every bend (after 0.2.0)

Dragging a fold behind its connectors used to leave a pinched angle where the bundle left the
housing. The cause was structural: plain runs, detours, fold legs and the joins between runs at a
node were each laid by their own method, and none of them guaranteed a heading at its ends or a
radius in between. They are now laid by one core in `web/src/routing.ts`.

- [x] Every end of a line is a pose, a place and a heading: out of a connector along its exit, into
      a fold along the fold's heading, through a node along the node's axis.
- [x] Between two poses a line is straights and arcs no tighter than the radius (Dubins paths). Such
      a line exists for any two poses, so no layout can break the rule. An easy cubic is still used
      where it happens to satisfy it.
- [x] The radius is 14 canvas units for a single wire (`BEND`, the radius already used at a fold)
      plus half the width of the bundle for its centre line, so the innermost wire keeps 14.
- [x] A way round housings follows a string pulled taut over their corners. Each corner becomes a
      pose, so the arcs bulge away from the housing. This replaces the grid search, the squared
      fillets, the relaxation of fold legs and the corner softening.
- [x] A wire changing run at a node leaves the first run before the node and joins the second after
      it on an arc. Wires of one bundle nest, the inside one at the least radius. A turn back
      carries on through the node and comes round.
- [x] Staying clear of housings comes second. Where there is no room for both, the line keeps its
      radius, passes through, and the canvas marks the run as it already did.

Checked by tests on random poses and housings, on every pair of exit directions, on a fold dragged
over a grid of 256 positions with 1, 4 and 12 wires, on the demo, and on all 54 MOVE-IIIa runs in
four orientations. A fold placed within about 80 units behind its own connector, or 30 in front of
its port, still has no room and is marked.

Not done: a connector's mouth (between housing and port) is not an obstacle to other runs, so a
detour can pass across another connector's fanned-out wires.

## v0.2.0

Trust in existing designs, and the first results of a survey of comparable tools.

- [x] Check the whole width of each bundle against every housing. The canvas flags a run when its
  centre line or either outer lane enters a housing, including parts thinner than the sampling.
  The 54 MOVE-IIIa runs and the 7 demo runs are clear as laid out.
- [x] Review old conversions. `check` warns `cable-off-run` when a converted cable without `via`
  takes another cable's run. The editor shows current and own-run lengths and changes only the
  cables you tick. Hand-routed designs keep shortest-path routing.
- [x] Save every harness in one ZIP archive. Assembly projects share a folder with the CLI's file names.
- [x] Compare an assembly with the snapshot it was split from, in the summary dialog and with
  `kabelschau summary --against`.
- [x] Bill of materials: housings, a terminal and seal per populated pin, a plug per empty pin,
  wire, cable, coverings, splices and extra `parts`. `kabelschau bom`, a BOM tab, CSV export and a
  table on the drawing.
- [x] Continuity test table: `kabelschau testtable` and CSV export.
- [x] Title block: `meta` with part number, revision, author and notes, editable in the inspector.
- [x] Browser checks with Playwright against the production build: demo, undo and redo, YAML round
  trip, autosave across a reload, archive, part search, theme, a blocked engine and a BOM export
  through the real engine. CI runs them after the unit tests.

### Verification

- Python 3.13 ran 53 tests. The editor passed 99 unit tests, TypeScript checks, the Vite build and
  9 browser tests in Chrome. The browser tests have not yet run in CI.
- The archive was read back with Python's `zipfile`, including a non-ASCII design name.
- Not checked by hand in a browser: the route review dialog, the comparison in the assembly
  summary and the title block fields. Their logic is covered by unit tests.

### Survey of comparable tools (December 2026)

Three surveys covered WireViz and its ecosystem, other open-source harness tools, and commercial
products. They agree on what users miss most. Feature lists of the newer open-source projects and
of the commercial products are taken from their own pages and were not tested.

| Feature | Seen in | Status here |
|---|---|---|
| BOM with terminals, seals and cavity plugs | WireViz (`additional_components`), RapidHarness, Zuken E3, Capital | 0.2.0 |
| Free-standing BOM lines | WireViz (`additional_bom_items`) | 0.2.0 (`parts`) |
| Continuity or tester table | Zuken, harness-design-studio | 0.2.0 |
| Title block with revision | WireViz HTML template, RapidHarness | 0.2.0, without a revision history |
| Revision compare | RapidHarness, Capital | 0.2.0 for assemblies; not for two files of one design |
| Labels along a run and a label-printer CSV | RapidHarness, Zuken, Altium, Loomo | planned for 0.3 |
| 1:1 formboard print, tiled with join marks | RapidHarness, Zuken, Capital, EPLAN, HarnessDesigner | planned for 0.3 |
| Strip length and terminal per wire end | RapidHarness, Zuken, wire-agent | planned for 0.3 |
| Electrical checks: gauge against current, voltage drop | Arcadia, Capital, EPLAN, wire-agent | planned for 0.3 |
| Mating connectors and devices carrying several connectors | WireViz (`==`), WireViz issue 325 | open |
| Jumpers between pins of one connector, bussed pins | WireViz (`loops`), WireViz issue 286 | open; a double crimp covers two wires |
| Import from WireViz YAML, CSV wire lists, KiCad | Loomo, Splice, RapidHarness | open |
| Shared connector library files | WireViz issue 220 | partly: the editor's library exports to a file |
| Distributor lookup, costing, cutting-machine output, 3D routing | Splice, Zuken, Capital, SOLIDWORKS | out of scope |

### Next (0.3)

1. **Labels.** Label objects on a segment or wire end, drawn on the canvas and the sheet, with a
   CSV for a label printer.
2. **Formboard.** Print the true-length layout 1:1, tiled over pages with join marks. Loops and
   parallel runs that cannot be scaled stay marked NTS.
3. **Per-end data.** Terminal chosen by wire gauge, strip length, and a gauge check against the
   terminal's range. Add voltage drop per net from a declared current.
4. **One layout.** Let the manufacturing drawing use the editor's positions and paginate.
5. **Distribution.** Publish to PyPI. Serve Pyodide from the site for offline use.

## v0.1.1

- True length compares routed segment lengths at a common scale. The MOVE-IIIa
  regression checks all 51 measured runs and flags K03, K46 and K47 as unscaled.
- The toolbar shows the package version and opens GitHub Issues with that version.
- Next, improve proportional layouts for loops and parallel runs with incompatible
  lengths. Keep marking out-of-tolerance runs until the geometry can be verified.

## System network projects

- [x] Reuse the CLI system grouping in the editor and preserve network membership on conversion.
- [x] Split MOVE-IIIa into seven independent projects with local histories and separate files.
- [x] Check the browser and CLI assembly CSV against the whole design. The 220 records match.
  Known cuts total 25,182.8 mm. Four CDH wires and ten PL SB wires lack lengths.
- [x] Export all projects in one archive and compare an assembly against the original snapshot (0.2.0).
  Separate versions of the same network stay out of totals.

## Dense layout checkpoint

- Import unplaced designs with catalogue dimensions and group runs by physical connectivity.
  The MOVE-IIIa example has 7 named networks, 45 connected components, 99 connectors and
  54 segments. Use Shift+F on a selection to focus one component and F to return to the overview.
- Run `npm test -- tests/move.test.ts` in `web/` to check exit separation, movement and the
  16 orientations of each of K03, K21, K27 and K25. The test samples the centre and outer lanes
  along each leg. It does not certify continuous clearance of the entire sleeve.
- The browser check used the CLI conversion of MOVE-IIIa. The 220 exported wire records matched
  the Python cut list, including missing lengths on K03, K46 and K47.
- Next, check the full sleeve outline at tight bends. K21 and K25 still approach housings in
  some rotations. Compare pointer latency on larger designs and make partial layouts preserve
  manually positioned groups when importing unplaced parts.

## Conversion, editor and CI checkpoint

- [x] Convert every v1 conductor with an explicit `via` pointing at its source segment. Preserve parallel cable lengths and allow opposite traversal of the same chain without a split warning.
- [x] Resolve v1 fold directions after layout, including older conversions that stored flags in `fold`. Save the resolved position, keep explicit coordinates and ignore invalid points.
- [x] Add a harness list with independent undo histories, local autosave and multi-file import. Support draggable folds, rounded bends and the cable-drawn logo.
- [x] Run the Python matrix on Ubuntu 24.04 with independent results for 3.9 and 3.13. Use file output compatible with both interpreters.
- [x] Check the Pages settings before building a deployment. CI tests and builds the editor even when publication is skipped.

### Publication status

The [public editor](https://oxidane-z.github.io/kabelschau/) uses GitHub Pages.
Pushes to `main` trigger the Pages workflow. Only the deploy job receives permission to publish
`web/dist`. Check the toolbar version and load the demo after publishing.

### Verification

- Local Python 3.13 ran 46 tests. The editor passed 77 tests, TypeScript checks and the Vite build. Vite still warns about a bundle larger than 500 kB after minification.
- Two cables sharing endpoints kept separate cut lengths of 100 mm and 250 mm. A 500 mm cable also kept its length despite a shorter two-segment route.
- The MOVE-IIIa conversion has 99 connectors, 54 segments and 220 wires. All 54 paths had finite coordinates and all three folds survived an editor YAML round trip.
- To correct older conversions with parallel cables, convert the original again or set `via` on affected wires. See [the format guide](format-v2.md#converting-a-point-to-point-cable-list).

## Earlier editor checkpoint

- [x] Share a collapsed family catalogue between Parts and Connector library. Support multi-word search, part numbers with or without separators, and exact pin counts.
- [x] Check connector exits and housing clearance before drawing a segment. Route difficult placements around inflated bounding boxes and keep the sleeve, hit target and individual lanes together.
- [x] Exercise all 16 combinations of exit directions, reversed lanes, tight gaps, a blocking housing and overlapping connectors in Vitest.
- [x] Fit the drawing to the available canvas, reposition pin tables near the edges, and make the inspector collapsible. Show model notes, local save status and engine feedback.
- [x] Snap to nearby pins and create a segment on the first wire between two loose connectors. Leave its physical length unset until the user enters it. Preserve existing branches.
- [x] Verify the production build and check both themes, the demo harness and an ARC6 assembly in Chrome.

### Earlier browser checks

- In Chrome, filter JST GH to four pins, drag in two connectors, wire them, double-click the label to enter 180 mm, then undo and redo. The wire created one segment and the length was restored.
- On the demo harness, search for `5037640401` in the library and export CSV and SVG. The CSV contained the expected 230 mm route for W1 and the SVG included the cut list.
- Rotate the ARC6 connector by 180 degrees and fit the drawing. The bundle detoured around the housing. Completely blocked ports and overlapping housings can still force a fallback through a housing.

## Follow-up priorities

1. **Protect existing designs.** Add a review step for old conversions with parallel paths and no explicit `via`. Show the current and suggested routes and lengths before making changes. Preserve intentional shortest-path routing in hand-written v2 designs.
2. **Handle crowded drawings.** Extend the geometry tests to wide overlapping bundles, parallel detours, and branch nodes very close to a housing. Extend the centre-line warning to the full sleeve. Consider draggable routing waypoints stored as layout hints, independent of physical `via` and `length_mm`. Compare cut lists before and after each layout edit.
3. **Maintain interaction coverage.** Automate browser checks for YAML round trips, search and drag, multi-select, undo, pin mapping, theme switching and failed engine loads. Use separate browser contexts to protect existing drafts. Record frame times while dragging the converted MOVE-IIIa harness before adding caches.
4. **Connector provenance.** Verify Grove pin 1 and the ARC6 latch-side row against manufacturer drawings before changing the marks. Keep existing style ids stable and check the generated pin maps in addition to the counts. Update the notes shown in the inspector as each model is verified.

## Verification

Run `python -m pytest` in the repository root and `npm test` followed by `npm run build` in `web/`. Check that moving or rotating an existing design leaves its routed lengths unchanged. The canvas is a visual layout. The Python engine derives cut lengths from physical segments.

# Editor development plan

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
- Next, support exporting all edited projects in one archive and comparing a current assembly
  against the original snapshot. Keep separate versions of the same network out of totals.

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

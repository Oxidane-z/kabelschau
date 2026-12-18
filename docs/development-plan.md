# Editor development plan

## Editor checkpoint

- [x] Share a collapsed family catalogue between Parts and Connector library. Support multi-word search, part numbers with or without separators, and exact pin counts.
- [x] Check connector exits and housing clearance before drawing a segment. Route difficult placements around inflated bounding boxes and keep the sleeve, hit target and individual lanes together.
- [x] Exercise all 16 combinations of exit directions, reversed lanes, tight gaps, a blocking housing and overlapping connectors in Vitest.
- [x] Fit the drawing to the available canvas, reposition pin tables near the edges, and make the inspector collapsible. Show model notes, local save status and engine feedback.
- [x] Snap to nearby pins and create a segment on the first wire between two loose connectors. Leave its physical length unset until the user enters it. Preserve existing branches.
- [x] Verify the production build and check both themes, the demo harness and an ARC6 assembly in Chrome.

### Checks at this checkpoint

- 43 Python tests and 68 editor tests passed. TypeScript and the Vite production build passed. Vite still warns about a bundle larger than 500 kB after minification.
- In Chrome, filter JST GH to four pins, drag in two connectors, wire them, double-click the label to enter 180 mm, then undo and redo. The wire created one segment and the length was restored.
- On the demo harness, search for `5037640401` in the library and export CSV and SVG. The CSV contained the expected 230 mm route for W1 and the SVG included the cut list.
- Rotate the ARC6 connector by 180 degrees and fit the drawing. The bundle detoured around the housing. Completely blocked ports and overlapping housings can still force a fallback through a housing.

## Follow-up priorities

1. **Preserve engineering lengths on conversion.** In `src/kabelschau/convert.py`, pin wires to the source segment when several v1 cables run between the same two connector references. With 100 mm and 250 mm cables, both currently route through the 100 mm segment. Add a regression test that requires the original two lengths. In `design.py`, treat reversed traversal of the same chain as the same cable route for the split warning.
2. **Handle crowded drawings.** Extend the geometry tests to wide overlapping bundles, parallel detours, and branch nodes very close to a housing. Add an explicit visual warning if a port is blocked. Consider draggable routing waypoints stored as layout hints, independent of physical `via` and `length_mm`. Compare cut lists before and after each layout edit.
3. **Maintain interaction coverage.** Automate browser checks for YAML round trips, search and drag, multi-select, undo, pin mapping, theme switching and failed engine loads. Use separate browser contexts to protect existing drafts. Record frame times while dragging the converted MOVE-IIIa harness before adding caches.
4. **Connector provenance.** Verify Grove pin 1 and the ARC6 latch-side row against manufacturer drawings before changing the marks. Keep existing style ids stable and check the generated pin maps in addition to the counts. Update the notes shown in the inspector as each model is verified.

## Verification

Run `python -m pytest` in the repository root and `npm test` followed by `npm run build` in `web/`. Check that moving or rotating an existing design leaves its routed lengths unchanged. The canvas is a visual layout. The Python engine derives cut lengths from physical segments.

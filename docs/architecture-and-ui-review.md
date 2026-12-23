# Architecture and UI review, 2026-12-23

A review of `main` at `26cb204` (after PR 14), written as work orders. Each task below is meant for
one subagent. A task says what is wrong, where, what to build, which files it may change, and when it
is done.

Line numbers are those of `26cb204`. Search for the quoted name if they have moved.

## 1. The verdict

The base is sound and needs no rewrite: documents are immutable, edits are pure functions, undo and
autosave are separate from the interface, one Python engine serves the browser and the command line,
and there are only three runtime packages. Keep all of that.

The risk is four places that everything new is added to:

| Place | Now | Why it hurts |
|---|---|---|
| `web/src/App.tsx` | 1071 lines, 31 `useState`, 8 `useEffect`, 2 `useLayoutEffect` | Each dialog has its own state and its own line in the key handler. Selecting, opening the inspector and moving the view are separate, so every caller has to remember all three. |
| `web/src/doc.ts` | 1748 lines, imported in about 40 places | Types, geometry, edits, layout and file normalising in one file. |
| `web/src/Panels.tsx` | 757 lines, 43 `commit(` calls | The inspector and the eight tabs of the dock in one file, with editing rules inside click handlers. |
| `src/kabelschau/*.py` | 10 modules in one import cycle | `altium, calc, design, erc, file_format, kicad, loose, revision, rules, system`. Hidden by imports inside functions. |

Also: the engine's report is typed by hand in TypeScript (`Report`, `doc.ts:311`), so a field renamed
in Python is not noticed by the compiler. There is no `CLAUDE.md`, no written layering, and no test
that keeps the layers apart.

## 2. Decisions

**Decided by the user on 2026-12-23**

1. Improve from the foundations, so that the code does not turn into a mess.
2. **Every command of the interface can also be executed directly, without the interface, so that an
   AI can be connected.** This is task A2 and the rule everything else follows.
3. Work through the findings in parallel, one subagent for each.
4. **An AI must not sign.** Confirming a finding, recording a review and releasing a revision are done by a
   person in the interface. An AI can only prepare what is signed. See `person: true` in section 4.

**Still in force from before:** the browser is the product; no new `kabelschau <command>`; the engine
stays dictionary in, dictionary out, with stable issue codes.

**A change to the development plan that follows from 2.** The plan ("The interface for programs")
puts the edit operations into the Python API. The edits already exist in TypeScript, so that would be
a second implementation. Instead there is one, in TypeScript: the interface and an AI both call it.
Python keeps judging and deriving (`Design.report()`, imports, comparisons). `web/tests/engine.ts`
already runs both together in Node, so a later MCP server can do the same. Update the plan in A1.

**Not to do:** no Redux or other state library, no rewrite of the engine in TypeScript, no
replacement of the SVG canvas, no new runtime package. `forEngine` on every render was suspected to
be slow and is not: 0.16 ms for MOVE-IIIa (99 connectors, 241 wires).

## 3. The layers

An import may only point downwards. Tests enforce it (A1).

```text
components (*.tsx)          draw, and call run(command). No editing rules.
session (App state, view)   open dialog, selection, view, panels; the view commands
commands/                   the catalogue: every action by name, with its arguments
model/ (was doc.ts)         types, geometry, pure edits, layout. No React, no DOM.
engine bridge               worker, requests, report types
Python engine               checks, tables, routes, imports. Knows nothing of the above.
```

## 4. The shared contract

Wave 0 commits these files as compiling skeletons. The parallel tasks build against them, and a change
to a signature goes through the coordinating session. Names may be improved in wave 0, not after it.

```ts
// web/src/commands/types.ts
export type Kind = 'edit' | 'view' | 'file' | 'engine'

export interface Command<A, R = void> {
  id: string                 // stable, 'wire.set', 'connector.add', 'view.reveal'
  title: string              // as a menu says it
  kind: Kind
  args: ArgSchema            // plain JSON Schema: checks a call, and describes the command to an AI
  person?: true              // a statement by a person; see below
  destructive?: true
  run: (ctx: Context, args: A) => Result<R> | Promise<Result<R>>
}

export type Result<R> =
  | { ok: true; doc?: Doc; value?: R; select?: Sel; notes?: string[] }
  | { ok: false; code: string; message: string; where?: string }

// web/src/commands/index.ts
export const COMMANDS: Record<string, Command<any, any>>
export function catalogue(): { id: string; title: string; kind: Kind; args: ArgSchema; person?: true; destructive?: true }[]
export function execute(ctx: Context, id: string, args: unknown): Promise<Result<unknown>>
export function executeAll(ctx: Context, calls: { id: string; args: unknown }[]): Promise<Result<unknown>>
```

Rules:

- **An `edit` command is pure**: `(doc, args)` to a new `doc`. It needs no React, no DOM and no
  selection. Whatever the interface takes from the selection is an argument (`ids: [...]`).
- Arguments and results are plain JSON. Things are named by their ids, never by screen position,
  except where a position is what is being set.
- One call is one undo step. `executeAll` is one undo step, and changes nothing if any call fails.
- A call that cannot be done returns `ok: false` with a stable `code`. It never throws for bad
  arguments, never silently does nothing, and never opens a dialog to ask.
- What is asked in a dialog is an argument. A command that would lose something says so in its result
  and wants an explicit argument (as `accept_loss` does for WireViz).
- Commands that wait for the engine use the store's `ticket` and `commitAt`, so a late reply is
  refused if the design changed.
- A released revision stays read-only for commands too: same refusal, `code: 'released'`.
- A drag changes nothing in the design until it ends. What is shown meanwhile is what the command would
  make of it (`wouldBe` in `session/run.ts`), and the end of the drag is one call of that command. So a
  drag that is given up leaves nothing.
- **`person: true`**: confirming a finding, recording a review and releasing a revision are statements
  signed by a person. They are in the catalogue, but every caller that is not the interface gets
  `code: 'needs-person'`: through `window.kabelschau`, in Node, and inside `executeAll`. A caller cannot
  call itself the interface: who calls is not an argument or a field of the context it passes. Decided by
  the user on 2026-12-23 (section 2).

```ts
// web/src/session/reveal.ts : the one way to go to something
reveal(target: Sel | { wires: string[]; mates?: string[] }, how?: { inspect?: boolean; zoom?: 'fit' | 'if-hidden' | 'none' })

// web/src/session/dialogs.ts : one state for the dialogs; at most one is open
type Dialog = { kind: 'none' } | { kind: 'summary'; summary: Summary } | { kind: 'plan-boards'; boards: Board[] } | ...
```

## 5. How to run this in parallel

If every task started at once, about ten of them would edit `App.tsx`, `Panels.tsx` or `styles.css`.
So one agent for each task, in waves, and **a file has one owner per wave**.

| Wave | Tasks | Runs |
|---|---|---|
| 0 | S0 | alone, and short: moves and skeletons only |
| 1 | A1, A2, A3, A4, A5, A6, U2, U6, U11 | 9 in parallel |
| 2 | U1, U3, U4, U5, U8, U9, U10, U13, A7 | 9 in parallel |
| 3 | A8, A9 | in parallel, after wave 2 is merged |

- Each agent works in its own worktree, starting from the integration branch as it is when its wave
  starts. It changes only the files its task lists. If it needs another file, it reports what it
  needs and the coordinating session decides.
- The coordinating session merges one agent's branch at a time and runs `pytest`, `npm test` and
  `npm run build` after each. It reads the diff; an agent's report is not proof.
- `web/src/App.tsx` in wave 2 is the hot spot. Only the coordinating session edits it then: an agent
  delivers its component and the few lines of wiring as a note.
- New text for the user goes with the component. New styles go into the component's own stylesheet.
- **Browser tests run in CI, or with Playwright's own Chromium. Never with the installed Chrome**
  (`PW_CHANNEL=chrome`, `channel: 'chrome'`): use the bundled Chromium, or CI.
- One pull request per wave. Merging to `main`, tagging and releasing need the user's yes each time.
- Existing tests are not weakened to make a move pass. A snapshot changes only where the task says
  that the output changes.

---

## 6. Wave 0

### S0. Make room

Moves only, no change in behaviour. All tests pass unchanged, apart from import paths if needed.

1. Split `web/src/doc.ts` into `web/src/model/`: `types.ts`, `geometry.ts` (bodies, pins, throats,
   folds, curves), `edit.ts` (add, patch, remove, move, align, duplicate), `rewire.ts` (mappings,
   `remapPins`, `rewire`, `setPair`), `layout.ts` (`packComponents`, `autoLayout`), `normalize.ts`
   (`normalize`, `asFile`, `formatOf`), `report.ts` (`Report` and its row types), `colors.ts`. Leave
   `doc.ts` as a file that only re-exports, so that nobody else's imports change.
2. Split `web/src/Panels.tsx` into `web/src/inspector/` (one file per kind of selection, and
   `Multi.tsx`) and `web/src/dock/` (`Dock.tsx` and one file per tab, `Issues.tsx` among them).
   `locate` (`Panels.tsx:541`) moves to `web/src/session/`.
3. Split `styles.css` by area: tokens and base, top bar, canvas, inspector, dock, dialogs, narrow
   screens. Keep the order in which the rules apply.
4. Move `useEngine` and `forEngine` out of `store.ts` into `web/src/engine.ts`, so that A1 and A5 do not
   share a file.
5. Add the contract of section 4 as skeletons that compile, with two commands working end to end as
   the pattern: `wire.set` and `connector.rotate`.

**Done when:** every test passes, the built page looks the same, and no file in `model/` imports React
or a component.

---

## 7. Wave 1

### A1. Write the rules down and enforce them

**Wrong:** nothing states the layers or stops them being crossed. Found today: `store.ts` imports the
component `Field`; `calc` and `ids` import each other; `Calculations` and `Panels` import each other.

**Build:**
- `CLAUDE.md` in the root: the layers, "a new action is a command first", "a rule about whether a
  design is right lives in Python only", "one dialog state", how to run the tests, the Chrome warning.
  Short enough to be read every time. Nothing personal in it: the repository is public.
- `web/tests/architecture.test.ts`: reads the imports and fails on an upward import, a cycle, or
  React in `model/` or `commands/`.
- `tests/test_architecture.py`: fails on a new import cycle in Python. Today's cycle is listed as
  known, and the list may only shrink.
- A size limit for source files (600 lines suggested), with today's larger files listed at their
  present size, which may only shrink.
- Move the two store functions that `Field.tsx` provides (`commitFields`, `watchFields`) to a module
  without a component, and break the two TypeScript cycles.
- Correct `docs/development-plan.md`, "The interface for programs", as section 2 says.

**Files:** `CLAUDE.md`, `docs/development-plan.md`, the two tests, `Field.tsx`, `store.ts` (imports
only), `calc.ts`, `ids.ts`, `Calculations.tsx` (imports only).

**Done when:** adding a forbidden import makes a test fail. Show that it does.

### A2. The command layer: everything the interface does, by name

The most important task. It adds the commands and their tests. Components are moved over to them in
wave 2 and in A8.

**Wrong:** an edit is a function plus a rule in a click handler. Examples: changing a connector's
style also has to keep its cavities (`Panels.tsx:321`); setting a finish also has to drop the strip
length (`Panels.tsx:436`); deleting the last item clears the selection (`App.tsx:388`). An AI calling
only the function would get a different result from a person clicking.

**Build:** a command for each of these. The rule in the handler moves into the command.

| Area | Commands | Today |
|---|---|---|
| Design | rename; set and add meta fields; allowance; apply route fixes; remove a kept unread item | `Panels.tsx:279-295, 726`, `App.tsx:848, 1038` |
| Connector | add; set label, style, pin count, exit; rotate; delete | `Panels.tsx:319-342`, `App.tsx:337-436` |
| Items | delete, duplicate, move by, align, tidy up the layout; paste is duplicate | `App.tsx:388-428, 516` |
| Node, run | add node; connect; join loose parts; set length, covering, bend radius; fold and unfold; delete | `Panels.tsx:385-394`, `Canvas.tsx:556-611` |
| Splice, loose end | add; set; delete | `Panels.tsx:245, 418-443, 490` |
| Wire | add; set (signal, colour, AWG or mm², via, extra, end terminals, cable); pair and unpair; delete; connect two connectors by a mapping; rewire | `Panels.tsx:96-140, 481-521`, `Canvas.tsx:556-611` |
| **Many wires** | `wires.set {ids or where, awg, mm2, color, ...}`, where `where` picks by cable, connector, run, signal or "has none" | `Panels.tsx:206` does it for one pin only; needed by U3 |
| Cable, shield | set; shield on and off; terminate a shield end | `Panels.tsx:526-528`, `ShieldEnds.tsx` |
| Label | add; label both ends; label all ends; set; move along the run; delete | `Panels.tsx:25-46`, `App.tsx:434-435`, `Canvas.tsx:516` |
| Mate, pins | set and remove a mate; pin names; electrical data of a pin | `MateEditor.tsx`, `PinNames.tsx`, `SystemView.tsx:231-248` |
| Styles | add, set, delete, take from the library | `Library.tsx:70, 100, 183, 243` |
| Calculations | wire and cable figures; copy figures to similar wires; add, set and remove a load | `Calculations.tsx` |
| Boards | plan a harness; add a board; compare with revised boards; apply the update | `App.tsx:1048-1055` and the wizards |
| Project | new, open, select, rename, duplicate, reorder, delete a harness; split into networks; summary; undo; redo | `App.tsx:448-458, 556, 649, 923` |
| Files | read YAML, WireViz, KiCad, Altium from given content; write YAML, WireViz, drawing, tables, formboard, package. They **return** the bytes; the interface saves them | `App.tsx:401, 671` |
| Review | confirm and withdraw a finding; review and withdraw the review; release; new revision. The signing ones are `person: true` | `Panels.tsx:595-633`, `App.tsx:770-796, 1028` |
| Reading | `design.get`, `report.get`, `issues.list`, `find` | new; an AI has to be able to look before it acts |

View commands (reveal, zoom, fit, open a panel, switch the mode or the look, open a dialog) belong to
A3, in `commands/view.ts`.

**Programs' entrance:** `window.kabelschau = { catalogue, execute, executeAll }` in the page, and the
same functions importable in Node with a document and an engine instead of the page. No network
listener, no message from another window or site is accepted, nothing leaves the page.

**Files:** `web/src/commands/` except `view.ts`, `web/tests/commands/`, `docs/commands.md`.

**Done when:**
- each command has a test for the normal case and for its refusals;
- one test builds a small harness in Node from nothing with commands alone (two connectors, a run
  with a length, four wires with colour and gauge), asks the engine for the report, and finds no
  incomplete wire;
- one test runs over the whole catalogue: bad arguments give `ok: false`, the document stays the
  same object, and no edit changes the document it was given;
- the signing commands are refused with `needs-person` through `window.kabelschau`, through the entrance in
  Node and as one call of an `executeAll` (which then changes nothing), also when the caller passes arguments
  or a context that claim to be the interface;
- `docs/commands.md` is generated from the catalogue, and a test fails when it is out of date.

### A3. One dialog state, one `reveal`, the view commands

**Wrong:**
- `summary, review, imported, planning, updating, adding, releasing, wirevizCopy, packing, checked,
  library, help` are separate states in `App.tsx`, each with its own Escape line in `onKey`
  (from `App.tsx:474`).
- Clicking a problem only selects. It does not open a closed inspector and does not move the view,
  except for rule findings with several wires. In MOVE-IIIa, clicking the problem of connector K46
  seems to do nothing.
- `showFocus`, `focusGroup`, `fit` and `open` each do part of "go there".

**Build:** the dialog state as one union, with one place that draws the open dialog and one that
closes it. `reveal` selects, opens the inspector if it is closed, and brings the thing into view if it
is outside it or too small to read; it works from the System view too, by switching. Keys become a
table from key to command id, which the help card and the menus read as well. Take the view
arithmetic (`fit`, `spot`, `showFocus`) out of `App.tsx` as pure functions with tests. View commands
in `commands/view.ts`.

**Files:** `App.tsx`, `web/src/session/`, `commands/view.ts`, `web/tests/session/`.

**Done when:** `App.tsx` is below 600 lines, has no `if (dialog) … Escape` chain, and there are tests
for `reveal` with the inspector closed, with the target out of view, and from the System view. A
dialog holding unsaved input behaves on Escape as it did before.

### A4. Problems that say their cause and what would fix them

**Wrong:** a new harness from two boards shows 9 problems with one cause: the wires have no gauge and
no colour. `terminal-needs-gauge` is reported once per wire end (`design.py:1076`), and `rules.py`
reports the same lack again as `incomplete-wire`. The one that blocks is at the bottom.

**Build:** each issue and finding can carry, as well as what it has now:
- `cause`: a stable key shared by problems with one cause, such as `wire-size:W1`;
- `needs`: what a person has to give, as data: `[{ "kind": "wire", "id": "W1", "field": "awg" }]`;
- `blocks`: whether it keeps the revision from being released.

Fill `needs` and `cause` first for the codes about something missing: `terminal-needs-gauge`,
`incomplete-wire`, `no-length`. Do not drop or merge anything in the engine: the list stays complete,
and the interface groups it (U4).

**Files:** `design.py`, `rules.py`, `names.py`, their tests, the issue type in `model/report.ts`.

**Done when:** codes, messages and **fingerprints are unchanged**, so that confirmations in existing
files stay valid (test this with a file that has some), and the nine problems of the two-board example
share the causes of their wires.

### A5. One specification of the report

**Wrong:** `Report` is typed by hand from what Python returns, about 660 kB for MOVE-IIIa, and nothing
compares the two.

**Build:** `src/kabelschau/report.schema.json` as the one description, as `fields.json` is for the
file format. pytest checks the report of every example and fixture against it, and that no key is
undocumented. The TypeScript types are generated from it by a small script in the repository, and a
test fails when they are out of date. Do the same for the operations the worker offers (`split`,
`summary`, `compare`, `changes`, `kicad`, …): one table of operation, payload and result, instead of
a string union in `store.ts` and an `if` chain in `engine.worker.ts`. The Python text inside
`engine.worker.ts` moves to a real module, `src/kabelschau/bridge.py`, where pytest reaches it and
`web/tests/engine.ts` uses it too.

**Files:** the schema, `bridge.py`, `engine.worker.ts`, `web/tests/engine.ts`, the generator,
`model/report.ts` (except the issue type, which A4 agrees with this task), `web/src/engine.ts`.

**Done when:** renaming a report key in Python makes a test fail. No new runtime package; if a schema
validator is wanted for the tests, ask first.

### A6. How long does the check take in the browser?

**Not known:** the report of MOVE-IIIa takes 0.32 s in native Python. In Pyodide it is expected to be
slower, and it runs after every edit; an edit made meanwhile waits behind it.

**Build:** measure in the built page, in a worker, on MOVE-IIIa: engine start, first report, report
after a change of one wire, and what happens with ten quick edits. Write the numbers down. Only if a
report takes over about a second: skip queued reports that are already out of date, and find the
slowest parts. No speculative caching.

**Files:** a script in `tools/`. The numbers come back as a note, since A1 has `docs/development-plan.md`. `engine.worker.ts` belongs
to A5 in this wave, so a change there is handed over as a note.

### U2 and U12. The board wizard asks for what is missing, and looks finished

**Wrong:** the wizard creates wires without gauge or colour and does not ask, so a user's first
harness opens with nine problems. Its inputs and lists have the browser's default look, unlike the
rest of the editor.

**Build:** in `BoardHarness.tsx`, beside the length: one gauge for all wires (optional, with "decide
later") and "colour the wires" using the usual palette, both visible in the wire table and changeable
per wire. If the chosen housing's terminals accept only certain gauges, offer those. Say before
"Create harness" what will still be missing. The same in `AddBoard.tsx`. Style the fields as in the
inspector. **Never guess silently**: an unset gauge stays unset and is reported.

**Files:** `BoardHarness.tsx`, `AddBoard.tsx`, `requests.ts`, the dialog stylesheet, `board_harness`
and `add_board` in `kicad.py` with their tests.

**Done when:** the fixtures in `tests/fixtures/kicad/` (`fc`, `sensor`) with a gauge, colours and a
length give a harness without `terminal-needs-gauge`, `incomplete-wire` or `no-length`.

### U6 and U7. The System view

**Wrong:** up to five panels crowd the view and leave the diagram little room. MOVE-IIIa shows
"0 boards" and 99 separate boxes, although its 7 networks are known.

**Build:** one side panel with one thing in it at a time, instead of several panels at once; the
diagram keeps at least half the width. When a design has no board data, do not count zero boards: say
that connectors are shown because no boards are linked, and offer to add one. Group the boxes by
network, collapsible, so that MOVE-IIIa opens as 7 groups. Grouping is display only and is not
written to the design.

**Files:** `SystemView.tsx` (split it into the diagram, the side panel and the pin editor),
`system.ts`, a stylesheet of its own, their tests. `Manufacturing` moves to `dock/` as it is.

### U11. Labels on the canvas are cut without a sign

**Wrong:** `Canvas.tsx:738` does `.slice(0, 22)`, so "4 circuits" appears as "4 circu".

**Build:** cut at a word if possible, always with "…", the full text in the `<title>`, and more text
when there is room at the present zoom. The same treatment for every other cut text on the canvas
(search for `slice(0,`). In the same task, take `Canvas.tsx` (980 lines) apart into what draws and
what handles the pointer, without changing behaviour: U13 needs that.

**Files:** `Canvas.tsx`, new files in `web/src/canvas/`, the canvas stylesheet, their tests.

---

## 8. Wave 2

Every control touched in this wave calls a command from A2 or A3, not `commit(` directly.

### U1. The first page does not say that a harness can start from boards

**Wrong:** the first page offers "Open YAML" and does not mention planning from KiCad or Altium boards,
which is the strongest feature.

**Build:** three ways to start, in this order: from boards (KiCad, Altium), from an empty design, open
a file (saying which kinds: Kabelschau, WireViz). The examples stay below. Dropping any supported file
on the page works, and the page says so.

**Files:** a new `Welcome.tsx` and its stylesheet.

### U3. Set gauge and colour for many wires

**Wrong:** they can only be set wire by wire. The panel for several selected items can only align,
duplicate and delete.

**Build:** wires can be selected together (Ctrl or Shift and click, and "all wires of this
cable/connector/run/net" in the menu). `inspector/Multi.tsx` then edits what they have in common, with
"mixed" where they differ, through `wires.set`. One undo step.

**Files:** `inspector/Multi.tsx`, the selection part of `web/src/session/`, the pointer part of
`web/src/canvas/`.

**Done when:** giving all wires of the two-board example a gauge takes one selection and one entry.

### U4. A list of problems that leads to the fix

**Wrong:** see A3 and A4. The entries are also `<li onClick>`.

**Build:** `dock/Issues.tsx` groups by `cause`, puts what blocks a release first, and shows for each
group how many entries it covers. A click calls `reveal` and puts the cursor into the field that
`needs` names. Where all of a group needs the same field, offer to set it for all at once through
`wires.set`, with the value typed by the person. Every single entry stays reachable, because findings
are confirmed one at a time.

**Files:** `dock/Issues.tsx`, its stylesheet and tests.

### U5. Find a connector, wire or cable

**Wrong:** MOVE-IIIa has 99 connectors and opens at 15 % zoom. There is no search: `/` searches parts
to add.

**Build:** Ctrl+F opens a search over ids, labels, signals, cables, part numbers and nets. Results are
grouped by kind; arrow keys and Enter go there with `reveal`. Matching is a pure function shared with
the `find` command. A list of all commands in the same box is a natural next step, because the
catalogue has the titles; leave it out unless it costs almost nothing.

**Files:** new `Search.tsx`, its matching module, stylesheet and tests. `Finder.tsx` is the parts
search and stays as it is.

### U8. Eight tabs in the dock

**Wrong:** the eight tabs overlap in meaning (Ends and Manufacturing show the same terminations), and
the dock covers the canvas instead of making room.

**Build:** a smaller number with clear names. Suggested: Problems, Wires, Parts, Tests, Calculations,
with ends and labels as views inside Wires. Every table and export that exists today stays
reachable; list in the pull request where each went. The canvas shrinks when the dock is open, and
its height can be dragged and is remembered.

**Files:** `dock/` except `Issues.tsx`, its stylesheet and tests.

### U9. Narrow windows

**Wrong:** at 1024 px the design's name disappears and the dock's tabs are cut off without a sign.
Panels that close by themselves when the window gets narrow do not come back when it gets wide.

**Build:** keep apart what the person wants open and what there is room for: narrowing hides, widening
shows again, and only a person's click changes the stored choice. The name shortens with "…" but
stays. Tabs that do not fit go into a "more" menu. Check 1440, 1024, 768 and 375 px.

**Files:** the narrow-screen stylesheet, the panel part of `web/src/session/`, a top bar component
taken out of `App.tsx`.

### U10. Internal words in messages

**Wrong:** messages show codes and field names such as `terminal-needs-gauge`, `length_mm`, `awg or
mm2`.

**Build:** one table from code to a short title in plain words, in the interface. The code stays
visible as a small detail, since it is what programs and searches use. **Engine messages that enter a
fingerprint, a snapshot or a stored confirmation are not reworded.** Check first which do. A test
fails when the engine can emit a code that has no title.

**Files:** new `web/src/issueText.ts` and its test. U4 uses it.

### U13. Keyboard and screen reader

**Wrong:** the canvas has no `tabIndex`, no `role` and no `aria-`, and the list of problems reacts to
the mouse only.

**Build:** connectors, wires, runs and splices can be reached by keyboard in a sensible order (one tab
stop for the canvas, arrow keys inside it), with a visible focus and a name such as "Connector J1, 6
pins, 2 problems". Enter opens the inspector. Dialogs keep the focus inside and give it back when they
close. Arrow keys move a selected item today; keep that and choose a mode that does not collide with
it. Rows in lists become buttons or get the same behaviour.

**Files:** the drawing part of `web/src/canvas/`, new `canvas/Keyboard.ts`, the dialog frame.
`dock/Issues.tsx` belongs to U4, which has to build its rows as buttons.

### A7. Untangle the Python modules

**Wrong:** ten modules import each other, through imports inside functions.

**Build:** the shared small things move down: number and text helpers, issue construction, wire sizes
and `format_version` into modules that import nothing from the package. `system.core` takes data, not
a `Design`. `Design.report()` is what brings `rules`, `erc`, `calc` and `system` together, so it moves
to a module above them, with `Design.report()` left as a thin call because it is the public API.
`altium` and `kicad` share a common board module.

**Files:** `src/kabelschau/*.py` and `tests/test_architecture.py`. The list of modules the worker
loads has to match, so tell the coordinating session about each new file.

**Done when:** the known-cycle list in the test is empty, and reports, snapshots and fingerprints are
identical byte for byte before and after, for all examples and fixtures. If this cannot be reached
without changing results, stop and report. This task may be dropped without harm to the others.

---

## 9. Wave 3

### A8. Move the rest of the interface over to commands

**Build:** every remaining `commit(`, `commitAt(`, `place(` and `add(` in a component goes through
`run(command)`. At `26cb204` the lines with `commit(` or `commitAt(` were: Panels 43, App 22,
Calculations 9, Canvas 7, ShieldEnds 6, Library 4, MateEditor 3, PinNames 2, SystemView 2, Field 1.

**Done when:** the architecture test forbids `commit(` in components, and a test compares the actions
in menus, keys and toolbars with the catalogue, so a new button without a command fails. This is what
keeps decision 2 true in the future.

### A9. Check the whole thing as a new user and as an AI

1. As a person, in the built page: from two boards to a harness with no open problem, without help.
   Count the clicks and compare with 26cb204.
2. As an AI: give a fresh subagent only `docs/commands.md` and `window.kabelschau`, and the task "make
   a harness between these two boards, AWG 28, 300 mm, and explain the remaining problems". Write down
   where it got stuck; that is the list of what is wrong with the command descriptions.
3. What this review did not cover: touch, the Altium wizard, the look of exported drawings, the review
   and release flow.

**Done, 2026-12-23.**

- *As a person:* from two KiCad boards to a harness with no open problem in seven steps: choose the files, Plan a harness,
  length, gauge, insulation diameter, Colour the wires, Create harness. The pairs of pins were right as proposed, also
  where the two boards have SDA and SCL the other way round. The manufacturing package is two clicks more. At `26cb204`
  the same way ended with 9 problems, as the dialog asked for neither gauge nor colour.
- *As an AI:* 184 calls, 27 of them refused, and the harness was made with its remaining problems explained. It found one
  fault in the checks (two supplies of one voltage were called verified) and one in the page (a deleted wire stayed
  selected), both put right. The rest was descriptions that said too little, now completed: what a refusal lacks, what an
  undo took back, how a wire is selected, which nets no rule can judge.
- *Dragging and typing* in MOVE-IIIa, in the development build and without painting: 2.5 ms for each move of a drag, 0.3 s
  when it is let go, 1 ms for each letter.
- *Not covered:* touch, a real screen reader, and the Altium way through the dialogs by hand. The trial as an AI was not
  repeated after the descriptions were completed.

## 10. After this, not part of it

- **An MCP server** on top of the catalogue: a small Node program around `catalogue`, `execute` and
  the engine. How it is distributed, and whether it works on files or on the open page, is for the
  user to decide.
- A linter would be a new development package. Ask the user first.
- The README, `docs/development-plan.md` and `playwright.config.ts` still recommend `PW_CHANNEL=chrome`.
  Whether to remove that is the user's open decision.
- `.WirDoc` import, already agreed as next after `.PcbDoc`, waits until waves 1 and 2 are merged,
  unless the user says otherwise.

## 11. All findings and where they went

| Finding | Task |
|---|---|
| `App.tsx`, dialogs and keys | A3 |
| `doc.ts`, `Panels.tsx`, `styles.css` too large | S0 |
| No layering, cycles in TypeScript | A1 |
| Actions only possible by clicking | A2, A8 |
| Report not checked between the languages, Python inside the worker file | A5 |
| Python import cycle | A7 |
| Time of the check in the browser unknown | A6 |
| 1. First page does not mention boards | U1 |
| 2. New harness shows 9 problems with one cause | U2, A4, U4 |
| 3. No gauge or colour for many wires | U3 |
| 4. Clicking a problem leads nowhere | A3, U4 |
| 5. No search | U5 |
| 6. System view crowded | U6 |
| 7. "0 boards" and 99 boxes | U6 (U7) |
| 8. Dock tabs overlap, dock covers the canvas | U8 |
| 9. Narrow windows | U9 |
| 10. Internal codes in messages | U10 |
| 11. Labels cut off | U11 |
| 12. Wizard inputs unstyled | U2 (U12) |
| 13. No keyboard or screen reader access | U13 |

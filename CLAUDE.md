# Kabelschau

An editor for wiring harnesses, in the browser. `src/kabelschau/` is the engine (Python, also a command line), `web/` the
editor (React, TypeScript), which runs that same engine in Pyodide, in a worker. There is no server and no account.

- [docs/development-plan.md](docs/development-plan.md): what is open, and under Decisions why things are as they are.
- [docs/architecture-and-ui-review.md](docs/architecture-and-ui-review.md): the work under way, task by task.
- [docs/format-v2.md](docs/format-v2.md): the file format. What each field holds is in `src/kabelschau/fields.json`, which
  Python and TypeScript both read.

## The layers

An import points downwards only, one of types alone included, and what runs is never imported in a circle.

```text
components   *.tsx, canvas/ dock/ inspector/ systemview/    draw, and call run(command)
session      session/, store.ts, engine.ts and a few more   what is open, selected, in view; undo; storage; the engine
commands     commands/                                      every action by name, with plain JSON
model        model/ and the plain modules beside it         types, geometry, edits: no React, no DOM
worker       engine.worker.ts
engine       src/kabelschau/                                checks, tables, routes, imports; knows nothing of the above
```

`web/tests/architecture.test.ts` and `tests/test_architecture.py` hold this, and 600 lines for a file. What broke it
before is listed there: **the lists only get shorter**. Never add to them, or raise a number, to make a test pass.
`doc.ts` and `Panels.tsx` only hand on what has moved: import from `model/`, `inspector/` and `dock/`.

## Rules

- **A new action is a command first**, in `web/src/commands/`. The button, key or menu then calls `run('wire.set', …)`.
  An AI without the interface can do whatever a person can, so what a click also has to do belongs in the command.
- **Python judges, TypeScript edits.** Whether a design is right is decided in Python only; the editor asks. An edit is
  written once, in TypeScript, as a pure function of the design. Neither is written a second time in the other.
- **Signing needs a person.** Confirming a finding, a review and a release are `person: true`: every caller but the
  interface gets `needs-person`. An AI prepares what is signed, and does not sign it by another way either.
- **One dialog state**: the union in `web/src/session/dialogs.ts`, at most one open. No `useState` for another dialog.
- **Fingerprints stay.** Files hold confirmations by the fingerprint of a finding (`names.fingerprint`). What goes into one
  does not change: look whether a text does before you reword it. The `code` of a problem is stable too.
- **The report has one description**, `src/kabelschau/report.schema.json`, and what the engine can be asked one table,
  `OPERATIONS` in `bridge.py`. After a change there run `python -X utf8 tools/engine_types.py`: it writes the editor's types.
- **A new Python module goes into `web/src/engine.worker.ts`**, imported and written into Pyodide. Without it the engine
  fails in the browser only. The engine has to run in Python 3.9 and in Pyodide.
- **What is not known is said to be unknown**: no guessed length, gauge or colour, and nothing done in silence.
- No new `kabelschau <command>`. No new package without asking.
- **The repository is public**: no name, e-mail, local path or key in a file, a test or a commit message. No code from GPL
  or AGPL projects.
- `examples/move-iiia/harness.yaml` is written by `tools/examples/move_iiia.py`: change that.
- Write short sentences in plain words. A comment says why. What a user notices gets a line in `CHANGELOG.md`.
- Merging to `main`, a tag and a release each need the owner's yes.

## Tests

Run single files while you work and everything once at the end. In a second worktree `PYTHONPATH=src` is needed:
without it an installed `kabelschau` is tested, which may be another checkout. Run the two blocks one after the other. A web
test may take 5 s: one that works longer than 2 s gets a limit of its own, and none waits a fixed time for something to appear.

```bash
PYTHONPATH=src python -m pytest -q tests/test_rules.py

# all of Python in six parts at once; out/ is not in git
mkdir -p out; for n in 0 1 2 3 4 5; do
  PYTHONPATH=src python -m pytest -q -p no:cacheprovider $(ls tests/test_*.py | awk "NR % 6 == $n") > out/py-$n.txt 2>&1 &
done; wait; grep -hE "^(FAILED|ERROR)|passed|failed|error" out/py-*.txt

# in web/: one file, all in four parts at once, then the types and the build
npx vitest run tests/calc.test.ts
mkdir -p ../out; for n in 1 2 3 4; do CI=1 npx vitest run --shard=$n/4 --maxWorkers 2 > ../out/web-$n.txt 2>&1 & done
wait; grep -hE "FAIL|Tests |Test Files" ../out/web-*.txt
npm run build
```

- Browser tests (`npm run e2e`) run in CI, or with the Chromium that Playwright brings. Do not run tests with an installed
  Chrome (`PW_CHANNEL=chrome`, `channel: 'chrome'`).
- `web/tests/engine.ts` runs the real engine beside the editor's code in Node. Most of what a browser test would
  show can be tested there.
- A failing test comes first, then the change. No test is weakened to make a change pass. Snapshots are written anew
  with `KABELSCHAU_UPDATE_SNAPSHOTS=1` only where the output is meant to change; read the difference.

// Runs the real Python model (src/kabelschau/design.py) and the drawing code in the browser via
// Pyodide, so the editor, the command line and the tests all share one implementation.
import designSource from '../../src/kabelschau/design.py?raw'
import drawingSource from '../../src/kabelschau/drawing.py?raw'
import sheetsSource from '../../src/kabelschau/sheets.py?raw'
import runsSource from '../../src/kabelschau/runs.py?raw'
import quoteSource from '../../src/kabelschau/quote.py?raw'
import modelSource from '../../src/kabelschau/model.py?raw'
import convertSource from '../../src/kabelschau/convert.py?raw'
import assemblySource from '../../src/kabelschau/assembly.py?raw'
import wirevizSource from '../../src/kabelschau/wireviz.py?raw'
import readerSource from '../../src/kabelschau/reader.py?raw'
import sexprSource from '../../src/kabelschau/sexpr.py?raw'
import kicadSource from '../../src/kabelschau/kicad.py?raw'
import altiumSource from '../../src/kabelschau/altium.py?raw'
import altiumWiringSource from '../../src/kabelschau/altium_wiring.py?raw'
import formatSource from '../../src/kabelschau/file_format.py?raw'
import systemSource from '../../src/kabelschau/system.py?raw'
import rulesSource from '../../src/kabelschau/rules.py?raw'
import ercSource from '../../src/kabelschau/erc.py?raw'
import looseSource from '../../src/kabelschau/loose.py?raw'
import revisionSource from '../../src/kabelschau/revision.py?raw'
import changesSource from '../../src/kabelschau/changes.py?raw'
import calcSource from '../../src/kabelschau/calc.py?raw'
import boughtSource from '../../src/kabelschau/bought.py?raw'
import terminalsSource from '../../src/kabelschau/terminals.py?raw'
import solderedSource from '../../src/kabelschau/soldered.py?raw'
import namesSource from '../../src/kabelschau/names.py?raw'
import pintableSource from '../../src/kabelschau/pintable.py?raw'
import progressSource from '../../src/kabelschau/progress.py?raw'
import fieldsSource from '../../src/kabelschau/fields.json?raw'
import lettersSource from '../../src/kabelschau/letters.json?raw'
import pyodidePackage from 'pyodide/package.json'

// Pyodide is served by the editor's own site (vite.config.ts puts it in pyodide/<version>/): the
// editor fetches nothing from another host.
const PYODIDE = new URL(`../pyodide/${pyodidePackage.version}/`, self.location.href).href

let analyze: ((doc: string) => string) | null = null
let projectTask: ((op: string, data: string, file?: Uint8Array) => string) | null = null
// PyYAML, which reads and writes a WireViz file as WireViz does, is loaded the first time it is needed.
let py: any = null
let yamlReady: Promise<unknown> | null = null

const ready = (async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
  py = await loadPyodide({ indexURL: PYODIDE })
  // Use the CLI modules unchanged, including their relative imports.
  py.FS.mkdir('kabelschau')
  for (const [file, source] of Object.entries({ __init__: '', design: designSource, model: modelSource,
    convert: convertSource, assembly: assemblySource, wireviz: wirevizSource, reader: readerSource,
    sexpr: sexprSource, kicad: kicadSource, altium: altiumSource, altium_wiring: altiumWiringSource, file_format: formatSource, system: systemSource, rules: rulesSource, erc: ercSource,
    revision: revisionSource, changes: changesSource, calc: calcSource, bought: boughtSource, terminals: terminalsSource, soldered: solderedSource, loose: looseSource, names: namesSource, progress: progressSource, pintable: pintableSource,
    quote: quoteSource, drawing: drawingSource, sheets: sheetsSource, runs: runsSource })) py.FS.writeFile(`kabelschau/${file}.py`, source)
  py.FS.writeFile('kabelschau/fields.json', fieldsSource)
  py.FS.writeFile('kabelschau/letters.json', lettersSource)
  py.runPython(`
from kabelschau.design import Design
def _kp_project(op, data, file=None):
    from kabelschau.assembly import compare, split_networks, summarize
    from kabelschau.convert import v1_to_v2
    payload = json.loads(data)
    if op == "convert":
        return json.dumps(v1_to_v2(payload["source"], name=payload["name"]))
    if op == "import-wireviz":
        from kabelschau.wireviz import import_wireviz
        return json.dumps(import_wireviz(payload["text"], payload["name"]))
    if op == "export-wireviz":     # the design, and for cables of several sizes the one chosen to write each with
        from kabelschau.wireviz import export_wireviz
        return json.dumps(export_wireviz(payload["doc"], payload.get("gauges"), payload.get("accept_loss") is True))
    if op == "kicad":
        return json.dumps(_kp_kicad(payload, file))
    if op == "soldered":           # one-pin connectors that may be soldered wire ends, and those chosen made so
        from kabelschau import soldered
        if payload["action"] == "list":
            return json.dumps(soldered.candidates(payload["doc"]))
        return json.dumps(soldered.convert(payload["doc"], payload["connectors"], payload.get("at"), payload.get("accept_loss") is True))
    if op == "pin-table":          # a CSV file, as its bytes, against the design
        from kabelschau.pintable import pin_table
        return json.dumps(pin_table(payload["doc"], file.to_bytes(), payload["choices"]))
    if op == "split":
        return json.dumps(split_networks(payload))
    if op == "changes":            # what a design changes against an earlier one, by wire, pin and check
        from kabelschau.changes import changes
        return json.dumps(changes(payload["before"], payload["after"]))
    if op in ("draw", "sheets"):   # the drawing in one SVG, or sheet by sheet
        from kabelschau import drawing
        return json.dumps(getattr(drawing, op)(Design(payload["doc"]), payload["date"], payload["paper"], payload["releases"]))
    if op == "report":             # of exactly the design handed over, whatever is open by the time it is made
        return json.dumps(Design(payload).report())
    if op in ("review", "new-revision"):
        from kabelschau import revision
        return json.dumps((revision.review if op == "review" else revision.new_revision)(**payload))
    if op == "difference":
        from kabelschau.changes import difference
        return json.dumps(difference(payload["parent"], payload["doc"]))
    if op == "compare":
        return json.dumps(compare(payload["original"], payload["members"]))
    return json.dumps(summarize(payload))

def _kp_kicad(p, file=None):
    # boards (src/kabelschau/kicad.py): read one file, a text or, for an Altium document, its bytes, which
    # says as well what the file is (a wiring diagram is a design, and is read as one); put the files of one
    # board together and say, for each part, how many pins it has and which housings mate it; propose wires; make the harness;
    # add a board to a harness; compare revised boards with a design and make the changes chosen
    from kabelschau import kicad
    act = p["action"]
    if act == "read" and file is not None:
        from kabelschau import altium
        file = file.to_bytes()
        found = altium.detect(file)
        if found["format"] == "altium-wiring":
            from kabelschau.altium_wiring import import_wiring
            return dict(import_wiring(file, p["name"]), detection=found)
        return dict(altium.read_board(file, p["name"]), detection=found)
    if act == "read":
        return kicad.read_board(p["text"], p["name"])
    if act == "plan":
        got = kicad.combine(p["boards"])
        got["parts"] = [[{"count": kicad.electrical_count(q), "housings": kicad.housings(q, p["styles"]) if q["pins"] else []}
                         for q in b["parts"]] for b in got["boards"]]
        return got
    if act == "propose":
        return kicad.propose_wires(p["a"], p["b"])
    if act == "harness":
        return kicad.board_harness(p["spec"], p["styles"])
    if act == "add":
        return kicad.add_board(p["doc"], p["spec"], p["styles"])
    if act in ("compare", "apply"):     # revised boards against what a design recorded; links are to the boards as put together
        got = kicad.combine(p["boards"])
        if act == "apply":
            return kicad.apply_update(p["doc"], got["boards"], p.get("links"), p.get("decisions"), p["styles"], p.get("token"))
        out = kicad.compare(p["doc"], got["boards"], p.get("links"), p["styles"])
        out["boards"], out["issues"] = got["boards"], got["issues"] + out["issues"]
        return out
    raise ValueError("unknown kicad action " + str(act))
`)
  py.runPython('import json\ndef _kp_analyze(doc):\n    return json.dumps(Design(json.loads(doc)).report())\n')
  analyze = py.globals.get('_kp_analyze')
  projectTask = py.globals.get('_kp_project')
  postMessage({ ready: true })
})()
ready.catch(err => postMessage({ fatal: String(err) }))

onmessage = async (e: MessageEvent<{ seq: number; doc: string; op?: string; file?: Uint8Array }>) => {
  const { seq, doc, op, file } = e.data
  try {
    await ready
    if (op === 'import-wireviz' || op === 'export-wireviz') await (yamlReady ??= py.loadPackage('pyyaml'))
    if (op) postMessage({ result: seq, data: file ? projectTask!(op, doc, file) : projectTask!(op, doc) })
    else postMessage({ seq, report: JSON.parse(analyze!(doc)) })
  } catch (err) {
    postMessage(op ? { result: seq, error: String(err) } : { seq, error: String(err) })
  }
}

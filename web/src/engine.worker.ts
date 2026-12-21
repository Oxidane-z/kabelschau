// Runs the real Python model (src/kabelschau/design.py) and the drawing code in the browser via
// Pyodide, so the editor, the command line and the tests all share one implementation.
import designSource from '../../src/kabelschau/design.py?raw'
import drawingSource from '../../src/kabelschau/drawing.py?raw'
import modelSource from '../../src/kabelschau/model.py?raw'
import convertSource from '../../src/kabelschau/convert.py?raw'
import assemblySource from '../../src/kabelschau/assembly.py?raw'
import wirevizSource from '../../src/kabelschau/wireviz.py?raw'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/'

let analyze: ((doc: string) => string) | null = null
let drawSheet: ((doc: string, date: string) => string) | null = null
let projectTask: ((op: string, data: string) => string) | null = null
// PyYAML, which reads a WireViz file as WireViz does, is fetched the first time one is opened.
let py: any = null
let yamlReady: Promise<unknown> | null = null

const ready = (async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
  py = await loadPyodide({ indexURL: PYODIDE })
  // Use the CLI modules unchanged, including their relative imports.
  py.FS.mkdir('kabelschau')
  for (const [file, source] of Object.entries({ __init__: '', design: designSource, model: modelSource,
    convert: convertSource, assembly: assemblySource, wireviz: wirevizSource })) py.FS.writeFile(`kabelschau/${file}.py`, source)
  py.runPython(`
from kabelschau.design import Design
def _kp_project(op, data):
    from kabelschau.assembly import compare, split_networks, summarize
    from kabelschau.convert import v1_to_v2
    payload = json.loads(data)
    if op == "convert":
        return json.dumps(v1_to_v2(payload["source"], name=payload["name"]))
    if op == "import-wireviz":
        from kabelschau.wireviz import import_wireviz
        return json.dumps(import_wireviz(payload["text"], payload["name"]))
    if op == "split":
        return json.dumps(split_networks(payload))
    if op == "compare":
        return json.dumps(compare(payload["original"], payload["members"]))
    return json.dumps(summarize(payload))
`)
  py.runPython('import json\ndef _kp_analyze(doc):\n    return json.dumps(Design(json.loads(doc)).report())\n')
  py.runPython(drawingSource)
  py.runPython('def _kp_draw(doc, date):\n    return draw(Design(json.loads(doc)), date)\n')
  analyze = py.globals.get('_kp_analyze')
  drawSheet = py.globals.get('_kp_draw')
  projectTask = py.globals.get('_kp_project')
  postMessage({ ready: true })
})()
ready.catch(err => postMessage({ fatal: String(err) }))

onmessage = async (e: MessageEvent<{ seq: number; doc: string; draw?: string; op?: string }>) => {
  const { seq, doc, draw, op } = e.data
  try {
    await ready
    if (op === 'import-wireviz') await (yamlReady ??= py.loadPackage('pyyaml'))
    if (op) postMessage({ result: seq, data: projectTask!(op, doc) })
    else if (draw !== undefined) postMessage({ result: seq, data: drawSheet!(doc, draw) })
    else postMessage({ seq, report: JSON.parse(analyze!(doc)) })
  } catch (err) {
    postMessage(draw !== undefined || op ? { result: seq, error: String(err) } : { seq, error: String(err) })
  }
}

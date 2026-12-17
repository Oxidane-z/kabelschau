// Runs the real Python model (src/kabelschau/design.py) and the drawing code in the browser via
// Pyodide, so the editor, the command line and the tests all share one implementation.
import designSource from '../../src/kabelschau/design.py?raw'
import drawingSource from '../../src/kabelschau/drawing.py?raw'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/'

let analyze: ((doc: string) => string) | null = null
let drawSheet: ((doc: string, date: string) => string) | null = null

const ready = (async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
  const py = await loadPyodide({ indexURL: PYODIDE })
  py.runPython(designSource)
  py.runPython('import json\ndef _kp_analyze(doc):\n    return json.dumps(Design(json.loads(doc)).report())\n')
  py.runPython(drawingSource)
  py.runPython('def _kp_draw(doc, date):\n    return draw(Design(json.loads(doc)), date)\n')
  analyze = py.globals.get('_kp_analyze')
  drawSheet = py.globals.get('_kp_draw')
  postMessage({ ready: true })
})()
ready.catch(err => postMessage({ fatal: String(err) }))

onmessage = async (e: MessageEvent<{ seq: number; doc: string; draw?: string }>) => {
  const { seq, doc, draw } = e.data
  try {
    await ready
    if (draw !== undefined) postMessage({ drawn: seq, svg: drawSheet!(doc, draw) })
    else postMessage({ seq, report: JSON.parse(analyze!(doc)) })
  } catch (err) {
    postMessage(draw !== undefined ? { drawn: seq, error: String(err) } : { seq, error: String(err) })
  }
}

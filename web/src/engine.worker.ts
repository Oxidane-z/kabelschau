// Runs the real Python model (src/kabelplot/design.py) in the browser via Pyodide, so the editor,
// the command line and the tests all share one implementation of the rules.
import designSource from '../../src/kabelplot/design.py?raw'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v0.26.4/full/'

let analyze: ((doc: string) => string) | null = null

const ready = (async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
  const py = await loadPyodide({ indexURL: PYODIDE })
  py.runPython(designSource)
  py.runPython('import json\ndef _kp_analyze(doc):\n    return json.dumps(Design(json.loads(doc)).report())\n')
  analyze = py.globals.get('_kp_analyze')
  postMessage({ ready: true })
})()
ready.catch(err => postMessage({ fatal: String(err) }))

onmessage = async (e: MessageEvent<{ seq: number; doc: string }>) => {
  const { seq, doc } = e.data
  try {
    await ready
    postMessage({ seq, report: JSON.parse(analyze!(doc)) })
  } catch (err) {
    postMessage({ seq, error: String(err) })
  }
}

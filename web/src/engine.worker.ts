// Runs the real Python model (src/kabelschau/design.py) and the drawing code in the browser via
// Pyodide, so the editor, the command line and the tests all share one implementation. No Python is
// written here: what can be asked of the engine, and what each thing asked for takes and gives, is the
// table in src/kabelschau/bridge.py.
import designSource from '../../src/kabelschau/design.py?raw'
import drawingSource from '../../src/kabelschau/drawing.py?raw'
import sheetsSource from '../../src/kabelschau/sheets.py?raw'
import runsSource from '../../src/kabelschau/runs.py?raw'
import quoteSource from '../../src/kabelschau/quote.py?raw'
import readinessSource from '../../src/kabelschau/readiness.py?raw'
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
import cablingSource from '../../src/kabelschau/cabling.py?raw'
import continuitySource from '../../src/kabelschau/continuity.py?raw'
import coaxSource from '../../src/kabelschau/coax.py?raw'
import coaxTable from '../../src/kabelschau/coax.json?raw'
import wiretypesSource from '../../src/kabelschau/wiretypes.py?raw'
import wiresTable from '../../src/kabelschau/wires.json?raw'
import twistSource from '../../src/kabelschau/twist.py?raw'
import solderedSource from '../../src/kabelschau/soldered.py?raw'
import namesSource from '../../src/kabelschau/names.py?raw'
import problemsSource from '../../src/kabelschau/problems.py?raw'
import pintableSource from '../../src/kabelschau/pintable.py?raw'
import cellsSource from '../../src/kabelschau/cells.py?raw'
import connectionsSource from '../../src/kabelschau/connections.py?raw'
import linesSource from '../../src/kabelschau/lines.py?raw'
import proposalsSource from '../../src/kabelschau/proposals.py?raw'
import makingSource from '../../src/kabelschau/making.py?raw'
import remadeSource from '../../src/kabelschau/remade.py?raw'
import remakingSource from '../../src/kabelschau/remaking.py?raw'
import takingSource from '../../src/kabelschau/taking.py?raw'
import progressSource from '../../src/kabelschau/progress.py?raw'
import formatsSource from '../../src/kabelschau/formats.py?raw'
import valuesSource from '../../src/kabelschau/values.py?raw'
import boardsSource from '../../src/kabelschau/boards.py?raw'
import graphSource from '../../src/kabelschau/graph.py?raw'
import findingsSource from '../../src/kabelschau/findings.py?raw'
import matingSource from '../../src/kabelschau/mating.py?raw'
import checksSource from '../../src/kabelschau/checks.py?raw'
import standingSource from '../../src/kabelschau/standing.py?raw'
import reportSource from '../../src/kabelschau/report.py?raw'
import bridgeSource from '../../src/kabelschau/bridge.py?raw'
import fieldsSource from '../../src/kabelschau/fields.json?raw'
import lettersSource from '../../src/kabelschau/letters.json?raw'
import pyodidePackage from 'pyodide/package.json'

// Pyodide is served by the editor's own site (vite.config.ts puts it in pyodide/<version>/): the
// editor fetches nothing from another host.
const PYODIDE = new URL(`../pyodide/${pyodidePackage.version}/`, self.location.href).href

/** What bridge.py has for this side: everything goes to it, and comes back, as JSON. */
interface Bridge { ask(op: string, data: string, file?: Uint8Array): string; packages(op: string): string }
let bridge: Bridge | null = null
let py: any = null
/** Packages of Pyodide's own, each loaded the first time an operation needs it: PyYAML, for a WireViz file. */
const loaded: Record<string, Promise<unknown>> = {}

const ready = (async () => {
  const { loadPyodide } = await import(/* @vite-ignore */ PYODIDE + 'pyodide.mjs')
  py = await loadPyodide({ indexURL: PYODIDE })
  // Use the CLI modules unchanged, including their relative imports.
  py.FS.mkdir('kabelschau')
  for (const [file, source] of Object.entries({ __init__: '', design: designSource, model: modelSource,
    convert: convertSource, assembly: assemblySource, wireviz: wirevizSource, reader: readerSource,
    sexpr: sexprSource, kicad: kicadSource, altium: altiumSource, altium_wiring: altiumWiringSource, file_format: formatSource, system: systemSource, rules: rulesSource, erc: ercSource,
    revision: revisionSource, changes: changesSource, calc: calcSource, bought: boughtSource, terminals: terminalsSource, cabling: cablingSource, continuity: continuitySource, coax: coaxSource, wiretypes: wiretypesSource, twist: twistSource, soldered: solderedSource, loose: looseSource, names: namesSource, problems: problemsSource, progress: progressSource, pintable: pintableSource,
    cells: cellsSource, connections: connectionsSource, lines: linesSource, proposals: proposalsSource, making: makingSource, remade: remadeSource, remaking: remakingSource, taking: takingSource,
    quote: quoteSource, readiness: readinessSource, drawing: drawingSource, sheets: sheetsSource, runs: runsSource, formats: formatsSource, values: valuesSource, boards: boardsSource, graph: graphSource, findings: findingsSource, mating: matingSource, checks: checksSource, standing: standingSource, report: reportSource, bridge: bridgeSource })) py.FS.writeFile(`kabelschau/${file}.py`, source)
  py.FS.writeFile('kabelschau/fields.json', fieldsSource)
  py.FS.writeFile('kabelschau/letters.json', lettersSource)
  py.FS.writeFile('kabelschau/coax.json', coaxTable)
  py.FS.writeFile('kabelschau/wires.json', wiresTable)
  bridge = py.pyimport('kabelschau.bridge')
  postMessage({ ready: true })
})()
ready.catch(err => postMessage({ fatal: String(err) }))

onmessage = async (e: MessageEvent<{ seq: number; doc: string; op?: string; file?: Uint8Array }>) => {
  const { seq, doc, op, file } = e.data
  try {
    await ready
    if (op) for (const name of JSON.parse(bridge!.packages(op)) as string[]) await (loaded[name] ??= py.loadPackage(name))
    if (op) postMessage({ result: seq, data: file ? bridge!.ask(op, doc, file) : bridge!.ask(op, doc) })
    else postMessage({ seq, report: JSON.parse(bridge!.ask('report', doc)) })
  } catch (err) {
    postMessage(op ? { result: seq, error: String(err) } : { seq, error: String(err) })
  }
}
